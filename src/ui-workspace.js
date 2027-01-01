// EvoHarness Mounted Workspaces Client UI + Browser FSA RPC Executor
// Pure-white light-mode panel integrating with EvoHarness chat composer, dashboard, and live SSE.

const IDB_NAME = 'evoharness-workspaces-db';
const IDB_STORE = 'handles';
const CLIENT_ID = `tab-${Math.random().toString(36).slice(2, 10)}`;

const state = {
  isServerless: false,
  mounts: [],
  attachedIds: new Set(),
  activeMountId: null,
  drawerOpen: false,
  activeTab: 'files', // 'files' | 'changes' | 'approvals'
  treeEntries: [],
  statusMap: {},
  activeLocks: [],
  selectedFile: null, // { path, content, hash, isBinary, mimeType, latestChange }
  changes: [],
  approvals: [],
  handles: new Map(), // handleKey -> FileSystemDirectoryHandle
  eventSource: null,
  currentRunId: null,
  inlineCards: new Map(), // changeId -> DOM element
  showDiffInViewer: false,
};

function h(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k === 'class') node.className = String(v);
    else if (k === 'style' && typeof v === 'object') Object.assign(node.style, v);
    else if (k.startsWith('on') && typeof v === 'function') node.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'dataset' && typeof v === 'object') Object.assign(node.dataset, v);
    else node.setAttribute(k, v === true ? '' : String(v));
  }
  for (const c of children.flat()) {
    if (c === null || c === undefined || c === false) continue;
    node.appendChild(typeof c === 'string' || typeof c === 'number' ? document.createTextNode(String(c)) : c);
  }
  return node;
}

function folderSvg(size = 15) {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('width', String(size));
  svg.setAttribute('height', String(size));
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '2');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  const p = document.createElementNS(ns, 'path');
  p.setAttribute('d', 'M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z');
  svg.appendChild(p);
  return svg;
}

function fileSvg(size = 14) {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('width', String(size));
  svg.setAttribute('height', String(size));
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '2');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  const p = document.createElementNS(ns, 'path');
  p.setAttribute('d', 'M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z');
  const l = document.createElementNS(ns, 'polyline');
  l.setAttribute('points', '14 2 14 8 20 8');
  svg.appendChild(p);
  svg.appendChild(l);
  return svg;
}

// ---------------------------------------------------------------------------
// IndexedDB Persistence for Browser File System Access API Handles
// ---------------------------------------------------------------------------
function openHandlesDb() {
  return new Promise((resolve, reject) => {
    if (!window.indexedDB) return reject(new Error('IndexedDB unavailable'));
    const req = indexedDB.open(IDB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(IDB_STORE)) {
        db.createObjectStore(IDB_STORE);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function saveFsaHandle(key, handle) {
  const db = await openHandlesDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(IDB_STORE, 'readwrite');
    tx.objectStore(IDB_STORE).put(handle, key);
    tx.oncomplete = () => resolve(true);
    tx.onerror = () => reject(tx.error);
  });
}

async function loadAllFsaHandles() {
  try {
    const db = await openHandlesDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const store = tx.objectStore(IDB_STORE);
      const out = new Map();
      const cursorReq = store.openCursor();
      cursorReq.onsuccess = () => {
        const cursor = cursorReq.result;
        if (cursor) {
          out.set(String(cursor.key), cursor.value);
          cursor.continue();
        } else {
          resolve(out);
        }
      };
      cursorReq.onerror = () => reject(cursorReq.error);
    });
  } catch {
    return new Map();
  }
}

async function sha256Browser(text) {
  const enc = new TextEncoder().encode(String(text ?? ''));
  const digest = await crypto.subtle.digest('SHA-256', enc);
  return Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, '0')).join('');
}

