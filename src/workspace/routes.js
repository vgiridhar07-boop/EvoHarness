import { randomUUID } from 'node:crypto';
import { createLLMProvider } from '../llm-router.js';
import { LLM_PROVIDERS } from '../secrets-vault.js';
import { redactSecrets } from '../security.js';
import { WORKSPACE_TOOL_DEFINITIONS, WORKSPACE_TOOL_NAMES } from './toolExecutor.js';
import { pickFolderNative } from './workspaceManager.js';
import { WorkspaceError } from './types.js';

function startSse(res) {
  res.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
  });
  if (typeof res.flushHeaders === 'function') res.flushHeaders();
}

function sendSse(res, event, data, secretsVault) {
  if (res.writableEnded || res.destroyed) return false;
  const first = redactSecrets(data);
  const safe = secretsVault ? secretsVault.redactVaultSecrets(first) : first;
  res.write(`event: ${event}\ndata: ${JSON.stringify(safe)}\n\n`);
  return true;
}

/**
 * Resolves a real hosted LLMProvider adapter for the workspace tool-calling agent loop
 * from the selected modelId, SecretsVault, ModelManager, or environment variables.
 */
function resolveActiveLlmAdapter({ modelId, modelManager, secretsVault }) {
  const modelsMeta = modelManager?.getProvidersOverview?.();
  let providerId = null;
  let model = null;
  let apiKey = '';
  let baseUrl = '';

  const parseModelId = (raw) => {
    const s = String(raw || '').trim();
    if (!s || s === 'harness-local') return null;
    const idx = s.indexOf(':');
    if (idx === -1) return { prefix: null, model: s };
    return { prefix: s.slice(0, idx), model: s.slice(idx + 1) };
  };

  const prefixToProvider = {
    gemini: 'google_gemini',
    google_gemini: 'google_gemini',
    anthropic: 'anthropic',
    claude: 'anthropic',
    openai: 'openai',
    xai: 'xai',
    grok: 'xai',
    groq: 'groq',
    openrouter: 'openrouter',
    mistral: 'mistral',
    together: 'together',
    fireworks: 'fireworks',
    deepinfra: 'deepinfra',
    huggingface: 'huggingface',
    ollama: 'ollama',
    lmstudio: 'lmstudio',
    vllm: 'vllm',
    custom_openai: 'custom_openai',
  };

  const parsed = parseModelId(modelId);
  if (parsed?.prefix && prefixToProvider[parsed.prefix]) {
    providerId = prefixToProvider[parsed.prefix];
    model = parsed.model;
  }

  // Fallback to default configured vault provider, fallback provider, any configured vault provider, or env var
  if (!providerId) {
    const badge = secretsVault?.getVaultBadgeSummary?.();
    if (badge?.defaultProvider) {
      providerId = badge.defaultProvider;
    } else if (badge?.fallbackProvider) {
      providerId = badge.fallbackProvider;
    } else {
      const configuredProviders = secretsVault?.listLlmProviders?.()?.filter((p) => p.configured) || [];
      if (configuredProviders.length > 0) {
        providerId = configuredProviders[0].providerId;
      } else {
        const envHit = Object.entries(LLM_PROVIDERS).find(
          ([, preset]) => preset.apiKeyEnv && process.env[preset.apiKeyEnv]
        );
        if (envHit) providerId = envHit[0];
      }
    }
  }

  if (!providerId) {
    return null;
  }

  const preset = LLM_PROVIDERS[providerId] || {};
  try {
    const cfg = secretsVault?.getLlmRuntimeConfig?.(providerId);
    if (cfg?.apiKey) apiKey = cfg.apiKey;
    if (cfg?.baseUrl) baseUrl = cfg.baseUrl;
    if (!model && cfg?.modelId) model = cfg.modelId;
  } catch {
    // ignore
  }
  if (!apiKey && preset.apiKeyEnv && process.env[preset.apiKeyEnv]) {
    apiKey = process.env[preset.apiKeyEnv];
  }
  if (!baseUrl && preset.defaultBaseUrl) baseUrl = preset.defaultBaseUrl;
  if (!model && preset.defaultModel) model = preset.defaultModel;

  // Allow keyless local OpenAI-compatible servers
  const isKeyless = ['ollama', 'lmstudio', 'vllm', 'custom_openai'].includes(providerId);
  if (!apiKey && !isKeyless) {
    return null;
  }

  // Check custom model override in modelManager if needed
  if (modelsMeta && !baseUrl && preset.defaultBaseUrl) baseUrl = preset.defaultBaseUrl;

  return {
    providerId,
    model,
    adapter: createLLMProvider({
      providerId,
      model,
      apiKey,
      baseUrl,
      name: preset.name || providerId,
    }),
  };
}

