import { z } from 'zod';
import { ROLE_TOOL_ALLOWLISTS } from './security.js';

export const AGENT_STATUSES = Object.freeze([
  'idle',
  'queued',
  'running',
  'waiting',
  'completed',
  'failed',
  'cancelled',
]);

export const TASK_STATUSES = Object.freeze([
  'queued',
  'running',
  'waiting',
  'completed',
  'failed',
  'cancelled',
  'skipped',
]);

export const AGENT_ROLES = Object.freeze([
  'orchestrator',
  'supervisor',
  'planner',
  'researcher',
  'browser',
  'memory',
  'evolution',
  'auditor',
  'custom',
]);

export const MESSAGE_TYPES = Object.freeze([
  'task_assign',
  'progress',
  'info_request',
  'info_response',
  'finding',
  'assist_request',
  'error_report',
  'task_result',
  'audit_verdict',
]);

export const AgentStatusSchema = z.enum(AGENT_STATUSES);
export const TaskStatusSchema = z.enum(TASK_STATUSES);
export const AgentRoleSchema = z.enum(AGENT_ROLES);
export const MessageTypeSchema = z.enum(MESSAGE_TYPES);

/**
 * Canonical AgentInstance schema.
 */
export const AgentInstanceSchema = z.object({
  agentId: z.string().min(1),
  role: AgentRoleSchema,
  level: z.number().int().min(1),
  parentAgentId: z.string().nullable().default(null),
  runId: z.string().min(1),
  objective: z.string().default(''),
  allowedTools: z.array(z.string()).default([]),
  status: AgentStatusSchema.default('idle'),
  createdAt: z.string(),
  startedAt: z.string().nullable().default(null),
  completedAt: z.string().nullable().default(null),
  durationMs: z.number().nonnegative().default(0),
  error: z.string().nullable().default(null),
});

/**
 * Canonical TaskNode schema.
 */
export const TaskNodeSchema = z.object({
  taskId: z.string().min(1),
  runId: z.string().min(1),
  title: z.string().min(1),
  objective: z.string().default(''),
  assignedRole: z.string().min(1),
  assignedAgentId: z.string().nullable().default(null),
  parentTaskId: z.string().nullable().default(null),
  dependsOn: z.array(z.string()).default([]),
  inputContract: z.record(z.unknown()).default({}),
  outputContract: z.record(z.unknown()).default({}),
  status: TaskStatusSchema.default('queued'),
  wave: z.number().int().min(0).default(0),
  timeoutMs: z.number().int().min(1).default(60000),
  retries: z.number().int().min(0).default(0),
  maxRetries: z.number().int().min(0).default(1),
  startedAt: z.string().nullable().default(null),
  completedAt: z.string().nullable().default(null),
  durationMs: z.number().nonnegative().default(0),
  result: z.unknown().nullable().default(null),
  error: z.string().nullable().default(null),
});

/**
 * Canonical AgentMessage schema.
 */
export const AgentMessageSchema = z.object({
  messageId: z.string().min(1),
  runId: z.string().min(1),
  taskId: z.string().nullable().default(null),
  fromAgentId: z.string().min(1),
  toAgentId: z.string().min(1),
  parentAgentId: z.string().nullable().default(null),
  type: MessageTypeSchema,
  status: z.enum(['delivered', 'rejected', 'failed']),
  payload: z.record(z.unknown()).default({}),
  timestamp: z.string(),
});

/**
 * Canonical AuditVerdict schema.
 */
export const AuditVerdictSchema = z.object({
  verdict: z.enum(['PASS', 'NEEDS_REVISION', 'FAIL']),
  objectiveMet: z.boolean(),
  checkedCriteria: z
    .array(
      z.object({
        criterion: z.string().min(1),
        passed: z.boolean(),
        evidence: z.string().default(''),
      })
    )
    .default([]),
  gaps: z.array(z.string()).default([]),
  recommendedActions: z.array(z.string()).default([]),
  auditorAgentId: z.string().min(1),
  timestamp: z.string(),
});

export const DEFAULT_HIERARCHY_CONFIG = Object.freeze({
  hierarchy: {
    enabled: true,
    maxDepth: 4,
    maxTotalAgents: 15,
    maxChildrenPerAgent: 6,
    enableComplexityRouting: true,
  },
  execution: {
    maxConcurrency: 4,
    defaultTaskTimeoutMs: 60000,
    maxRunDurationMs: 300000,
    defaultMaxRetries: 1,
    waveMode: 'dynamic-ready-queue',
  },
  communication: {
    maxMessagesPerRun: 250,
    allowDirectPeerMessaging: false,
    redactPayloads: true,
  },
  audit: {
    requiredForComplexRuns: true,
    maxAuditRevisions: 1,
  },
  dashboard: {
    liveStream: true,
    maxRetainedEvents: 500,
  },
});

/**
 * Merges manifest hierarchy config sections with safe production defaults.
 */
