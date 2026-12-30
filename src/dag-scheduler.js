import { TaskNodeSchema } from './agent-contracts.js';
import { sanitizeErrorMessage } from './security.js';

/**
 * Validates DAG integrity statically BEFORE execution begins:
 * - Rejects duplicate task IDs
 * - Rejects missing/unknown dependsOn references
 * - Detects circular dependencies via 3-color DFS with exact cycle path (e.g. a -> b -> a)
 * - Computes deterministic wave indices (wave 0 = roots, wave N = 1 + max(dep waves))
 *
 * @param {Array<object>} tasks
 * @returns {{ tasks: Array<object>, waves: Map<number, Array<object>>, maxWave: number }}
 */
export function validateAndWaveDag(tasks = []) {
  const byId = new Map();
  for (const t of tasks) {
    if (!t || !t.taskId) {
      throw new Error('Every DAG task must have a non-empty taskId.');
    }
    if (byId.has(t.taskId)) {
      throw new Error(`Duplicate taskId detected in DAG: "${t.taskId}".`);
    }
    byId.set(t.taskId, t);
  }

  for (const t of tasks) {
    for (const dep of t.dependsOn || []) {
      if (!byId.has(dep)) {
        const err = new Error(`Task "${t.taskId}" depends on unknown task "${dep}".`);
        err.code = 'MISSING_DEPENDENCY';
        throw err;
      }
    }
  }

  const WHITE = 0;
  const GRAY = 1;
  const BLACK = 2;
  const color = new Map(tasks.map((t) => [t.taskId, WHITE]));
  const waveMemo = new Map();
  const stack = [];

  const dfs = (id) => {
    const state = color.get(id);
    if (state === BLACK) return waveMemo.get(id);
    if (state === GRAY) {
      const cycleStart = stack.indexOf(id);
      const cyclePath = [...stack.slice(cycleStart), id].join(' -> ');
      const err = new Error(`Circular dependency detected in DAG: ${cyclePath}`);
      err.code = 'DAG_CYCLE';
      err.cyclePath = cyclePath;
      throw err;
    }

    color.set(id, GRAY);
    stack.push(id);
    const node = byId.get(id);
    let maxDepWave = -1;
    for (const dep of node.dependsOn || []) {
      const depWave = dfs(dep);
      if (depWave > maxDepWave) maxDepWave = depWave;
    }
    stack.pop();
    color.set(id, BLACK);
    const w = maxDepWave + 1;
    waveMemo.set(id, w);
    return w;
  };

  let maxWave = 0;
  const waves = new Map();
  for (const t of tasks) {
    const w = dfs(t.taskId);
    t.wave = w;
    if (w > maxWave) maxWave = w;
    if (!waves.has(w)) waves.set(w, []);
    waves.get(w).push(t);
  }

  return { tasks, waves, maxWave };
}

/**
 * Combines a parent AbortSignal and a timeout duration into a single clean AbortController
 * whose listener & timer are always released on dispose().
 */
function createTaskAbortScope(runSignal, timeoutMs) {
  const controller = new AbortController();
  let timedOut = false;

  const onRunAbort = () => {
    if (!controller.signal.aborted) {
      controller.abort(runSignal.reason || new Error('Run cancelled'));
    }
  };

  if (runSignal) {
    if (runSignal.aborted) {
      onRunAbort();
    } else {
      runSignal.addEventListener('abort', onRunAbort, { once: true });
    }
  }

  const timer =
    Number.isFinite(timeoutMs) && timeoutMs > 0
      ? setTimeout(() => {
          timedOut = true;
          if (!controller.signal.aborted) {
            const err = new Error(`Task timed out after ${timeoutMs}ms`);
            err.code = 'TASK_TIMEOUT';
            controller.abort(err);
          }
        }, timeoutMs)
      : null;

  if (timer && typeof timer.unref === 'function') timer.unref();

  return {
    signal: controller.signal,
    didTimeout: () => timedOut,
    dispose: () => {
      if (timer) clearTimeout(timer);
      if (runSignal) runSignal.removeEventListener('abort', onRunAbort);
    },
  };
}

/**
 * Race-free, genuine bounded-concurrency parallel DAG scheduler.
 * - Executes independent ready tasks concurrently using a real semaphore (never sequential for..await).
 * - Prevents duplicate concurrent/re-execution of any taskId.
 * - Isolates partial failures: only downstream dependents of failed tasks are marked 'skipped'.
 * - Supports bounded retries, per-task timeouts, and cooperative run-level cancellation.
 */