/**
 * Handles all /api/workspaces/* HTTP and SSE routes.
 * Returns true if the request was handled, false otherwise.
 */
export async function handleWorkspaceRoutes(req, res, pathname, reqUrl, deps) {
  if (!pathname.startsWith('/api/workspaces')) return false;

  const {
    workspaceManager,
    readJsonBody,
    respond,
    secretsVault,
    modelManager,
    auditor,
    auditLogPath,
  } = deps;

  try {
    // GET /api/workspaces — List mounts + telemetry
    if (req.method === 'GET' && pathname === '/api/workspaces') {
      const mounts = workspaceManager.listMounts().map((m) => ({
        ...m,
        activeLocks: workspaceManager.lockManager.getActiveLocks(m.id),
        pendingApprovals: workspaceManager.approvalGate.listPending({ workspaceId: m.id }).length,
      }));
      return respond(res, 200, {
        ok: true,
        isServerless: Boolean(process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME),
        mounts,
        telemetry: workspaceManager.getTelemetry(),
      }), true;
    }

    // POST /api/workspaces/pick-folder — Native OS folder picker (localhost)
    if (req.method === 'POST' && pathname === '/api/workspaces/pick-folder') {
      const picked = await pickFolderNative();
      return respond(res, 200, picked), true;
    }

    // POST /api/workspaces/mount — Mount local folder or register browser-fsa handle
    if (req.method === 'POST' && pathname === '/api/workspaces/mount') {
      const body = await readJsonBody(req);
      const mount = await workspaceManager.mountWorkspace(body);
      return respond(res, 201, { ok: true, workspace: mount }), true;
    }

    // GET /api/workspaces/events — Live SSE stream for file changes, approvals & browser-fsa RPC
    if (req.method === 'GET' && pathname === '/api/workspaces/events') {
      const clientId = (reqUrl.searchParams.get('clientId') || `tab-${randomUUID().slice(0, 8)}`).trim();
      startSse(res);
      workspaceManager.rpcBridge.registerClient(clientId);

      sendSse(res, 'connected', {
        clientId,
        mounts: workspaceManager.listMounts(),
        pendingApprovals: workspaceManager.approvalGate.listPending(),
      }, secretsVault);

      const onEvent = (payload) => {
        // Only send RPC requests to matching owner tab when ownerClientId is specified
        if (payload.event === 'workspace:rpc_request' && payload.ownerClientId && payload.ownerClientId !== clientId) {
          return;
        }
        sendSse(res, payload.event || 'message', payload, secretsVault);
      };

      const keepAlive = setInterval(() => {
        if (!res.writableEnded && !res.destroyed) {
          res.write(': keepalive\n\n');
        }
      }, 20000);
      if (typeof keepAlive.unref === 'function') keepAlive.unref();

      workspaceManager.on('event', onEvent);
      req.on('close', () => {
        clearInterval(keepAlive);
        workspaceManager.removeListener('event', onEvent);
        workspaceManager.rpcBridge.unregisterClient(clientId);
      });
      return true;
    }

    // POST /api/workspaces/rpc/:rpcId/response — Browser FSA RPC response
    const rpcMatch = pathname.match(/^\/api\/workspaces\/rpc\/([^/]+)\/response$/);
    if (req.method === 'POST' && rpcMatch) {
      const rpcId = decodeURIComponent(rpcMatch[1]);
      const body = await readJsonBody(req, 10 * 1024 * 1024);
      const result = workspaceManager.rpcBridge.resolveResponse(rpcId, body);
      return respond(res, result.ok ? 200 : 404, result), true;
    }

    // POST /api/workspaces/tool — Execute a workspace tool directly
    if (req.method === 'POST' && pathname === '/api/workspaces/tool') {
      const body = await readJsonBody(req, 6 * 1024 * 1024);
      const toolName = String(body?.toolName || '').trim();
      if (!WORKSPACE_TOOL_NAMES.includes(toolName)) {
        return respond(res, 400, { error: `Unknown workspace tool "${toolName}".` }), true;
      }
      const result = await workspaceManager.toolExecutor.execute(toolName, body?.args || {}, {
        runId: body?.runId || 'default',
        agentId: body?.agentId || 'api-caller',
        agentRole: body?.agentRole || 'orchestrator',
        allowedWriteGlobs: body?.allowedWriteGlobs || null,
      });
      return respond(res, 200, result), true;
    }

    // GET /api/workspaces/approvals — List pending approval requests
    if (req.method === 'GET' && pathname === '/api/workspaces/approvals') {
      const workspaceId = reqUrl.searchParams.get('workspaceId') || null;
      const runId = reqUrl.searchParams.get('runId') || null;
      return respond(res, 200, {
        ok: true,
        approvals: workspaceManager.approvalGate.listPending({ workspaceId, runId }),
      }), true;
    }

    // POST /api/workspaces/approvals/:changeId/resolve — Approve, Approve All, or Reject
    const approveMatch = pathname.match(/^\/api\/workspaces\/approvals\/([^/]+)\/resolve$/);
    if (req.method === 'POST' && approveMatch) {
      const changeId = decodeURIComponent(approveMatch[1]);
      const body = await readJsonBody(req);
      const resolved = workspaceManager.approvalGate.resolveApproval(changeId, {
        approved: Boolean(body?.approved),
        reason: String(body?.reason || '').trim(),
        approveAllForRun: Boolean(body?.approveAllForRun),
        approvedBy: 'human-ui',
      });
      return respond(res, resolved.ok ? 200 : 404, resolved), true;
    }

    // GET /api/workspaces/changes — Change journal timeline
    if (req.method === 'GET' && pathname === '/api/workspaces/changes') {
      const workspaceId = reqUrl.searchParams.get('workspaceId') || null;
      const runId = reqUrl.searchParams.get('runId') || null;
      const status = reqUrl.searchParams.get('status') || null;
      const changes = workspaceManager.journal.list({ workspaceId, runId, status });
      return respond(res, 200, { ok: true, count: changes.length, changes: changes.slice(-200).reverse() }), true;
    }

    // POST /api/workspaces/changes/:changeId/revert — Revert single change
    const revertChangeMatch = pathname.match(/^\/api\/workspaces\/changes\/([^/]+)\/revert$/);
    if (req.method === 'POST' && revertChangeMatch) {
      const changeId = decodeURIComponent(revertChangeMatch[1]);
      const reverted = await workspaceManager.journal.revertChange(changeId);
      workspaceManager.emitChange(reverted.workspaceId, { type: 'reverted', changeId, path: reverted.relativePath });
      return respond(res, 200, { ok: true, change: reverted }), true;
    }

    // POST /api/workspaces/runs/:runId/revert — Revert entire run
    const revertRunMatch = pathname.match(/^\/api\/workspaces\/runs\/([^/]+)\/revert$/);
    if (req.method === 'POST' && revertRunMatch) {
      const runId = decodeURIComponent(revertRunMatch[1]);
      const report = await workspaceManager.journal.revertRun(runId);
      for (const ch of report.reverted) {
        workspaceManager.emitChange(ch.workspaceId, { type: 'reverted', changeId: ch.changeId, path: ch.relativePath });
      }
      return respond(res, report.ok ? 200 : 207, report), true;
    }

    // POST /api/workspaces/runs/:runId/agents/:agentId/revert — Revert agent's changes
    const revertAgentMatch = pathname.match(/^\/api\/workspaces\/runs\/([^/]+)\/agents\/([^/]+)\/revert$/);
    if (req.method === 'POST' && revertAgentMatch) {
      const runId = decodeURIComponent(revertAgentMatch[1]);
      const agentId = decodeURIComponent(revertAgentMatch[2]);
      const report = await workspaceManager.journal.revertAgentChanges(runId, agentId);
      for (const ch of report.reverted) {
        workspaceManager.emitChange(ch.workspaceId, { type: 'reverted', changeId: ch.changeId, path: ch.relativePath });
      }
      return respond(res, report.ok ? 200 : 207, report), true;
    }

    // POST /api/workspaces/agent-run — Multi-turn SSE agentic tool-calling loop over mounted workspaces
    if (req.method === 'POST' && pathname === '/api/workspaces/agent-run') {
      const body = await readJsonBody(req);
      const messages = Array.isArray(body?.messages) ? body.messages : [];
      const workspaceIds = Array.isArray(body?.workspaceIds) ? body.workspaceIds : [];
      const modelId = body?.modelId || null;
      const runId = body?.runId || `ws-run-${Date.now()}-${randomUUID().slice(0, 6)}`;
      const maxTurns = Math.min(25, Math.max(1, Number(body?.maxTurns) || 16));

      if (messages.length === 0) {
        return respond(res, 400, { error: 'messages array is required' }), true;
      }

      const resolvedLlm = resolveActiveLlmAdapter({ modelId, modelManager, secretsVault });
      if (!resolvedLlm) {
        return respond(res, 400, {
          error: 'No configured LLM provider key found for workspace agent execution. Configure a provider key in API & LLM Keys.',
          code: 'MISSING_LLM_KEY',
        }), true;
      }

      startSse(res);
      const abortCtrl = new AbortController();
      req.on('close', () => {
        if (!res.writableEnded) {
          abortCtrl.abort(new Error('Client disconnected'));
          workspaceManager.approvalGate.cancelRunApprovals(runId, 'Client disconnected');
          workspaceManager.lockManager.releaseRun(runId);
        }
      });

      const activeContext = await workspaceManager.buildActiveContext(workspaceIds);
      const systemPrompt = [
        'You are EvoHarness operating autonomously with direct access to Mounted Workspaces on the user\'s computer via the inbuilt local-workspace-fs skill.',
        'ITERATIVE EXECUTION WORKFLOW:',
        '1. Inspect the folder structure and read every relevant file first using `workspace_list_dir`, `workspace_glob`, `workspace_grep`, and `workspace_read_file`.',
        '2. Plan your changes carefully, then execute them step-by-step using `workspace_edit_file` (preferred for existing files), `workspace_write_file` (for new files or full rewrites), `workspace_mkdir`, `workspace_move`, or `workspace_delete`.',
        '3. Always pass the exact `hash` returned by `workspace_read_file` as `expectedHash` to `workspace_edit_file` or `workspace_write_file`.',
        '4. After modifying files, iterate and verify your work (re-read changed files or call `workspace_get_changes` if needed) to confirm there are no syntax errors, missing imports, or incomplete edits.',
        '5. If any tool call returns an error (such as `STALE_FILE_HASH`, `EDIT_TEXT_AMBIGUOUS`, `EDIT_TEXT_NOT_FOUND`, or `FILE_NOT_FOUND`), read the error, fix your approach, and retry automatically.',
        '6. If a tool returns `approved: false` with a user rejection reason, DO NOT repeat the exact same rejected action; adapt to the user feedback or explain cleanly.',
        '7. If a workspace is read-only and a mutation is blocked with `WORKSPACE_READ_ONLY`, explain clearly why it could not be modified.',
        '8. Finish ONLY after the task is genuinely completed on disk, with a concise, factual summary of exact relative paths read, created, edited, or deleted (never claim a file was written unless the tool returned `approved: true`).',
        '',
        activeContext,
      ].join('\n');

      const convo = messages.map((m) => ({
        role: m.role === 'system' ? 'user' : m.role,
        content: String(m.content || ''),
      }));

      sendSse(res, 'run_started', {
        runId,
        providerId: resolvedLlm.providerId,
        model: resolvedLlm.model,
        workspaceIds,
      }, secretsVault);

      // Forward workspace approval events for this run directly into this SSE stream as well
      const onApprovalReq = (payload) => {
        if (payload.runId === runId) {
          sendSse(res, 'approval_required', payload, secretsVault);
        }
      };
      const onApprovalRes = (payload) => {
        if (payload.runId === runId) {
          sendSse(res, 'approval_resolved', payload, secretsVault);
        }
      };
      workspaceManager.approvalGate.on('approval_required', onApprovalReq);
      workspaceManager.approvalGate.on('approval_resolved', onApprovalRes);

      try {
        let finalReply = '';
        for (let turn = 0; turn < maxTurns; turn++) {
          if (abortCtrl.signal.aborted) break;
          sendSse(res, 'iteration', { runId, turn: turn + 1, maxTurns }, secretsVault);
          const gen = await resolvedLlm.adapter.generate(
            {
              model: resolvedLlm.model,
              systemPrompt,
              messages: convo,
              tools: WORKSPACE_TOOL_DEFINITIONS,
              temperature: 0.2,
            },
            { signal: abortCtrl.signal }
          );

          const text = gen.text || '';
          const toolCalls = Array.isArray(gen.toolCalls) ? gen.toolCalls : [];

          if (text) {
            finalReply = text;
            sendSse(res, 'assistant_text', { turn, text }, secretsVault);
          }

          if (toolCalls.length === 0) {
            break;
          }

          convo.push({
            role: 'assistant',
            content: text,
            toolCalls,
          });

          for (const tc of toolCalls) {
            if (abortCtrl.signal.aborted) break;
            sendSse(res, 'tool_call', {
              runId,
              turn,
              id: tc.id,
              name: tc.name,
              arguments: tc.arguments || {},
            }, secretsVault);

            let toolResult;
            try {
              toolResult = await workspaceManager.toolExecutor.execute(tc.name, tc.arguments || {}, {
                runId,
                agentId: 'workspace-worker-1',
                agentRole: 'Execution Worker',
                signal: abortCtrl.signal,
              });
            } catch (err) {
              toolResult = {
                ok: false,
                error: err?.message || String(err),
                code: err?.code || 'TOOL_ERROR',
              };
            }

            sendSse(res, 'tool_result', {
              runId,
              turn,
              id: tc.id,
              name: tc.name,
              result: toolResult,
            }, secretsVault);

            convo.push({
              role: 'tool',
              name: tc.name,
              toolCallId: tc.id,
              content: JSON.stringify(toolResult),
            });
          }
        }

        const changes = workspaceManager.journal.list({ runId });
        let auditVerdict = null;
        if (auditor && changes.some((c) => c.status === 'applied')) {
          try {
            auditVerdict = auditor.evaluateVerdict({
              objective: String(messages[messages.length - 1]?.content || ''),
              aggregatedOutputs: { runId, summary: finalReply },
              tasks: [{ taskId: 'workspace-run', status: 'completed', result: { summary: finalReply } }],
              workspaceChanges: changes,
              workspaceManager,
            });
          } catch {
            auditVerdict = null;
          }
        }

        sendSse(res, 'done', {
          runId,
          reply: finalReply,
          changesCount: changes.length,
          appliedCount: changes.filter((c) => c.status === 'applied').length,
          changes,
          auditVerdict,
        }, secretsVault);
      } catch (err) {
        sendSse(res, 'error', {
          runId,
          error: err?.message || String(err),
          code: err?.code || 'AGENT_RUN_ERROR',
        }, secretsVault);
      } finally {
        workspaceManager.approvalGate.removeListener('approval_required', onApprovalReq);
        workspaceManager.approvalGate.removeListener('approval_resolved', onApprovalRes);
        workspaceManager.lockManager.releaseRun(runId);
        if (auditLogPath) {
          // Recorded via approval gate & auditor already
        }
        if (!res.writableEnded) res.end();
      }
      return true;
    }

    // --- Single Workspace Routes (/api/workspaces/:id/...) ---
    const subMatch = pathname.match(/^\/api\/workspaces\/([^/]+)(?:\/(tree|file|glob|grep))?$/);
    if (subMatch) {
      const workspaceId = decodeURIComponent(subMatch[1]);
      const action = subMatch[2] || null;
      const mount = workspaceManager.getMount(workspaceId);
      const adapter = workspaceManager.getAdapter(workspaceId);
      if (!mount || !adapter) {
        return respond(res, 404, { error: `Workspace "${workspaceId}" not found.`, code: 'WORKSPACE_NOT_FOUND' }), true;
      }

      if (!action && req.method === 'GET') {
        return respond(res, 200, {
          ok: true,
          workspace: mount,
          activeLocks: workspaceManager.lockManager.getActiveLocks(workspaceId),
          statusMap: workspaceManager.journal.getStatusMap({ workspaceId }),
        }), true;
      }

      if (!action && req.method === 'PATCH') {
        const body = await readJsonBody(req);
        const updated = workspaceManager.updateMount(workspaceId, body);
        return respond(res, 200, { ok: true, workspace: updated }), true;
      }

      if (!action && req.method === 'DELETE') {
        const result = workspaceManager.unmountWorkspace(workspaceId);
        return respond(res, result.ok ? 200 : 404, result), true;
      }

      if (action === 'tree' && req.method === 'GET') {
        const relPath = reqUrl.searchParams.get('path') || '.';
        const depth = Math.min(5, Math.max(1, Number(reqUrl.searchParams.get('depth')) || 3));
        const includeHidden = reqUrl.searchParams.get('includeHidden') === '1';
        const runId = reqUrl.searchParams.get('runId') || null;
        const tree = await adapter.listDir(mount, relPath, { depth, includeHidden });
        const statusMap = workspaceManager.journal.getStatusMap({ workspaceId, runId });
        const activeLocks = workspaceManager.lockManager.getActiveLocks(workspaceId);
        return respond(res, 200, { ok: true, workspaceId, ...tree, statusMap, activeLocks }), true;
      }

      if (action === 'file' && req.method === 'GET') {
        const relPath = reqUrl.searchParams.get('path') || '';
        if (!relPath) return respond(res, 400, { error: 'Query parameter "path" is required.' }), true;
        const startLine = reqUrl.searchParams.get('startLine') ? Number(reqUrl.searchParams.get('startLine')) : undefined;
        const endLine = reqUrl.searchParams.get('endLine') ? Number(reqUrl.searchParams.get('endLine')) : undefined;
        const fileData = await adapter.readFile(mount, relPath, { startLine, endLine });
        const changes = workspaceManager.journal.list({ workspaceId }).filter((c) => c.relativePath === fileData.path);
        return respond(res, 200, {
          ok: true,
          workspaceId,
          ...fileData,
          latestChange: changes.length > 0 ? changes[changes.length - 1] : null,
        }), true;
      }

      if (action === 'glob' && req.method === 'GET') {
        const pattern = reqUrl.searchParams.get('pattern') || '**/*';
        const cwd = reqUrl.searchParams.get('cwd') || '.';
        const data = await adapter.glob(mount, pattern, { cwd });
        return respond(res, 200, { ok: true, workspaceId, ...data }), true;
      }

      if (action === 'grep' && req.method === 'GET') {
        const query = reqUrl.searchParams.get('q') || '';
        const relPath = reqUrl.searchParams.get('path') || '.';
        const isRegex = reqUrl.searchParams.get('regex') === '1';
        const caseSensitive = reqUrl.searchParams.get('caseSensitive') === '1';
        const data = await adapter.grep(mount, query, { path: relPath, isRegex, caseSensitive });
        return respond(res, 200, { ok: true, workspaceId, ...data }), true;
      }
    }

    return respond(res, 404, { error: `Unknown workspace endpoint: ${req.method} ${pathname}` }), true;
  } catch (err) {
    const status = err instanceof WorkspaceError ? err.statusCode : (err?.statusCode || 500);
    return respond(res, status, {
      ok: false,
      error: err?.message || 'Workspace request failed',
      code: err?.code || 'WORKSPACE_ERROR',
      ...(err?.details ? { details: err.details } : {}),
    }), true;
  }
}