export function resolveHierarchyConfig(manifest = {}, overrides = {}) {
  const sections = ['hierarchy', 'execution', 'communication', 'audit', 'dashboard'];
  const out = {};
  for (const key of sections) {
    out[key] = {
      ...DEFAULT_HIERARCHY_CONFIG[key],
      ...(manifest?.[key] || {}),
      ...(overrides?.[key] || {}),
    };
  }
  return out;
}

/**
 * Canonical role definitions for Level 1/2/3 agents.
 */
export const AGENT_ROLE_DEFINITIONS = Object.freeze({
  orchestrator: {
    role: 'orchestrator',
    level: 1,
    instructions: 'Coordinate strategy, complexity routing, delegation, aggregation, auditing, and final synthesis.',
    responsibilities: ['route_complexity', 'spawn_supervisors_or_workers', 'aggregate_results', 'invoke_auditor'],
    allowedTools: ROLE_TOOL_ALLOWLISTS.orchestrator,
    inputContract: { objective: 'string', constraints: 'object?' },
    outputContract: { summary: 'string', verdict: 'string', results: 'object' },
    defaultTimeoutMs: 300000,
  },
  supervisor: {
    role: 'supervisor',
    level: 2,
    instructions: 'Manage a complex workstream: decompose subtasks, delegate to workers, validate contracts, and synthesize.',
    responsibilities: ['decompose_workstream', 'delegate_workers', 'validate_outputs', 'synthesize_branch'],
    allowedTools: ROLE_TOOL_ALLOWLISTS.supervisor,
    inputContract: { objective: 'string', workstream: 'string?' },
    outputContract: { summary: 'string', outputs: 'array' },
    defaultTimeoutMs: 180000,
  },
  planner: {
    role: 'planner',
    level: 3,
    instructions: 'Generate validated, acyclic multi-wave TaskNode DAGs with explicit dependencies and contracts.',
    responsibilities: ['build_dag', 'validate_dependencies', 'assign_roles'],
    allowedTools: ROLE_TOOL_ALLOWLISTS.planner,
    inputContract: { objective: 'string' },
    outputContract: { tasks: 'array', waves: 'number' },
    defaultTimeoutMs: 30000,
  },
  researcher: {
    role: 'researcher',
    level: 3,
    instructions: 'Gather grounded, source-backed findings with strict HTTP(S) URL provenance.',
    responsibilities: ['research_sources', 'verify_urls', 'report_findings'],
    allowedTools: ROLE_TOOL_ALLOWLISTS.researcher,
    inputContract: { query: 'string', limit: 'number?' },
    outputContract: { findings: 'array', summary: 'string' },
    defaultTimeoutMs: 60000,
  },
  browser: {
    role: 'browser',
    level: 3,
    instructions: 'Navigate, inspect, and extract structured content safely via Playwright/CDP.',
    responsibilities: ['browser_navigate', 'extract_snapshot', 'redact_sensitive_content'],
    allowedTools: ROLE_TOOL_ALLOWLISTS.browser,
    inputContract: { urls: 'array?' },
    outputContract: { snapshots: 'array', status: 'string' },
    defaultTimeoutMs: 60000,
  },
  memory: {
    role: 'memory',
    level: 3,
    instructions: 'Retrieve scoped prior knowledge and persist verified outcomes respecting epistemic hygiene.',
    responsibilities: ['query_memory', 'persist_verified_notes'],
    allowedTools: ROLE_TOOL_ALLOWLISTS.memory,
    inputContract: { query: 'string?', notes: 'array?' },
    outputContract: { records: 'array', persisted: 'boolean' },
    defaultTimeoutMs: 30000,
  },
  evolution: {
    role: 'evolution',
    level: 3,
    instructions: 'Propose and probe isolated improvements under existing worktree and approval gates.',
    responsibilities: ['propose_candidate', 'probe_candidate'],
    allowedTools: ROLE_TOOL_ALLOWLISTS.evolution,
    inputContract: { proposal: 'object?' },
    outputContract: { candidateId: 'string?', status: 'string' },
    defaultTimeoutMs: 90000,
  },
  auditor: {
    role: 'auditor',
    level: 3,
    instructions: 'Independently verify aggregated results against the original objective, security rules, and evidence.',
    responsibilities: ['verify_objective', 'check_provenance', 'check_security', 'issue_verdict'],
    allowedTools: ROLE_TOOL_ALLOWLISTS.auditor,
    inputContract: { objective: 'string', aggregatedOutputs: 'object' },
    outputContract: { verdict: 'PASS|NEEDS_REVISION|FAIL', checkedCriteria: 'array', gaps: 'array' },
    defaultTimeoutMs: 45000,
  },
  custom: {
    role: 'custom',
    level: 3,
    instructions: 'Execute a scoped custom worker subtask within attenuated parent permissions.',
    responsibilities: ['execute_task'],
    allowedTools: ROLE_TOOL_ALLOWLISTS.custom,
    inputContract: { objective: 'string' },
    outputContract: { result: 'any' },
    defaultTimeoutMs: 60000,
  },
});
