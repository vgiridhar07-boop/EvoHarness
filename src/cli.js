import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { HarnessOrchestrator } from './orchestrator.js';
import { EvolutionCandidateSchema } from './schemas.js';

function printHelp(stdout) {
  stdout.write(
    [
      'Usage: harness <command> [options]',
      '',
      'Commands:',
      '  run <objective>       Run full harness pipeline (plan, discover, research, audit, persist)',
      '  discover <query>      Discover and security-scan GitHub skills/MCP servers',
      '  evolve                Propose and probe an isolated evolution candidate',
      '  rollback <id>         Roll back an evolution candidate by ID or manifest path',
      '  status                Show harness manifest, registry, memory, and audit status',
      '',
      'Options:',
      '  --ponytail <mode>     Ponytail mode (lite | full | ultra | off)',
      '  --discover <query>    Additional GitHub discovery query during run',
      '  --urls <u1,u2>        Comma-separated URLs for Playwright/BrowserAgent',
      '  --limit <n>           Max results for discovery/research',
      '  --file <path>         Target file for evolve mutation',
      '  --content <text>      Replacement content for evolve mutation',
      '  --candidate <id>      Candidate ID for evolve or rollback',
      '  --approve-by <name>   Approver name to promote evolution candidate',
      '  --reason <text>       Reason for rollback or approval',
      '  --json                Output JSON',
      '  -h, --help            Show help',
      '',
    ].join('\n')
  );
}

/**
 * Executes the Harness CLI in-process.
 * @param {string[]} argv
 * @param {object} [deps]
 */
export async function runCli(argv = process.argv.slice(2), deps = {}) {
  const stdout = deps.stdout || process.stdout;
  const stderr = deps.stderr || process.stderr;

  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    strict: false,
    options: {
      help: { type: 'boolean', short: 'h', default: false },
      json: { type: 'boolean', default: false },
      ponytail: { type: 'string' },
      discover: { type: 'string' },
      urls: { type: 'string' },
      limit: { type: 'string' },
      file: { type: 'string' },
      content: { type: 'string' },
      candidate: { type: 'string' },
      'approve-by': { type: 'string' },
      reason: { type: 'string' },
      objective: { type: 'string' },
      approve: { type: 'boolean', default: false },
    },
  });

  const command = positionals[0];
  if (values.help || !command) {
    printHelp(stdout);
    return { exitCode: 0 };
  }

  const orchestrator =
    deps.orchestrator ||
    new HarnessOrchestrator({
      ponytailMode: values.ponytail,
      approvalPolicy: values.approve ? 'approve' : 'deny',
    });

  try {
    if (command === 'status') {
      const status = orchestrator.getStatus();
      if (values.json) {
        stdout.write(`${JSON.stringify(status, null, 2)}\n`);
      } else {
        stdout.write(
          `EvoHarness ${status.name}@${status.version} | ponytail=${status.ponytailMode} | skills=${status.skillsCount} | tools=${status.toolsCount} | vault=${status.vaultPath} | auditEvents=${status.auditEventCount}\n`
        );
      }
      return { exitCode: 0, data: status };
    }

    if (command === 'discover') {
      const query = positionals.slice(1).join(' ').trim();
      if (!query) {
        stderr.write('Error: discover requires a <query> argument.\n');
        return { exitCode: 1 };
      }
      const limit = values.limit ? Number(values.limit) : 5;
      const result = await orchestrator.discover(query, values.objective || query, {
        limit,
        explicitUserSearch: true,
      });
      if (values.json) {
        stdout.write(`${JSON.stringify(result, null, 2)}\n`);
      } else {
        stdout.write(`Discovered ${result.recommendations.length} candidate(s) for "${query}":\n`);
        for (const rec of result.recommendations) {
          stdout.write(
            `- ${rec.name} (overall=${rec.scores.overall}, risk=${rec.scores.securityRisk}, action=${rec.recommendedAction}) ${rec.url || ''}\n`
          );
        }
      }
      return { exitCode: 0, data: result };
    }

    if (command === 'run') {
      const objective = positionals.slice(1).join(' ').trim();
      if (!objective) {
        stderr.write('Error: run requires an <objective> argument.\n');
        return { exitCode: 1 };
      }
      const urls = values.urls
        ? String(values.urls)
            .split(',')
            .map((u) => u.trim())
            .filter(Boolean)
        : [];
      const result = await orchestrator.run(objective, {
        discoverQuery: values.discover,
        urls,
        researchLimit: values.limit ? Number(values.limit) : 5,
      });

      if (values.json) {
        stdout.write(`${JSON.stringify(result, null, 2)}\n`);
      } else {
        stdout.write(
          `Run ${result.runId} complete | task=${result.taskId} | findings=${result.shortlist.length} | audit=${result.auditReport.passed ? 'PASS' : 'FAIL'} (${result.auditReport.score})\n`
        );
        for (const item of result.shortlist) {
          stdout.write(`  - [${item.provider}] ${item.title} (${item.url})\n`);
        }
      }
      return { exitCode: result.auditReport.passed ? 0 : 1, data: result };
    }

    if (command === 'evolve') {
      const targetFile = values.file;
      if (!targetFile) {
        stderr.write('Error: evolve requires --file <path>.\n');
        return { exitCode: 1 };
      }
      const resolvedFile = path.resolve(targetFile);
      const content =
        values.content !== undefined
          ? values.content
          : fs.existsSync(resolvedFile)
            ? fs.readFileSync(resolvedFile, 'utf8')
            : '';

      const result = await orchestrator.evolve(
        {
          candidateId: values.candidate || `cand-${Date.now()}`,
          mutations: [{ path: targetFile, content }],
        },
        {
          approval: values['approve-by']
            ? { approved: true, approvedBy: values['approve-by'], reason: values.reason }
            : undefined,
        }
      );

      if (values.json) {
        stdout.write(`${JSON.stringify(result, null, 2)}\n`);
      } else {
        stdout.write(
          `Candidate ${result.candidate.candidateId}: status=${result.candidate.status}, testPassed=${result.candidate.testPassed}, delta=${result.candidate.deltas?.compositeScoreDelta ?? 0}\n`
        );
      }
      return { exitCode: 0, data: result };
    }

    if (command === 'rollback') {
      const candidateId = positionals[1] || values.candidate;
      if (!candidateId) {
        stderr.write('Error: rollback requires a <candidateId> argument.\n');
        return { exitCode: 1 };
      }
      const worktreePath = path.resolve('runs/candidates', candidateId);
      const candidate = EvolutionCandidateSchema.parse({
        candidateId,
        worktreePath,
        changedFiles: values.file ? [values.file] : [],
        baselineMetrics: {
          runId: `baseline-${candidateId}`,
          latencyMs: 1,
          stepCount: 1,
          toolErrors: 0,
          auditScore: 1,
          completionScore: 1,
        },
      });
      const res = await orchestrator.rollback(candidate, { reason: values.reason });
      if (values.json) {
        stdout.write(`${JSON.stringify(res, null, 2)}\n`);
      } else {
        stdout.write(`Rolled back ${candidateId} via ${res.method}\n`);
      }
      return { exitCode: 0, data: res };
    }

    stderr.write(`Unknown command: ${command}\n`);
    printHelp(stderr);
    return { exitCode: 1 };
  } catch (err) {
    stderr.write(`Error: ${err?.message || String(err)}\n`);
    return { exitCode: 1, error: err };
  }
}

const isDirectRun =
  process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isDirectRun) {
  const { exitCode } = await runCli(process.argv.slice(2));
  process.exitCode = exitCode;
}