export class DagScheduler {
  /**
   * @param {object} options
   * @param {number} [options.maxConcurrency]
   * @param {number} [options.defaultTaskTimeoutMs]
   * @param {number} [options.defaultMaxRetries]
   * @param {'dynamic-ready-queue'|'strict-wave'} [options.waveMode]
   * @param {(eventName: string, payload: object) => void} [options.onEvent]
   */
  constructor(options = {}) {
    this.maxConcurrency = Math.max(1, Number(options.maxConcurrency) || 4);
    this.defaultTaskTimeoutMs = Math.max(1, Number(options.defaultTaskTimeoutMs) || 60000);
    this.defaultMaxRetries = Math.max(0, Number(options.defaultMaxRetries) ?? 1);
    this.waveMode = options.waveMode === 'strict-wave' ? 'strict-wave' : 'dynamic-ready-queue';
    this.onEvent = typeof options.onEvent === 'function' ? options.onEvent : null;
  }

  /**
   * Executes a validated DAG of TaskNodes concurrently.
   *
   * @param {object} params
   * @param {string} params.runId
   * @param {Array<object>} params.tasks
   * @param {(task: object, ctx: { signal: AbortSignal, attempt: number }) => Promise<any>} params.executor
   * @param {AbortSignal} [params.signal]
   */
  async execute({ runId, tasks: rawTasks, executor, signal = null }) {
    const normalized = rawTasks.map((t) =>
      TaskNodeSchema.parse({
        ...t,
        runId: t.runId || runId,
        timeoutMs: t.timeoutMs ?? this.defaultTaskTimeoutMs,
        maxRetries: t.maxRetries ?? this.defaultMaxRetries,
        status: 'queued',
      })
    );

    const { tasks, waves, maxWave } = validateAndWaveDag(normalized);
    const byId = new Map(tasks.map((t) => [t.taskId, t]));
    const dependents = new Map(tasks.map((t) => [t.taskId, []]));
    for (const t of tasks) {
      for (const dep of t.dependsOn || []) {
        dependents.get(dep).push(t.taskId);
      }
    }

    const startedIds = new Set();
    const terminalIds = new Set();
    let inFlight = 0;
    let peakConcurrency = 0;
    let lastWaveStarted = -1;
    const waveStartSet = new Set();

    const emit = (name, payload) => {
      if (this.onEvent) this.onEvent(name, payload);
    };

    const markSkippedDownstream = (rootFailedId, reason) => {
      const queue = [...(dependents.get(rootFailedId) || [])];
      while (queue.length > 0) {
        const depId = queue.shift();
        if (terminalIds.has(depId) || startedIds.has(depId)) continue;
        const node = byId.get(depId);
        node.status = 'skipped';
        node.completedAt = new Date().toISOString();
        node.error = `Skipped due to upstream failure of "${rootFailedId}": ${reason}`;
        terminalIds.add(depId);
        emit('task:updated', { ...node });
        for (const next of dependents.get(depId) || []) queue.push(next);
      }
    };

    const runSingleTask = async (node) => {
      let attempt = 0;
      while (true) {
        attempt += 1;
        node.retries = attempt - 1;
        if (signal?.aborted) {
          node.status = 'cancelled';
          node.completedAt = new Date().toISOString();
          node.error = 'Run cancelled before task attempt started.';
          emit('task:updated', { ...node });
          return;
        }

        const scope = createTaskAbortScope(signal, node.timeoutMs);
        try {
          const execPromise = Promise.resolve().then(() =>
            executor(node, { signal: scope.signal, attempt })
          );
          const abortPromise = new Promise((_, reject) => {
            if (scope.signal.aborted) {
              reject(scope.signal.reason || new Error('Aborted'));
              return;
            }
            scope.signal.addEventListener(
              'abort',
              () => reject(scope.signal.reason || new Error('Aborted')),
              { once: true }
            );
          });

          const result = await Promise.race([execPromise, abortPromise]);
          // Swallow late rejection if task raced with abort
          execPromise.catch(() => {});

          if (scope.signal.aborted) {
            throw scope.signal.reason || new Error('Aborted');
          }

          node.result = result ?? null;
          node.status = 'completed';
          node.error = null;
          node.completedAt = new Date().toISOString();
          node.durationMs = Math.max(0, Date.parse(node.completedAt) - Date.parse(node.startedAt));
          emit('task:updated', { ...node });
          return;
        } catch (err) {
          const isCancelled = Boolean(signal?.aborted) && !scope.didTimeout();
          if (isCancelled) {
            node.status = 'cancelled';
            node.error = 'Cancelled by run abort signal.';
            node.completedAt = new Date().toISOString();
            node.durationMs = Math.max(0, Date.parse(node.completedAt) - Date.parse(node.startedAt));
            emit('task:updated', { ...node });
            return;
          }

          if (attempt <= node.maxRetries && !signal?.aborted) {
            node.status = 'running';
            emit('task:updated', { ...node });
            continue;
          }

          node.status = 'failed';
          node.error = scope.didTimeout()
            ? `Task timed out after ${node.timeoutMs}ms`
            : sanitizeErrorMessage(err);
          node.completedAt = new Date().toISOString();
          node.durationMs = Math.max(0, Date.parse(node.completedAt) - Date.parse(node.startedAt));
          emit('task:updated', { ...node });
          markSkippedDownstream(node.taskId, node.error);
          return;
        } finally {
          scope.dispose();
        }
      }
    };

    if (tasks.length === 0) {
      return { tasks: [], waves: [], maxWave: 0, peakConcurrency: 0 };
    }

    await new Promise((resolveAll) => {
      const pump = () => {
        if (terminalIds.size === tasks.length) {
          resolveAll();
          return;
        }

        if (signal?.aborted) {
          for (const t of tasks) {
            if (!startedIds.has(t.taskId) && !terminalIds.has(t.taskId)) {
              t.status = 'cancelled';
              t.completedAt = new Date().toISOString();
              t.error = 'Run cancelled.';
              terminalIds.add(t.taskId);
              emit('task:updated', { ...t });
            }
          }
          if (inFlight === 0) resolveAll();
          return;
        }

        // Determine current wave floor if strict-wave mode
        let currentWaveFloor = Infinity;
        if (this.waveMode === 'strict-wave') {
          for (const t of tasks) {
            if (!terminalIds.has(t.taskId) && t.wave < currentWaveFloor) {
              currentWaveFloor = t.wave;
            }
          }
        }

        const ready = tasks.filter((t) => {
          if (startedIds.has(t.taskId) || terminalIds.has(t.taskId)) return false;
          if (this.waveMode === 'strict-wave' && t.wave > currentWaveFloor) return false;
          return (t.dependsOn || []).every((depId) => {
            const dep = byId.get(depId);
            return dep && dep.status === 'completed';
          });
        });

        while (inFlight < this.maxConcurrency && ready.length > 0) {
          const node = ready.shift();
          if (startedIds.has(node.taskId) || terminalIds.has(node.taskId)) continue;

          startedIds.add(node.taskId);
          node.status = 'running';
          node.startedAt = new Date().toISOString();
          inFlight += 1;
          if (inFlight > peakConcurrency) peakConcurrency = inFlight;

          if (!waveStartSet.has(node.wave)) {
            waveStartSet.add(node.wave);
            lastWaveStarted = Math.max(lastWaveStarted, node.wave);
            emit('wave:started', {
              runId,
              wave: node.wave,
              taskIds: (waves.get(node.wave) || []).map((w) => w.taskId),
            });
          }

          emit('task:updated', { ...node });

          runSingleTask(node).finally(() => {
            inFlight -= 1;
            terminalIds.add(node.taskId);
            pump();
          });
        }

        // Deadlock safety check: if nothing is running and nothing is ready, finish cleanly
        if (inFlight === 0 && terminalIds.size < tasks.length) {
          for (const t of tasks) {
            if (!terminalIds.has(t.taskId)) {
              t.status = 'skipped';
              t.completedAt = new Date().toISOString();
              t.error = 'Skipped: prerequisite did not complete.';
              terminalIds.add(t.taskId);
              emit('task:updated', { ...t });
            }
          }
          resolveAll();
        }
      };

      if (signal) {
        if (signal.aborted) {
          pump();
          return;
        }
        signal.addEventListener('abort', pump, { once: true });
      }
      pump();
    });

    const waveArray = [];
    for (let w = 0; w <= maxWave; w++) {
      waveArray.push({ wave: w, tasks: waves.get(w) || [] });
    }

    return {
      tasks,
      waves: waveArray,
      maxWave,
      peakConcurrency,
    };
  }
}
