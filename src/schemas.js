import { z } from 'zod';

export const RiskLevelSchema = z.enum(['low', 'medium', 'high', 'critical']);
export const PonytailModeSchema = z.enum(['lite', 'full', 'ultra', 'off']);

export const SubtaskSchema = z.object({
  id: z.string().min(1),
  title: z.string().min(1),
  description: z.string().default(''),
  dependsOn: z.array(z.string()).default([]),
  risk: RiskLevelSchema.default('low'),
  assignedAgent: z.string().nullable().optional(),
  requiredCapabilities: z.array(z.string()).default([]),
  status: z.enum(['pending', 'in_progress', 'completed', 'failed', 'blocked']).default('pending'),
});

export const CapabilityPartitionSchema = z.object({
  installed: z.array(z.string()).default([]),
  missing: z.array(z.string()).default([]),
  recommended: z.array(z.string()).default([]),
  optional: z.array(z.string()).default([]),
  incompatible: z.array(z.string()).default([]),
});

export const TaskPlanSchema = z.object({
  taskId: z.string().min(1),
  objective: z.string().min(1),
  successCriteria: z.array(z.string()).default([]),
  subtasks: z.array(SubtaskSchema).default([]),
  capabilities: CapabilityPartitionSchema.default({}),
  memoryContext: z.array(z.union([z.string(), z.record(z.unknown())])).default([]),
  ponytailMode: PonytailModeSchema.default('full'),
  requiresApproval: z.boolean().default(false),
  createdAt: z.string().default(() => new Date().toISOString()),
});

export const SkillRecommendationSchema = z.object({
  name: z.string().min(1),
  source: z.string().min(1),
  url: z.string().optional(),
  description: z.string().default(''),
  scores: z.object({
    taskRelevance: z.number().min(0).max(1),
    compatibility: z.number().min(0).max(1),
    maintenance: z.number().min(0).max(1),
    securityRisk: z.number().min(0).max(1),
    overall: z.number().min(0).max(1),
  }),
  securityFindings: z.array(z.string()).default([]),
  archived: z.boolean().default(false),
  license: z.string().nullable().optional(),
  recommendedAction: z.enum(['install', 'review', 'reject', 'skip']).default('review'),
});

export const ResearchFindingSchema = z.object({
  claim: z.string().min(1),
  sourceUrl: z.string().min(1),
  provider: z.string().min(1),
  confidence: z.number().min(0).max(1).default(0.5),
  verified: z.boolean().default(false),
});

export const ResearchConflictSchema = z.object({
  topic: z.string().min(1),
  sources: z.array(z.string()).default([]),
  summary: z.string().min(1),
});

export const ResearchReportSchema = z.object({
  query: z.string().min(1),
  providersUsed: z.array(z.string()).default([]),
  fallbackWarnings: z.array(z.string()).default([]),
  findings: z.array(ResearchFindingSchema).default([]),
  conflicts: z.array(ResearchConflictSchema).default([]),
  summary: z.string().default(''),
  generatedAt: z.string().default(() => new Date().toISOString()),
});

export const BrowserActionLogSchema = z.object({
  timestamp: z.string().default(() => new Date().toISOString()),
  action: z.string().min(1),
  url: z.string().optional(),
  target: z.string().optional(),
  status: z.enum(['ok', 'blocked', 'paused_for_human', 'error']),
  redacted: z.boolean().default(true),
  details: z.record(z.unknown()).optional(),
});

export const AuditFindingSchema = z.object({
  severity: z.enum(['info', 'low', 'medium', 'high', 'critical']),
  category: z.string().min(1),
  message: z.string().min(1),
  location: z.string().optional(),
});

