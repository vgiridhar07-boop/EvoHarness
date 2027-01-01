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

const ENV_SECRET_NAME_RE = /(?:TOKEN|KEY|SECRET|PASSWORD|PASSWD|COOKIE|CREDENTIAL|AUTH)/i;

function getDynamicEnvSecretValues() {
  const values = [];
  for (const [k, v] of Object.entries(process.env)) {
    if (typeof v === 'string' && v.length >= 6 && ENV_SECRET_NAME_RE.test(k)) {
      values.push(v);
    }
  }
  return values;
}

function redactString(value, extraSecrets = []) {
  let out = value;
  for (const envVal of getDynamicEnvSecretValues()) {
    out = out.split(envVal).join(REDACTED);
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

export const WORKSPACE_READ_TOOLS = Object.freeze([
  'workspace_list_mounts',
  'workspace_list_dir',
  'workspace_glob',
  'workspace_grep',
  'workspace_read_file',
  'workspace_get_changes',
]);

export const WORKSPACE_WRITE_TOOLS = Object.freeze([
  'workspace_edit_file',
  'workspace_write_file',
  'workspace_mkdir',
  'workspace_move',
  'workspace_delete',
]);

export const ROLE_TOOL_ALLOWLISTS = Object.freeze({
  orchestrator: ['*'],
  coordinator: ['*'],
  supervisor: [
    'skill_registry',
    'obsidian_read',
    'obsidian_write',
    'github_search',
    'github_api',
    'firecrawl',
    'playwright_read',
    'playwright_cdp',
    'playwright_navigate',
    'playwright_snapshot',
    'security_scan',
    'task_plan',
    'ponytail_audit',
    'read_file',
    'mcp_call',
    'worktree_create',
    'test_runner',
    'evaluator',
    ...WORKSPACE_READ_TOOLS,
    ...WORKSPACE_WRITE_TOOLS,
  ],
  planner: ['skill_registry', 'obsidian_read', 'github_search', 'security_scan', 'task_plan', ...WORKSPACE_READ_TOOLS],
  researcher: ['firecrawl', 'github_api', 'playwright_read', 'mcp_call', 'security_scan', ...WORKSPACE_READ_TOOLS],
  browser: ['playwright_cdp', 'playwright_navigate', 'playwright_snapshot', 'playwright_action', 'playwright_screenshot'],
  memory: ['obsidian_read', 'obsidian_write', 'obsidian_rest', 'obsidian_fs'],
  evolution: ['worktree_create', 'test_runner', 'evaluator', 'git_diff', 'git_rollback', ...WORKSPACE_READ_TOOLS],
  auditor: ['read_file', 'security_scan', 'ponytail_audit', 'obsidian_read', ...WORKSPACE_READ_TOOLS],
  custom: ['read_file', 'obsidian_read', 'security_scan', ...WORKSPACE_READ_TOOLS, ...WORKSPACE_WRITE_TOOLS],
  readonly: ['read_file', 'obsidian_read', 'security_scan', ...WORKSPACE_READ_TOOLS],
});

/**
 * Computes attenuated child tool allowlist constrained strictly to parent scope.
 * Never allows a child to escalate privileges beyond its parent.
 */
export function attenuateTools(parentAllowedTools = [], roleTools = []) {
  const parentSet = new Set(Array.isArray(parentAllowedTools) ? parentAllowedTools : []);
  const childList = Array.isArray(roleTools) ? roleTools : [];
  if (parentSet.has('*')) {
    return Array.from(new Set(childList));
  }
  if (childList.includes('*')) {
    return Array.from(parentSet);
  }
  return Array.from(new Set(childList.filter((t) => parentSet.has(t))));
}

/**
 * Validates whether an agent instance (role + attenuated allowedTools) may invoke toolName.
 */
export function isAgentToolAllowed(agentOrRole, toolName) {
  if (typeof agentOrRole === 'string') return isToolAllowed(agentOrRole, toolName);
  if (!agentOrRole) return false;
  const allowlist = Array.isArray(agentOrRole.allowedTools) ? agentOrRole.allowedTools : [];
  if (!allowlist.includes('*') && !allowlist.includes(toolName)) return false;
  return isToolAllowed(agentOrRole.role, toolName);
}

/**
 * Asserts both role-level and instance-level (attenuated) tool permission.
 */
export function assertAgentToolAllowed(agent, toolName, logPath = 'logs/audit.jsonl') {
  const ok = isAgentToolAllowed(agent, toolName);
  if (!ok) {
    logAuditEvent(
      {
        eventType: 'tool_access_denied',
        runId: agent?.runId || null,
        agentId: agent?.agentId || null,
        role: agent?.role || 'unknown',
        toolName,
        allowed: false,
      },
      logPath
    );
    const err = new Error(
      `Tool "${toolName}" is not allowed for agent "${agent?.agentId || 'unknown'}" (role="${agent?.role || 'unknown'}")`
    );
    err.code = 'TOOL_ACCESS_DENIED';
    throw err;
  }
  return true;
}

/**
 * Validates hierarchical spawn delegation rules (depth, total agents, children cap, loop prevention).
 */
export function validateDelegation({
  parent = null,
  childRole,
  childLevel,
  normalizedObjective = '',
  totalSpawned = 0,
  parentChildrenCount = 0,
  ancestorChain = [],
  hierarchyConfig = {},
  logPath = 'logs/audit.jsonl',
}) {
  const maxDepth = hierarchyConfig.maxDepth ?? 4;
  const maxTotalAgents = hierarchyConfig.maxTotalAgents ?? 15;
  const maxChildrenPerAgent = hierarchyConfig.maxChildrenPerAgent ?? 6;

  const deny = (reason, code = 'DELEGATION_DENIED') => {
    logAuditEvent(
      {
        eventType: 'delegation_denied',
        runId: parent?.runId || null,
        parentAgentId: parent?.agentId || null,
        childRole,
        childLevel,
        code,
        reason,
      },
      logPath
    );
    const err = new Error(reason);
    err.code = code;
    throw err;
  };

  if (childLevel > maxDepth) {
    deny(`Spawn denied: level ${childLevel} exceeds maxDepth=${maxDepth}.`, 'MAX_DEPTH_EXCEEDED');
  }
  if (totalSpawned >= maxTotalAgents) {
    deny(`Spawn denied: total agents ${totalSpawned} reached maxTotalAgents=${maxTotalAgents}.`, 'MAX_AGENTS_EXCEEDED');
  }
  if (parent && parentChildrenCount >= maxChildrenPerAgent) {
    deny(
      `Spawn denied: parent ${parent.agentId} reached maxChildrenPerAgent=${maxChildrenPerAgent}.`,
      'MAX_CHILDREN_EXCEEDED'
    );
  }
  if (
    normalizedObjective &&
    ancestorChain.some(
      (anc) =>
        anc.role === childRole &&
        String(anc.objective || '').trim().toLowerCase() === normalizedObjective
    )
  ) {
    deny(
      `Spawn denied: recursive loop detected for role "${childRole}" with identical objective.`,
      'RECURSIVE_SPAWN_LOOP'
    );
  }

  return true;
}

/**
 * Alias of redactSecrets with recursive scrubbing across strings, arrays, objects,
 * and dynamic process.env secrets.
 */
export function redactSensitiveData(input, extraSecrets = []) {
  return redactSecrets(input, extraSecrets);
}

/**
 * Sanitizes errors before propagating across agents, logs, or UI streams.
 */
export function sanitizeErrorMessage(err, extraSecrets = []) {
  const raw =
    typeof err === 'string'
      ? err
      : err && typeof err.message === 'string'
        ? err.message
        : String(err ?? 'Unknown error');
  const firstLine = raw.split(/\r?\n/)[0].slice(0, 500);
  return redactSecrets(firstLine, extraSecrets);
}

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