function splitRelParts(relPath) {
  const norm = String(relPath || '').replace(/\\/g, '/').replace(/^\.\//, '').replace(/\/+$/, '');
  if (!norm || norm === '.') return [];
  const parts = norm.split('/').filter(Boolean);
  for (const p of parts) {
    if (p === '..' || p.includes('\0') || p.includes(':')) {
      throw new Error(`Unsafe relative path: ${relPath}`);
    }
  }
  return parts;
}

async function getDirHandle(rootHandle, parts, create = false) {
  let cur = rootHandle;
  for (const p of parts) {
    cur = await cur.getDirectoryHandle(p, { create });
  }
  return cur;
}

async function executeBrowserFsaMethod(handleKey, method, args = {}) {
  const root = state.handles.get(handleKey);
  if (!root) {
    throw Object.assign(new Error('Folder handle not available in this browser tab.'), { code: 'HANDLE_MISSING' });
  }
  const perm = await root.queryPermission({ mode: 'readwrite' });
  if (perm !== 'granted') {
    throw Object.assign(new Error('Folder permission needs reconnection. Click "Reconnect Permission" in the Workspace drawer.'), { code: 'PERMISSION_REQUIRED' });
  }

  if (method === 'listDir') {
    const rel = args.relativePath || '.';
    const depth = args.options?.depth ?? 2;
    const includeHidden = Boolean(args.options?.includeHidden);
    const maxEntries = args.options?.maxEntries ?? 500;
    const baseParts = splitRelParts(rel);
    const baseDir = await getDirHandle(root, baseParts, false);
    const entries = [];
    const ignoreSet = new Set(['node_modules', '.git', 'dist', '.next', '.evoharness-trash', '.evoharness']);

    const walk = async (dir, prefix, d) => {
      if (entries.length >= maxEntries) return;
      for await (const [name, entry] of dir.entries()) {
        if (entries.length >= maxEntries) return;
        if (ignoreSet.has(name)) continue;
        if (!includeHidden && name.startsWith('.') && name !== '.env.example') continue;
        const childRel = prefix === '.' ? name : `${prefix}/${name}`;
        entries.push({
          path: childRel,
          name,
          type: entry.kind === 'directory' ? 'directory' : 'file',
          size: 0,
          mtimeMs: Date.now(),
          isBinary: false,
          mimeType: entry.kind === 'directory' ? 'inode/directory' : 'text/plain',
        });
        if (entry.kind === 'directory' && d < depth) {
          await walk(entry, childRel, d + 1);
        }
      }
    };
    await walk(baseDir, rel, 1);
    entries.sort((a, b) => (a.type !== b.type ? (a.type === 'directory' ? -1 : 1) : a.path.localeCompare(b.path)));
    return { path: rel, entries, total: entries.length, truncated: entries.length >= maxEntries };
  }

  if (method === 'readFile' || method === 'readRawForSnapshot' || method === 'stat') {
    const parts = splitRelParts(args.relativePath);
    if (parts.length === 0) throw new Error('Path required');
    const fileName = parts.pop();
    const dir = await getDirHandle(root, parts, false);
    let fh;
    try {
      fh = await dir.getFileHandle(fileName, { create: false });
    } catch {
      if (method === 'readRawForSnapshot') {
        return { exists: false, buffer: null, text: null, hash: null, isBinary: false, type: null };
      }
      throw Object.assign(new Error(`File not found: ${args.relativePath}`), { code: 'FILE_NOT_FOUND' });
    }
    const file = await fh.getFile();
    const text = await file.text();
    const hash = await sha256Browser(text);
    if (method === 'stat') {
      return { path: args.relativePath, name: fileName, type: 'file', size: file.size, mtimeMs: file.lastModified, hash, isBinary: false, mimeType: file.type || 'text/plain' };
    }
    if (method === 'readRawForSnapshot') {
      return { exists: true, buffer: null, text, hash, isBinary: false, type: 'file' };
    }
    const lines = text.split(/\r?\n/);
    const sLine = args.options?.startLine ? Math.max(1, Number(args.options.startLine)) : 1;
    const eLine = args.options?.endLine ? Math.min(lines.length, Number(args.options.endLine)) : Math.min(lines.length, sLine + 499);
    return {
      path: args.relativePath,
      content: lines.slice(sLine - 1, eLine).join('\n'),
      startLine: sLine,
      endLine: eLine,
      totalLines: lines.length,
      truncated: sLine > 1 || eLine < lines.length,
      hash,
      size: file.size,
      isBinary: false,
      mimeType: file.type || 'text/plain',
    };
  }

  if (method === 'writeFile') {
    const parts = splitRelParts(args.relativePath);
    const fileName = parts.pop();
    const dir = await getDirHandle(root, parts, args.options?.createDirs !== false);
    const fh = await dir.getFileHandle(fileName, { create: true });
    const content = String(args.content ?? '');
    const writable = await fh.createWritable();
    await writable.write(content);
    await writable.close();
    return { ok: true, path: args.relativePath, hash: await sha256Browser(content), size: content.length };
  }

  if (method === 'editFile') {
    const parts = splitRelParts(args.relativePath);
    const fileName = parts.pop();
    const dir = await getDirHandle(root, parts, false);
    const fh = await dir.getFileHandle(fileName, { create: false });
    const file = await fh.getFile();
    let text = await file.text();
    const beforeHash = await sha256Browser(text);
    for (const edit of args.edits || []) {
      const idx = text.indexOf(edit.oldText);
      if (idx === -1) throw new Error(`oldText not found in ${args.relativePath}`);
      if (text.indexOf(edit.oldText, idx + 1) !== -1) throw new Error(`oldText is ambiguous in ${args.relativePath}`);
      text = text.slice(0, idx) + edit.newText + text.slice(idx + edit.oldText.length);
    }
    const writable = await fh.createWritable();
    await writable.write(text);
    await writable.close();
    return { ok: true, path: args.relativePath, beforeHash, hash: await sha256Browser(text), size: text.length };
  }

  if (method === 'mkdir') {
    await getDirHandle(root, splitRelParts(args.relativePath), true);
    return { ok: true, path: args.relativePath };
  }

  if (method === 'delete') {
    const parts = splitRelParts(args.relativePath);
    const targetName = parts.pop();
    const dir = await getDirHandle(root, parts, false);
    await dir.removeEntry(targetName, { recursive: Boolean(args.options?.recursive) });
    return { ok: true, path: args.relativePath, deleted: true };
  }

  if (method === 'glob') {
    const res = await executeBrowserFsaMethod(handleKey, 'listDir', { relativePath: args.options?.cwd || '.', options: { depth: 5 } });
    const pat = String(args.pattern || '**/*').replace(/\*\*/g, '.*').replace(/\*/g, '[^/]*');
    const re = new RegExp(`^${pat}$`, 'i');
    return { pattern: args.pattern, matches: res.entries.filter((e) => re.test(e.path)).map((e) => e.path), truncated: false };
  }

  if (method === 'grep') {
    const res = await executeBrowserFsaMethod(handleKey, 'listDir', { relativePath: args.options?.path || '.', options: { depth: 5 } });
    const q = String(args.query || '');
    const matches = [];
    for (const e of res.entries.filter((x) => x.type === 'file')) {
      if (matches.length >= (args.options?.maxMatches || 100)) break;
      try {
        const f = await executeBrowserFsaMethod(handleKey, 'readFile', { relativePath: e.path });
        const lines = String(f.content || '').split(/\r?\n/);
        lines.forEach((line, i) => {
          if (line.toLowerCase().includes(q.toLowerCase())) {
            matches.push({ path: e.path, line: i + 1, text: line.slice(0, 300) });
          }
        });
      } catch {
        // skip unreadable file
      }
    }
    return { query: q, matches, total: matches.length, truncated: false };
  }

  throw new Error(`Unsupported Browser FSA RPC method: ${method}`);
}

// ---------------------------------------------------------------------------
// API Helpers
// ---------------------------------------------------------------------------
async function api(url, opts = {}) {
  const res = await fetch(url, {
    headers: { 'Content-Type': 'application/json', ...(opts.headers || {}) },
    ...opts,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data;
}

async function refreshWorkspaces() {
  try {
    const data = await api('/api/workspaces');
    state.isServerless = Boolean(data.isServerless);
    state.mounts = data.mounts || [];
    if (!state.activeMountId && state.mounts.length > 0) {
      state.activeMountId = state.mounts[0].id;
    }
    if (state.activeMountId && !state.mounts.some((m) => m.id === state.activeMountId)) {
      state.activeMountId = state.mounts[0]?.id || null;
    }
    // Check persisted browser-fsa handles permissions
    for (const m of state.mounts) {
      if (m.adapter === 'browser-fsa') {
        const handle = state.handles.get(m.rootPath);
        if (!handle) {
          m.status = 'permission-required';
        } else {
          try {
            const perm = await handle.queryPermission({ mode: 'readwrite' });
            m.status = perm === 'granted' ? 'connected' : 'permission-required';
          } catch {
            m.status = 'permission-required';
          }
        }
      }
    }
  } catch {
    // Non-fatal startup fetch
  }
  renderComposerChips();
  renderFolderButtonBadge();
  renderDashboardCard();
  if (state.drawerOpen) renderDrawer();
}

async function refreshApprovals() {
  try {
    const data = await api('/api/workspaces/approvals');
    state.approvals = data.approvals || [];
  } catch {
    state.approvals = [];
  }
  renderFolderButtonBadge();
  if (state.drawerOpen) renderDrawer();
}

async function refreshChanges() {
  try {
    const q = state.activeMountId ? `?workspaceId=${encodeURIComponent(state.activeMountId)}` : '';
    const data = await api(`/api/workspaces/changes${q}`);
    state.changes = data.changes || [];
  } catch {
    state.changes = [];
  }
  if (state.drawerOpen && state.activeTab === 'changes') renderDrawerBody();
}

async function refreshTree() {
  if (!state.activeMountId || !state.mounts.some((m) => m.id === state.activeMountId)) {
    state.activeMountId = state.mounts[0]?.id || null;
  }
  if (!state.activeMountId) {
    state.treeEntries = [];
    state.statusMap = {};
    state.activeLocks = [];
    if (state.drawerOpen && state.activeTab === 'files') renderDrawerBody();
    return;
  }
  try {
    const data = await api(`/api/workspaces/${encodeURIComponent(state.activeMountId)}/tree?depth=3`);
    state.treeEntries = data.entries || [];
    state.statusMap = data.statusMap || {};
    state.activeLocks = data.activeLocks || [];
  } catch (err) {
    state.treeEntries = [];
    state.statusMap = {};
    state.activeLocks = [];
    if (String(err.message || '').toLowerCase().includes('not found')) {
      state.activeMountId = null;
      await refreshWorkspaces();
    } else {
      console.warn('Workspace tree load error:', err.message);
    }
  }
  if (state.drawerOpen && state.activeTab === 'files') renderDrawerBody();
}

async function openFile(relPath) {
  if (!state.activeMountId) return;
  try {
    const data = await api(`/api/workspaces/${encodeURIComponent(state.activeMountId)}/file?path=${encodeURIComponent(relPath)}`);
    state.selectedFile = data;
    state.showDiffInViewer = Boolean(data.latestChange?.unifiedDiff);
    renderDrawerBody();
  } catch (err) {
    state.selectedFile = { path: relPath, error: err.message };
    renderDrawerBody();
  }
}

// ---------------------------------------------------------------------------
// Diff & Code Rendering
// ---------------------------------------------------------------------------
function renderDiffNode(unifiedDiff) {
  const wrap = h('div', { class: 'ws-diff' });
  const lines = String(unifiedDiff || '').split('\n');
  for (const line of lines) {
    let cls = 'ws-diff-line';
    let gutter = ' ';
    if (line.startsWith('+++') || line.startsWith('---') || line.startsWith('Index:') || line.startsWith('===')) {
      cls += ' meta';
    } else if (line.startsWith('@@')) {
      cls += ' hunk';
    } else if (line.startsWith('+')) {
      cls += ' add';
      gutter = '+';
    } else if (line.startsWith('-')) {
      cls += ' del';
      gutter = '-';
    }
    wrap.appendChild(
      h('div', { class: cls },
        h('span', { class: 'ws-diff-gutter' }, gutter),
        h('span', {}, line.startsWith('+') || line.startsWith('-') ? line.slice(1) : line)
      )
    );
  }
  return wrap;
}

function renderCodeNode(content) {
  const pre = h('pre', { class: 'ws-code' });
  const lines = String(content ?? '').split('\n');
  for (let i = 0; i < lines.length; i++) {
    pre.appendChild(
      h('div', { class: 'ws-code-line' },
        h('span', { class: 'ws-code-num' }, String(i + 1)),
        h('span', {}, lines[i])
      )
    );
  }
  return pre;
}

function renderApprovalCard(item, { inline = false } = {}) {
  const ch = item.change || item;
  const changeId = ch.changeId;
  const card = h('div', { class: 'ws-approval-card', dataset: { changeId } });

  const top = h('div', { class: 'ws-approval-top' },
    h('div', { style: { display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' } },
      h('span', { class: `ws-op-badge ${ch.operation}` }, ch.operation.toUpperCase()),
      h('span', { class: 'ws-agent-pill' }, ch.agentRole || 'Agent'),
      item.hitsSafetyFloor ? h('span', { class: 'ws-op-badge delete' }, 'SAFETY FLOOR') : null
    ),
    h('span', { style: { fontSize: '11px', color: '#64748B' } }, item.workspaceName || '')
  );
  card.appendChild(top);
  card.appendChild(h('div', { class: 'ws-approval-path' }, ch.targetRelativePath ? `${ch.relativePath} → ${ch.targetRelativePath}` : ch.relativePath));
  if (ch.summary) {
    card.appendChild(h('div', { style: { fontSize: '12px', color: '#475569' } }, ch.summary));
  }

  let diffVisible = true;
  let diffEl = null;
  if (ch.unifiedDiff) {
    diffEl = renderDiffNode(ch.unifiedDiff);
    const toggleBtn = h('button', {
      type: 'button',
      class: 'ws-btn',
      style: { alignSelf: 'flex-start', fontSize: '11px', padding: '3px 8px' },
      onclick: () => {
        diffVisible = !diffVisible;
        diffEl.style.display = diffVisible ? 'block' : 'none';
        toggleBtn.textContent = diffVisible ? 'Hide Diff' : 'Show Diff';
      },
    }, 'Hide Diff');
    card.appendChild(toggleBtn);
    card.appendChild(diffEl);
  }

  const rejectInput = h('input', {
    type: 'text',
    class: 'ws-reject-input',
    placeholder: 'Optional feedback if rejecting...',
    'aria-label': 'Rejection feedback',
  });

  const actions = h('div', { class: 'ws-approval-actions' });
  const resolveWith = async (approved, approveAllForRun = false) => {
    actions.querySelectorAll('button').forEach((b) => (b.disabled = true));
    try {
      await api(`/api/workspaces/approvals/${encodeURIComponent(changeId)}/resolve`, {
        method: 'POST',
        body: JSON.stringify({
          approved,
          approveAllForRun,
          reason: approved ? '' : rejectInput.value.trim(),
        }),
      });
      card.classList.add(approved ? 'resolved-approved' : 'resolved-rejected');
      actions.replaceChildren(
        h('span', {
          style: { fontSize: '12px', fontWeight: '600', color: approved ? '#059669' : '#DC2626' },
        }, approved ? (approveAllForRun ? 'Approved (+ Approve All for Run)' : 'Approved & applied') : `Rejected${rejectInput.value.trim() ? `: ${rejectInput.value.trim()}` : ''}`)
      );
      rejectInput.style.display = 'none';
      await Promise.all([refreshApprovals(), refreshChanges(), refreshTree()]);
    } catch (err) {
      actions.querySelectorAll('button').forEach((b) => (b.disabled = false));
      alert(err.message);
    }
  };

  actions.appendChild(h('button', { type: 'button', class: 'ws-btn success', onclick: () => resolveWith(true, false) }, 'Approve'));
  if (ch.operation !== 'delete' && !item.hitsSafetyFloor) {
    actions.appendChild(h('button', { type: 'button', class: 'ws-btn primary', onclick: () => resolveWith(true, true) }, 'Approve All (This Run)'));
  }
  actions.appendChild(h('button', { type: 'button', class: 'ws-btn danger', onclick: () => resolveWith(false, false) }, 'Reject'));
  card.appendChild(rejectInput);
  card.appendChild(actions);

  if (inline) state.inlineCards.set(changeId, card);
  return card;
}

// ---------------------------------------------------------------------------
// Connect Folder Modal (Native Picker + Path Input + Browser FSA)
// ---------------------------------------------------------------------------
function openConnectFolderModal() {
  const existing = document.getElementById('ws-connect-modal');
  if (existing) existing.remove();

  const canFsa = 'showDirectoryPicker' in window;
  const errBox = h('div', { class: 'ws-modal-error', style: { display: 'none' } });
  const pathInput = h('input', {
    type: 'text',
    class: 'ws-input',
    placeholder: navigator.platform.toLowerCase().includes('win') ? 'C:\\Users\\you\\project' : '/home/you/project',
    'aria-label': 'Folder path',
  });
  const modeSel = h('select', { class: 'ws-mount-select', 'aria-label': 'Permission mode' },
    h('option', { value: 'approve-edits', selected: true }, 'Approve Edits (Recommended)'),
    h('option', { value: 'read-only' }, 'Read-Only'),
    h('option', { value: 'autonomous' }, 'Autonomous (Safety Floor Active)')
  );

  const showErr = (msg) => {
    errBox.textContent = msg;
    errBox.style.display = 'block';
  };

  const backdrop = h('div', {
    id: 'ws-connect-modal',
    class: 'ws-modal-backdrop',
    onclick: (e) => {
      if (e.target === backdrop) backdrop.remove();
    },
  });

  const mountNodeFsPath = async (folderPath) => {
    const clean = String(folderPath || '').trim();
    if (!clean) return showErr('Enter an absolute folder path.');
    try {
      const res = await api('/api/workspaces/mount', {
        method: 'POST',
        body: JSON.stringify({ adapter: 'node-fs', rootPath: clean, permissionMode: modeSel.value }),
      });
      state.activeMountId = res.workspace.id;
      state.attachedIds.add(res.workspace.id);
      backdrop.remove();
      await Promise.all([refreshWorkspaces(), refreshTree(), refreshChanges()]);
      openDrawer(res.workspace.id);
    } catch (err) {
      showErr(err.message);
    }
  };

  const mountBrowserFsa = async () => {
    if (!canFsa) {
      return showErr('Direct browser folder access requires Chromium (Chrome/Edge) or running EvoHarness locally.');
    }
    try {
      const dirHandle = await window.showDirectoryPicker({ mode: 'readwrite' });
      const handleKey = `fsa-${dirHandle.name}-${Date.now()}`;
      await saveFsaHandle(handleKey, dirHandle);
      state.handles.set(handleKey, dirHandle);
      const res = await api('/api/workspaces/mount', {
        method: 'POST',
        body: JSON.stringify({
          adapter: 'browser-fsa',
          handleKey,
          name: dirHandle.name,
          permissionMode: modeSel.value,
          ownerClientId: CLIENT_ID,
        }),
      });
      state.activeMountId = res.workspace.id;
      state.attachedIds.add(res.workspace.id);
      backdrop.remove();
      await Promise.all([refreshWorkspaces(), refreshTree()]);
      openDrawer(res.workspace.id);
    } catch (err) {
      if (err?.name !== 'AbortError') showErr(err.message);
    }
  };

  const pickNative = async () => {
    try {
      const res = await api('/api/workspaces/pick-folder', { method: 'POST' });
      if (res.ok && res.path) {
        pathInput.value = res.path;
        await mountNodeFsPath(res.path);
      }
    } catch (err) {
      showErr(err.message);
    }
  };

  const modal = h('div', { class: 'ws-modal' },
    h('div', { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center' } },
      h('h3', {}, 'Connect Folder'),
      h('button', { type: 'button', class: 'ws-btn', onclick: () => backdrop.remove() }, 'Close')
    ),
    h('div', { style: { fontSize: '12.5px', color: '#475569' } },
      state.isServerless
        ? 'Running remotely: select a local folder using your browser\'s File System Access API.'
        : 'Mount a local project folder directly via Node FS or Browser Folder Access.'
    ),
    errBox,
    h('label', { style: { fontSize: '12px', fontWeight: '600', color: '#334155' } }, 'Default Permission Mode'),
    modeSel,
    !state.isServerless
      ? h('div', { style: { display: 'flex', flexDirection: 'column', gap: '8px', paddingTop: '4px' } },
          h('div', { style: { display: 'flex', gap: '8px' } },
            h('button', { type: 'button', class: 'ws-btn primary', onclick: pickNative }, 'Browse Folder (OS Picker)'),
            canFsa ? h('button', { type: 'button', class: 'ws-btn', onclick: mountBrowserFsa }, 'Use Browser Access') : null
          ),
          h('div', { style: { fontSize: '11.5px', color: '#64748B' } }, 'Or enter an absolute path:'),
          h('div', { style: { display: 'flex', gap: '6px' } },
            pathInput,
            h('button', { type: 'button', class: 'ws-btn primary', onclick: () => mountNodeFsPath(pathInput.value) }, 'Mount')
          )
        )
      : h('div', { style: { display: 'flex', flexDirection: 'column', gap: '8px' } },
          h('button', { type: 'button', class: 'ws-btn primary', onclick: mountBrowserFsa }, 'Select Local Folder (Browser FSA)'),
          !canFsa ? h('div', { class: 'ws-banner' }, 'Chrome/Edge required for remote direct folder access.') : null
        )
  );

  backdrop.appendChild(modal);
  document.body.appendChild(backdrop);
}

// ---------------------------------------------------------------------------
// Workspace Slide-Over Drawer
// ---------------------------------------------------------------------------
function ensureDrawer() {
  let drawer = document.getElementById('ws-drawer');
  if (drawer) return drawer;
  drawer = h('aside', { id: 'ws-drawer', class: 'ws-drawer', 'aria-label': 'Mounted Workspaces' });
  document.body.appendChild(drawer);
  return drawer;
}

async function openDrawer(mountId = null) {
  if (mountId) state.activeMountId = mountId;
  state.drawerOpen = true;
  const drawer = ensureDrawer();
  drawer.classList.add('open');
  renderDrawer();
  await refreshWorkspaces();
  await Promise.all([refreshTree(), refreshChanges(), refreshApprovals()]);
}

function closeDrawer() {
  state.drawerOpen = false;
  const drawer = document.getElementById('ws-drawer');
  if (drawer) drawer.classList.remove('open');
}

function renderDrawerBody() {
  const body = document.getElementById('ws-drawer-body');
  if (!body) return;
  body.replaceChildren();

  const activeMount = state.mounts.find((m) => m.id === state.activeMountId) || null;
  if (!activeMount && state.activeTab !== 'approvals') {
    body.appendChild(
      h('div', { class: 'ws-empty' },
        h('div', { style: { fontWeight: '600', color: '#0F172A', marginBottom: '6px' } }, 'No folders mounted yet'),
        h('div', { style: { marginBottom: '12px' } }, 'Connect a local project folder so agents can read, diff, and edit real files safely.'),
        h('button', { type: 'button', class: 'ws-btn primary', onclick: openConnectFolderModal }, 'Connect Folder')
      )
    );
    return;
  }

  if (state.activeTab === 'files') {
    if (state.treeEntries.length === 0) {
      body.appendChild(h('div', { class: 'ws-empty' }, 'Directory is empty or waiting for folder permission.'));
    } else {
      const ul = h('ul', { class: 'ws-tree' });
      const lockMap = new Map(state.activeLocks.map((l) => [l.relativePath, l]));
      for (const entry of state.treeEntries) {
        const depth = entry.path.split('/').length - 1;
        const badge = state.statusMap[entry.path];
        const lock = lockMap.get(entry.path);
        const btn = h('button', {
          type: 'button',
          class: `ws-tree-item ${state.selectedFile?.path === entry.path ? 'selected' : ''}`,
          style: { paddingLeft: `${8 + depth * 14}px` },
          onclick: () => {
            if (entry.type === 'file') openFile(entry.path);
          },
        },
          entry.type === 'directory' ? folderSvg(14) : fileSvg(13),
          h('span', { class: 'ws-tree-name' }, entry.name),
          lock ? h('span', { class: 'ws-lock-pill' }, `locked: ${lock.ownerRole}`) : null,
          badge ? h('span', { class: `ws-status-badge ${badge}` }, badge) : null
        );
        ul.appendChild(h('li', {}, btn));
      }
      body.appendChild(ul);
    }

    if (state.selectedFile) {
      const f = state.selectedFile;
      const headActions = h('div', { style: { display: 'flex', gap: '4px' } });
      if (f.latestChange?.unifiedDiff) {
        headActions.appendChild(
          h('button', {
            type: 'button',
            class: 'ws-btn',
            style: { padding: '2px 7px', fontSize: '11px' },
            onclick: () => {
              state.showDiffInViewer = !state.showDiffInViewer;
              renderDrawerBody();
            },
          }, state.showDiffInViewer ? 'View File' : 'View Diff')
        );
      }
      if (typeof f.content === 'string') {
        headActions.appendChild(
          h('button', {
            type: 'button',
            class: 'ws-btn',
            style: { padding: '2px 7px', fontSize: '11px' },
            onclick: () => navigator.clipboard?.writeText(f.content),
          }, 'Copy')
        );
      }
      const viewer = h('div', { class: 'ws-viewer' },
        h('div', { class: 'ws-viewer-head' },
          h('span', { class: 'ws-viewer-path' }, f.path),
          headActions
        ),
        f.error
          ? h('div', { style: { padding: '12px', color: '#DC2626', fontSize: '12px' } }, f.error)
          : f.isBinary
            ? h('div', { style: { padding: '12px', color: '#64748B', fontSize: '12px' } }, f.message || 'Binary file omitted.')
            : state.showDiffInViewer && f.latestChange?.unifiedDiff
              ? renderDiffNode(f.latestChange.unifiedDiff)
              : renderCodeNode(f.content)
      );
      body.appendChild(viewer);
    }
    return;
  }

  if (state.activeTab === 'approvals') {
    if (state.approvals.length === 0) {
      body.appendChild(h('div', { class: 'ws-empty' }, 'No pending file approvals right now.'));
      return;
    }
    for (const item of state.approvals) {
      body.appendChild(renderApprovalCard(item));
    }
    return;
  }

  if (state.activeTab === 'changes') {
    const appliedRunIds = Array.from(new Set(state.changes.filter((c) => c.status === 'applied').map((c) => c.runId)));
    if (appliedRunIds.length > 0) {
      const topBar = h('div', { style: { display: 'flex', justifyContent: 'flex-end', gap: '6px', marginBottom: '10px' } });
      const latestRunId = appliedRunIds[0];
      topBar.appendChild(
        h('button', {
          type: 'button',
          class: 'ws-btn danger',
          onclick: async () => {
            if (!confirm(`Revert ALL applied file changes from run "${latestRunId}"?`)) return;
            try {
              await api(`/api/workspaces/runs/${encodeURIComponent(latestRunId)}/revert`, { method: 'POST' });
              await Promise.all([refreshChanges(), refreshTree()]);
            } catch (err) {
              alert(err.message);
            }
          },
        }, 'Revert Entire Run')
      );
      body.appendChild(topBar);
    }

    if (state.changes.length === 0) {
      body.appendChild(h('div', { class: 'ws-empty' }, 'No recorded changes yet for this workspace.'));
      return;
    }

    for (const ch of state.changes) {
      const diffWrap = ch.unifiedDiff ? renderDiffNode(ch.unifiedDiff) : null;
      if (diffWrap) diffWrap.style.display = 'none';
      const item = h('div', { class: 'ws-change-item' },
        h('div', { class: 'ws-change-head' },
          h('div', { style: { display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' } },
            h('span', { class: `ws-op-badge ${ch.operation}` }, ch.operation),
            h('span', { class: 'ws-agent-pill' }, ch.agentRole),
            h('span', { style: { fontSize: '11px', fontWeight: '600', color: ch.status === 'applied' ? '#059669' : ch.status === 'reverted' ? '#64748B' : ch.status === 'rejected' ? '#DC2626' : '#B45309' } }, ch.status)
          ),
          h('div', { style: { display: 'flex', gap: '4px' } },
            diffWrap
              ? h('button', {
                  type: 'button',
                  class: 'ws-btn',
                  style: { padding: '2px 7px', fontSize: '11px' },
                  onclick: () => {
                    diffWrap.style.display = diffWrap.style.display === 'none' ? 'block' : 'none';
                  },
                }, 'Diff')
              : null,
            ch.status === 'applied'
              ? h('button', {
                  type: 'button',
                  class: 'ws-btn danger',
                  style: { padding: '2px 7px', fontSize: '11px' },
                  onclick: async () => {
                    try {
                      await api(`/api/workspaces/changes/${encodeURIComponent(ch.changeId)}/revert`, { method: 'POST' });
                      await Promise.all([refreshChanges(), refreshTree()]);
                    } catch (err) {
                      alert(err.message);
                    }
                  },
                }, 'Revert')
              : null
          )
        ),
        h('div', { class: 'ws-approval-path' }, ch.targetRelativePath ? `${ch.relativePath} → ${ch.targetRelativePath}` : ch.relativePath),
        h('div', { style: { fontSize: '11.5px', color: '#64748B' } }, ch.summary || ''),
        diffWrap
      );
      body.appendChild(item);
    }
  }
}

function renderDrawer() {
  const drawer = ensureDrawer();
  drawer.replaceChildren();

  const header = h('div', { class: 'ws-drawer-header' },
    h('div', { class: 'ws-drawer-title' }, folderSvg(17), h('span', {}, 'Workspaces')),
    h('div', { class: 'ws-drawer-actions' },
      h('button', { type: 'button', class: 'ws-btn primary', onclick: openConnectFolderModal }, 'Connect Folder'),
      h('button', { type: 'button', class: 'ws-btn', onclick: closeDrawer, 'aria-label': 'Close workspace drawer' }, '×')
    )
  );
  drawer.appendChild(header);

  const activeMount = state.mounts.find((m) => m.id === state.activeMountId) || null;
  if (state.mounts.length > 0) {
    const sel = h('select', {
      class: 'ws-mount-select',
      'aria-label': 'Active mounted workspace',
      onchange: (e) => {
        state.activeMountId = e.target.value;
        state.selectedFile = null;
        renderDrawer();
        refreshTree();
        refreshChanges();
      },
    },
      ...state.mounts.map((m) => h('option', { value: m.id, selected: m.id === state.activeMountId }, `${m.name} (${m.adapter === 'browser-fsa' ? 'Browser FSA' : 'Local FS'})`))
    );

    const mountBar = h('div', { class: 'ws-mount-bar' },
      h('div', { class: 'ws-mount-row' },
        sel,
        activeMount
          ? h('button', {
              type: 'button',
              class: 'ws-btn',
              onclick: () => {
                if (state.attachedIds.has(activeMount.id)) state.attachedIds.delete(activeMount.id);
                else state.attachedIds.add(activeMount.id);
                renderComposerChips();
                renderDrawer();
              },
            }, activeMount && state.attachedIds.has(activeMount.id) ? 'Attached to Chat' : 'Attach to Chat')
          : null
      )
    );

    if (activeMount) {
      if (activeMount.adapter === 'browser-fsa' && activeMount.status === 'permission-required') {
        mountBar.appendChild(
          h('div', { class: 'ws-banner' },
            h('span', {}, 'Folder permission needed after reload.'),
            h('button', {
              type: 'button',
              class: 'ws-btn primary',
              onclick: async () => {
                const handle = state.handles.get(activeMount.rootPath);
                if (handle) {
                  const res = await handle.requestPermission({ mode: 'readwrite' });
                  if (res === 'granted') {
                    await api(`/api/workspaces/${encodeURIComponent(activeMount.id)}`, {
                      method: 'PATCH',
                      body: JSON.stringify({ status: 'connected', ownerClientId: CLIENT_ID }),
                    });
                    await refreshWorkspaces();
                    await refreshTree();
                  }
                } else {
                  openConnectFolderModal();
                }
              },
            }, 'Reconnect Permission')
          )
        );
      }

      const seg = h('div', { class: 'ws-seg', role: 'group', 'aria-label': 'Permission mode' },
        ...[['read-only', 'Read-Only'], ['approve-edits', 'Approve Edits'], ['autonomous', 'Autonomous']].map(([val, label]) =>
          h('button', {
            type: 'button',
            class: activeMount.permissionMode === val ? 'active' : '',
            onclick: async () => {
              try {
                await api(`/api/workspaces/${encodeURIComponent(activeMount.id)}`, {
                  method: 'PATCH',
                  body: JSON.stringify({ permissionMode: val }),
                });
                await refreshWorkspaces();
              } catch (err) {
                alert(err.message);
              }
            },
          }, label)
        )
      );

      const envCheck = h('input', {
        type: 'checkbox',
        checked: Boolean(activeMount.allowEnvAccess),
        onchange: async (e) => {
          try {
            await api(`/api/workspaces/${encodeURIComponent(activeMount.id)}`, {
              method: 'PATCH',
              body: JSON.stringify({ allowEnvAccess: e.target.checked }),
            });
            await refreshWorkspaces();
          } catch (err) {
            alert(err.message);
          }
        },
      });

      mountBar.appendChild(seg);
      mountBar.appendChild(
        h('div', { class: 'ws-sec-row' },
          h('label', { class: 'ws-sec-toggle' }, envCheck, 'Allow .env & key access'),
          h('button', {
            type: 'button',
            class: 'ws-btn danger',
            style: { padding: '2px 8px', fontSize: '11px' },
            onclick: async () => {
              if (!confirm(`Unmount "${activeMount.name}"? Files on disk will NOT be deleted.`)) return;
              await api(`/api/workspaces/${encodeURIComponent(activeMount.id)}`, { method: 'DELETE' });
              state.attachedIds.delete(activeMount.id);
              state.selectedFile = null;
              await refreshWorkspaces();
              renderDrawer();
            },
          }, 'Unmount folder')
        )
      );
    }

    drawer.appendChild(mountBar);
  }

  const tabs = h('div', { class: 'ws-tabs' },
    h('button', {
      type: 'button',
      class: `ws-tab ${state.activeTab === 'files' ? 'active' : ''}`,
      onclick: () => { state.activeTab = 'files'; renderDrawer(); refreshTree(); },
    }, 'Files'),
    h('button', {
      type: 'button',
      class: `ws-tab ${state.activeTab === 'changes' ? 'active' : ''}`,
      onclick: () => { state.activeTab = 'changes'; renderDrawer(); refreshChanges(); },
    }, 'Changes'),
    h('button', {
      type: 'button',
      class: `ws-tab ${state.activeTab === 'approvals' ? 'active' : ''}`,
      onclick: () => { state.activeTab = 'approvals'; renderDrawer(); refreshApprovals(); },
    }, 'Approvals', state.approvals.length > 0 ? h('span', { class: 'ws-badge-count warn' }, String(state.approvals.length)) : null)
  );
  drawer.appendChild(tabs);

  const body = h('div', { id: 'ws-drawer-body', class: 'ws-drawer-body' });
  drawer.appendChild(body);
  renderDrawerBody();
}

// ---------------------------------------------------------------------------
// Chat Composer Folder Button & Attached Chips
// ---------------------------------------------------------------------------
function renderFolderButtonBadge() {
  const btn = document.getElementById('ws-composer-btn');
  if (!btn) return;
  const old = btn.querySelector('.ws-badge-count');
  if (old) old.remove();
  if (state.approvals.length > 0) {
    btn.appendChild(h('span', { class: 'ws-badge-count warn' }, String(state.approvals.length)));
  } else if (state.attachedIds.size > 0) {
    btn.appendChild(h('span', { class: 'ws-badge-count' }, String(state.attachedIds.size)));
  }
}

function renderComposerChips() {
  const bar = document.getElementById('ws-attached-chips');
  if (!bar) return;
  bar.replaceChildren();
  for (const id of state.attachedIds) {
    const m = state.mounts.find((x) => x.id === id);
    if (!m) continue;
    const modeLabel = m.permissionMode === 'read-only' ? 'Read-Only' : m.permissionMode === 'autonomous' ? 'Autonomous' : 'Approve Edits';
    const adapterLabel = m.adapter === 'browser-fsa' ? 'Browser FSA' : 'Local FS';
    const chip = h('div', {
      class: 'ws-chip',
      role: 'button',
      tabindex: '0',
      onclick: (e) => {
        if (e.target.closest('.ws-chip-x')) return;
        openDrawer(m.id);
      },
    },
      folderSvg(13),
      h('span', {}, m.name),
      h('span', { class: 'ws-chip-meta' }, `· ${modeLabel} · ${adapterLabel}`),
      h('button', {
        type: 'button',
        class: 'ws-chip-x',
        'aria-label': `Detach ${m.name}`,
        onclick: (e) => {
          e.stopPropagation();
          state.attachedIds.delete(id);
          renderComposerChips();
          renderFolderButtonBadge();
          if (state.drawerOpen) renderDrawer();
        },
      }, '×')
    );
    bar.appendChild(chip);
  }
}

function injectComposerControls() {
  const composerLeft = document.querySelector('.composer-left');
  if (composerLeft && !document.getElementById('ws-composer-btn')) {
    const btn = h('button', {
      type: 'button',
      id: 'ws-composer-btn',
      class: 'secondary ws-trigger-btn',
      'data-tooltip': 'Connect or browse mounted folders',
      onclick: () => openDrawer(),
    }, folderSvg(14), h('span', {}, 'Folder'));
    composerLeft.insertBefore(btn, composerLeft.firstChild);
  }

  const chatInput = document.getElementById('chat-input');
  if (chatInput && !document.getElementById('ws-attached-chips')) {
    const bar = h('div', { id: 'ws-attached-chips', class: 'ws-chips-bar' });
    chatInput.parentNode.insertBefore(bar, chatInput);
  }
}

function renderDashboardCard() {
  const grid = document.getElementById('dash-resources-body');
  if (!grid) return;
  let card = document.getElementById('dash-workspaces-row');
  if (!card) {
    const ul = grid.querySelector('.resource-list') || grid;
    card = h('li', { id: 'dash-workspaces-row', class: 'resource-item-row' });
    const btn = h('button', {
      type: 'button',
      class: 'resource-main-btn dash-interactive',
      onclick: () => openDrawer(),
    },
      h('span', { class: 'resource-left' }, folderSvg(16), h('span', {}, 'Mounted Workspaces')),
      h('span', { id: 'dash-ws-detail', class: 'resource-right', style: { color: '#2563EB' } }, '0 folders')
    );
    card.appendChild(btn);
    ul.appendChild(card);
  }
  const detail = document.getElementById('dash-ws-detail');
  if (detail) {
    const n = state.mounts.length;
    const p = state.approvals.length;
    detail.textContent = p > 0 ? `${n} folder${n === 1 ? '' : 's'} · ${p} pending` : `${n} folder${n === 1 ? '' : 's'}`;
  }
}

function injectSidebarNav() {
  const nav = document.getElementById('nav-tabs');
  if (!nav || document.getElementById('nav-workspaces-btn')) return;
  const btn = h('button', {
    type: 'button',
    id: 'nav-workspaces-btn',
    class: 'nav-item',
    onclick: () => openDrawer(),
  },
    h('span', { class: 'nav-icon' }, folderSvg(16)),
    h('span', { class: 'nav-label' }, 'Workspaces')
  );
  const chatBtn = nav.querySelector('button[data-view="chat"]');
  if (chatBtn && chatBtn.nextSibling) nav.insertBefore(btn, chatBtn.nextSibling);
  else nav.appendChild(btn);
}

// ---------------------------------------------------------------------------
// SSE Subscription for Live File Changes, Approvals, and Browser FSA RPC
// ---------------------------------------------------------------------------
function connectEvents() {
  if (state.eventSource) {
    try { state.eventSource.close(); } catch { /* ignore */ }
  }
  const es = new EventSource(`/api/workspaces/events?clientId=${encodeURIComponent(CLIENT_ID)}`);
  state.eventSource = es;

  es.addEventListener('workspace:file_changed', () => {
    refreshTree();
    refreshChanges();
  });
  es.addEventListener('workspace:mounted', () => refreshWorkspaces());
  es.addEventListener('workspace:updated', () => refreshWorkspaces());
  es.addEventListener('workspace:unmounted', () => refreshWorkspaces());
  es.addEventListener('workspace:approval_required', () => refreshApprovals());
  es.addEventListener('workspace:approval_resolved', () => {
    refreshApprovals();
    refreshChanges();
    refreshTree();
  });

  es.addEventListener('workspace:rpc_request', async (e) => {
    try {
      const req = JSON.parse(e.data);
      let payload;
      try {
        const result = await executeBrowserFsaMethod(req.handleKey, req.method, req.args);
        payload = { result };
      } catch (err) {
        payload = { error: { code: err.code || 'BROWSER_FSA_ERROR', message: err.message } };
      }
      await fetch(`/api/workspaces/rpc/${encodeURIComponent(req.rpcId)}/response`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
    } catch {
      // ignore malformed event
    }
  });
}

// ---------------------------------------------------------------------------
// Streaming Workspace Agent Execution Hook for Chat
// ---------------------------------------------------------------------------
async function runAttachedWorkspaceChat({ messages, modelId, pendingBubble, onDone }) {
  const workspaceIds = Array.from(state.attachedIds);
  pendingBubble.className = 'msg-bubble';
  pendingBubble.removeAttribute('role');
  pendingBubble.removeAttribute('aria-live');
  const bodyEl = pendingBubble;
  bodyEl.replaceChildren();
  const traceRow = h('div', { style: { display: 'flex', flexWrap: 'wrap', marginBottom: '6px' } });
  const approvalsHost = h('div', {});
  const textEl = h('div', { style: { whiteSpace: 'pre-wrap', lineHeight: '1.55' } }, 'Working with mounted folder...');
  bodyEl.appendChild(traceRow);
  bodyEl.appendChild(approvalsHost);
  bodyEl.appendChild(textEl);

  const pillsByCallId = new Map();
  let finalText = '';

  const res = await fetch('/api/workspaces/agent-run', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ modelId, messages, workspaceIds }),
  });

  if (!res.ok) {
    const errData = await res.json().catch(() => ({}));
    textEl.textContent = errData.error || `Workspace agent error (${res.status})`;
    onDone?.(textEl.textContent);
    return;
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder('utf8');
  let buffer = '';
  let currentEvent = 'message';

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split(/\r?\n/);
    buffer = lines.pop() || '';
    for (const rawLine of lines) {
      if (!rawLine.trim()) {
        currentEvent = 'message';
        continue;
      }
      if (rawLine.startsWith('event:')) {
        currentEvent = rawLine.slice(6).trim();
      } else if (rawLine.startsWith('data:')) {
        const jsonStr = rawLine.slice(5).trim();
        if (!jsonStr) continue;
        let data;
        try { data = JSON.parse(jsonStr); } catch { continue; }

        if (currentEvent === 'run_started') {
          state.currentRunId = data.runId;
          textEl.textContent = `Connected (${data.providerId || 'LLM'} · ${data.model || 'default'}) — starting task...`;
        } else if (currentEvent === 'iteration') {
          if (!finalText) {
            textEl.textContent = `Working on mounted folder (step ${data.turn}/${data.maxTurns})...`;
          }
        } else if (currentEvent === 'tool_call') {
          const pill = h('span', { class: 'ws-tool-pill' }, `${data.name}(${data.arguments?.path || data.arguments?.pattern || data.arguments?.query || ''})`);
          pillsByCallId.set(data.id, pill);
          traceRow.appendChild(pill);
        } else if (currentEvent === 'tool_result') {
          const pill = pillsByCallId.get(data.id);
          if (pill) {
            const ok = data.result?.ok !== false && data.result?.approved !== false;
            pill.classList.add(ok ? 'ok' : 'err');
          }
          refreshTree();
        } else if (currentEvent === 'approval_required') {
          approvalsHost.appendChild(renderApprovalCard(data, { inline: true }));
          refreshApprovals();
        } else if (currentEvent === 'assistant_text') {
          finalText = data.text || finalText;
          textEl.textContent = finalText;
        } else if (currentEvent === 'done') {
          finalText = data.reply || finalText || 'Workspace task completed.';
          textEl.textContent = finalText;
          await Promise.all([refreshTree(), refreshChanges(), refreshApprovals()]);
        } else if (currentEvent === 'error') {
          textEl.textContent = `Error: ${data.error}`;
          finalText = textEl.textContent;
        }
      }
    }
  }

  onDone?.(finalText);
}

// ---------------------------------------------------------------------------
// Global Public API & Boot
// ---------------------------------------------------------------------------
window.EvoWorkspaces = {
  openDrawer,
  closeDrawer,
  openConnectFolderModal,
  refreshWorkspaces,
  hasAttached: () => state.attachedIds.size > 0,
  getAttachedIds: () => Array.from(state.attachedIds),
  handleChatSubmit: runAttachedWorkspaceChat,
};

async function init() {
  injectComposerControls();
  injectSidebarNav();
  state.handles = await loadAllFsaHandles();
  await Promise.all([refreshWorkspaces(), refreshApprovals()]);
  connectEvents();

  // Keep Dashboard card alive when dashboard re-renders
  const resBody = document.getElementById('dash-resources-body');
  if (resBody && window.MutationObserver) {
    const obs = new MutationObserver(() => {
      if (!document.getElementById('dash-workspaces-row')) {
        renderDashboardCard();
      }
    });
    obs.observe(resBody, { childList: true });
  }
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init);
} else {
  init();
}