export const AuditReportSchema = z.object({
  auditId: z.string().min(1),
  timestamp: z.string().default(() => new Date().toISOString()),
  target: z.string().min(1),
  passed: z.boolean(),
  score: z.number().min(0).max(1),
  findings: z.array(AuditFindingSchema).default([]),
  ponytailShortcuts: z.array(
    z.object({
      file: z.string(),
      line: z.number().int().positive().optional(),
      limit: z.string(),
      upgradeWhen: z.string(),
    })
  ).default([]),
});

export const ExecutionMetricsSchema = z.object({
  runId: z.string().min(1),
  latencyMs: z.number().nonnegative(),
  stepCount: z.number().int().nonnegative(),
  toolErrors: z.number().int().nonnegative(),
  auditScore: z.number().min(0).max(1),
  completionScore: z.number().min(0).max(1),
});

export const EvolutionCandidateSchema = z.object({
  candidateId: z.string().min(1),
  parentRunId: z.string().optional(),
  worktreePath: z.string().min(1),
  changedFiles: z.array(z.string()).default([]),
  baselineMetrics: ExecutionMetricsSchema,
  candidateMetrics: ExecutionMetricsSchema.optional(),
  deltas: z.record(z.number()).default({}),
  testPassed: z.boolean().default(false),
  status: z.enum(['proposed', 'probed', 'evaluated', 'approved', 'rejected', 'rolled_back']).default('proposed'),
  approvedBy: z.string().nullable().optional(),
});

export const HarnessComponentSchema = z.object({
  version: z.string().default('1.0.0'),
  enabled: z.boolean().default(true),
  description: z.string().default(''),
  entries: z.array(z.union([z.string(), z.record(z.unknown())])).default([]),
});

export const HARNESS_COMPONENT_NAMES = [
  'systemPrompts',
  'guardrails',
  'memory',
  'toolGuidance',
  'subagents',
  'skills',
  'scripts',
  'plugins',
];

export const HarnessManifestSchema = z.object({
  name: z.string().default('evoharness'),
  version: z.string().default('1.0.0'),
  updatedAt: z.string().default(() => new Date().toISOString()),
  ponytailMode: PonytailModeSchema.default('full'),
  components: z.object({
    systemPrompts: HarnessComponentSchema.default({}),
    guardrails: HarnessComponentSchema.default({}),
    memory: HarnessComponentSchema.default({}),
    toolGuidance: HarnessComponentSchema.default({}),
    subagents: HarnessComponentSchema.default({}),
    skills: HarnessComponentSchema.default({}),
    scripts: HarnessComponentSchema.default({}),
    plugins: HarnessComponentSchema.default({}),
  }),
  hierarchy: z.object({
    enabled: z.boolean().default(true),
    maxDepth: z.number().int().min(1).max(10).default(4),
    maxTotalAgents: z.number().int().min(1).max(100).default(15),
    maxChildrenPerAgent: z.number().int().min(1).max(20).default(6),
    enableComplexityRouting: z.boolean().default(true),
  }).optional(),
  execution: z.object({
    maxConcurrency: z.number().int().min(1).max(32).default(4),
    defaultTaskTimeoutMs: z.number().int().min(100).default(60000),
    maxRunDurationMs: z.number().int().min(1000).default(300000),
    defaultMaxRetries: z.number().int().min(0).max(5).default(1),
    waveMode: z.enum(['dynamic-ready-queue', 'strict-wave']).default('dynamic-ready-queue'),
  }).optional(),
  communication: z.object({
    maxMessagesPerRun: z.number().int().min(1).default(250),
    allowDirectPeerMessaging: z.boolean().default(false),
    redactPayloads: z.boolean().default(true),
  }).optional(),
  audit: z.object({
    requiredForComplexRuns: z.boolean().default(true),
    maxAuditRevisions: z.number().int().min(0).max(5).default(1),
  }).optional(),
  dashboard: z.object({
    liveStream: z.boolean().default(true),
    maxRetainedEvents: z.number().int().min(50).default(500),
  }).optional(),
});

export function validateWithSchema(schema, data) {
  return schema.parse(data);
}
