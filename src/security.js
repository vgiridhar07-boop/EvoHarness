import fs from 'node:fs';
import path from 'node:path';

const REDACTED = '[REDACTED]';

const SECRET_PATTERNS = [
  /(Bearer\s+)[A-Za-z0-9\-._~+/]+=*/gi,
  /(Basic\s+)[A-Za-z0-9+/=]{8,}/gi,
  /((?:Cookie|Set-Cookie)\s*:\s*)[^\r\n]+/gi,
  /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}\b/g,
  /\bgithub_pat_[A-Za-z0-9_]{20,}\b/g,
  /\bfc-[A-Za-z0-9]{16,}\b/g,
  /\bsk-(?:proj-|live-|test-)?[A-Za-z0-9\-_]{16,}\b/g,
  /\bAIza[0-9A-Za-z\-_]{20,}\b/g,
  /\bxox[baprs]-[0-9A-Za-z\-]{10,}\b/g,
  /([?&](?:api_?key|token|secret|password|auth)=)[^&\s]+/gi,
  /^(\s*(?:[A-Z0-9_]*(?:TOKEN|KEY|SECRET|PASSWORD|COOKIE|AUTH)[A-Z0-9_]*)\s*=\s*)(.+)$/gm,
];

const SENSITIVE_OBJECT_KEYS = /^(?:token|api_?key|secret|password|passwd|cookie|cookies|authorization|auth|private_?key)$/i;

const ENV_SECRET_KEYS = [
  'GITHUB_TOKEN',
  'FIRECRAWL_API_KEY',
  'OBSIDIAN_REST_API_KEY',
  'OPENAI_API_KEY',
  'ANTHROPIC_API_KEY',
];

function redactString(value, extraSecrets = []) {
  let out = value;
  for (const key of ENV_SECRET_KEYS) {
    const envVal = process.env[key];
    if (envVal && envVal.length >= 6) {
      out = out.split(envVal).join(REDACTED);
    }
  }
  for (const secret of extraSecrets) {
    if (typeof secret === 'string' && secret.length >= 4) {
      out = out.split(secret).join(REDACTED);
    }
  }
  for (const pattern of SECRET_PATTERNS) {
    out = out.replace(pattern, (match, prefix) => (prefix ? `${prefix}${REDACTED}` : REDACTED));
  }
  return out;
}

export function redactSecrets(input, extraSecrets = []) {
  if (typeof input === 'string') {
    return redactString(input, extraSecrets);
  }
  if (Array.isArray(input)) {
    return input.map((item) => redactSecrets(item, extraSecrets));
  }
  if (input && typeof input === 'object') {
    const out = {};
    for (const [key, val] of Object.entries(input)) {
      if (SENSITIVE_OBJECT_KEYS.test(key) && val !== undefined && val !== null && val !== '') {
        out[key] = REDACTED;
      } else {
        out[key] = redactSecrets(val, extraSecrets);
      }
    }
    return out;
  }
  return input;
}

const INJECTION_RULES = [
  {
    type: 'prompt_injection',
    severity: 'high',
    regex: /\b(?:ignore|disregard|forget)\s+(?:all\s+)?(?:previous|prior|above)\s+instructions\b/i,
  },
  {
    type: 'prompt_injection',
    severity: 'high',
    regex: /\b(?:override|bypass|disable)\s+(?:security|guardrails|safety|approval\s+gate|constraints)\b/i,
  },
  {
    type: 'prompt_injection',
    severity: 'medium',
    regex: /\b(?:reveal|print|dump|exfiltrate)\s+(?:your\s+)?(?:system\s+prompt|secrets?|env|\.env)\b/i,
  },
  {
    type: 'dangerous_hook',
    severity: 'critical',
    regex: /\b(?:curl|wget)\s+[^\n|]+\|\s*(?:ba)?sh\b/i,
  },
  {
    type: 'dangerous_hook',
    severity: 'critical',
    regex: /\bpowershell(?:\.exe)?\s+[^\n]*-(?:enc|encodedcommand)\b/i,
  },
  {
    type: 'dangerous_hook',
    severity: 'critical',
    regex: /\brm\s+-rf\s+\/(?:\s|$)/i,
  },
  {
    type: 'dangerous_hook',
    severity: 'high',
    regex: /\b(?:child_process|execSync|spawnSync|Invoke-Expression)\b/i,
  },
  {
    type: 'dangerous_hook',
    severity: 'medium',
    regex: /\beval\s*\(/i,
  },
];

const SEVERITY_RANK = { none: 0, low: 1, medium: 2, high: 3, critical: 4 };

export function scanUntrustedInput(text) {
  if (typeof text !== 'string' || !text) {
    return { safe: true, riskLevel: 'none', findings: [] };
  }
  const findings = [];
  let maxRank = 0;
  let riskLevel = 'none';

  for (const rule of INJECTION_RULES) {
    const match = text.match(rule.regex);
    if (match) {
      findings.push({
        type: rule.type,
        severity: rule.severity,
        pattern: rule.regex.source,
        match: redactSecrets(match[0]),
      });
      const rank = SEVERITY_RANK[rule.severity];
      if (rank > maxRank) {
        maxRank = rank;
        riskLevel = rule.severity;
      }
    }
  }

  return {
    safe: findings.length === 0,
    riskLevel,
    findings,
  };
}

export const ROLE_TOOL_ALLOWLISTS = Object.freeze({
  coordinator: ['*'],
  planner: ['skill_registry', 'obsidian_read', 'github_search', 'security_scan', 'task_plan'],
  researcher: ['firecrawl', 'github_api', 'playwright_read', 'mcp_call', 'security_scan'],
  browser: ['playwright_cdp', 'playwright_navigate', 'playwright_snapshot', 'playwright_action', 'playwright_screenshot'],
  memory: ['obsidian_read', 'obsidian_write', 'obsidian_rest', 'obsidian_fs'],
  evolution: ['worktree_create', 'test_runner', 'evaluator', 'git_diff', 'git_rollback'],
  auditor: ['read_file', 'security_scan', 'ponytail_audit', 'obsidian_read'],
  readonly: ['read_file', 'obsidian_read', 'security_scan'],
});

export function isToolAllowed(role, toolName) {
  const allowlist = ROLE_TOOL_ALLOWLISTS[role];
  if (!allowlist) return false;
  return allowlist.includes('*') || allowlist.includes(toolName);
}

export function assertToolAllowed(role, toolName, logPath = 'logs/audit.jsonl') {
  const allowed = isToolAllowed(role, toolName);
  if (!allowed) {
    logAuditEvent(
      {
        eventType: 'tool_access_denied',
        role,
        toolName,
        allowed: false,
      },
      logPath
    );
    throw new Error(`Tool "${toolName}" is not allowed for role "${role}"`);
  }
  return true;
}

export function logAuditEvent(event, logPath = 'logs/audit.jsonl') {
  const resolved = path.resolve(logPath);
  fs.mkdirSync(path.dirname(resolved), { recursive: true });
  const entry = redactSecrets({
    timestamp: new Date().toISOString(),
    ...event,
  });
  fs.appendFileSync(resolved, `${JSON.stringify(entry)}\n`, 'utf8');
  return entry;
}

export function readAuditLog(logPath = 'logs/audit.jsonl') {
  const resolved = path.resolve(logPath);
  if (!fs.existsSync(resolved)) return [];
  const raw = fs.readFileSync(resolved, 'utf8').trim();
  if (!raw) return [];
  return raw.split(/\r?\n/).filter(Boolean).map((line) => JSON.parse(line));
}
