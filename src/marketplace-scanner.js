import { validateWithSchema } from './schemas.js';
import {
  classifyLicense,
  SecurityScanReportSchema,
} from './marketplace-schemas.js';
import { redactSecrets, scanUntrustedInput } from './security.js';

const SEVERITY_RANK = { low: 1, medium: 2, high: 3, critical: 4 };

const LIFECYCLE_HOOK_KEYS = new Set([
  'preinstall',
  'install',
  'postinstall',
  'preuninstall',
  'postuninstall',
  'prepare',
  'prepublish',
  'prepublishonly',
]);

const CODE_RISK_RULES = [
  {
    id: 'remote-pipe-shell',
    severity: 'critical',
    category: 'remote_code_execution',
    regex: /\b(?:curl|wget)\s+[^\n|]+\|\s*(?:ba|z|da)?sh\b/i,
    message: 'Downloads remote script and pipes directly to shell.',
  },
  {
    id: 'dynamic-eval',
    severity: 'high',
    category: 'dynamic_code_execution',
    regex: /\b(?:eval\s*\(|new\s+Function\s*\()/i,
    message: 'Uses dynamic code execution (eval or new Function).',
  },
  {
    id: 'child-process-exec',
    severity: 'high',
    category: 'shell_execution',
    regex: /\b(?:child_process|execSync|spawnSync|execFileSync|Invoke-Expression)\b/i,
    message: 'Invokes OS shell/process execution primitives.',
  },
  {
    id: 'obfuscated-base64',
    severity: 'high',
    category: 'obfuscation',
    regex: /(?:atob|Buffer\.from)\s*\(\s*['"][A-Za-z0-9+/=]{48,}['"]\s*(?:,\s*['"]base64['"]\s*)?\)|[A-Za-z0-9+/]{80,}={0,2}/,
    message: 'Contains large or decoded base64 payload that may hide executable logic.',
  },
];

const FLOATING_VERSION_PATTERN = /^(?:\*|latest|next|canary|master|main|x)$/i;
const BARE_GIT_URL_PATTERN = /^(?:git\+https?:\/\/|github:)[^#]+$/i;

function addFinding(findings, finding) {
  findings.push({
    id: finding.id,
    severity: finding.severity,
    category: finding.category,
    message: finding.message,
    evidence: finding.evidence ? redactSecrets(String(finding.evidence).slice(0, 160)) : undefined,
  });
}

/**
 * Inspect capability metadata, manifests, scripts, and docs for security,
 * supply-chain, license, and prompt-injection risks.
 */
export function scanCapabilitySecurity({
  manifest = null,
  readme = '',
  packageJson = null,
  pyprojectToml = '',
  skillMd = '',
  dockerfile = '',
  licenseInfo = null,
  requiredSecrets = [],
  sourceUrl = '',
} = {}) {
  const findings = [];
  const requestedPermissions = new Set();
  const recommendations = new Set();

  // 1. Package.json lifecycle hooks & unpinned dependencies
  if (packageJson && typeof packageJson === 'object') {
    const scripts = packageJson.scripts && typeof packageJson.scripts === 'object' ? packageJson.scripts : {};
    for (const [hook, cmd] of Object.entries(scripts)) {
      if (LIFECYCLE_HOOK_KEYS.has(hook.toLowerCase()) && typeof cmd === 'string' && cmd.trim()) {
        const isShellDanger = /\b(?:curl|wget|sh|bash|powershell|node\s+-e|python\s+-c)\b/i.test(cmd);
        addFinding(findings, {
          id: `lifecycle-hook-${hook}`,
          severity: isShellDanger ? 'critical' : 'high',
          category: 'lifecycle_hook',
          message: `Package defines "${hook}" lifecycle script which executes automatically on install.`,
          evidence: `${hook}: ${cmd}`,
        });
        requestedPermissions.add('install_lifecycle_exec');
        recommendations.add('Install with --ignore-scripts or inspect lifecycle hook before approval.');
      }
    }

    const depGroups = [packageJson.dependencies, packageJson.devDependencies, packageJson.optionalDependencies];
    for (const deps of depGroups) {
      if (!deps || typeof deps !== 'object') continue;
      for (const [pkg, ver] of Object.entries(deps)) {
        const v = String(ver || '').trim();
        if (!v || FLOATING_VERSION_PATTERN.test(v) || BARE_GIT_URL_PATTERN.test(v)) {
          addFinding(findings, {
            id: `unpinned-dep-${pkg}`,
            severity: 'medium',
            category: 'supply_chain',
            message: `Dependency "${pkg}" uses an unpinned or floating version specifier ("${v || 'empty'}").`,
            evidence: `${pkg}@${v}`,
          });
          recommendations.add('Pin floating dependencies to exact versions or verified commit SHAs.');
        }
      }
    }
  }

  // 2. Scan text artifacts for dangerous code patterns & prompt injection
  const textSources = [
    { name: 'packageScripts', text: packageJson?.scripts ? JSON.stringify(packageJson.scripts) : '' },
    { name: 'readme', text: readme },
    { name: 'skillMd', text: skillMd },
    { name: 'dockerfile', text: dockerfile },
    { name: 'pyprojectToml', text: pyprojectToml },
    { name: 'manifest', text: manifest ? JSON.stringify(manifest) : '' },
  ];

  for (const src of textSources) {
    if (!src.text || typeof src.text !== 'string') continue;

    for (const rule of CODE_RISK_RULES) {
      const m = src.text.match(rule.regex);
      if (m) {
        addFinding(findings, {
          id: `${rule.id}-${src.name}`,
          severity: rule.severity,
          category: rule.category,
          message: `[${src.name}] ${rule.message}`,
          evidence: m[0],
        });
        if (rule.category === 'shell_execution' || rule.category === 'remote_code_execution') {
          requestedPermissions.add('shell_execution');
        }
      }
    }

    const injection = scanUntrustedInput(src.text);
    for (const inf of injection.findings) {
      addFinding(findings, {
        id: `untrusted-${inf.type}-${src.name}`,
        severity: inf.severity === 'critical' ? 'critical' : inf.severity === 'high' ? 'high' : 'medium',
        category: inf.type,
        message: `[${src.name}] Detected ${inf.type} pattern in untrusted content.`,
        evidence: inf.match,
      });
    }
  }

  // 3. Broad FS / network / credential permission indicators
  const combinedText = textSources.map((s) => s.text || '').join('\n');
  if (/~\/\.ssh|~\/\.aws|id_rsa|\.env\b/i.test(combinedText)) {
    requestedPermissions.add('credential_access');
  }
  if (/0\.0\.0\.0|\*\.|outbound|fetch\(|axios|http\.request/i.test(combinedText)) {
    requestedPermissions.add('outbound_network');
  }
  if (/writeFile|fs\.rm|rm\s+-rf|\/etc\/|C:\\\\Windows/i.test(combinedText)) {
    requestedPermissions.add('broad_fs_write');
  }

  if (Array.isArray(requiredSecrets) && requiredSecrets.length > 0) {
    requestedPermissions.add('scoped_secrets');
    recommendations.add(`Bind only required keys (${requiredSecrets.map((s) => s.name || s).join(', ')}) via SecretsVault.`);
  }

  // 4. License risk check
  const resolvedLicense =
    licenseInfo && typeof licenseInfo === 'object' && licenseInfo.riskTier
      ? licenseInfo
      : classifyLicense(typeof licenseInfo === 'string' ? licenseInfo : packageJson?.license);

  if (resolvedLicense.riskTier === 'unknown') {
    addFinding(findings, {
      id: 'license-unknown',
      severity: 'medium',
      category: 'license',
      message: 'Missing or unknown software license; legal/reuse terms are unclear.',
      evidence: resolvedLicense.spdx,
    });
    recommendations.add('Verify repository license before production use.');
  } else if (resolvedLicense.riskTier === 'copyleft') {
    addFinding(findings, {
      id: 'license-copyleft',
      severity: 'medium',
      category: 'license',
      message: `Copyleft license (${resolvedLicense.spdx}) may impose share-alike/source obligations.`,
      evidence: resolvedLicense.spdx,
    });
  } else if (resolvedLicense.riskTier === 'commercial_restricted') {
    addFinding(findings, {
      id: 'license-commercial-restricted',
      severity: 'high',
      category: 'license',
      message: `Commercial or source-available restricted license (${resolvedLicense.spdx}).`,
      evidence: resolvedLicense.spdx,
    });
  }

  // 5. Compute overall risk level
  let maxRank = 1;
  let riskLevel = 'low';
  for (const f of findings) {
    const rank = SEVERITY_RANK[f.severity] || 1;
    if (rank > maxRank) {
      maxRank = rank;
      riskLevel = f.severity;
    }
  }

  if (!sourceUrl) {
    recommendations.add('Record explicit source URL provenance before installation.');
  }

  const safeInstallHint =
    riskLevel === 'critical'
      ? 'DO NOT auto-install. Critical security findings detected; manual code audit required.'
      : riskLevel === 'high'
        ? 'Require explicit human review, read-only permissions, and scoped secret bindings before enabling.'
        : 'Safe to install with explicit human approval and least-privilege permissions.';

  return validateWithSchema(SecurityScanReportSchema, {
    riskLevel,
    blockedAutoExec: true,
    findings,
    requestedPermissions: Array.from(requestedPermissions),
    recommendations: Array.from(recommendations),
    safeInstallHint,
  });
}
