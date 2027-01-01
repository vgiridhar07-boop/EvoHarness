import { z } from 'zod';

export const CapabilityTypeSchema = z.enum([
  'mcp_server',
  'agent_skill',
  'plugin',
  'agent_framework',
]);

export const LicenseRiskTierSchema = z.enum([
  'permissive',
  'copyleft',
  'commercial_restricted',
  'unknown',
]);

export function classifyLicense(spdxOrName) {
  const raw = String(spdxOrName || '').trim();
  if (!raw || /^(?:none|unknown|null|undefined|unlicensed|noassertion)$/i.test(raw)) {
    return { spdx: 'UNKNOWN', riskTier: 'unknown', label: 'Unknown License' };
  }

  const upper = raw.toUpperCase();

  if (
    /^(?:MIT|APACHE-2\.0|APACHE|ISC|UNLICENSE|0BSD|CC0-1\.0|WTFPL|ZLIB|BOOST|BSL-1\.0)$/.test(upper) ||
    /^BSD(?:-\d-CLAUSE)?(?:-CLEAR)?$/.test(upper) ||
    upper.includes('MIT') ||
    upper.includes('APACHE-2.0') ||
    upper.includes('APACHE 2.0')
  ) {
    return { spdx: raw, riskTier: 'permissive', label: `Permissive (${raw})` };
  }

  if (
    /(?:AGPL|GPL|LGPL|MPL-2\.0|EPL|CDDL|EUPL)/.test(upper)
  ) {
    return { spdx: raw, riskTier: 'copyleft', label: `Copyleft (${raw})` };
  }

  if (
    /(?:BSL-1\.1|BUSL|SSPL|PROPRIETARY|COMMERCIAL|SOURCE-AVAILABLE|ELASTIC)/.test(upper)
  ) {
    return { spdx: raw, riskTier: 'commercial_restricted', label: `Commercial / Restricted (${raw})` };
  }

  return { spdx: raw, riskTier: 'unknown', label: `Unknown (${raw})` };
}

export const MaintenanceHealthSchema = z.enum([
  'active',
  'maintained',
  'stale',
  'archived',
]);

export function computeMaintenanceHealth({ archived = false, lastCommitAt = null, updatedAt = null } = {}) {
  if (archived) return 'archived';
  const dateStr = lastCommitAt || updatedAt;
  if (!dateStr) return 'stale';
  const ts = Date.parse(dateStr);
  if (Number.isNaN(ts)) return 'stale';
  const ageDays = (Date.now() - ts) / (1000 * 60 * 60 * 24);
  if (ageDays <= 30) return 'active';
  if (ageDays <= 180) return 'maintained';
  return 'stale';
}

export const EnvRequirementSchema = z.object({
  name: z.string().min(1),
  required: z.boolean().default(true),
  description: z.string().default(''),
});

export const MarketplaceListingSchema = z.object({
  id: z.string().min(1),
  externalId: z.string().min(1),
  connectorId: z.string().min(1),
  name: z.string().min(1),
  capabilityType: CapabilityTypeSchema,
  description: z.string().default(''),
  sourceUrl: z.string().default(''),
  repoUrl: z.string().optional(),
  websiteUrl: z.string().nullable().optional(),
  iconUrl: z.string().nullable().optional(),
  version: z.string().optional(),
  license: z
    .object({
      spdx: z.string(),
      riskTier: LicenseRiskTierSchema,
      label: z.string(),
    })
    .default({ spdx: 'UNKNOWN', riskTier: 'unknown', label: 'Unknown License' }),
  maintenanceHealth: MaintenanceHealthSchema.default('stale'),
  stars: z.number().int().nonnegative().default(0),
  forks: z.number().int().nonnegative().default(0),
  openIssues: z.number().int().nonnegative().default(0),
  archived: z.boolean().default(false),
  updatedAt: z.string().nullable().optional(),
  lastCommitAt: z.string().nullable().optional(),
  verified: z.boolean().default(false),
  tags: z.array(z.string()).default([]),
});

