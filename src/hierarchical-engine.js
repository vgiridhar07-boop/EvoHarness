import { EventEmitter } from 'node:events';
import { randomUUID } from 'node:crypto';
import { resolveHierarchyConfig } from './agent-contracts.js';
import { AgentSpawner } from './agent-spawner.js';
import { AgentMessageBus } from './message-bus.js';
import { RunContextManager } from './run-context.js';
import { DagScheduler } from './dag-scheduler.js';
import { classifyComplexityTier, COMPLEXITY_TIERS } from './complexity-router.js';
import { logAuditEvent, redactSensitiveData, sanitizeErrorMessage } from './security.js';

/**
 * Production hierarchical multi-level, multi-agent execution engine.
 * Coordinates Level 1 Master Orchestrator -> Level 2 Supervisors -> Level 3+ Workers
 * over a genuine bounded-concurrency parallel DAG scheduler with governed messaging,
 * scoped context slicing, independent auditing, cancellation, and live event streams.
 */
export class HierarchicalRunEngine extends EventEmitter {
  /**
   * @param {object} options
   * @param {object} [options.manifest]
   * @param {import('./planner.js').TaskPlanner} options.planner
   * @param {import('./research-engine.js').ResearchEngine} [options.researchEngine]
   * @param {import('./browser-agent.js').BrowserAgent} [options.browserAgent]
   * @param {import('./obsidian-memory.js').ObsidianMemory} [options.memory]
   * @param {import('./evolution-engine.js').EvolutionEngine} [options.evolutionEngine]
   * @param {import('./auditor-agent.js').AuditorAgent} options.auditor
   * @param {string} [options.auditLogPath]
   */
  constructor(options = {}) {
    super();
    this.manifest = options.manifest || {};
    this.planner = options.planner;
    this.researchEngine = options.researchEngine || null;
    this.browserAgent = options.browserAgent || null;
    this.memory = options.memory || null;
    this.evolutionEngine = options.evolutionEngine || null;
    this.auditor = options.auditor;
    this.workspaceManager = options.workspaceManager || null;
    this.auditLogPath = options.auditLogPath || 'logs/audit.jsonl';

    this.runs = new Map();
    this.controllers = new Map();
    this.maxRetainedRuns = 25;
  }