export const MarketplaceDetailSchema = MarketplaceListingSchema.extend({
  readme: z.string().default(''),
  licenseText: z.string().default(''),
  latestRelease: z
    .object({
      tag: z.string(),
      publishedAt: z.string().nullable().optional(),
    })
    .nullable()
    .optional(),
  runtimeDependencies: z.array(z.string()).default([]),
  requiredSecrets: z.array(EnvRequirementSchema).default([]),
  transport: z.string().optional(),
  transportConfig: z.record(z.unknown()).optional(),
  skillMd: z.string().optional(),
  packageJson: z.record(z.unknown()).nullable().optional(),
  pyprojectToml: z.string().nullable().optional(),
  mcpJson: z.record(z.unknown()).nullable().optional(),
  dockerfile: z.string().nullable().optional(),
  hydrationErrors: z.array(z.string()).default([]),
});

export const SecurityScanFindingSchema = z.object({
  id: z.string().min(1),
  severity: z.enum(['low', 'medium', 'high', 'critical']),
  category: z.string().min(1),
  message: z.string().min(1),
  evidence: z.string().optional(),
});

export const SecurityScanReportSchema = z.object({
  riskLevel: z.enum(['low', 'medium', 'high', 'critical']),
  blockedAutoExec: z.boolean().default(true),
  findings: z.array(SecurityScanFindingSchema).default([]),
  requestedPermissions: z.array(z.string()).default([]),
  recommendations: z.array(z.string()).default([]),
  safeInstallHint: z.string().default(''),
});

export const PermissionRuleSchema = z.object({
  allowedAgents: z.array(z.string()).default(['coordinator']),
  tools: z.record(z.enum(['allow', 'deny', 'require_approval'])).default({}),
  fsPaths: z.array(z.string()).default([]),
  networkDomains: z.array(z.string()).default([]),
  mode: z.enum(['read_only', 'read_write']).default('read_only'),
  rateLimitPerMin: z.number().int().positive().default(60),
  boundKeys: z.array(z.string()).default([]),
});

export const InstalledCapabilitySchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  capabilityType: CapabilityTypeSchema,
  connectorId: z.string().default('custom'),
  externalId: z.string().optional(),
  sourceUrl: z.string().default(''),
  websiteUrl: z.string().nullable().optional(),
  iconUrl: z.string().nullable().optional(),
  version: z.string().default('1.0.0'),
  enabled: z.boolean().default(true),
  status: z.enum(['operational', 'needs_key', 'error', 'disabled', 'untested']).default('untested'),
  transportConfig: z.record(z.unknown()).default({}),
  permissions: PermissionRuleSchema.default({}),
  discoveredTools: z.array(z.record(z.unknown())).default([]),
  discoveredResources: z.array(z.record(z.unknown())).default([]),
  lastTestAt: z.string().nullable().optional(),
  lastTestLatencyMs: z.number().nonnegative().nullable().optional(),
  lastError: z.string().nullable().optional(),
  installedAt: z.string().default(() => new Date().toISOString()),
  updatedAt: z.string().default(() => new Date().toISOString()),
});

export const LlmProviderIdSchema = z.enum([
  'openai',
  'anthropic',
  'google_gemini',
  'xai',
  'openrouter',
  'groq',
  'together',
  'fireworks',
  'deepinfra',
  'huggingface',
  'mistral',
  'azure_openai',
  'custom_openai',
]);

export const VaultKeyMetaSchema = z.object({
  keyName: z.string().min(1),
  maskedPreview: z.string().min(1),
  description: z.string().default(''),
  boundCapabilities: z.array(z.string()).default([]),
  status: z.enum(['valid', 'invalid', 'rate_limited', 'untested']).default('untested'),
  createdAt: z.string(),
  updatedAt: z.string(),
  lastVerifiedAt: z.string().nullable().optional(),
});

export const CapabilityGapSchema = z.object({
  gapId: z.string().min(1),
  domain: z.string().min(1),
  preferredType: CapabilityTypeSchema,
  whyNeeded: z.string().min(1),
  requiredBy: z.string().default('objective'),
  coveredBy: z.string().nullable().optional(),
});

export const CapabilityGapRecommendationSchema = z.object({
  gapId: z.string().min(1),
  domain: z.string().min(1),
  candidates: z.array(
    z.object({
      listing: MarketplaceListingSchema,
      detail: MarketplaceDetailSchema.optional(),
      securityReport: SecurityScanReportSchema,
      missingKeys: z.array(z.string()).default([]),
      score: z.number().min(0).max(1),
      scoreBreakdown: z.record(z.number()).default({}),
    })
  ),
});