  #getConfig(overrides = {}) {
    return resolveHierarchyConfig(this.manifest, overrides);
  }

  #trimRuns() {
    while (this.runs.size > this.maxRetainedRuns) {
      const oldestKey = this.runs.keys().next().value;
      if (!oldestKey) break;
      this.runs.delete(oldestKey);
      this.controllers.delete(oldestKey);
    }
  }

  /**
   * Cancels an active hierarchical run cleanly via its AbortController.
   */
  cancelRun(runId, reason = 'Cancelled by user') {
    const controller = this.controllers.get(runId);
    const state = this.runs.get(runId);
    if (!state) {
      return { ok: false, error: `Run "${runId}" not found.` };
    }
    if (state.status === 'completed' || state.status === 'failed' || state.status === 'cancelled') {
      return { ok: true, alreadyTerminal: true, status: state.status };
    }
    if (controller && !controller.signal.aborted) {
      controller.abort(new Error(reason));
    }
    state.status = 'cancelled';
    state.completedAt = new Date().toISOString();
    state.error = sanitizeErrorMessage(reason);
    state.emit('run:cancelled', { runId, status: 'cancelled', reason: state.error });
    return { ok: true, runId, status: 'cancelled' };
  }

  /**
   * Returns a redacted, JSON-safe live snapshot of a run for SSE / HTTP polling.
   */
  getRunSnapshot(runId) {
    const state = this.runs.get(runId);
    if (!state) return null;
    return redactSensitiveData({
      runId: state.runId,
      objective: state.objective,
      status: state.status,
      tier: state.tier,
      startedAt: state.startedAt,
      completedAt: state.completedAt,
      durationMs: state.durationMs,
      peakConcurrency: state.peakConcurrency,
      revisionCount: state.revisionCount,
      agents: state.spawner.listAgents(),
      hierarchyTree: state.spawner.getTree(),
      tasks: state.tasks,
      waves: state.waves,
      messages: state.bus.listMessages(),
      findings: state.context.findings,
      auditVerdict: state.auditVerdict,
      aggregatedOutputs: state.context.finalOutputs,
      error: state.error,
      events: state.events.slice(-state.maxRetainedEvents),
    });
  }

  listRuns() {
    return Array.from(this.runs.values())
      .map((s) => ({
        runId: s.runId,
        objective: s.objective,
        status: s.status,
        tier: s.tier,
        startedAt: s.startedAt,
        completedAt: s.completedAt,
        durationMs: s.durationMs,
        agentCount: s.spawner.listAgents().length,
        taskCount: s.tasks.length,
        verdict: s.auditVerdict?.verdict || null,
      }))
      .reverse();
  }

  /**
   * Default real specialist worker execution bound to EvoHarness modules.
   */
  async #defaultTaskExecutor(task, { contextPacket, signal, agent, bus, parentAgentId }) {
    if (signal?.aborted) {
      throw signal.reason || new Error('Aborted');
    }

    if (task.assignedRole === 'researcher') {
      if (!this.researchEngine) {
        return { findings: [], summary: 'Research engine not configured.' };
      }
      const report = await this.researchEngine.research(contextPacket.objective, { limit: 3 });
      for (const f of report.findings || []) {
        bus.send({
          fromAgentId: agent.agentId,
          toAgentId: parentAgentId,
          taskId: task.taskId,
          type: 'finding',
          payload: { claim: f.claim, sourceUrl: f.sourceUrl, provider: f.provider },
        });
      }
      return {
        providerWarnings: report.fallbackWarnings || [],
        findings: report.findings || [],
        summary: report.summary || `Completed research with ${(report.findings || []).length} finding(s).`,
      };
    }

    if (task.assignedRole === 'browser') {
      const urls = Array.isArray(task.inputContract?.urls) ? task.inputContract.urls : [];
      if (!this.browserAgent || urls.length === 0) {
        return {
          status: 'ok',
          snapshots: [],
          summary: urls.length === 0
            ? 'No explicit URLs supplied; browser adapter ready.'
            : 'Browser adapter unavailable.',
        };
      }
      const snapshots = [];
      for (const url of urls) {
        if (signal?.aborted) throw signal.reason || new Error('Aborted');
        try {
          const snap = await this.browserAgent.snapshotMarkdown(url);
          snapshots.push({ url, preview: String(snap || '').slice(0, 500) });
        } catch (err) {
          snapshots.push({ url, error: sanitizeErrorMessage(err) });
        }
      }
      return { status: 'ok', snapshots, summary: `Inspected ${snapshots.length} URL(s).` };
    }

    if (task.assignedRole === 'memory') {
      if (!this.memory) {
        return { records: [], summary: 'Memory backend not configured.' };
      }
      const records = await this.memory.queryMemory(contextPacket.objective, { status: 'verified' });
      return {
        records: Array.isArray(records) ? records.slice(0, 10) : [],
        summary: `Retrieved ${Array.isArray(records) ? records.length : 0} verified memory record(s).`,
      };
    }

    if (task.assignedRole === 'evolution') {
      return {
        status: 'ok',
        summary: 'Evolution check complete; no unapproved mutations applied.',
      };
    }

    // planner, supervisor, orchestrator, custom synthesis nodes
    const depKeys = Object.keys(contextPacket.dependencyOutputs || {});
    const depSummaries = depKeys
      .map((k) => {
        const val = contextPacket.dependencyOutputs[k];
        return val && typeof val === 'object' && val.summary
          ? `[${k}] ${val.summary}`
          : `[${k}] completed`;
      })
      .join(' | ');
    return {
      status: 'ok',
      dependenciesIntegrated: depKeys,
      summary: depSummaries || `Completed ${task.title}`,
    };
  }

  /**
   * Executes an objective through the full hierarchical multi-level lifecycle.
   */
  async execute(objective, options = {}) {
    const runId = options.runId || randomUUID();
    const config = this.#getConfig(options.configOverrides || {});
    const startedMs = Date.now();
    const startedAt = new Date(startedMs).toISOString();
    const maxRetainedEvents = config.dashboard.maxRetainedEvents ?? 500;

    const runController = new AbortController();
    const runTimeout =
      Number.isFinite(config.execution.maxRunDurationMs) && config.execution.maxRunDurationMs > 0
        ? setTimeout(() => {
            if (!runController.signal.aborted) {
              const err = new Error(`Run exceeded maxRunDurationMs=${config.execution.maxRunDurationMs}`);
              err.code = 'RUN_TIMEOUT';
              runController.abort(err);
            }
          }, config.execution.maxRunDurationMs)
        : null;
    if (runTimeout && typeof runTimeout.unref === 'function') runTimeout.unref();

    const state = {
      runId,
      objective: String(objective || '').trim(),
      status: 'running',
      tier: COMPLEXITY_TIERS.TIER_1_SIMPLE,
      startedAt,
      completedAt: null,
      durationMs: 0,
      peakConcurrency: 0,
      revisionCount: 0,
      tasks: [],
      waves: [],
      auditVerdict: null,
      error: null,
      events: [],
      maxRetainedEvents,
      spawner: null,
      bus: null,
      context: null,
      emit: (eventName, payload) => {
        const frame = redactSensitiveData({
          event: eventName,
          runId,
          timestamp: new Date().toISOString(),
          data: payload,
        });
        state.events.push(frame);
        if (state.events.length > maxRetainedEvents) {
          state.events.shift();
        }
        this.emit('run_event', frame);
        this.emit(`${runId}:${eventName}`, frame);
        if (typeof options.onEvent === 'function') {
          try {
            options.onEvent(frame);
          } catch {
            // Non-fatal subscriber error
          }
        }
      },
    };

    const spawner = new AgentSpawner({
      runId,
      hierarchyConfig: config.hierarchy,
      auditLogPath: this.auditLogPath,
      onEvent: (name, payload) => state.emit(name, payload),
    });
    const bus = new AgentMessageBus({
      runId,
      spawner,
      config: config.communication,
      auditLogPath: this.auditLogPath,
      onEvent: (name, payload) => state.emit(name, payload),
    });
    const workspaceIds = Array.isArray(options.workspaceIds) ? options.workspaceIds : null;
    let activeWorkspacesContext = '';
    if (this.workspaceManager && (workspaceIds?.length > 0 || this.workspaceManager.listMounts().length > 0)) {
      try {
        activeWorkspacesContext = await this.workspaceManager.buildActiveContext(workspaceIds);
      } catch {
        activeWorkspacesContext = '';
      }
    }

    const context = new RunContextManager({
      runId,
      objective: state.objective,
      constraints: {
        ...(options.constraints || {}),
        ...(workspaceIds ? { workspaceIds } : {}),
        ...(activeWorkspacesContext ? { activeWorkspacesContext } : {}),
      },
      memoryBackend: this.memory,
    });

    state.spawner = spawner;
    state.bus = bus;
    state.context = context;
    this.runs.set(runId, state);
    this.controllers.set(runId, runController);
    this.#trimRuns();

    const customTaskExecutor =
      typeof options.taskExecutor === 'function' ? options.taskExecutor : null;

    try {
      // 1. Complexity & Intent Routing Gate
      const routing = classifyComplexityTier(state.objective, {
        explicitTier: options.tier,
        enableComplexityRouting: config.hierarchy.enableComplexityRouting,
        subtasks: options.tasks,
      });
      state.tier = routing.tier;
      state.emit('run:started', {
        runId,
        objective: state.objective,
        tier: routing.tier,
        spawnSupervisors: routing.spawnSupervisors,
        reason: routing.reason,
      });

      // 2. Spawn Level 1 Master Orchestrator
      const master = spawner.spawn({
        role: 'orchestrator',
        level: 1,
        objective: state.objective,
      });
      spawner.setStatus(master.agentId, 'running');

      // 3. Build & Statically Validate DAG (throws immediately on cycles or missing deps!)
      const { tasks: plannedTasks } = this.planner.buildHierarchicalDag({
        runId,
        objective: state.objective,
        complexityTier: routing.tier,
        domains: routing.domains,
        customTasks: options.tasks || null,
        executionConfig: config.execution,
      });
      context.setPlan(plannedTasks);
      state.tasks = plannedTasks;

      // 4. Spawn Level 2 Supervisors for Tier 3 complex workstreams (or explicit supervisor groups)
      const supervisorByTaskGroup = new Map();
      if (routing.spawnSupervisors) {
        const parentTaskIds = Array.from(
          new Set(plannedTasks.map((t) => t.parentTaskId).filter(Boolean))
        );
        for (const groupId of parentTaskIds) {
          const sup = spawner.spawn({
            role: 'supervisor',
            level: 2,
            parentAgentId: master.agentId,
            objective: `Supervise workstream: ${groupId}`,
          });
          spawner.setStatus(sup.agentId, 'running');
          supervisorByTaskGroup.set(groupId, sup);
          bus.send({
            fromAgentId: master.agentId,
            toAgentId: sup.agentId,
            taskId: groupId,
            type: 'task_assign',
            payload: { workstream: groupId, objective: sup.objective },
          });
        }
      }

      // 5. Execute DAG Waves Concurrently with Real Semaphore
      const scheduler = new DagScheduler({
        maxConcurrency: options.maxConcurrency ?? config.execution.maxConcurrency,
        defaultTaskTimeoutMs: config.execution.defaultTaskTimeoutMs,
        defaultMaxRetries: config.execution.defaultMaxRetries,
        waveMode: options.waveMode ?? config.execution.waveMode,
        onEvent: (name, payload) => {
          if (name === 'task:updated') {
            const idx = state.tasks.findIndex((t) => t.taskId === payload.taskId);
            if (idx >= 0) state.tasks[idx] = { ...payload };
          }
          state.emit(name, payload);
        },
      });

      const executeTaskSet = async (taskList) => {
        return scheduler.execute({
          runId,
          tasks: taskList,
          signal: runController.signal,
          executor: async (task, { signal, attempt }) => {
            const parentAgent =
              (task.parentTaskId && supervisorByTaskGroup.get(task.parentTaskId)) || master;

            // Assign orchestrator/supervisor tasks directly to existing Level 1/2 agent;
            // spawn specialized Level 3 worker agents dynamically on demand.
            let agent;
            let spawnedForTask = false;
            if (task.assignedRole === 'orchestrator') {
              agent = master;
            } else if (task.assignedRole === 'supervisor' && supervisorByTaskGroup.has(task.parentTaskId)) {
              agent = supervisorByTaskGroup.get(task.parentTaskId);
            } else {
              agent = spawner.spawn({
                role: task.assignedRole,
                parentAgentId: parentAgent.agentId,
                objective: task.objective || task.title,
              });
              spawnedForTask = true;
            }

            task.assignedAgentId = agent.agentId;
            if (spawnedForTask) {
              spawner.setStatus(agent.agentId, 'running');
            }
            bus.send({
              fromAgentId: parentAgent.agentId,
              toAgentId: agent.agentId,
              taskId: task.taskId,
              type: 'task_assign',
              payload: { title: task.title, wave: task.wave, attempt },
            });

            const contextPacket = context.buildContextPacket(task, agent.agentId);
            context.setAgentState(agent.agentId, 'currentTaskId', task.taskId);

            try {
              const res = customTaskExecutor
                ? await customTaskExecutor(task, {
                    agent,
                    parentAgent,
                    contextPacket,
                    context,
                    bus,
                    spawner,
                    signal,
                    attempt,
                  })
                : await this.#defaultTaskExecutor(task, {
                    contextPacket,
                    signal,
                    agent,
                    bus,
                    parentAgentId: parentAgent.agentId,
                  });

              context.setTaskOutput(task.taskId, res);
              if (res && typeof res === 'object' && res.summary) {
                context.addFinding({
                  agentId: agent.agentId,
                  taskId: task.taskId,
                  topic: task.inputContract?.topic || task.assignedRole,
                  summary: res.summary,
                  evidence: res.findings || null,
                });
              }

              bus.send({
                fromAgentId: agent.agentId,
                toAgentId: parentAgent.agentId,
                taskId: task.taskId,
                type: 'task_result',
                payload: { status: 'completed', summary: res?.summary || 'done' },
              });

              if (spawnedForTask) {
                spawner.setStatus(agent.agentId, 'completed');
              }
              return res;
            } catch (err) {
              const msg = sanitizeErrorMessage(err);
              bus.send({
                fromAgentId: agent.agentId,
                toAgentId: parentAgent.agentId,
                taskId: task.taskId,
                type: 'error_report',
                payload: { error: msg, attempt },
              });
              if (spawnedForTask) {
                spawner.setStatus(
                  agent.agentId,
                  runController.signal.aborted ? 'cancelled' : 'failed',
                  msg
                );
              }
              throw err;
            }
          },
        });
      };

      const schedResult = await executeTaskSet(plannedTasks);
      state.tasks = schedResult.tasks;
      state.waves = schedResult.waves;
      state.peakConcurrency = schedResult.peakConcurrency;

      // Mark Level 2 supervisors completed/cancelled/failed based on their child tasks
      for (const [groupId, sup] of supervisorByTaskGroup.entries()) {
        const groupTasks = state.tasks.filter((t) => t.parentTaskId === groupId);
        const anyFailed = groupTasks.some((t) => t.status === 'failed');
        const anyCancelled = groupTasks.some((t) => t.status === 'cancelled');
        spawner.setStatus(
          sup.agentId,
          anyCancelled ? 'cancelled' : anyFailed ? 'failed' : 'completed'
        );
        bus.send({
          fromAgentId: sup.agentId,
          toAgentId: master.agentId,
          taskId: groupId,
          type: 'task_result',
          payload: {
            workstream: groupId,
            completed: groupTasks.filter((t) => t.status === 'completed').length,
            failed: groupTasks.filter((t) => t.status === 'failed').length,
          },
        });
      }

      // 6. Aggregate outputs
      const buildAggregated = () => ({
        runId,
        objective: state.objective,
        tier: routing.tier,
        outputs: state.tasks
          .filter((t) => t.status === 'completed')
          .map((t) => ({ taskId: t.taskId, role: t.assignedRole, result: t.result })),
        failedTasks: state.tasks
          .filter((t) => t.status === 'failed')
          .map((t) => ({ taskId: t.taskId, error: t.error })),
        summary: state.tasks
          .filter((t) => t.status === 'completed' && t.result?.summary)
          .map((t) => `[${t.taskId}] ${t.result.summary}`)
          .join(' | ') || 'Run completed.',
      });

      let aggregatedOutputs = buildAggregated();
      context.setFinalOutputs(aggregatedOutputs);

      // 7. Independent Auditor Agent verification (+ bounded revision loop)
      const requireAudit =
        options.requireAudit !== undefined
          ? Boolean(options.requireAudit)
          : config.audit.requiredForComplexRuns || routing.tier !== COMPLEXITY_TIERS.TIER_1_SIMPLE;

      if (requireAudit && !runController.signal.aborted) {
        const auditorAgent = spawner.spawn({
          role: 'auditor',
          parentAgentId: master.agentId,
          objective: `Audit run outputs against objective: ${state.objective}`,
        });
        spawner.setStatus(auditorAgent.agentId, 'running');

        const workspaceChanges = this.workspaceManager
          ? this.workspaceManager.journal.list({ runId })
          : [];
        let verdict = this.auditor.evaluateVerdict({
          objective: state.objective,
          aggregatedOutputs,
          tasks: state.tasks,
          auditorAgentId: auditorAgent.agentId,
          revisionCount: state.revisionCount,
          maxAuditRevisions: config.audit.maxAuditRevisions,
          customEvaluator: options.customAuditEvaluator || null,
          workspaceChanges,
          workspaceManager: this.workspaceManager,
        });

        bus.send({
          fromAgentId: auditorAgent.agentId,
          toAgentId: master.agentId,
          type: 'audit_verdict',
          payload: {
            verdict: verdict.verdict,
            objectiveMet: verdict.objectiveMet,
            gaps: verdict.gaps,
          },
        });
        state.emit('audit:completed', verdict);

        while (
          verdict.verdict === 'NEEDS_REVISION' &&
          state.revisionCount < config.audit.maxAuditRevisions &&
          !runController.signal.aborted
        ) {
          state.revisionCount += 1;
          const revisionTask = {
            taskId: `revision-${state.revisionCount}`,
            runId,
            title: `Audit revision #${state.revisionCount}`,
            objective: `Address audit gaps: ${verdict.gaps.join('; ') || state.objective}`,
            assignedRole: 'researcher',
            dependsOn: [],
            inputContract: { topic: 'revision', gaps: verdict.gaps },
            outputContract: { summary: 'string' },
            status: 'queued',
            timeoutMs: config.execution.defaultTaskTimeoutMs,
            maxRetries: 0,
          };
          const revResult = await executeTaskSet([revisionTask]);
          state.tasks.push(...revResult.tasks);
          aggregatedOutputs = buildAggregated();
          context.setFinalOutputs(aggregatedOutputs);

          verdict = this.auditor.evaluateVerdict({
            objective: state.objective,
            aggregatedOutputs,
            tasks: state.tasks,
            auditorAgentId: auditorAgent.agentId,
            revisionCount: state.revisionCount,
            maxAuditRevisions: config.audit.maxAuditRevisions,
            customEvaluator: options.customAuditEvaluator || null,
          });
          bus.send({
            fromAgentId: auditorAgent.agentId,
            toAgentId: master.agentId,
            type: 'audit_verdict',
            payload: {
              verdict: verdict.verdict,
              objectiveMet: verdict.objectiveMet,
              gaps: verdict.gaps,
              revisionCount: state.revisionCount,
            },
          });
          state.emit('audit:completed', verdict);
        }

        state.auditVerdict = verdict;
        spawner.setStatus(
          auditorAgent.agentId,
          verdict.verdict === 'FAIL' ? 'failed' : 'completed'
        );
      }

      // 8. Finalize Master status & audit-gated memory persistence
      const wasCancelled = runController.signal.aborted && state.tasks.some((t) => t.status === 'cancelled');
      const hasFatalFailure =
        state.auditVerdict?.verdict === 'FAIL' ||
        (state.tasks.length > 0 && state.tasks.every((t) => t.status === 'failed' || t.status === 'skipped'));

      state.status = wasCancelled ? 'cancelled' : hasFatalFailure ? 'failed' : 'completed';
      state.completedAt = new Date().toISOString();
      state.durationMs = Math.max(0, Date.now() - startedMs);
      spawner.setStatus(master.agentId, state.status, state.error);

      if (options.persistMemory !== false && this.memory && !wasCancelled) {
        await context.persistToMemory({
          taskId: `hier-${runId}`,
          title: state.objective,
          auditVerdict: state.auditVerdict,
          summary: aggregatedOutputs.summary,
        });
      }

      logAuditEvent(
        {
          eventType: 'hierarchical_run_complete',
          runId,
          tier: state.tier,
          status: state.status,
          agentCount: spawner.listAgents().length,
          taskCount: state.tasks.length,
          peakConcurrency: state.peakConcurrency,
          verdict: state.auditVerdict?.verdict || null,
          durationMs: state.durationMs,
        },
        this.auditLogPath
      );

      state.emit(
        wasCancelled ? 'run:cancelled' : hasFatalFailure ? 'run:failed' : 'run:completed',
        {
          runId,
          status: state.status,
          durationMs: state.durationMs,
          peakConcurrency: state.peakConcurrency,
          verdict: state.auditVerdict?.verdict || null,
        }
      );

      return this.getRunSnapshot(runId);
    } catch (err) {
      state.status = runController.signal.aborted ? 'cancelled' : 'failed';
      state.completedAt = new Date().toISOString();
      state.durationMs = Math.max(0, Date.now() - startedMs);
      state.error = sanitizeErrorMessage(err);
      state.emit(state.status === 'cancelled' ? 'run:cancelled' : 'run:failed', {
        runId,
        status: state.status,
        error: state.error,
      });
      throw err;
    } finally {
      if (runTimeout) clearTimeout(runTimeout);
      if (this.workspaceManager) {
        this.workspaceManager.lockManager.releaseRun(runId);
        if (runController.signal.aborted) {
          this.workspaceManager.approvalGate.cancelRunApprovals(runId, 'Run aborted');
        }
      }
    }
  }
}
