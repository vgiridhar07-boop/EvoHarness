export function renderHtmlApp() {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>EvoHarness</title>
  <style>
    :root {
      --bg: #FFFFFF;
      --sidebar-bg: #F8FAFC;
      --surface: #FFFFFF;
      --surface-hover: #F8FAFC;
      --elevated: #F1F5F9;
      --border: #E2E8F0;
      --border-strong: #CBD5E1;
      --border-subtle: #F1F5F9;
      --text: #0F172A;
      --text-secondary: #334155;
      --muted: #64748B;
      --subtle: #64748B;
      --primary: #2563EB;
      --primary-hover: #1D4ED8;
      --primary-active: #1E40AF;
      --primary-bg: #EFF6FF;
      --primary-border: #BFDBFE;
      --primary-fg: #2563EB;
      --cyan: #0891B2;
      --cyan-bg: #ECFEFF;
      --indigo: #4F46E5;
      --indigo-bg: #EEF2FF;
      --secondary: #0891B2;
      --secondary-bg: #ECFEFF;
      --secondary-fg: #0E7490;
      --success: #10B981;
      --success-bg: #ECFDF5;
      --success-fg: #059669;
      --warning: #D97706;
      --warning-bg: #FFFBEB;
      --warning-fg: #B45309;
      --error: #DC2626;
      --error-bg: #FEF2F2;
      --error-hover: #FEE2E2;
      --error-border: #FECACA;
      --error-fg: #DC2626;
      --radius-xs: 5px;
      --radius-sm: 7px;
      --radius-md: 9px;
      --radius-lg: 12px;
      --radius-pill: 9999px;
      --shadow-xs: 0 1px 2px rgba(15, 23, 42, 0.04);
      --shadow-sm: 0 1px 2px rgba(15, 23, 42, 0.04);
      --shadow-primary: 0 1px 2px rgba(37, 99, 235, 0.16);
      --ring: 0 0 0 3px rgba(37, 99, 235, 0.14);
      --ease: cubic-bezier(0.22, 1, 0.36, 1);
      --font-display: 'Inter', system-ui, -apple-system, sans-serif;
      --font-body: 'Inter', system-ui, -apple-system, sans-serif;
      --font-mono: 'JetBrains Mono', ui-monospace, 'Cascadia Code', monospace;
    }
    * { box-sizing: border-box; }
    html, body {
      height: 100%;
      margin: 0;
      background: var(--bg);
      color: var(--text);
      font-family: var(--font-body);
      font-size: 14px;
      font-weight: 450;
      line-height: 1.5;
      letter-spacing: -0.006em;
      -webkit-font-smoothing: antialiased;
      -moz-osx-font-smoothing: grayscale;
    }
    .num, .badge, pre, code { font-variant-numeric: tabular-nums; font-weight: 600; }
    button:focus-visible, select:focus-visible, input:focus-visible, textarea:focus-visible, [role="button"]:focus-visible {
      outline: none;
      box-shadow: var(--ring);
    }
    .lucide-icon { display: block; flex-shrink: 0; }
    .vault-path { overflow-wrap: anywhere; word-break: break-word; }
    .mkt-desc { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 100%; }
    .app { display: flex; height: 100vh; overflow: hidden; }

    /* Sidebar */
    .sidebar {
      width: 240px;
      flex-shrink: 0;
      background: var(--sidebar-bg);
      border-right: 1px solid var(--border);
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      transition: width 120ms ease-out;
    }
    .sidebar.collapsed { width: 64px; }
    .sidebar-top { flex: 1; min-height: 0; display: flex; flex-direction: column; overflow: hidden; }
    .sidebar.collapsed .nav-label,
    .sidebar.collapsed .brand-text,
    .sidebar.collapsed .history-section,
    .sidebar.collapsed .sidebar-footer { display: none; }
    .history-section {
      flex: 1;
      min-height: 0;
      display: flex;
      flex-direction: column;
      padding: 4px 8px 8px;
      overflow: hidden;
    }
    .history-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 2px 6px 6px;
      flex-shrink: 0;
    }
    .history-title {
      font-size: 12px;
      font-weight: 700;
      color: var(--muted);
    }
    .history-list {
      flex: 1;
      min-height: 0;
      overflow-y: auto;
      scroll-behavior: smooth;
      display: flex;
      flex-direction: column;
      gap: 3px;
      padding-right: 2px;
    }
    .history-list::-webkit-scrollbar,
    .chat-scroll::-webkit-scrollbar { width: 6px; }
    .history-list::-webkit-scrollbar-thumb,
    .chat-scroll::-webkit-scrollbar-thumb {
      background: #CBD5E1;
      border-radius: 9999px;
    }
    .history-list::-webkit-scrollbar-thumb:hover,
    .chat-scroll::-webkit-scrollbar-thumb:hover { background: #94A3B8; }
    @keyframes historySlideIn {
      from { opacity: 0; transform: translateY(6px); }
      to { opacity: 1; transform: translateY(0); }
    }
    .history-item {
      width: 100%;
      display: flex;
      align-items: center;
      gap: 6px;
      text-align: left;
      background: transparent;
      border: 1px solid transparent;
      border-radius: 6px;
      padding: 7px 8px;
      cursor: pointer;
      color: var(--text);
      transition: background 140ms ease-out, border-color 140ms ease-out, transform 140ms ease-out;
      animation: historySlideIn 180ms ease-out both;
    }
    .history-item:hover { background: var(--elevated); transform: translateX(1px); }
    .history-item.active {
      background: var(--primary-bg);
      border-color: #C7D2FE;
      color: var(--primary-fg);
    }
    .history-item-body { flex: 1; min-width: 0; }
    .history-item-title {
      font-size: 12.5px;
      font-weight: 600;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .history-item-meta {
      font-size: 11px;
      font-weight: 500;
      color: var(--muted);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .history-del-btn {
      flex-shrink: 0;
      width: 22px;
      height: 22px;
      border-radius: 4px;
      border: none;
      background: transparent;
      color: var(--muted);
      cursor: pointer;
      opacity: 0;
      font-size: 14px;
      line-height: 1;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      transition: opacity 120ms ease-out, background 120ms ease-out, color 120ms ease-out;
    }
    .history-item:hover .history-del-btn,
    .history-item:focus-within .history-del-btn { opacity: 1; }
    .history-del-btn:hover { background: var(--error-bg); color: var(--error-fg); }
    .history-empty {
      padding: 10px 8px;
      font-size: 12px;
      color: var(--muted);
      font-weight: 500;
    }
    .brand {
      height: 56px;
      padding: 0 14px;
      border-bottom: 1px solid var(--border);
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
    }
    .brand-left { display: flex; align-items: center; gap: 10px; min-width: 0; }
    .brand-logo-wrap {
      display: flex;
      align-items: center;
      justify-content: center;
      flex-shrink: 0;
      line-height: 0;
    }
    .brand-text {
      font-family: var(--font-display);
      font-weight: 700;
      font-size: 19px;
      letter-spacing: -0.03em;
      color: var(--text);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .icon-btn {
      background: var(--elevated);
      border: 1px solid var(--border);
      color: var(--text-secondary);
      width: 30px;
      height: 30px;
      border-radius: var(--radius-sm);
      display: inline-flex;
      align-items: center;
      justify-content: center;
      cursor: pointer;
      transition: background 140ms var(--ease), color 140ms var(--ease), border-color 140ms var(--ease), transform 140ms var(--ease);
    }
    .icon-btn:hover { background: #E2E8F0; color: var(--text); border-color: var(--border-strong); }
    .nav-wrap { padding: 10px 8px; display: flex; flex-direction: column; gap: 2px; flex-shrink: 0; }
    .nav-divider { height: 1px; background: var(--border-subtle); margin: 8px 8px; }
    .nav-item {
      position: relative;
      width: 100%;
      display: flex;
      align-items: center;
      gap: 10px;
      text-align: left;
      background: transparent;
      color: var(--muted);
      border: none;
      border-radius: var(--radius-sm);
      padding: 8px 11px;
      cursor: pointer;
      font-size: 13px;
      font-weight: 500;
      letter-spacing: -0.006em;
      transition: background 140ms var(--ease), color 140ms var(--ease), transform 140ms var(--ease);
    }
    .nav-item::before {
      content: '';
      position: absolute;
      left: 0;
      top: 7px;
      bottom: 7px;
      width: 3px;
      border-radius: 0 3px 3px 0;
      background: var(--primary);
      transform: scaleY(0);
      opacity: 0;
      transition: transform 180ms var(--ease), opacity 140ms var(--ease);
    }
    .nav-icon { display: inline-flex; align-items: center; justify-content: center; flex-shrink: 0; }
    .nav-item .nav-icon { color: var(--subtle); transition: color 140ms var(--ease), transform 160ms var(--ease); }
    .nav-item:hover { background: var(--elevated); color: var(--text); }
    .nav-item:hover .nav-icon { color: var(--text-secondary); }
    .nav-item.active {
      background: var(--primary-bg);
      color: var(--primary-fg);
      font-weight: 600;
    }
    .nav-item.active::before { transform: scaleY(1); opacity: 1; }
    .nav-item.active .nav-icon { color: var(--primary); }
    .nav-item[data-view="status"].active::before { background: var(--secondary); }
    .nav-item[data-view="status"].active { background: var(--secondary-bg); color: var(--secondary-fg); }
    .nav-item[data-view="status"].active .nav-icon { color: var(--secondary); }
    .sidebar-footer {
      padding: 12px 14px;
      border-top: 1px solid var(--border);
      font-size: 12px;
      color: var(--muted);
      display: flex;
      flex-direction: column;
      gap: 6px;
    }
    .usage-mini-bar {
      height: 5px;
      background: var(--elevated);
      border-radius: 9999px;
      overflow: hidden;
    }
    .usage-mini-fill { height: 100%; background: var(--primary); width: 0%; transition: width 360ms var(--ease); }

    /* Main Shell */
    .main { flex: 1; display: flex; flex-direction: column; min-width: 0; overflow: hidden; }
    .topbar {
      min-height: 56px;
      flex-shrink: 0;
      padding: 8px 24px;
      border-bottom: 1px solid var(--border);
      background: var(--surface);
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      flex-wrap: nowrap;
    }
    .topbar-title {
      font-family: var(--font-display);
      font-size: 16px;
      font-weight: 800;
      color: var(--text);
    }
    .view { display: none; flex: 1; overflow-y: auto; padding: 24px; }
    .view.active { display: block; }
    #view-chat.active { display: flex; flex-direction: column; padding: 0; overflow: hidden; }

    /* Chat View */
    .chat-section-bar {
      display: flex;
      align-items: center;
      justify-content: flex-start;
      gap: 12px;
      padding: 10px 24px;
      border-bottom: 1px solid var(--border);
      background: var(--surface);
      flex-shrink: 0;
    }
    .chat-section-title {
      font-family: var(--font-display);
      font-size: 13px;
      font-weight: 700;
      color: var(--muted);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .chat-scroll-wrap {
      flex: 1;
      position: relative;
      min-height: 0;
      display: flex;
      flex-direction: column;
    }
    .chat-scroll {
      flex: 1;
      overflow-y: auto;
      scroll-behavior: smooth;
      padding: 28px 24px 18px;
    }
    .chat-scroll-btn {
      position: absolute;
      right: 28px;
      bottom: 14px;
      background: var(--surface);
      color: var(--text);
      border: 1px solid var(--border);
      border-radius: 9999px;
      padding: 6px 12px;
      font-size: 12px;
      font-weight: 700;
      cursor: pointer;
      box-shadow: 0 4px 12px rgba(15, 23, 42, 0.1);
      opacity: 0;
      transform: translateY(8px);
      pointer-events: none;
      transition: opacity 160ms ease-out, transform 160ms ease-out, border-color 120ms ease-out, color 120ms ease-out;
      z-index: 10;
    }
    .chat-scroll-btn.visible {
      opacity: 1;
      transform: translateY(0);
      pointer-events: auto;
    }
    .chat-scroll-btn:hover { border-color: var(--primary); color: var(--primary); }
    .chat-thread { max-width: 780px; margin: 0 auto; display: flex; flex-direction: column; gap: 18px; }
    .welcome { max-width: 620px; margin: 56px auto 0; text-align: center; }
    .welcome h1 { font-family: var(--font-display); font-size: 28px; font-weight: 800; letter-spacing: -0.02em; margin: 0 0 18px; color: var(--text); }
    .chips { display: flex; flex-wrap: wrap; gap: 8px; justify-content: center; }
    .chip {
      background: var(--elevated);
      border: none;
      color: var(--text);
      padding: 8px 14px;
      border-radius: 9999px;
      cursor: pointer;
      font-size: 13px;
      font-weight: 600;
      display: inline-flex;
      align-items: center;
      gap: 7px;
      transition: color 120ms ease-out, background 120ms ease-out;
    }
    .chip:hover { color: var(--primary-fg); background: var(--primary-bg); }
    .msg { display: flex; flex-direction: column; gap: 0; }
    .msg.user { align-items: flex-end; }
    .msg.assistant { align-items: flex-start; }
    .msg-bubble {
      max-width: 100%;
      padding: 16px 20px;
      border-radius: 12px;
      border: 1px solid var(--border);
      background: var(--surface);
      box-shadow: 0 1px 3px rgba(15, 23, 42, 0.04);
      word-break: break-word;
      line-height: 1.65;
      font-size: 14px;
      font-weight: 500;
      color: var(--text);
    }
    .msg.user .msg-bubble {
      max-width: 82%;
      padding: 10px 16px;
      border-radius: 14px 14px 4px 14px;
      background: var(--primary);
      border-color: var(--primary);
      color: #FFFFFF;
      font-weight: 600;
      white-space: pre-wrap;
      box-shadow: 0 2px 6px rgba(79, 70, 229, 0.18);
    }
    @keyframes chatDotPulse {
      0%, 80%, 100% { transform: translateY(0) scale(0.85); opacity: 0.35; }
      40% { transform: translateY(-4px) scale(1); opacity: 1; }
    }
    @keyframes chatShimmer {
      0% { background-position: -240px 0; }
      100% { background-position: 240px 0; }
    }
    @keyframes chatSpin {
      to { transform: rotate(360deg); }
    }
    @keyframes chatCaretBlink {
      0%, 45% { opacity: 1; }
      55%, 100% { opacity: 0; }
    }
    .chat-loading-bubble {
      min-width: 240px;
      display: flex;
      flex-direction: column;
      gap: 10px;
    }
    .chat-loading-head {
      display: flex;
      align-items: center;
      gap: 10px;
    }
    .chat-dots {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      height: 14px;
    }
    .chat-dots span {
      width: 6px;
      height: 6px;
      border-radius: 9999px;
      background: var(--primary);
      animation: chatDotPulse 1.2s ease-in-out infinite;
    }
    .chat-dots span:nth-child(2) { animation-delay: 0.15s; }
    .chat-dots span:nth-child(3) { animation-delay: 0.3s; }
    .chat-loading-label {
      font-size: 13px;
      font-weight: 600;
      color: var(--muted);
    }
    .chat-loading-elapsed {
      margin-left: auto;
      font-family: var(--font-mono);
      font-size: 11px;
      font-weight: 700;
      color: #64748B;
      font-variant-numeric: tabular-nums;
    }
    .chat-skeleton-lines {
      display: flex;
      flex-direction: column;
      gap: 7px;
    }
    .chat-skeleton-line {
      height: 9px;
      border-radius: 9999px;
      background: linear-gradient(90deg, var(--elevated) 0%, #E0E7FF 50%, var(--elevated) 100%);
      background-size: 480px 100%;
      animation: chatShimmer 1.4s linear infinite;
    }
    .chat-skeleton-line.short { width: 62%; }
    .chat-skeleton-line.long { width: 92%; }
    .chat-stream-text {
      white-space: pre-wrap;
      line-height: 1.65;
    }
    .chat-gen-section {
      display: flex;
      flex-direction: column;
      gap: 6px;
      padding: 8px 10px;
      margin-bottom: 10px;
      border-radius: 8px;
      background: var(--primary-bg);
      border: 1px solid #C7D2FE;
    }
    .chat-gen-head {
      display: flex;
      align-items: center;
      gap: 8px;
    }
    .chat-gen-label {
      font-size: 12px;
      font-weight: 700;
      color: var(--primary-fg);
    }
    .chat-gen-bar {
      height: 3px;
      width: 100%;
      border-radius: 9999px;
      overflow: hidden;
      background: rgba(79, 70, 229, 0.16);
    }
    .chat-gen-bar-fill {
      height: 100%;
      width: 45%;
      border-radius: 9999px;
      background: linear-gradient(90deg, rgba(79, 70, 229, 0.2), var(--primary), rgba(79, 70, 229, 0.2));
      animation: chatShimmer 1.1s linear infinite;
      background-size: 240px 100%;
    }
    .chat-stream-cursor {
      display: inline-block;
      width: 2px;
      height: 1.05em;
      margin-left: 2px;
      vertical-align: -0.18em;
      border-radius: 1px;
      background: var(--primary);
      animation: chatCaretBlink 0.85s steps(1, end) infinite;
    }
    .chat-send-inner {
      display: inline-flex;
      align-items: center;
      gap: 6px;
    }
    .chat-send-spinner {
      width: 13px;
      height: 13px;
      border-radius: 9999px;
      border: 2px solid rgba(255, 255, 255, 0.35);
      border-top-color: #FFFFFF;
      animation: chatSpin 0.7s linear infinite;
    }
    @media (prefers-reduced-motion: reduce) {
      .chat-dots span,
      .chat-skeleton-line,
      .chat-gen-bar-fill,
      .chat-stream-cursor,
      .chat-send-spinner,
      .history-item {
        animation: none;
      }
      .chat-scroll,
      .history-list {
        scroll-behavior: auto;
      }
      .chat-dots span { opacity: 0.75; }
    }
    .md-body { display: flex; flex-direction: column; gap: 10px; }
    .md-body p { margin: 0; line-height: 1.65; }
    .md-body h2, .md-body h3, .md-body h4 {
      font-family: var(--font-display);
      font-weight: 800;
      color: var(--text);
      margin: 6px 0 2px;
      line-height: 1.3;
    }
    .md-body h2 { font-size: 17px; }
    .md-body h3 { font-size: 15px; }
    .md-body h4 { font-size: 14px; }
    .md-body ul, .md-body ol { margin: 2px 0 2px 20px; padding: 0; display: flex; flex-direction: column; gap: 5px; }
    .md-body li { line-height: 1.6; }
    .md-body strong { font-weight: 700; color: #0F172A; }
    .md-body code {
      font-family: var(--font-mono);
      font-size: 12px;
      background: var(--elevated);
      border: 1px solid var(--border);
      border-radius: 5px;
      padding: 1px 5px;
      color: #3730A3;
    }
    .md-body pre {
      margin: 4px 0;
      padding: 12px 14px;
      background: #0F172A;
      color: #F8FAFC;
      border-radius: 8px;
      overflow-x: auto;
      font-family: var(--font-mono);
      font-size: 12px;
      line-height: 1.55;
    }
    .md-body pre code { background: transparent; border: none; padding: 0; color: inherit; }
    .md-body a { color: var(--primary); font-weight: 600; text-decoration: none; }
    .md-body a:hover { text-decoration: underline; }
    .gap-rec-card {
      background: var(--surface);
      border: none;
      border-radius: 8px;
      padding: 10px 12px;
      margin-top: 8px;
      display: flex;
      flex-direction: column;
      gap: 8px;
    }
    .gap-rec-top { display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap; }
    .gap-rec-actions { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
    .composer-wrap { padding: 12px 24px 20px; background: linear-gradient(180deg, rgba(248,250,252,0) 0%, var(--bg) 28%); }
    .composer {
      max-width: 780px;
      margin: 0 auto;
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 12px;
      padding: 12px 14px;
      position: relative;
      box-shadow: 0 2px 10px rgba(15, 23, 42, 0.05);
      transition: border-color 140ms ease-out, box-shadow 140ms ease-out;
    }
    .composer:focus-within {
      border-color: var(--primary);
      box-shadow: 0 0 0 3px rgba(79, 70, 229, 0.12), 0 4px 14px rgba(15, 23, 42, 0.06);
    }
    .composer textarea {
      width: 100%;
      background: transparent;
      border: none;
      outline: none;
      color: var(--text);
      font-family: var(--font-body);
      font-size: 14px;
      resize: none;
      min-height: 44px;
      max-height: 180px;
      line-height: 1.5;
    }
    .composer-bar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      padding-top: 8px;
      border-top: 1px solid var(--border-subtle);
      flex-wrap: wrap;
    }
    .composer-left { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
    .model-select-wrap {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      padding: 0 2px 0 9px;
      border-radius: var(--radius-sm);
      border: 1px solid var(--border);
      background: var(--surface);
      color: var(--text-secondary);
      box-shadow: var(--shadow-xs);
      transition: background 140ms var(--ease), border-color 140ms var(--ease), color 140ms var(--ease);
    }
    .model-select-wrap:hover { background: var(--surface-hover); border-color: var(--border-strong); color: var(--text); }
    .model-select-wrap:focus-within { border-color: var(--primary); box-shadow: var(--ring); }
    .model-select-wrap .nav-icon { color: var(--primary); }
    .model-select-wrap select {
      background-color: transparent;
      border: none;
      box-shadow: none;
      padding: 5px 8px 5px 0;
      color: inherit;
      font-weight: 550;
      font-size: 12.5px;
      cursor: pointer;
    }
    .model-select-wrap select:focus, .model-select-wrap select:focus-visible { outline: none; box-shadow: none; }
    .history-count {
      font-family: var(--font-mono);
      font-size: 11px;
      font-weight: 600;
      color: var(--subtle);
    }
    .count-inline {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      font-family: var(--font-mono);
      font-size: 11px;
      font-weight: 600;
      padding: 1px 6px;
      border-radius: var(--radius-pill);
      background: var(--warning-bg);
      color: var(--warning-fg);
      margin-left: 2px;
    }
    .count-inline::before {
      content: '';
      width: 5px;
      height: 5px;
      border-radius: 9999px;
      background: var(--warning);
    }
    .count-inline.ok { background: var(--success-bg); color: var(--success-fg); }
    .count-inline.ok::before { background: var(--success); }
    .modal .card { background: var(--elevated); border: none; }
    .skills-popover {
      display: none;
      position: absolute;
      bottom: calc(100% + 8px);
      left: 0;
      width: 340px;
      max-height: 280px;
      overflow-y: auto;
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: var(--radius-md);
      box-shadow: 0 10px 28px rgba(15, 23, 42, 0.1), 0 2px 6px rgba(15, 23, 42, 0.05);
      padding: 12px;
      z-index: 20;
    }
    .skills-popover.open { display: block; }

    /* Controls & Inputs */
    select, input[type="text"], input[type="password"], input[type="number"] {
      background: var(--surface);
      color: var(--text);
      border: 1px solid var(--border);
      border-radius: var(--radius-sm);
      padding: 6px 10px;
      font-size: 13px;
      font-weight: 500;
      font-family: var(--font-body);
      box-shadow: var(--shadow-xs);
      transition: border-color 140ms var(--ease), box-shadow 140ms var(--ease), background 140ms var(--ease);
    }
    select { cursor: pointer; padding-right: 10px; }
    select:hover, input[type="text"]:hover, input[type="password"]:hover, input[type="number"]:hover { border-color: var(--border-strong); }
    select:focus, input:focus { outline: none; border-color: var(--primary); box-shadow: var(--ring); }

    /* Button System: Primary, Secondary, Tertiary (ghost), Destructive (danger) */
    button.primary {
      background: var(--primary);
      color: #FFFFFF;
      border: 1px solid var(--primary);
      border-radius: var(--radius-sm);
      padding: 6.5px 14px;
      font-weight: 600;
      font-size: 13px;
      letter-spacing: -0.01em;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 6px;
      box-shadow: var(--shadow-primary);
      transition: background 140ms var(--ease), border-color 140ms var(--ease), box-shadow 140ms var(--ease), transform 120ms var(--ease);
    }
    button.primary:hover:not(:disabled) {
      background: var(--primary-hover);
      border-color: var(--primary-hover);
      box-shadow: 0 3px 8px rgba(37, 99, 235, 0.28), inset 0 1px 0 rgba(255, 255, 255, 0.18);
    }
    button.primary:active:not(:disabled) {
      background: var(--primary-active);
      border-color: var(--primary-active);
      transform: translateY(0.5px) scale(0.985);
      box-shadow: 0 1px 2px rgba(37, 99, 235, 0.22);
    }
    button.primary:disabled { opacity: 0.55; cursor: wait; box-shadow: none; }

    button.secondary {
      background: var(--surface);
      color: var(--text);
      border: 1px solid var(--border);
      border-radius: var(--radius-sm);
      padding: 6px 11px;
      font-weight: 550;
      font-size: 12.5px;
      letter-spacing: -0.008em;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 6px;
      box-shadow: var(--shadow-xs);
      transition: background 140ms var(--ease), border-color 140ms var(--ease), color 140ms var(--ease), box-shadow 140ms var(--ease), transform 120ms var(--ease);
    }
    button.secondary:hover:not(:disabled) {
      background: var(--surface-hover);
      border-color: var(--border-strong);
      box-shadow: var(--shadow-sm);
    }
    button.secondary:active:not(:disabled) {
      background: var(--elevated);
      transform: translateY(0.5px) scale(0.985);
      box-shadow: none;
    }
    button.secondary.active, button.secondary[aria-expanded="true"] {
      background: var(--primary-bg);
      border-color: var(--primary-border);
      color: var(--primary-fg);
      font-weight: 600;
    }
    button.secondary .nav-icon { color: var(--subtle); transition: color 140ms var(--ease), transform 160ms var(--ease); }
    button.secondary:hover .nav-icon { color: var(--text); }
    button.secondary.active .nav-icon, button.secondary[aria-expanded="true"] .nav-icon { color: var(--primary); }
    button.secondary:disabled { opacity: 0.55; cursor: not-allowed; box-shadow: none; }

    button.ghost {
      background: var(--elevated);
      color: var(--text-secondary);
      border: 1px solid transparent;
      border-radius: var(--radius-sm);
      padding: 6px 10px;
      font-size: 12.5px;
      font-weight: 550;
      letter-spacing: -0.006em;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      gap: 6px;
      transition: background 140ms var(--ease), color 140ms var(--ease), border-color 140ms var(--ease), transform 120ms var(--ease);
    }
    button.ghost:hover:not(:disabled) { background: #E2E8F0; color: var(--text); }
    button.ghost:active:not(:disabled) { transform: scale(0.975); }
    button.ghost.active {
      background: #DBEAFE;
      border-color: var(--primary-border);
      color: var(--primary-fg);
      font-weight: 600;
    }
    button.ghost .nav-icon { transition: color 140ms var(--ease), transform 160ms var(--ease); }
    button.ghost.active .nav-icon { color: var(--primary); }
    button.ghost:disabled { opacity: 0.5; cursor: not-allowed; }

    /* Semantic button color backgrounds */
    #new-chat-btn { background: var(--primary-bg); border-color: var(--primary-border); color: var(--primary-fg); }
    #new-chat-btn:hover { background: #DBEAFE; }
    #new-chat-btn .nav-icon { color: var(--primary); }
    #skills-toggle-btn { background: #EEF2FF; border-color: #C7D2FE; color: #3730A3; }
    #skills-toggle-btn:hover, #skills-toggle-btn[aria-expanded="true"] { background: #E0E7FF; }
    #skills-toggle-btn .nav-icon { color: #4F46E5; }
    #open-keys-btn { background: var(--warning-bg); border-color: #FDE68A; color: var(--warning-fg); }
    #open-keys-btn:hover { background: #FEF3C7; }
    #open-keys-btn[data-has-keys="true"] { background: var(--success-bg); border-color: #A7F3D0; color: var(--success-fg); }
    #open-keys-btn[data-has-keys="true"]:hover { background: #D1FAE5; }
    #starter-chips .chip:nth-child(1) { background: #F0FDFA; color: #0F766E; }
    #starter-chips .chip:nth-child(1):hover { background: #CCFBF1; color: #115E59; }
    #starter-chips .chip:nth-child(2) { background: #EFF6FF; color: #1D4ED8; }
    #starter-chips .chip:nth-child(2):hover { background: #DBEAFE; color: #1E40AF; }
    .chat-scroll-btn { background: var(--primary-bg); border-color: var(--primary-border); color: var(--primary-fg); }
    button[data-tone="emerald"] { background: var(--success-bg); color: var(--success-fg); }
    button[data-tone="emerald"]:hover:not(:disabled) { background: #D1FAE5; }
    button[data-tone="sky"] { background: #F0F9FF; color: #0369A1; }
    button[data-tone="sky"]:hover:not(:disabled) { background: #E0F2FE; }
    button[data-tone="indigo"] { background: #EEF2FF; color: #3730A3; }
    button[data-tone="indigo"]:hover:not(:disabled) { background: #E0E7FF; }
    button[data-tone="amber"] { background: var(--warning-bg); color: var(--warning-fg); }
    button[data-tone="amber"]:hover:not(:disabled) { background: #FEF3C7; }
    .skill-card-path {
      font-family: var(--font-mono);
      font-size: 10.5px;
      color: var(--subtle);
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    button.danger {
      background: var(--error-bg);
      color: var(--error-fg);
      border: 1px solid transparent;
      border-radius: var(--radius-sm);
      padding: 6px 10px;
      font-size: 12px;
      font-weight: 600;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      gap: 6px;
      transition: background 140ms var(--ease), border-color 140ms var(--ease), transform 120ms var(--ease);
    }
    button.danger:hover:not(:disabled) { background: var(--error-hover); border-color: var(--error-border); }
    button.danger:active:not(:disabled) { transform: scale(0.975); }
    button.danger:disabled { opacity: 0.5; cursor: not-allowed; }

    /* Optical Icon Micro-Interactions */
    button:hover .icon-refresh { transform: rotate(45deg); }
    button:hover .icon-send { transform: translate(1.5px, -1px); }
    button:hover .icon-arrowDown { transform: translateY(1.5px); }
    button:hover .icon-plus { transform: scale(1.12); }
    button.danger:hover .icon-trash, .history-del-btn:hover .lucide-icon { color: var(--error); }
    #open-keys-btn .icon-key { color: var(--warning); }
    #open-keys-btn[data-has-keys="true"] .icon-key { color: var(--success); }

    /* Tooltips */
    [data-tooltip] { position: relative; }
    [data-tooltip]::after {
      content: attr(data-tooltip);
      position: absolute;
      bottom: calc(100% + 7px);
      left: 50%;
      transform: translateX(-50%) translateY(3px);
      background: #0F172A;
      color: #F8FAFC;
      font-size: 11px;
      font-weight: 500;
      line-height: 1.25;
      padding: 4px 8px;
      border-radius: var(--radius-xs);
      white-space: nowrap;
      pointer-events: none;
      opacity: 0;
      box-shadow: var(--shadow-sm);
      transition: opacity 120ms ease-out, transform 120ms var(--ease);
      z-index: 60;
    }
    [data-tooltip][data-tooltip-pos="bottom"]::after { bottom: auto; top: calc(100% + 7px); transform: translateX(-50%) translateY(-3px); }
    [data-tooltip]:hover::after, [data-tooltip]:focus-visible::after { opacity: 1; transform: translateX(-50%) translateY(0); }

    /* Layout Containers */
    .container { max-width: 1120px; margin: 0 auto; display: flex; flex-direction: column; gap: 16px; }
    .card {
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 8px;
      padding: 16px;
    }
    .card h2, .card h3 {
      font-family: var(--font-display);
      margin: 0 0 12px;
      font-size: 15px;
      font-weight: 700;
      color: var(--text);
    }
    .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(260px, 1fr)); gap: 12px; }
    .mkt-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(320px, 1fr)); gap: 12px; }
    .mkt-card {
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 8px;
      padding: 14px;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      gap: 10px;
      transition: border-color 120ms ease-out;
    }
    .mkt-card:hover { border-color: #CBD5E1; }
    .mkt-card-head { display: flex; align-items: flex-start; gap: 10px; }
    .mkt-icon {
      width: 38px;
      height: 38px;
      border-radius: 8px;
      background: var(--primary-bg);
      color: var(--primary-fg);
      display: flex;
      align-items: center;
      justify-content: center;
      flex-shrink: 0;
      overflow: hidden;
    }
    .mkt-icon.sm { width: 28px; height: 28px; border-radius: 6px; }
    .mkt-icon.has-img { background: var(--surface); border: 1px solid var(--border); padding: 3px; }
    .mkt-icon img { width: 100%; height: 100%; object-fit: contain; border-radius: 5px; display: block; }
    .modal-title-wrap { display: flex; align-items: center; gap: 10px; min-width: 0; }
    .installed-head { display: flex; align-items: center; gap: 10px; min-width: 0; }
    .inspector-grid { display: grid; grid-template-columns: 1.35fr 1fr; gap: 16px; align-items: start; }

    /* Badges & Pills */
    .badge {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      padding: 2px 8px;
      border-radius: 9999px;
      font-size: 11px;
      font-weight: 700;
      font-family: var(--font-mono);
      background: var(--elevated);
      border: none;
      color: var(--muted);
      white-space: nowrap;
    }
    .badge.ok { background: var(--success-bg); color: var(--success-fg); }
    .badge.warn { background: var(--warning-bg); color: var(--warning-fg); }
    .badge.err { background: var(--error-bg); color: var(--error-fg); }
    .badge.info { background: var(--secondary-bg); color: var(--secondary-fg); }
    .badge.accent { background: var(--primary-bg); color: var(--primary-fg); }

    ul.list { list-style: none; padding: 0; margin: 0; }
    ul.list li {
      padding: 10px 0;
      border-bottom: 1px solid var(--border-subtle);
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      gap: 12px;
    }
    ul.list li:last-child { border-bottom: none; }
    .muted { color: var(--muted); font-size: 12px; font-weight: 600; }
    .row { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
    pre {
      background: var(--elevated);
      border: 1px solid var(--border);
      border-radius: 6px;
      padding: 10px;
      overflow-x: auto;
      font-family: var(--font-mono);
      font-size: 12px;
      white-space: pre-wrap;
      word-break: break-word;
      margin: 6px 0 0;
      color: var(--text);
    }
    a { color: var(--primary); text-decoration: none; }
    a:hover { text-decoration: underline; }
    .progress { height: 7px; background: var(--elevated); border-radius: 9999px; overflow: hidden; margin: 6px 0; }
    .progress > div { height: 100%; background: var(--primary); transition: width 120ms ease-out; }
    .tab-bar { display: flex; gap: 6px; flex-wrap: wrap; margin-bottom: 12px; }
    .gap-panel {
      margin-top: 10px;
      padding: 12px;
      border-radius: 8px;
      background: var(--elevated);
      border: none;
    }

    /* Modals */
    .modal-backdrop {
      display: none;
      position: fixed;
      inset: 0;
      background: rgba(15, 23, 42, 0.45);
      z-index: 50;
      align-items: center;
      justify-content: center;
      padding: 20px;
    }
    .modal-backdrop.open { display: flex; }
    .modal {
      width: 100%;
      max-width: 900px;
      max-height: 88vh;
      overflow-y: auto;
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 8px;
      padding: 18px 20px;
    }
    .modal-header {
      display: flex;
      justify-content: space-between;
      align-items: center;
      padding-bottom: 12px;
      border-bottom: 1px solid var(--border);
      margin-bottom: 14px;
    }

    /* Refined Nano / Micro-Animations */
    @keyframes nanoFadeUp {
      from { opacity: 0; transform: translateY(6px); }
      to { opacity: 1; transform: translateY(0); }
    }
    @keyframes nanoSlideInRight {
      from { opacity: 0; transform: translateX(-6px); }
      to { opacity: 1; transform: translateX(0); }
    }
    @keyframes nanoBarGrow {
      from { transform: scaleY(0.15); opacity: 0.4; }
      to { transform: scaleY(1); opacity: 1; }
    }
    @keyframes nanoAntennaPulse {
      0%, 100% { opacity: 1; }
      50% { opacity: 0.45; }
    }
    @keyframes nanoBellTilt {
      0% { transform: rotate(0deg); }
      25% { transform: rotate(-10deg); }
      55% { transform: rotate(8deg); }
      80% { transform: rotate(-4deg); }
      100% { transform: rotate(0deg); }
    }
    @keyframes nanoMsgIn {
      from { opacity: 0; transform: translateY(8px) scale(0.99); }
      to { opacity: 1; transform: translateY(0) scale(1); }
    }
    @keyframes nanoPopIn {
      from { opacity: 0; transform: translateY(6px) scale(0.97); }
      to { opacity: 1; transform: translateY(0) scale(1); }
    }
    @keyframes nanoBackdropIn {
      from { opacity: 0; }
      to { opacity: 1; }
    }
    @keyframes nanoStatusPulse {
      0%, 100% { box-shadow: 0 0 0 0 rgba(16, 185, 129, 0.35); }
      50% { box-shadow: 0 0 0 4px rgba(16, 185, 129, 0); }
    }
    @keyframes nanoRunPulse {
      0%, 100% { box-shadow: 0 0 0 0 rgba(37, 99, 235, 0.4); }
      50% { box-shadow: 0 0 0 4px rgba(37, 99, 235, 0); }
    }
    @keyframes nanoPopBadge {
      0% { transform: scale(0.8); }
      60% { transform: scale(1.08); }
      100% { transform: scale(1); }
    }
    .sidebar { transition: width 180ms cubic-bezier(0.22, 1, 0.36, 1); }
    .brand-logo-wrap svg, .chat-logo-svg { transition: transform 200ms cubic-bezier(0.22, 1, 0.36, 1); }
    .brand-left:hover .brand-logo-wrap svg,
    .chat-brand-hero:hover .chat-logo-svg,
    .chat-bar-brand:hover .chat-logo-svg { transform: scale(1.06) translateY(-1px); }
    .evo-antenna-tip { animation: nanoAntennaPulse 3.4s ease-in-out infinite; }
    .chat-brand-hero {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 12px;
      margin-bottom: 14px;
      animation: nanoFadeUp 220ms cubic-bezier(0.22, 1, 0.36, 1) both;
    }
    .chat-brand-hero h1 { margin: 0; }
    .chat-bar-brand {
      display: inline-flex;
      align-items: center;
      gap: 7px;
      font-weight: 700;
      font-size: 13.5px;
      color: #0F172A;
      letter-spacing: -0.02em;
      padding-right: 10px;
      border-right: 1px solid #E2E8F0;
      flex-shrink: 0;
    }
    .icon-btn { transition: background 130ms ease-out, color 130ms ease-out, border-color 130ms ease-out, transform 130ms cubic-bezier(0.22, 1, 0.36, 1); }
    .icon-btn:active { transform: scale(0.92); }
    #topbar-notif-btn:hover .lucide-icon { animation: nanoBellTilt 380ms cubic-bezier(0.22, 1, 0.36, 1); transform-origin: top center; }
    .notif-badge { animation: nanoPopBadge 220ms cubic-bezier(0.22, 1, 0.36, 1) both; }
    .status-dot.healthy, .status-dot.connected { animation: nanoStatusPulse 2.6s ease-in-out infinite; }
    .status-dot.running { animation: nanoRunPulse 1.3s ease-in-out infinite; }
    .nav-item .nav-icon { transition: transform 150ms cubic-bezier(0.22, 1, 0.36, 1); }
    .nav-item:hover .nav-icon { transform: translateX(1.5px) scale(1.06); }
    .nav-item:active { transform: scale(0.98); }
    .view.active { animation: nanoFadeUp 190ms cubic-bezier(0.22, 1, 0.36, 1) both; }
    .msg { animation: nanoMsgIn 200ms cubic-bezier(0.22, 1, 0.36, 1) both; }
    .welcome h1 { animation: nanoFadeUp 220ms cubic-bezier(0.22, 1, 0.36, 1) both; }
    .chip { transition: color 130ms ease-out, background 130ms ease-out, border-color 130ms ease-out, transform 140ms cubic-bezier(0.22, 1, 0.36, 1), box-shadow 140ms ease-out; }
    .chip:hover { transform: translateY(-1.5px); box-shadow: 0 3px 10px rgba(15, 23, 42, 0.05); }
    .chip:active { transform: translateY(0) scale(0.96); }
    button.primary, button.secondary, button.ghost, button.danger, .chat-scroll-btn, .prov-tab {
      transition: background 130ms ease-out, border-color 130ms ease-out, color 130ms ease-out, box-shadow 130ms ease-out, transform 120ms cubic-bezier(0.22, 1, 0.36, 1), opacity 150ms ease-out;
    }
    button.primary:active:not(:disabled),
    button.secondary:active:not(:disabled),
    button.ghost:active:not(:disabled),
    button.danger:active:not(:disabled),
    .chat-scroll-btn:active,
    .prov-tab:active { transform: scale(0.97); }
    .prov-tab:hover { transform: translateY(-1px); }
    .dash-link-btn { transition: background 130ms ease-out, transform 140ms cubic-bezier(0.22, 1, 0.36, 1); }
    .dash-link-btn:hover { transform: translateX(2px); }
    .kpi-card {
      animation: nanoFadeUp 220ms cubic-bezier(0.22, 1, 0.36, 1) both;
      transition: border-color 150ms ease-out, transform 160ms cubic-bezier(0.22, 1, 0.36, 1), box-shadow 160ms ease-out;
    }
    .kpi-card:nth-child(1) { animation-delay: 0ms; }
    .kpi-card:nth-child(2) { animation-delay: 30ms; }
    .kpi-card:nth-child(3) { animation-delay: 60ms; }
    .kpi-card:nth-child(4) { animation-delay: 90ms; }
    .kpi-card:nth-child(5) { animation-delay: 120ms; }
    .kpi-card:hover { transform: translateY(-1.5px); border-color: #CBD5E1; box-shadow: 0 4px 12px rgba(15, 23, 42, 0.05); }
    .kpi-badge { transition: transform 180ms cubic-bezier(0.22, 1, 0.36, 1); }
    .kpi-card:hover .kpi-badge { transform: scale(1.07); }
    .dash-card {
      animation: nanoFadeUp 240ms cubic-bezier(0.22, 1, 0.36, 1) both;
      transition: border-color 150ms ease-out, box-shadow 160ms ease-out;
    }
    .dash-card:hover { border-color: #CBD5E1; box-shadow: 0 3px 10px rgba(15, 23, 42, 0.045); }
    .agent-tile, .health-tile {
      transition: border-color 140ms ease-out, transform 140ms cubic-bezier(0.22, 1, 0.36, 1), background 140ms ease-out;
    }
    .agent-tile:hover, .health-tile:hover { transform: translateY(-1px); border-color: #CBD5E1; background: #FFFFFF; }
    .usage-chart rect { transform-box: fill-box; transform-origin: bottom; animation: nanoBarGrow 360ms cubic-bezier(0.22, 1, 0.36, 1) both; }
    .usage-ring-wrap svg circle:last-child { transition: stroke-dashoffset 520ms cubic-bezier(0.22, 1, 0.36, 1); }
    .kpi-spark { animation: nanoFadeUp 320ms cubic-bezier(0.22, 1, 0.36, 1) both; }
    .activity-item, .resource-item {
      border-radius: 6px;
      padding: 2px 4px;
      margin: -2px -4px;
      transition: background 120ms ease-out, transform 140ms cubic-bezier(0.22, 1, 0.36, 1);
      animation: nanoSlideInRight 200ms cubic-bezier(0.22, 1, 0.36, 1) both;
    }
    .activity-item:hover, .resource-item:hover { background: #F8FAFC; transform: translateX(2px); }
    .resource-item .resource-left svg { transition: transform 150ms cubic-bezier(0.22, 1, 0.36, 1); }
    .resource-item:hover .resource-left svg { transform: scale(1.1); }
    .hier-tree-node, .hier-task-card, .hier-msg-item {
      animation: nanoFadeUp 180ms cubic-bezier(0.22, 1, 0.36, 1) both;
      transition: border-color 140ms ease-out, background 140ms ease-out, box-shadow 140ms ease-out;
    }
    .hier-task-card:hover, .hier-msg-item:hover { border-color: #CBD5E1; box-shadow: 0 2px 8px rgba(15, 23, 42, 0.04); }
    .hier-status { transition: background 180ms ease-out, color 180ms ease-out; }
    .hier-status.running { animation: nanoRunPulse 1.4s ease-in-out infinite; }
    .model-row, .profile-card {
      animation: nanoFadeUp 180ms cubic-bezier(0.22, 1, 0.36, 1) both;
      transition: border-color 140ms ease-out, transform 150ms cubic-bezier(0.22, 1, 0.36, 1), box-shadow 150ms ease-out, background 140ms ease-out;
    }
    .model-row:hover { border-color: #CBD5E1; background: #F8FAFC; }
    .profile-card:hover { transform: translateY(-1.5px); border-color: #CBD5E1; box-shadow: 0 4px 12px rgba(15, 23, 42, 0.05); }
    .global-search-dropdown.open { transform-origin: top center; animation: nanoPopIn 150ms cubic-bezier(0.22, 1, 0.36, 1) both; }
    .search-res-btn { transition: background 120ms ease-out, color 120ms ease-out, transform 120ms cubic-bezier(0.22, 1, 0.36, 1); }
    .search-res-btn:hover { transform: translateX(2px); }
    .mkt-card {
      animation: nanoFadeUp 200ms cubic-bezier(0.22, 1, 0.36, 1) both;
      transition: border-color 140ms ease-out, transform 160ms cubic-bezier(0.22, 1, 0.36, 1), box-shadow 160ms ease-out;
    }
    .mkt-card:hover { transform: translateY(-2px); box-shadow: 0 6px 18px rgba(15, 23, 42, 0.06); }
    .mkt-icon { transition: transform 160ms cubic-bezier(0.22, 1, 0.36, 1); }
    .mkt-card:hover .mkt-icon { transform: scale(1.06); }
    .mkt-icon img { opacity: 0; transition: opacity 180ms ease-out; }
    .mkt-icon.has-img img { opacity: 1; }
    /* Global Button Micro-Animations & Loading Spinner */
    @keyframes btnSpin { to { transform: rotate(360deg); } }
    @keyframes btnPop {
      0% { transform: scale(0.94); }
      60% { transform: scale(1.04); }
      100% { transform: scale(1); }
    }
    @keyframes mktSkeletonPulse {
      0%, 100% { opacity: 0.55; }
      50% { opacity: 1; }
    }
    button:not(:disabled) {
      transition: transform 140ms cubic-bezier(0.22, 1, 0.36, 1),
                  background-color 140ms ease,
                  border-color 140ms ease,
                  color 140ms ease,
                  box-shadow 140ms ease;
    }
    button:not(:disabled):hover {
      transform: translateY(-1px);
    }
    button:not(:disabled):active {
      transform: translateY(0) scale(0.96);
    }
    button.is-loading {
      pointer-events: none;
      opacity: 0.88;
    }
    button.is-installed-pop {
      animation: btnPop 260ms cubic-bezier(0.22, 1, 0.36, 1);
    }
    .btn-spinner {
      width: 14px;
      height: 14px;
      border-radius: 9999px;
      border: 2px solid currentColor;
      border-top-color: transparent;
      display: inline-block;
      animation: btnSpin 0.65s linear infinite;
      flex-shrink: 0;
    }
    .mkt-skeleton {
      height: 118px;
      border-radius: 10px;
      border: 1px solid #E2E8F0;
      background: linear-gradient(90deg, #F8FAFC 0%, #F1F5F9 50%, #F8FAFC 100%);
      animation: mktSkeletonPulse 1.2s ease-in-out infinite;
    }
    .oauth-error-banner {
      padding: 9px 12px;
      border-radius: 8px;
      background: #FEF2F2;
      border: 1px solid #FECACA;
      color: #991B1B;
      font-size: 12.5px;
      line-height: 1.45;
    }
    @media (prefers-reduced-motion: reduce) {
      button:not(:disabled):hover, button:not(:disabled):active { transform: none; }
      .btn-spinner, .mkt-skeleton, button.is-installed-pop { animation: none; }
    }
    .skills-popover.open { transform-origin: bottom left; animation: nanoPopIn 150ms cubic-bezier(0.22, 1, 0.36, 1) both; }
    .modal-backdrop.open { animation: nanoBackdropIn 140ms ease-out both; }
    .modal-backdrop.open .modal { animation: nanoPopIn 180ms cubic-bezier(0.22, 1, 0.36, 1) both; }
    .usage-mini-fill, .progress > div { transition: width 360ms cubic-bezier(0.22, 1, 0.36, 1); }
    #topbar-cap-count::before {
      content: '';
      width: 6px;
      height: 6px;
      border-radius: 9999px;
      background: var(--success);
      animation: nanoStatusPulse 2.2s ease-in-out infinite;
    }
    @media (prefers-reduced-motion: reduce) {
      *, *::before, *::after {
        animation-duration: 0.001ms !important;
        animation-iteration-count: 1 !important;
        transition-duration: 0.001ms !important;
      }
      .view.active, .msg, .welcome h1, .chat-brand-hero, .kpi-card, .dash-card, .mkt-card, .model-row, .profile-card, .hier-tree-node, .hier-task-card, .hier-msg-item, .activity-item, .resource-item, .usage-chart rect, .kpi-spark, .skills-popover.open, .global-search-dropdown.open, .modal-backdrop.open, .modal-backdrop.open .modal, .evo-antenna-tip, .status-dot.healthy, .status-dot.connected, .status-dot.running, .hier-status.running, .notif-badge, #topbar-cap-count::before, #topbar-notif-btn:hover .lucide-icon { animation: none !important; }
      .mkt-icon img { transition: none; }
      .sidebar, .brand-logo-wrap svg, .chat-logo-svg, .icon-btn, .nav-item .nav-icon, .chip, button.primary, button.secondary, button.ghost, button.danger, .prov-tab, .dash-link-btn, .kpi-card, .kpi-badge, .dash-card, .agent-tile, .health-tile, .usage-ring-wrap svg circle:last-child, .activity-item, .resource-item, .resource-item .resource-left svg, .hier-tree-node, .hier-task-card, .hier-msg-item, .hier-status, .model-row, .profile-card, .search-res-btn, .mkt-card, .mkt-icon, .usage-mini-fill, .progress > div, .dash-interactive, .dash-card-chevron, .toast, .filter-pill { transition: none !important; }
    }
    /* Interactive dashboard controls & affordances */
    .dash-interactive {
      font: inherit;
      color: inherit;
      text-align: left;
      cursor: pointer;
      appearance: none;
      -webkit-appearance: none;
    }
    .dash-interactive:focus-visible,
    .health-pill:focus-visible,
    .dash-badge-btn:focus-visible,
    .dash-inline-btn:focus-visible,
    .filter-pill:focus-visible,
    .usage-chart rect[data-date]:focus-visible {
      outline: 2px solid #2563EB;
      outline-offset: 2px;
    }
    button.kpi-card {
      width: 100%;
      position: relative;
    }
    .kpi-chevron {
      position: absolute;
      top: 12px;
      right: 12px;
      color: #94A3B8;
      transition: transform 150ms cubic-bezier(0.22, 1, 0.36, 1), color 140ms ease-out;
    }
    button.kpi-card:hover .kpi-chevron,
    .dash-interactive:hover .dash-card-chevron {
      color: #2563EB;
      transform: translateX(2px);
    }
    .dash-card-chevron {
      color: #94A3B8;
      flex-shrink: 0;
      transition: transform 150ms cubic-bezier(0.22, 1, 0.36, 1), color 140ms ease-out;
    }
    button.usage-ring-wrap {
      background: transparent;
      border: 1px solid transparent;
      border-radius: 9999px;
      padding: 0;
      cursor: pointer;
      transition: transform 150ms cubic-bezier(0.22, 1, 0.36, 1), border-color 140ms ease-out;
    }
    button.usage-ring-wrap:hover { transform: scale(1.04); border-color: #BFDBFE; }
    button.usage-row {
      width: 100%;
      background: transparent;
      border: 1px solid transparent;
      border-radius: 6px;
      padding: 3px 6px;
      margin: -3px -6px;
      transition: background 120ms ease-out, border-color 120ms ease-out, transform 140ms cubic-bezier(0.22, 1, 0.36, 1);
    }
    button.usage-row:hover { background: #F8FAFC; border-color: #E2E8F0; transform: translateX(2px); }
    button.agent-tile, button.health-tile {
      width: 100%;
    }
    button.agent-tile:active, button.health-tile:active, button.kpi-card:active { transform: translateY(0) scale(0.98); }
    button.dash-foot-btn {
      background: transparent;
      border: 1px solid transparent;
      border-radius: 6px;
      padding: 3px 6px;
      margin: -3px -6px;
      display: inline-flex;
      align-items: center;
      gap: 6px;
      font-size: 12px;
      color: #64748B;
      cursor: pointer;
      transition: background 120ms ease-out, color 120ms ease-out, border-color 120ms ease-out;
    }
    button.dash-foot-btn:hover { background: #F8FAFC; border-color: #E2E8F0; color: #0F172A; }
    button.health-pill {
      background: transparent;
      border: 1px solid transparent;
      border-radius: 9999px;
      padding: 4px 10px;
      cursor: pointer;
      transition: background 130ms ease-out, border-color 130ms ease-out;
    }
    button.health-pill:hover { background: #F8FAFC; border-color: #E2E8F0; }
    button.dash-badge-btn {
      cursor: pointer;
      border: 1px solid transparent;
      transition: transform 130ms cubic-bezier(0.22, 1, 0.36, 1), filter 130ms ease-out;
    }
    button.dash-badge-btn:hover { filter: brightness(0.96); transform: translateY(-0.5px); }
    button.cap-intel-side {
      background: transparent;
      border: 1px solid transparent;
      border-radius: 7px;
      padding: 5px 6px;
      margin: -5px -6px;
      width: calc(100% + 12px);
      transition: background 120ms ease-out, border-color 120ms ease-out;
    }
    button.cap-intel-side:hover { background: #FFFFFF; border-color: #CBD5E1; }
    button.cap-intel-side.cap-intel-sep {
      border-left: 1px solid #E2E8F0;
      border-radius: 0 7px 7px 0;
      padding-left: 12px;
      margin-left: 0;
      width: calc(100% + 6px);
    }
    button.pipeline-step {
      background: transparent;
      border: 1px solid transparent;
      border-radius: 6px;
      padding: 3px 6px;
      margin: -3px -6px;
      color: #334155;
      font-size: 12px;
      font-weight: 500;
      cursor: pointer;
      transition: background 120ms ease-out, border-color 120ms ease-out, color 120ms ease-out;
    }
    button.pipeline-step:hover { background: #EFF6FF; border-color: #BFDBFE; color: #2563EB; }
    button.activity-item {
      width: calc(100% + 8px);
      background: transparent;
      border: 1px solid transparent;
    }
    button.activity-item:hover { border-color: #E2E8F0; }
    .resource-item-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 6px;
      border-radius: 7px;
      padding: 2px 4px;
      margin: -2px -4px;
      transition: background 120ms ease-out;
    }
    .resource-item-row:hover { background: #F8FAFC; }
    .resource-main-btn {
      flex: 1;
      min-width: 0;
      background: transparent;
      border: none;
      padding: 4px 4px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      font-size: 13px;
      color: #0F172A;
      cursor: pointer;
      border-radius: 6px;
    }
    .resource-main-btn .resource-left svg { transition: transform 150ms cubic-bezier(0.22, 1, 0.36, 1); }
    .resource-item-row:hover .resource-left svg { transform: scale(1.08); }
    .dash-inline-btn {
      flex-shrink: 0;
      background: #FFFFFF;
      border: 1px solid #E2E8F0;
      border-radius: 6px;
      padding: 3px 8px;
      font-size: 11px;
      font-weight: 600;
      color: #334155;
      cursor: pointer;
      transition: background 120ms ease-out, border-color 120ms ease-out, color 120ms ease-out, transform 120ms cubic-bezier(0.22, 1, 0.36, 1);
    }
    .dash-inline-btn:hover:not(:disabled) { background: #EFF6FF; border-color: #BFDBFE; color: #2563EB; }
    .dash-inline-btn:active:not(:disabled) { transform: scale(0.95); }
    .dash-inline-btn:disabled { opacity: 0.6; cursor: wait; }
    .dash-empty-btn {
      width: 100%;
      margin-top: 8px;
      background: #F8FAFC;
      border: 1px dashed #CBD5E1;
      border-radius: 8px;
      padding: 10px 12px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      font-size: 12.5px;
      font-weight: 500;
      color: #475569;
      cursor: pointer;
      transition: background 130ms ease-out, border-color 130ms ease-out, color 130ms ease-out;
    }
    .dash-empty-btn:hover { background: #EFF6FF; border-color: #93C5FD; color: #2563EB; }
    .usage-chart rect[data-date] { cursor: pointer; transition: fill 130ms ease-out, opacity 130ms ease-out; }
    .usage-chart rect[data-date]:hover { fill: #1D4ED8; opacity: 0.92; }
    .filter-pills { display: flex; gap: 6px; flex-wrap: wrap; align-items: center; }
    .filter-pill {
      background: #FFFFFF;
      border: 1px solid #E2E8F0;
      border-radius: 9999px;
      padding: 4px 10px;
      font-size: 12px;
      font-weight: 500;
      color: #475569;
      cursor: pointer;
      transition: background 120ms ease-out, border-color 120ms ease-out, color 120ms ease-out;
    }
    .filter-pill:hover { background: #F8FAFC; border-color: #CBD5E1; color: #0F172A; }
    .filter-pill.active { background: #EFF6FF; border-color: #BFDBFE; color: #2563EB; font-weight: 600; }
    .dash-section-flash { animation: dashFlashHighlight 900ms ease-out; }
    @keyframes dashFlashHighlight {
      0% { box-shadow: 0 0 0 3px rgba(37, 99, 235, 0.35); border-color: #2563EB; }
      100% { box-shadow: 0 1px 2px rgba(15, 23, 42, 0.04); border-color: #E2E8F0; }
    }
    .agent-row-btn {
      width: 100%;
      background: transparent;
      border: none;
      text-align: left;
      padding: 4px 2px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      cursor: pointer;
      color: inherit;
      font: inherit;
    }
    .agent-row-btn:hover strong { color: #2563EB; }
    .toast-container {
      position: fixed;
      right: 20px;
      bottom: 20px;
      z-index: 80;
      display: flex;
      flex-direction: column;
      gap: 8px;
      max-width: 340px;
      pointer-events: none;
    }
    .toast {
      pointer-events: auto;
      background: #FFFFFF;
      border: 1px solid #E2E8F0;
      border-left: 3px solid #10B981;
      border-radius: 9px;
      padding: 10px 12px;
      box-shadow: 0 8px 24px rgba(15, 23, 42, 0.1);
      font-size: 12.5px;
      font-weight: 500;
      color: #0F172A;
      animation: nanoSlideInRight 180ms cubic-bezier(0.22, 1, 0.36, 1) both;
    }
    .toast.warn { border-left-color: #D97706; }
    .toast.err { border-left-color: #DC2626; }
    .toast.info { border-left-color: #2563EB; }

    /* Pure-white light-mode dashboard grid */
    .dash-wrap { max-width: 1280px; margin: 0 auto; display: flex; flex-direction: column; gap: 16px; }
    .dash-header { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
    .dash-header h1 { margin: 0; font-size: 22px; font-weight: 700; letter-spacing: -0.025em; color: var(--text); }
    .dash-kpi-grid { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 14px; }
    .dash-3col { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 16px; }
    .dash-card {
      background: #FFFFFF;
      border: 1px solid #E2E8F0;
      border-radius: 12px;
      padding: 16px 18px;
      box-shadow: 0 1px 2px rgba(15, 23, 42, 0.04);
      display: flex;
      flex-direction: column;
      gap: 12px;
      min-width: 0;
    }
    .dash-card-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
    }
    .dash-card-title {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      font-size: 14.5px;
      font-weight: 650;
      color: #0F172A;
      letter-spacing: -0.01em;
    }
    .dash-card-title .lucide-icon { color: #0891B2; }
    .dash-link-btn {
      background: transparent;
      border: none;
      color: #2563EB;
      font-size: 12.5px;
      font-weight: 600;
      cursor: pointer;
      padding: 2px 4px;
      border-radius: 5px;
      display: inline-flex;
      align-items: center;
      gap: 3px;
      white-space: nowrap;
      flex-shrink: 0;
    }
    .dash-link-btn:hover { background: #EFF6FF; }
    .kpi-card {
      background: #FFFFFF;
      border: 1px solid #E2E8F0;
      border-radius: 12px;
      padding: 16px;
      box-shadow: 0 1px 2px rgba(15, 23, 42, 0.04);
      display: flex;
      flex-direction: column;
      gap: 10px;
      min-width: 0;
    }
    .kpi-top { display: flex; align-items: center; gap: 12px; }
    .kpi-badge {
      width: 36px;
      height: 36px;
      border-radius: 9999px;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      flex-shrink: 0;
    }
    .kpi-badge.cyan { background: #ECFEFF; color: #0891B2; }
    .kpi-badge.emerald { background: #ECFDF5; color: #059669; }
    .kpi-badge.red { background: #FEF2F2; color: #DC2626; }
    .kpi-badge.blue { background: #EFF6FF; color: #2563EB; }
    .kpi-badge.indigo { background: #EEF2FF; color: #4F46E5; }
    .kpi-val {
      font-size: 24px;
      font-weight: 700;
      line-height: 1.1;
      color: #0F172A;
      font-variant-numeric: tabular-nums;
      letter-spacing: -0.02em;
    }
    .kpi-label { font-size: 12.5px; color: #64748B; font-weight: 500; margin-top: 2px; }
    .kpi-spark { width: 100%; height: 28px; display: block; }
    .usage-split { display: flex; align-items: center; gap: 16px; }
    .usage-ring-wrap { position: relative; width: 84px; height: 84px; flex-shrink: 0; display: flex; align-items: center; justify-content: center; }
    .usage-ring-label { position: absolute; text-align: center; font-variant-numeric: tabular-nums; }
    .usage-ring-pct { font-size: 17px; font-weight: 700; color: #0F172A; line-height: 1.1; }
    .usage-ring-sub { font-size: 10px; color: #64748B; font-weight: 500; }
    .usage-metrics { flex: 1; display: flex; flex-direction: column; gap: 8px; min-width: 0; }
    .usage-row { display: flex; align-items: center; justify-content: space-between; gap: 8px; font-size: 12.5px; flex-wrap: nowrap; min-width: 0; }
    .usage-row-lbl { display: inline-flex; align-items: center; gap: 6px; color: #64748B; font-weight: 500; white-space: nowrap; min-width: 0; overflow: hidden; text-overflow: ellipsis; flex: 1; }
    .usage-row-val { color: #0F172A; font-weight: 700; font-variant-numeric: tabular-nums; white-space: nowrap; flex-shrink: 0; }
    .usage-chart { width: 100%; height: 76px; display: block; }
    .agent-grid-4 { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 8px; }
    .agent-tile {
      background: #F8FAFC;
      border: 1px solid #E2E8F0;
      border-radius: 9px;
      padding: 12px 6px;
      text-align: center;
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 4px;
    }
    .agent-tile-num { font-size: 20px; font-weight: 700; color: #0F172A; font-variant-numeric: tabular-nums; line-height: 1.15; }
    .agent-tile-lbl { font-size: 11px; color: #64748B; font-weight: 500; }
    .dash-footer-bar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      padding-top: 10px;
      border-top: 1px solid #F1F5F9;
      font-size: 12px;
      color: #64748B;
      flex-wrap: wrap;
    }
    .status-dot { width: 8px; height: 8px; border-radius: 9999px; display: inline-block; flex-shrink: 0; }
    .status-dot.healthy, .status-dot.active, .status-dot.ready, .status-dot.connected { background: #10B981; }
    .status-dot.running { background: #2563EB; }
    .status-dot.degraded, .status-dot.warning, .status-dot.not_configured, .status-dot.idle { background: #D97706; }
    .status-dot.error, .status-dot.failed { background: #DC2626; }
    .health-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; }
    .health-tile {
      background: #F8FAFC;
      border: 1px solid #E2E8F0;
      border-radius: 9px;
      padding: 10px 12px;
      display: flex;
      flex-direction: column;
      gap: 3px;
    }
    .health-tile-top { display: flex; align-items: center; justify-content: space-between; gap: 6px; font-size: 12px; color: #64748B; font-weight: 500; }
    .health-tile-val { font-size: 16px; font-weight: 700; color: #0F172A; font-variant-numeric: tabular-nums; }
    .health-tile-sub { font-size: 11px; color: #64748B; }
    .cap-intel-box {
      background: #F8FAFC;
      border: 1px solid #E2E8F0;
      border-radius: 9px;
      padding: 12px;
      display: grid;
      grid-template-columns: 1.3fr 1fr;
      gap: 12px;
      align-items: center;
    }
    .cap-intel-side { display: flex; align-items: center; gap: 10px; min-width: 0; }
    .cap-intel-sep { border-left: 1px solid #E2E8F0; padding-left: 12px; }
    .pipeline-row { display: flex; align-items: center; justify-content: space-between; gap: 6px; flex-wrap: wrap; padding-top: 4px; font-size: 12px; font-weight: 500; color: #334155; }
    .pipeline-step { display: inline-flex; align-items: center; gap: 5px; }
    .activity-list { list-style: none; padding: 0; margin: 0; display: flex; flex-direction: column; gap: 8px; }
    .activity-item { display: flex; align-items: center; justify-content: space-between; gap: 8px; font-size: 12.5px; color: #0F172A; }
    .activity-left { display: flex; align-items: center; gap: 8px; min-width: 0; flex: 1; }
    .activity-text { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .activity-time { font-size: 11.5px; color: #64748B; flex-shrink: 0; font-variant-numeric: tabular-nums; }
    .resource-list { list-style: none; padding: 0; margin: 0; display: flex; flex-direction: column; gap: 9px; }
    .resource-item { display: flex; align-items: center; justify-content: space-between; gap: 10px; font-size: 13px; color: #0F172A; }
    .resource-left { display: inline-flex; align-items: center; gap: 9px; font-weight: 500; }
    .resource-right { display: inline-flex; align-items: center; gap: 6px; font-size: 12px; font-weight: 500; }
    .global-search-wrap { position: relative; flex: 1; max-width: 380px; min-width: 0; }
    .global-search-box {
      display: flex;
      align-items: center;
      gap: 8px;
      background: #F8FAFC;
      border: 1px solid #E2E8F0;
      border-radius: 8px;
      padding: 6px 10px;
      color: #64748B;
      transition: border-color 140ms var(--ease), box-shadow 140ms var(--ease), background 140ms var(--ease);
    }
    .global-search-box:focus-within { background: #FFFFFF; border-color: #2563EB; box-shadow: var(--ring); }
    .global-search-box input {
      border: none;
      background: transparent;
      box-shadow: none;
      padding: 0;
      width: 100%;
      font-size: 13px;
      color: #0F172A;
    }
    .global-search-box input:focus { outline: none; box-shadow: none; }
    .search-kbd {
      font-family: var(--font-mono);
      font-size: 10.5px;
      color: #64748B;
      background: #FFFFFF;
      border: 1px solid #E2E8F0;
      border-radius: 4px;
      padding: 1px 5px;
      white-space: nowrap;
      flex-shrink: 0;
    }
    .global-search-dropdown {
      display: none;
      position: absolute;
      top: calc(100% + 6px);
      left: 0;
      right: 0;
      background: #FFFFFF;
      border: 1px solid #E2E8F0;
      border-radius: 10px;
      box-shadow: 0 10px 26px rgba(15, 23, 42, 0.08);
      padding: 8px;
      z-index: 40;
      max-height: 360px;
      overflow-y: auto;
    }
    .global-search-dropdown.open { display: block; }
    .search-group-lbl { font-size: 11px; font-weight: 600; color: #64748B; padding: 6px 8px 3px; }
    .search-res-btn {
      width: 100%;
      text-align: left;
      background: transparent;
      border: none;
      border-radius: 6px;
      padding: 7px 8px;
      cursor: pointer;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      color: #0F172A;
      font-size: 12.5px;
    }
    .search-res-btn:hover { background: #EFF6FF; color: #2563EB; }
    .notif-btn { position: relative; }
    .notif-badge {
      position: absolute;
      top: -4px;
      right: -4px;
      min-width: 16px;
      height: 16px;
      padding: 0 4px;
      border-radius: 9999px;
      background: #DC2626;
      color: #FFFFFF;
      font-size: 10px;
      font-weight: 700;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      font-variant-numeric: tabular-nums;
    }
    .health-pill { display: inline-flex; align-items: center; gap: 6px; font-size: 12.5px; font-weight: 500; color: #334155; white-space: nowrap; }
    /* Hierarchical Multi-Agent Live View */
    .hier-status {
      display: inline-flex; align-items: center; gap: 5px;
      padding: 2px 8px; border-radius: 9999px; font-size: 11px; font-weight: 600;
      text-transform: uppercase; letter-spacing: 0.02em; white-space: nowrap;
    }
    .hier-status.idle { background: #F1F5F9; color: #475569; }
    .hier-status.queued { background: #EEF2FF; color: #4F46E5; }
    .hier-status.running { background: #EFF6FF; color: #2563EB; }
    .hier-status.waiting { background: #FFFBEB; color: #B45309; }
    .hier-status.completed { background: #ECFDF5; color: #059669; }
    .hier-status.failed { background: #FEF2F2; color: #DC2626; }
    .hier-status.cancelled { background: #F1F5F9; color: #64748B; }
    .hier-status.skipped { background: #F8FAFC; color: #64748B; border: 1px dashed #CBD5E1; }
    .hier-tree-node { border: 1px solid #E2E8F0; border-radius: 8px; padding: 8px 10px; background: #FFFFFF; margin-top: 6px; }
    .hier-tree-children { margin-left: 20px; border-left: 2px solid #E2E8F0; padding-left: 12px; }
    .hier-wave-box { border: 1px solid #E2E8F0; border-radius: 9px; padding: 10px 12px; background: #F8FAFC; margin-top: 8px; }
    .hier-wave-tasks { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 8px; margin-top: 6px; }
    .hier-task-card { background: #FFFFFF; border: 1px solid #E2E8F0; border-radius: 7px; padding: 8px 10px; font-size: 12px; }
    .hier-msg-feed { list-style: none; padding: 0; margin: 0; max-height: 280px; overflow-y: auto; display: flex; flex-direction: column; gap: 6px; }
    .hier-msg-item { border: 1px solid #E2E8F0; border-radius: 7px; padding: 7px 10px; font-size: 12px; background: #FFFFFF; }
    /* Models & Providers + Profiles */
    .prov-tabs { display: flex; gap: 6px; flex-wrap: wrap; border-bottom: 1px solid #E2E8F0; padding-bottom: 10px; margin-bottom: 12px; }
    .prov-tab {
      display: inline-flex; align-items: center; gap: 7px; padding: 6px 12px;
      border-radius: 8px; border: 1px solid #E2E8F0; background: #FFFFFF; color: #334155;
      font-size: 12.5px; font-weight: 600; cursor: pointer;
      transition: background 140ms var(--ease), border-color 140ms var(--ease), color 140ms var(--ease);
    }
    .prov-tab:hover { background: #F8FAFC; border-color: #CBD5E1; }
    .prov-tab.active { background: #EFF6FF; border-color: #BFDBFE; color: #2563EB; }
    .prov-subpills { display: flex; gap: 6px; flex-wrap: wrap; margin-bottom: 12px; }
    .prov-status {
      display: inline-flex; align-items: center; gap: 5px; font-size: 11px; font-weight: 600;
      padding: 2px 8px; border-radius: 9999px; white-space: nowrap;
    }
    .prov-status.connected { background: #ECFDF5; color: #059669; }
    .prov-status.configured { background: #EFF6FF; color: #2563EB; }
    .prov-status.key_needed { background: #FFFBEB; color: #B45309; }
    .prov-status.error { background: #FEF2F2; color: #DC2626; }
    .model-row {
      display: flex; align-items: center; justify-content: space-between; gap: 10px;
      padding: 9px 10px; border: 1px solid #E2E8F0; border-radius: 8px; background: #FFFFFF;
      margin-top: 6px; flex-wrap: wrap;
    }
    .model-row.hidden-model { opacity: 0.55; background: #F8FAFC; }
    .model-row-main { min-width: 0; flex: 1; }
    .model-row-id { font-family: var(--font-mono); font-size: 11.5px; color: #64748B; overflow-wrap: anywhere; }
    .profile-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(280px, 1fr)); gap: 12px; margin-top: 10px; }
    .profile-card {
      border: 1px solid #E2E8F0; border-radius: 10px; padding: 12px 14px; background: #FFFFFF;
      display: flex; flex-direction: column; gap: 8px; box-shadow: 0 1px 2px rgba(15, 23, 42, 0.04);
    }
    .profile-card.is-default { border-color: #2563EB; background: #F8FAFF; }
    .hier-grid-2 { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 16px; }
    @media (max-width: 1080px) { .search-kbd { display: none; } }
    @media (max-width: 960px) { .hier-grid-2 { grid-template-columns: 1fr; } #topbar-health-text { display: none; } }
    @media (max-width: 1160px) {
      .dash-kpi-grid { grid-template-columns: repeat(3, minmax(0, 1fr)); }
      .dash-3col { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    }
    @media (max-width: 820px) {
      .app { flex-direction: column; }
      .sidebar { width: 100%; max-width: 100%; height: auto; border-right: none; border-bottom: 1px solid #E2E8F0; transition: none; }
      .nav-wrap { flex-direction: row; overflow-x: auto; padding: 8px 10px; gap: 4px; }
      .nav-item { width: auto; white-space: nowrap; flex-shrink: 0; }
      .nav-item::before { display: none; }
      .nav-divider, .sidebar-footer, .history-section { display: none; }
      .topbar { height: auto; min-height: 56px; padding: 10px 16px; flex-wrap: wrap; gap: 8px; }
      .inspector-grid { grid-template-columns: 1fr; }
      .dash-kpi-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
      .dash-3col { grid-template-columns: 1fr; }
      .cap-intel-box { grid-template-columns: 1fr; }
      .cap-intel-sep { border-left: none; border-top: 1px solid #E2E8F0; padding-left: 0; padding-top: 10px; }
      .global-search-wrap { max-width: 100%; }
    }
  </style>
</head>
<body>
  <div class="app">
    <aside class="sidebar" id="sidebar">
      <div class="sidebar-top">
        <div class="brand">
          <div class="brand-left">
            <div class="brand-logo-wrap" id="brand-icon-slot" aria-hidden="true">
              <svg width="44" height="28" viewBox="0 0 64 40" fill="none" xmlns="http://www.w3.org/2000/svg">
                <defs>
                  <linearGradient id="evo-logo-grad" x1="4" y1="20" x2="60" y2="20" gradientUnits="userSpaceOnUse">
                    <stop offset="0%" stop-color="#06B6D4" />
                    <stop offset="100%" stop-color="#2563EB" />
                  </linearGradient>
                </defs>
                <!-- Antenna -->
                <line x1="32" y1="2.5" x2="32" y2="6.5" stroke="url(#evo-logo-grad)" stroke-width="2" stroke-linecap="round" />
                <circle class="evo-antenna-tip" cx="32" cy="2.2" r="2" fill="url(#evo-logo-grad)" />
                <!-- Side ear nubs -->
                <rect x="20" y="9.5" width="3" height="5" rx="1.5" fill="url(#evo-logo-grad)" />
                <rect x="41" y="9.5" width="3" height="5" rx="1.5" fill="url(#evo-logo-grad)" />
                <!-- Rounded-pill robot head centered above loop crossover -->
                <rect x="23" y="6.5" width="18" height="11" rx="5.5" fill="url(#evo-logo-grad)" />
                <rect x="26" y="9.2" width="12" height="5.6" rx="2.8" fill="#0F172A" />
                <circle cx="29.4" cy="12" r="1.35" fill="#FFFFFF" />
                <circle cx="34.6" cy="12" r="1.35" fill="#FFFFFF" />
                <!-- Symmetric horizontal infinity ribbon -->
                <path d="M32 25.5 C26.5 18.5, 16.5 17.5, 11.5 21.5 C6.5 25.5, 7 32.5, 13.5 34.5 C20 36.5, 27.5 31.5, 32 25.5 C36.5 19.5, 44 14.5, 50.5 16.5 C57 18.5, 57.5 25.5, 52.5 29.5 C47.5 33.5, 37.5 32.5, 32 25.5 Z" stroke="url(#evo-logo-grad)" stroke-width="4.5" stroke-linecap="round" stroke-linejoin="round" fill="none" />
              </svg>
            </div>
            <span class="brand-text">EvoHarness</span>
          </div>
          <button class="icon-btn" id="sidebar-collapse-btn" data-tooltip="Toggle sidebar" data-tooltip-pos="bottom" aria-label="Toggle sidebar"></button>
        </div>
        <nav class="nav-wrap" id="nav-tabs">
          <button class="nav-item active" data-view="dashboard"><span class="nav-icon" data-icon="home"></span><span class="nav-label">Dashboard</span></button>
          <button class="nav-item" data-view="chat"><span class="nav-icon" data-icon="chat"></span><span class="nav-label">Chat</span></button>
          <button class="nav-item" data-view="agents"><span class="nav-icon" data-icon="bot"></span><span class="nav-label">Agents</span></button>
          <button class="nav-item" data-view="browser"><span class="nav-icon" data-icon="globe"></span><span class="nav-label">Browser</span></button>
          <button class="nav-item" data-view="skills"><span class="nav-icon" data-icon="blocks"></span><span class="nav-label">Skills</span></button>
          <button class="nav-item" data-view="marketplace"><span class="nav-icon" data-icon="store"></span><span class="nav-label">Marketplace</span></button>
          <button class="nav-item" data-view="vault"><span class="nav-icon" data-icon="book"></span><span class="nav-label">Memory / Vault</span></button>
          <button class="nav-item" data-view="audit"><span class="nav-icon" data-icon="fileText"></span><span class="nav-label">Audit Logs</span></button>
          <div class="nav-divider"></div>
          <button class="nav-item" data-view="settings"><span class="nav-icon" data-icon="settings"></span><span class="nav-label">Settings</span></button>
          <button class="nav-item" data-view="status"><span class="nav-icon" data-icon="activity"></span><span class="nav-label">System Status</span></button>
        </nav>
        <div class="nav-divider"></div>
        <div class="history-section" id="chat-history-section">
          <div class="history-header">
            <span class="history-title">Previous Chats</span>
            <span class="history-count num" id="chat-history-count">0</span>
          </div>
          <div class="history-list" id="chat-history-list"></div>
        </div>
      </div>
    </aside>

    <main class="main">
      <header class="topbar">
        <div class="row" style="flex:1;min-width:0;gap:14px;flex-wrap:nowrap;">
          <span class="topbar-title" id="topbar-title" style="white-space:nowrap;flex-shrink:0;">Dashboard</span>
          <div class="global-search-wrap" id="global-search-wrap">
            <div class="global-search-box">
              <span class="nav-icon" data-icon="search"></span>
              <input id="global-search-input" type="text" placeholder="Search agents, tasks, skills..." autocomplete="off" aria-label="Search agents, tasks, or skills" />
              <span class="search-kbd">Ctrl + K</span>
            </div>
            <div class="global-search-dropdown" id="global-search-dropdown"></div>
          </div>
        </div>
        <div class="row" style="gap:10px;flex-wrap:nowrap;flex-shrink:0;">
          <button type="button" class="health-pill" id="topbar-health-pill" aria-label="View system health status" data-tooltip="Open System Status" data-tooltip-pos="bottom"><span class="status-dot healthy" id="topbar-health-dot"></span><span id="topbar-health-text">Healthy</span></button>
          <button class="icon-btn notif-btn" id="topbar-notif-btn" data-tooltip="Pending alerts &amp; audit events" data-tooltip-pos="bottom" aria-label="Notifications">
            <span class="nav-icon" data-icon="bell"></span>
            <span class="notif-badge" id="topbar-notif-badge" style="display:none;">0</span>
          </button>
          <button class="secondary" id="open-keys-btn" data-tooltip="Manage API &amp; LLM provider keys" data-tooltip-pos="bottom">
            <span class="nav-icon" data-icon="key"></span>
            <span>API &amp; LLM Keys</span>
            <span id="keys-badge" class="count-inline num">0</span>
          </button>
          <span id="hdr-ponytail" class="badge accent" style="display:none;">full</span>
          <span id="topbar-cap-count" class="badge num" style="display:none;">0 operational</span>
        </div>
      </header>

      <!-- DASHBOARD VIEW (3-Row Live Operational Grid) -->
      <section id="view-dashboard" class="view active">
        <div class="container">
          <div class="dash-wrap">
            <div class="dash-header">
              <h1>Dashboard</h1>
              <button class="ghost" data-tone="sky" id="refresh-dashboard-btn"><span class="nav-icon" data-icon="refresh"></span><span>Refresh</span></button>
            </div>

            <!-- Row 1: 5 Task KPI Cards -->
            <div class="dash-kpi-grid" id="dash-kpi-grid"></div>

            <!-- Row 2: 3-Column Operational Grid -->
            <div class="dash-3col">
              <div class="dash-card" id="dash-usage-card">
                <div class="dash-card-head">
                  <span class="dash-card-title"><span class="nav-icon" data-icon="barChart2"></span><span>Usage &amp; Resources</span></span>
                  <button class="dash-link-btn" data-goto="models">View Details →</button>
                </div>
                <div id="dash-usage-body"></div>
              </div>

              <div class="dash-card" id="dash-agents-card">
                <div class="dash-card-head">
                  <span class="dash-card-title"><span class="nav-icon" data-icon="bot"></span><span>Agent Management</span></span>
                  <button class="dash-link-btn" data-goto="agents">View All →</button>
                </div>
                <div id="dash-agents-body"></div>
              </div>

              <div class="dash-card" id="dash-health-card">
                <div class="dash-card-head">
                  <span class="dash-card-title"><span class="nav-icon" data-icon="heartPulse"></span><span>System Health</span></span>
                  <button type="button" class="badge ok dash-badge-btn" id="dash-health-badge" data-goto="status" aria-label="Inspect system health checks">Healthy</button>
                </div>
                <div id="dash-health-body"></div>
              </div>
            </div>

            <!-- Row 3: 3-Column Intelligence & Activity Grid -->
            <div class="dash-3col">
              <div class="dash-card" id="dash-cap-card">
                <div class="dash-card-head">
                  <span class="dash-card-title"><span class="nav-icon" data-icon="wand2"></span><span>Capability Intelligence</span></span>
                  <button class="dash-link-btn" data-goto="skills">View Insights →</button>
                </div>
                <div id="dash-cap-body"></div>
              </div>

              <div class="dash-card" id="dash-activity-card">
                <div class="dash-card-head">
                  <span class="dash-card-title"><span class="nav-icon" data-icon="history"></span><span>Recent Activity</span></span>
                  <button class="dash-link-btn" data-goto="audit">View All →</button>
                </div>
                <div id="dash-activity-body"></div>
              </div>

              <div class="dash-card" id="dash-resources-card">
                <div class="dash-card-head">
                  <span class="dash-card-title"><span class="nav-icon" data-icon="link2"></span><span>Connected Resources</span></span>
                  <button class="dash-link-btn" data-goto="settings">View All →</button>
                </div>
                <div id="dash-resources-body"></div>
              </div>
            </div>
          </div>
        </div>
      </section>

      <!-- AGENTS VIEW (Live Hierarchical Multi-Agent Console + Registry) -->
      <section id="view-agents" class="view">
        <div class="container">
          <div class="dash-wrap">
            <div class="dash-card">
              <div class="dash-card-head">
                <span class="dash-card-title"><span class="nav-icon" data-icon="bot"></span><span>Hierarchical Multi-Agent Run</span></span>
                <span class="hier-status idle" id="hier-stream-badge">idle</span>
              </div>
              <div class="row" style="gap:8px;flex-wrap:wrap;">
                <input id="hier-obj-input" type="text" placeholder="Enter complex objective to run across Level 1 -> Level 2 -> Level 3 agents..." style="flex:1;min-width:260px;" />
                <select id="hier-tier-select" aria-label="Complexity tier">
                  <option value="">Auto Tier</option>
                  <option value="tier_1_simple">Tier 1 (Simple)</option>
                  <option value="tier_2_moderate">Tier 2 (Parallel Workers)</option>
                  <option value="tier_3_complex">Tier 3 (Supervisors + Workers)</option>
                </select>
                <button class="primary" id="hier-run-btn"><span class="nav-icon" data-icon="play"></span><span>Run Hierarchy</span></button>
                <button class="danger" id="hier-cancel-btn" disabled><span class="nav-icon" data-icon="x"></span><span>Cancel Run</span></button>
              </div>
              <div class="muted num" id="hier-run-meta">No active hierarchical run.</div>
            </div>

            <div class="hier-grid-2">
              <div class="dash-card">
                <div class="dash-card-head">
                  <span class="dash-card-title"><span class="nav-icon" data-icon="gitBranch"></span><span>Hierarchy Tree</span></span>
                  <span class="muted num" id="hier-agent-count">0 agents</span>
                </div>
                <div id="hier-tree-panel"><div class="muted">Run a task to inspect live Master → Supervisor → Worker delegation.</div></div>
              </div>

              <div class="dash-card">
                <div class="dash-card-head">
                  <span class="dash-card-title"><span class="nav-icon" data-icon="shield"></span><span>Audit &amp; Verification</span></span>
                  <span class="hier-status idle" id="hier-audit-badge">pending</span>
                </div>
                <div id="hier-audit-panel"><div class="muted">Auditor verdict will appear after aggregation.</div></div>
              </div>
            </div>

            <div class="dash-card">
              <div class="dash-card-head">
                <span class="dash-card-title"><span class="nav-icon" data-icon="activity"></span><span>DAG &amp; Execution Waves</span></span>
                <span class="muted num" id="hier-wave-summary">0 tasks</span>
              </div>
              <div id="hier-waves-panel"><div class="muted">No DAG waves executed yet.</div></div>
            </div>

            <div class="dash-card">
              <div class="dash-card-head">
                <span class="dash-card-title"><span class="nav-icon" data-icon="chat"></span><span>Agent Communication Feed</span></span>
                <select id="hier-msg-filter" aria-label="Filter message type">
                  <option value="">All types</option>
                  <option value="task_assign">task_assign</option>
                  <option value="finding">finding</option>
                  <option value="task_result">task_result</option>
                  <option value="assist_request">assist_request</option>
                  <option value="error_report">error_report</option>
                  <option value="audit_verdict">audit_verdict</option>
                </select>
              </div>
              <ul class="hier-msg-feed" id="hier-msg-feed"><li class="muted">No agent messages yet.</li></ul>
            </div>

            <div class="card" id="agents-registry-card">
              <div class="row" style="justify-content:space-between;margin-bottom:10px;flex-wrap:wrap;gap:8px;">
                <div class="row" style="gap:10px;flex-wrap:wrap;">
                  <h2 style="margin:0;">Registered Agents</h2>
                  <div class="filter-pills" id="agents-filter-bar" role="group" aria-label="Filter agents by status">
                    <button type="button" class="filter-pill active" data-agent-filter="all">All</button>
                    <button type="button" class="filter-pill" data-agent-filter="active">Active</button>
                    <button type="button" class="filter-pill" data-agent-filter="idle">Idle</button>
                    <button type="button" class="filter-pill" data-agent-filter="failed">Failed</button>
                  </div>
                </div>
                <button class="ghost" data-tone="sky" id="refresh-agents-btn"><span class="nav-icon" data-icon="refresh"></span><span>Refresh</span></button>
              </div>
              <ul class="list" id="agents-registry-list"></ul>
            </div>
          </div>
        </div>
      </section>

      <!-- SETTINGS VIEW -->
      <section id="view-settings" class="view">
        <div class="container">
          <div class="card" style="margin-bottom:14px;padding:14px 16px;">
            <div class="row" style="justify-content:space-between;margin-bottom:8px;flex-wrap:wrap;">
              <h2 style="margin:0;font-size:15px;">Voice &amp; Speech Pipeline (Independent LLM · STT · TTS)</h2>
              <span class="evo-voice-cfg-pill" id="settings-voice-stack-badge">Loading…</span>
            </div>
            <div id="settings-voice-panel" class="evo-voice-cfg-panel">
              <p class="muted" style="margin:0;">Loading voice pipeline settings…</p>
            </div>
          </div>
          <div class="card" style="margin-bottom:16px;">
            <div class="row" style="justify-content:space-between;align-items:center;margin-bottom:8px;">
              <h2 style="margin:0;">Google OAuth &amp; MCP Auto-Connect</h2>
              <span class="badge warn" id="settings-google-oauth-badge">Checking…</span>
            </div>
            <p class="muted" style="margin:0 0 12px;">Redirect to official Google sign-in using your real OAuth 2.0 Client ID &amp; Secret to automatically connect Google MCP servers and skills.</p>
            <div id="settings-google-oauth-panel"></div>
          </div>
          <div class="grid">
            <div class="card">
              <h2>API &amp; LLM Keys</h2>
              <p class="muted" id="settings-keys-summary">Loading vault summary…</p>
              <button class="primary" id="settings-open-keys-btn"><span class="nav-icon" data-icon="key"></span><span>Open Encrypted Vault</span></button>
            </div>
            <div class="card">
              <h2>Models &amp; Usage Limits</h2>
              <p class="muted" id="settings-usage-summary">Loading usage…</p>
              <button class="secondary" data-goto="models"><span class="nav-icon" data-icon="cpu"></span><span>Manage Models &amp; Limits</span></button>
            </div>
            <div class="card">
              <h2>Installed Capabilities</h2>
              <p class="muted" id="settings-caps-summary">Loading capabilities…</p>
              <button class="secondary" data-goto="installed"><span class="nav-icon" data-icon="box"></span><span>Manage Installed</span></button>
            </div>
            <div class="card">
              <h2>Runtime Policy</h2>
              <ul class="list" id="settings-runtime-list"></ul>
            </div>
          </div>
        </div>
      </section>

      <!-- CHAT VIEW -->
      <section id="view-chat" class="view">
        <div class="chat-section-bar">
          <div class="chat-bar-brand" aria-label="EvoHarness">
            <svg class="chat-logo-svg" width="30" height="19" viewBox="0 0 64 40" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
              <defs>
                <linearGradient id="evo-logo-grad-bar" x1="4" y1="20" x2="60" y2="20" gradientUnits="userSpaceOnUse">
                  <stop offset="0%" stop-color="#06B6D4" />
                  <stop offset="100%" stop-color="#2563EB" />
                </linearGradient>
              </defs>
              <line x1="32" y1="2.5" x2="32" y2="6.5" stroke="url(#evo-logo-grad-bar)" stroke-width="2" stroke-linecap="round" />
              <circle class="evo-antenna-tip" cx="32" cy="2.2" r="2" fill="url(#evo-logo-grad-bar)" />
              <rect x="20" y="9.5" width="3" height="5" rx="1.5" fill="url(#evo-logo-grad-bar)" />
              <rect x="41" y="9.5" width="3" height="5" rx="1.5" fill="url(#evo-logo-grad-bar)" />
              <rect x="23" y="6.5" width="18" height="11" rx="5.5" fill="url(#evo-logo-grad-bar)" />
              <rect x="26" y="9.2" width="12" height="5.6" rx="2.8" fill="#0F172A" />
              <circle cx="29.4" cy="12" r="1.35" fill="#FFFFFF" />
              <circle cx="34.6" cy="12" r="1.35" fill="#FFFFFF" />
              <path d="M32 25.5 C26.5 18.5, 16.5 17.5, 11.5 21.5 C6.5 25.5, 7 32.5, 13.5 34.5 C20 36.5, 27.5 31.5, 32 25.5 C36.5 19.5, 44 14.5, 50.5 16.5 C57 18.5, 57.5 25.5, 52.5 29.5 C47.5 33.5, 37.5 32.5, 32 25.5 Z" stroke="url(#evo-logo-grad-bar)" stroke-width="4.5" stroke-linecap="round" stroke-linejoin="round" fill="none" />
            </svg>
            <span>EvoHarness</span>
          </div>
          <button type="button" class="secondary" id="new-chat-btn" data-tooltip="Start a new conversation" data-tooltip-pos="bottom"><span class="nav-icon" data-icon="plus"></span><span>New Chat</span></button>
          <div class="chat-section-title" id="chat-section-title">New Conversation</div>
        </div>
        <div class="chat-scroll-wrap">
          <div class="chat-scroll" id="chat-scroll">
            <div class="chat-thread" id="chat-thread">
              <div class="welcome" id="chat-welcome">
                <div class="chat-brand-hero">
                  <svg class="chat-logo-svg" width="54" height="34" viewBox="0 0 64 40" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
                    <defs>
                      <linearGradient id="evo-logo-grad-chat" x1="4" y1="20" x2="60" y2="20" gradientUnits="userSpaceOnUse">
                        <stop offset="0%" stop-color="#06B6D4" />
                        <stop offset="100%" stop-color="#2563EB" />
                      </linearGradient>
                    </defs>
                    <line x1="32" y1="2.5" x2="32" y2="6.5" stroke="url(#evo-logo-grad-chat)" stroke-width="2" stroke-linecap="round" />
                    <circle class="evo-antenna-tip" cx="32" cy="2.2" r="2" fill="url(#evo-logo-grad-chat)" />
                    <rect x="20" y="9.5" width="3" height="5" rx="1.5" fill="url(#evo-logo-grad-chat)" />
                    <rect x="41" y="9.5" width="3" height="5" rx="1.5" fill="url(#evo-logo-grad-chat)" />
                    <rect x="23" y="6.5" width="18" height="11" rx="5.5" fill="url(#evo-logo-grad-chat)" />
                    <rect x="26" y="9.2" width="12" height="5.6" rx="2.8" fill="#0F172A" />
                    <circle cx="29.4" cy="12" r="1.35" fill="#FFFFFF" />
                    <circle cx="34.6" cy="12" r="1.35" fill="#FFFFFF" />
                    <path d="M32 25.5 C26.5 18.5, 16.5 17.5, 11.5 21.5 C6.5 25.5, 7 32.5, 13.5 34.5 C20 36.5, 27.5 31.5, 32 25.5 C36.5 19.5, 44 14.5, 50.5 16.5 C57 18.5, 57.5 25.5, 52.5 29.5 C47.5 33.5, 37.5 32.5, 32 25.5 Z" stroke="url(#evo-logo-grad-chat)" stroke-width="4.5" stroke-linecap="round" stroke-linejoin="round" fill="none" />
                  </svg>
                  <h1>EvoHarness</h1>
                </div>
                <div class="chips" id="starter-chips">
                  <button class="chip" data-prompt="Search Notion notes and send a Slack summary of MCP servers."><span class="nav-icon" data-icon="plug"></span><span>Search Notion &amp; Slack</span></button>
                  <button class="chip" data-prompt="Query our Postgres SQL database and summarize schema metrics."><span class="nav-icon" data-icon="database"></span><span>Query SQL database</span></button>
                </div>
              </div>
            </div>
          </div>
          <button type="button" class="chat-scroll-btn" id="chat-scroll-btn" data-tooltip="Jump to latest" aria-label="Scroll to latest message"><span class="nav-icon" data-icon="arrowDown"></span><span>Latest</span></button>
        </div>
        <div class="composer-wrap">
          <div class="composer">
            <div class="skills-popover" id="skills-popover">
              <div style="font-weight:600;margin-bottom:8px;">Active Skills</div>
              <ul class="list" id="composer-skills-list"></ul>
            </div>
            <textarea id="chat-input" placeholder="Message EvoHarness..."></textarea>
            <div class="composer-bar">
              <div class="composer-left">
                <button type="button" class="secondary" id="skills-toggle-btn" aria-expanded="false" data-tooltip="View active skills"><span class="nav-icon" data-icon="sliders"></span><span>Skills</span></button>
                <label class="model-select-wrap" data-tooltip="Select active model">
                  <span class="nav-icon" data-icon="cpu"></span>
                  <select id="model-select" aria-label="Select model"></select>
                </label>
                <label class="model-select-wrap" id="profile-quick-wrap" data-tooltip="Select saved profile sub-configuration" style="display:none;">
                  <span class="nav-icon" data-icon="sliders"></span>
                  <select id="profile-quick-select" aria-label="Select profile"></select>
                </label>
              </div>
              <div class="evo-voice-composer-actions">
                <button type="button" class="evo-voice-trigger-btn" id="voice-mode-btn" aria-label="Start live voice mode" data-tooltip="Live Voice Mode">
                  <span class="evo-voice-live-dot" aria-hidden="true"></span>
                  <svg class="evo-waveform-icon" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12h1"/><path d="M6 8v8"/><path d="M10 4v16"/><path d="M14 7v10"/><path d="M18 9v6"/><path d="M22 12h-1"/></svg>
                  <span>Voice</span>
                </button>
                <button type="button" class="primary" id="chat-send-btn"><span class="nav-icon" data-icon="send"></span><span>Send</span></button>
              </div>
            </div>
          </div>
        </div>
      </section>

      <!-- MARKETPLACE EXPLORER VIEW -->
      <section id="view-marketplace" class="view">
        <div class="container">
          <div class="card">
            <div class="row" style="justify-content:space-between;margin-bottom:12px;">
              <div class="tab-bar" id="mkt-type-tabs" style="margin-bottom:0;">
                <button class="ghost active" data-mkt-tab="all"><span class="nav-icon" data-icon="grid"></span><span>All</span></button>
                <button class="ghost" data-mkt-tab="mcp_server"><span class="nav-icon" data-icon="plug"></span><span>MCP Servers</span></button>
                <button class="ghost" data-mkt-tab="agent_skill"><span class="nav-icon" data-icon="book"></span><span>Agent Skills</span></button>
                <button class="ghost" data-mkt-tab="plugin"><span class="nav-icon" data-icon="box"></span><span>Plugins</span></button>
                <button class="ghost" data-mkt-tab="agent_framework"><span class="nav-icon" data-icon="cpu"></span><span>Agents</span></button>
                <button class="ghost" data-mkt-tab="inbuilt"><span class="nav-icon" data-icon="shield"></span><span>Inbuilt</span></button>
              </div>
              <button class="ghost" id="open-custom-reg-btn"><span class="nav-icon" data-icon="plus"></span><span>Custom Registry</span></button>
            </div>
            <div class="row" id="mkt-search-controls">
              <input id="mkt-query" type="text" placeholder="Search MCP servers, skills, plugins..." style="flex:1;min-width:220px;" />
              <select id="mkt-sort">
                <option value="relevance">Relevance</option>
                <option value="recently_updated">Recently Updated</option>
                <option value="newly_added">Newly Added</option>
                <option value="most_popular">Most Popular</option>
              </select>
              <select id="mkt-risk">
                <option value="">All Licenses</option>
                <option value="permissive">Permissive</option>
                <option value="copyleft">Copyleft</option>
                <option value="commercial_restricted">Commercial Restricted</option>
              </select>
              <select id="mkt-health">
                <option value="">All Health</option>
                <option value="active">Active (&lt;=30d)</option>
                <option value="maintained">Maintained (&lt;=180d)</option>
                <option value="stale">Stale</option>
              </select>
              <button class="primary" id="mkt-search-btn"><span class="nav-icon" data-icon="search"></span><span>Search</span></button>
            </div>
          </div>

          <div id="mkt-status-line" class="muted"></div>
          <div class="mkt-grid" id="mkt-results-list"></div>
        </div>
      </section>

      <!-- INSTALLED VIEW -->
      <section id="view-installed" class="view">
        <div class="container">
          <div class="card">
            <div class="row" style="justify-content:space-between;margin-bottom:8px;flex-wrap:wrap;gap:8px;">
              <div class="row" style="gap:10px;flex-wrap:wrap;">
                <h2 style="margin:0;">Installed Capabilities</h2>
                <div class="filter-pills" id="installed-filter-bar" role="group" aria-label="Filter installed capabilities">
                  <button type="button" class="filter-pill active" data-inst-filter="all">All</button>
                  <button type="button" class="filter-pill" data-inst-filter="mcp_server">MCP Servers</button>
                  <button type="button" class="filter-pill" data-inst-filter="agent_skill">Skills</button>
                  <button type="button" class="filter-pill" data-inst-filter="plugin">Plugins</button>
                  <button type="button" class="filter-pill" data-inst-filter="agent_framework">Agents</button>
                </div>
              </div>
              <div class="row" style="gap:6px;">
                <button class="secondary" data-goto="marketplace"><span class="nav-icon" data-icon="plus"></span><span>Browse Marketplace</span></button>
                <button class="ghost" data-tone="sky" id="refresh-installed-btn"><span class="nav-icon" data-icon="refresh"></span><span>Refresh</span></button>
              </div>
            </div>
            <ul class="list" id="installed-caps-list"></ul>
          </div>
        </div>
      </section>

      <!-- INSTALLED SKILLS VIEW -->
      <section id="view-skills" class="view">
        <div class="container">
          <div class="card">
            <div class="row" style="justify-content:space-between;margin-bottom:12px;">
              <div class="row">
                <h2 style="margin:0;">Installed Skills</h2>
                <span class="badge accent num" id="skills-total-badge">0</span>
              </div>
              <button class="ghost" data-tone="sky" id="refresh-skills-btn"><span class="nav-icon" data-icon="refresh"></span><span>Refresh</span></button>
            </div>
            <div class="row" style="margin-bottom:10px;">
              <input id="skills-filter-input" type="text" placeholder="Filter skills by name or description..." style="flex:1;min-width:220px;" />
            </div>
            <div class="tab-bar" id="skills-source-tabs" style="margin-bottom:0;"></div>
          </div>
          <div class="muted" id="skills-status-line"></div>
          <div class="mkt-grid" id="skills-cards-grid"></div>
        </div>
      </section>

      <!-- MODELS & PROVIDERS VIEW -->
      <section id="view-models" class="view">
        <div class="container">
          <div class="dash-wrap">
            <!-- 1. Multi-Profile Sub-Configurations -->
            <div class="dash-card">
              <div class="dash-card-head">
                <span class="dash-card-title"><span class="nav-icon" data-icon="sliders"></span><span>Model Sub-Configurations (Profiles)</span></span>
                <button class="primary" id="prof-new-btn"><span class="nav-icon" data-icon="plus"></span><span>New Profile</span></button>
              </div>
              <div class="muted" id="prof-status-line">Create named profiles to bind different providers, models, parameters, and roles.</div>
              <div class="profile-grid" id="profiles-grid"></div>
            </div>

            <!-- 2. Providers & BYOK Manager -->
            <div class="dash-card">
              <div class="dash-card-head">
                <span class="dash-card-title"><span class="nav-icon" data-icon="key"></span><span>Providers &amp; BYOK</span></span>
                <button class="ghost" data-tone="sky" id="prov-refresh-all-btn"><span class="nav-icon" data-icon="refresh"></span><span>Refresh</span></button>
              </div>
              <div class="prov-tabs" id="prov-category-tabs"></div>
              <div class="prov-subpills" id="prov-sub-pills" style="display:none;"></div>

              <div id="prov-detail-panel" class="card" style="background:#F8FAFC;margin:0;padding:14px;">
                <div class="row" style="justify-content:space-between;margin-bottom:10px;flex-wrap:wrap;">
                  <div class="row" style="gap:8px;">
                    <strong id="prov-active-name" style="font-size:15px;">Google Gemini</strong>
                    <span class="prov-status key_needed" id="prov-active-status">Key Needed</span>
                    <span class="muted num" id="prov-active-masked"></span>
                  </div>
                  <div class="muted num" id="prov-active-meta"></div>
                </div>
                <div class="grid" style="grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:10px;">
                  <div>
                    <label class="muted" for="prov-key-input">API Key (encrypted at rest)</label>
                    <div class="row" style="margin-top:4px;flex-wrap:nowrap;">
                      <input id="prov-key-input" type="password" placeholder="Enter API key to save/update" style="flex:1;min-width:0;" />
                      <button type="button" class="ghost" id="prov-key-toggle-btn" title="Show/Hide key">Show</button>
                    </div>
                  </div>
                  <div>
                    <label class="muted" for="prov-baseurl-input">Base URL</label>
                    <input id="prov-baseurl-input" type="text" placeholder="https://api.example.com/v1" style="width:100%;margin-top:4px;" />
                  </div>
                  <div id="prov-label-wrap" style="display:none;">
                    <label class="muted" for="prov-label-input">Provider Label</label>
                    <input id="prov-label-input" type="text" placeholder="My Custom Endpoint" style="width:100%;margin-top:4px;" />
                  </div>
                </div>
                <div class="row" style="margin-top:12px;gap:8px;flex-wrap:wrap;">
                  <button class="primary" id="prov-save-test-btn"><span class="nav-icon" data-icon="check"></span><span>Save &amp; Test Connection</span></button>
                  <button class="secondary" id="prov-fetch-models-btn"><span class="nav-icon" data-icon="refresh"></span><span>Fetch Live Models</span></button>
                  <button class="danger" id="prov-clear-key-btn"><span class="nav-icon" data-icon="trash"></span><span>Clear Key</span></button>
                  <span class="muted" id="prov-action-msg"></span>
                </div>
              </div>

              <!-- 3. Searchable Model Picker & Open-Source/Custom Editor -->
              <div style="margin-top:12px;">
                <div class="row" style="justify-content:space-between;gap:8px;flex-wrap:wrap;margin-bottom:8px;">
                  <input id="prov-model-search" type="text" placeholder="Search or filter models..." style="flex:1;min-width:200px;" />
                  <label class="row" style="font-size:12px;color:#64748B;cursor:pointer;">
                    <input id="prov-show-hidden-chk" type="checkbox" />
                    Show hidden
                  </label>
                  <button class="secondary" id="prov-toggle-add-model-btn"><span class="nav-icon" data-icon="plus"></span><span>Add Custom Model</span></button>
                </div>

                <div id="prov-add-model-form" class="card" style="display:none;background:#F8FAFC;margin-bottom:10px;padding:12px;">
                  <div class="grid" style="grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:8px;">
                    <input id="pm-name" type="text" placeholder="Display Name (e.g. Llama 3.3 70B Fast)" />
                    <input id="pm-model-id" type="text" placeholder="Exact Model ID (e.g. meta-llama/Llama-3.3-70B-Instruct)" />
                    <input id="pm-baseurl" type="text" placeholder="Base URL override (optional)" />
                    <input id="pm-ctx" type="number" value="128000" placeholder="Context Window" />
                  </div>
                  <div class="row" style="margin-top:8px;">
                    <button class="primary" id="pm-save-btn">Save Model</button>
                    <button class="ghost" id="pm-cancel-btn">Cancel</button>
                    <span class="muted" id="pm-msg"></span>
                  </div>
                </div>

                <div id="prov-models-list"></div>
              </div>
            </div>

            <!-- Usage & Limits (preserved) -->
            <div class="card" id="usage-limits-card">
              <div class="row" style="justify-content:space-between;">
                <h2 style="margin:0;">Usage &amp; Limits</h2>
                <div class="row">
                  <input id="limit-reqs" type="number" min="1" style="width:110px;" title="Daily Request Limit" />
                  <input id="limit-tokens" type="number" min="1" style="width:130px;" title="Daily Token Limit" />
                  <button class="ghost" id="save-limits-btn"><span class="nav-icon" data-icon="save"></span><span>Save Limits</span></button>
                </div>
              </div>
              <div class="grid" style="margin-top:12px;">
                <div>
                  <div class="muted num" id="usage-req-text">Requests: 0 / 500</div>
                  <div class="progress"><div id="usage-req-bar"></div></div>
                </div>
                <div>
                  <div class="muted num" id="usage-tok-text">Tokens: 0 / 1,000,000</div>
                  <div class="progress"><div id="usage-tok-bar"></div></div>
                </div>
              </div>
              <div class="muted" id="usage-quota-note" style="margin-top:6px;"></div>
              <ul class="list" id="usage-by-model" style="margin-top:10px;"></ul>
            </div>

            <!-- Local & Legacy Custom Models (preserved) -->
            <div class="card">
              <div class="row" style="justify-content:space-between;">
                <h2 style="margin:0;">Local &amp; All Runtime Models</h2>
                <button class="ghost" data-tone="sky" id="refresh-local-btn"><span class="nav-icon" data-icon="refresh"></span><span>Refresh Local</span></button>
              </div>
              <div class="muted" id="local-probe-status" style="margin:6px 0 10px;"></div>
              <ul class="list" id="models-list"></ul>
            </div>

            <div class="card" style="display:none;">
              <input id="cm-type" type="text" value="openai-compatible" />
              <input id="cm-name" type="text" />
              <input id="cm-model-id" type="text" />
              <input id="cm-base-url" type="text" />
              <input id="cm-env" type="text" />
              <input id="cm-ctx" type="number" value="128000" />
              <button id="cm-add-btn"></button>
              <span id="cm-msg"></span>
            </div>
          </div>
        </div>
      </section>

      <!-- MEMORY / VAULT VIEW -->
      <section id="view-vault" class="view">
        <div class="container">
          <div class="grid">
            <div class="card">
              <h2>Vault Notes</h2>
              <ul class="list" id="vault-list"></ul>
            </div>
            <div class="card">
              <h2 id="vault-note-title">Note</h2>
              <pre id="vault-note-body"></pre>
            </div>
          </div>
        </div>
      </section>

      <!-- AUDIT LOGS VIEW -->
      <section id="view-audit" class="view">
        <div class="container">
          <div class="card">
            <div class="row" style="justify-content:space-between;margin-bottom:8px;flex-wrap:wrap;gap:8px;">
              <div class="row" style="gap:10px;flex-wrap:wrap;">
                <h2 style="margin:0;">Audit Logs</h2>
                <div class="filter-pills" id="audit-filter-bar" role="group" aria-label="Filter audit logs">
                  <button type="button" class="filter-pill active" data-audit-filter="all">All</button>
                  <button type="button" class="filter-pill" data-audit-filter="runs">Runs</button>
                  <button type="button" class="filter-pill" data-audit-filter="completed">Completed</button>
                  <button type="button" class="filter-pill" data-audit-filter="errors">Errors</button>
                  <button type="button" class="filter-pill" data-audit-filter="pending">Pending</button>
                  <button type="button" class="filter-pill" data-audit-filter="skill_gate">Skill Gate</button>
                  <button type="button" class="filter-pill" data-audit-filter="approvals">Approvals</button>
                  <button type="button" class="filter-pill" data-audit-filter="marketplace">Marketplace</button>
                </div>
              </div>
              <div class="row" style="gap:6px;">
                <span class="muted num" id="audit-filter-meta"></span>
                <button class="ghost" data-tone="sky" id="refresh-audit-btn"><span class="nav-icon" data-icon="refresh"></span><span>Refresh</span></button>
              </div>
            </div>
            <ul class="list" id="audit-list"></ul>
          </div>
        </div>
      </section>

      <!-- INBUILT BROWSER SEARCH & LIVE FETCH VIEW -->
      <section id="view-browser" class="view">
        <div class="container">
          <div class="card">
            <div class="row" style="justify-content:space-between;align-items:center;margin-bottom:12px;">
              <div>
                <h3 style="margin:0;">Inbuilt Browser Tool</h3>
                <p class="muted" style="margin:4px 0 0;">Search the web live or enter any public URL to fetch clean markdown and links.</p>
              </div>
              <span class="badge accent" id="browser-mode-badge">Checking…</span>
            </div>
            <div class="row" style="gap:8px;flex-wrap:wrap;">
              <input id="browser-query-input" type="text" placeholder="Search the web (e.g. Node 22 release notes) or paste https://..." style="flex:1;min-width:240px;" />
              <button class="primary" id="browser-search-btn"><span class="nav-icon" data-icon="search"></span><span>Search</span></button>
              <button class="secondary" id="browser-open-btn"><span class="nav-icon" data-icon="globe"></span><span>Open URL</span></button>
            </div>
            <div class="row" style="margin-top:8px;justify-content:space-between;align-items:center;">
              <span id="browser-status-msg" class="muted" style="font-size:12px;">Ready</span>
              <span id="browser-meta-info" class="muted" style="font-size:12px;"></span>
            </div>
          </div>

          <div class="card" id="browser-results-card" style="display:none;">
            <h3 style="margin:0 0 10px;">Live Search Results</h3>
            <ul class="list" id="browser-results-list"></ul>
          </div>

          <div class="card" id="browser-reader-card" style="display:none;">
            <div class="row" style="justify-content:space-between;align-items:center;margin-bottom:8px;">
              <h3 id="browser-reader-title" style="margin:0;">Page Reader</h3>
              <a id="browser-reader-link" href="#" target="_blank" rel="noopener noreferrer" class="muted" style="font-size:12px;">Open original ↗</a>
            </div>
            <div id="browser-reader-body" class="md-body" style="max-height:480px;overflow-y:auto;padding:12px;background:var(--elevated);border-radius:8px;"></div>
            <div id="browser-reader-links" style="margin-top:12px;display:none;">
              <h4 style="margin:0 0 6px;font-size:12px;color:var(--muted);">Extracted Links</h4>
              <div id="browser-links-chips" class="chips" style="justify-content:flex-start;"></div>
            </div>
          </div>
        </div>
      </section>

      <!-- SYSTEM STATUS VIEW -->
      <section id="view-status" class="view">
        <div class="container">
          <div class="grid" id="status-cards"></div>
          <div class="card" id="manifest-card">
            <h3>Manifest Components</h3>
            <ul class="list" id="manifest-list"></ul>
          </div>
          <div class="card">
            <h3>Evolution Candidates</h3>
            <ul class="list" id="cand-list"></ul>
          </div>
        </div>
      </section>
    </main>
  </div>

  <!-- MODAL: API & LLM KEYS -->
  <div class="modal-backdrop" id="keys-modal">
    <div class="modal">
      <div class="modal-header">
        <h2 style="margin:0;">API &amp; LLM Keys</h2>
        <button class="ghost" id="close-keys-btn"><span class="nav-icon" data-icon="x"></span><span>Close</span></button>
      </div>
      <div class="tab-bar">
        <button class="ghost active" id="keys-tab-llm-btn"><span class="nav-icon" data-icon="cpu"></span><span>LLM Providers</span></button>
        <button class="ghost" id="keys-tab-api-btn"><span class="nav-icon" data-icon="key"></span><span>Integration Keys</span></button>
        <button class="ghost" id="keys-tab-oauth-btn"><span class="nav-icon" data-icon="globe"></span><span>Google OAuth</span></button>
        <button class="ghost" id="keys-tab-voice-btn"><span class="nav-icon" data-icon="sliders"></span><span>Voice (STT &amp; TTS)</span></button>
      </div>
      <div id="keys-tab-llm">
        <ul class="list" id="vault-llm-list"></ul>
      </div>
      <div id="keys-tab-oauth" style="display:none;">
        <div id="keys-google-oauth-panel">
          <p class="muted" style="margin:0;">Loading Google OAuth status…</p>
        </div>
      </div>
      <div id="keys-tab-voice" style="display:none;">
        <div id="keys-voice-panel" class="evo-voice-cfg-panel">
          <p class="muted" style="margin:0;">Loading voice pipeline settings…</p>
        </div>
      </div>
      <div id="keys-tab-api" style="display:none;">
        <div class="card" style="margin-bottom:12px;">
          <div class="chips" id="api-key-presets" style="justify-content:flex-start;margin-bottom:10px;"></div>
          <div class="grid">
            <input id="api-key-name" type="text" placeholder="KEY_NAME (e.g. TAVILY_API_KEY)" />
            <input id="api-key-val" type="password" placeholder="Secret value" />
            <input id="api-key-desc" type="text" placeholder="Description" />
            <input id="api-key-cap" type="text" placeholder="Bind capability ID (optional)" />
          </div>
          <div class="row" style="margin-top:10px;">
            <label class="row" style="font-size:12px;color:var(--muted);cursor:pointer;">
              <input id="api-key-approve-chk" type="checkbox" checked />
              Approve storing &amp; binding key in encrypted vault
            </label>
          </div>
          <div class="row" style="margin-top:10px;">
            <button class="primary" id="api-key-save-btn"><span class="nav-icon" data-icon="save"></span><span>Save Key</span></button>
            <span id="api-key-msg" class="muted"></span>
          </div>
        </div>
        <ul class="list" id="vault-api-list"></ul>
      </div>
    </div>
  </div>

  <!-- MODAL: INSPECTOR / CUSTOM REGISTRY -->
  <div class="modal-backdrop" id="detail-modal">
    <div class="modal">
      <div class="modal-header">
        <h2 id="detail-modal-title" style="margin:0;">Inspect</h2>
        <button class="ghost" id="close-detail-btn"><span class="nav-icon" data-icon="x"></span><span>Close</span></button>
      </div>
      <div id="detail-modal-body"></div>
    </div>
  </div>

  <div class="toast-container" id="toast-container" aria-live="polite" aria-atomic="false"></div>

  <script>
    const SVG_NS = 'http://www.w3.org/2000/svg';
    const ICON_PATHS = {
      brand: ['M12.83 2.18a2 2 0 0 0-1.66 0L2.6 6.08a1 1 0 0 0 0 1.83l8.58 3.91a2 2 0 0 0 1.66 0l8.58-3.9a1 1 0 0 0 0-1.83z', 'M2 12a1 1 0 0 0 .58.91l8.6 3.91a2 2 0 0 0 1.65 0l8.58-3.9A1 1 0 0 0 22 12', 'M2 17a1 1 0 0 0 .58.91l8.6 3.91a2 2 0 0 0 1.65 0l8.58-3.9A1 1 0 0 0 22 17'],
      sidebar: ['M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z', 'M9 3v18'],
      chat: ['M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z', 'M8 9h8', 'M8 13h5'],
      store: ['m2 7 4.41-4.41A2 2 0 0 1 7.83 2h8.34a2 2 0 0 1 1.42.59L22 7', 'M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8', 'M15 22v-4a2 2 0 0 0-2-2h-2a2 2 0 0 0-2 2v4', 'M2 7h20'],
      cpu: ['M6 4h12a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z', 'M9 9h6v6H9z', 'M9 1v3', 'M15 1v3', 'M9 20v3', 'M15 20v3', 'M20 9h3', 'M20 14h3', 'M1 9h3', 'M1 14h3'],
      box: ['m7.5 4.27 9 5.15', 'M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z', 'm3.3 7 8.7 5 8.7-5', 'M12 22V12'],
      book: ['M12 7v14', 'M3 18a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h5a4 4 0 0 1 4 4 4 4 0 0 1 4-4h5a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1h-6a3 3 0 0 0-3 3 3 3 0 0 0-3-3z'],
      shield: ['M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z', 'm9 12 2 2 4-4'],
      activity: ['M22 12h-2.48a2 2 0 0 0-1.93 1.46l-2.35 8.36a.25.25 0 0 1-.48 0L9.24 2.18a.25.25 0 0 0-.48 0l-2.35 8.36A2 2 0 0 1 4.49 12H2'],
      key: ['M2.586 17.414A2 2 0 0 0 2 18.828V21a1 1 0 0 0 1 1h3a1 1 0 0 0 1-1v-1a1 1 0 0 1 1-1h1a1 1 0 0 0 1-1v-1a1 1 0 0 1 1-1h.172a2 2 0 0 0 1.414-.586l.814-.814a6.5 6.5 0 1 0-4-4z', 'M16.5 7.5h.01'],
      plus: ['M5 12h14', 'M12 5v14'],
      send: ['M14.536 21.686a.5.5 0 0 0 .937-.024l6.5-19a.496.496 0 0 0-.635-.635l-19 6.5a.5.5 0 0 0-.024.937l7.93 3.18a2 2 0 0 1 1.112 1.11z', 'm21.854 2.147-10.94 10.939'],
      globe: ['M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20z', 'M12 2a14.5 14.5 0 0 0 0 20 14.5 14.5 0 0 0 0-20', 'M2 12h20'],
      database: ['M3 5a9 3 0 1 0 18 0 9 3 0 1 0-18 0', 'M3 5v14a9 3 0 0 0 18 0V5', 'M3 12a9 3 0 0 0 18 0'],
      plug: ['M12 22v-5', 'M9 8V2', 'M15 8V2', 'M18 8v5a4 4 0 0 1-4 4h-4a4 4 0 0 1-4-4V8z'],
      trash: ['M3 6h18', 'M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6', 'M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2', 'M10 11v6', 'M14 11v6'],
      refresh: ['M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8', 'M21 3v5h-5', 'M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16', 'M8 16H3v5'],
      search: ['M11 3a8 8 0 1 0 0 16 8 8 0 0 0 0-16z', 'm21 21-4.3-4.3'],
      eye: ['M2.062 12.348a1 1 0 0 1 0-.696 10.75 10.75 0 0 1 19.876 0 1 1 0 0 1 0 .696 10.75 10.75 0 0 1-19.876 0', 'M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z'],
      download: ['M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4', 'm7 10 5 5 5-5', 'M12 15V3'],
      play: ['m6 3 14 9-14 9V3z'],
      power: ['M12 2v10', 'M18.4 6.6a9 9 0 1 1-12.77.04'],
      check: ['M20 6 9 17l-5-5'],
      x: ['M18 6 6 18', 'm6 6 12 12'],
      arrowDown: ['M12 5v14', 'm19 12-7 7-7-7'],
      sliders: ['M21 4h-7', 'M10 4H3', 'M21 12h-9', 'M8 12H3', 'M21 20h-5', 'M12 20H3', 'M14 2v4', 'M8 10v4', 'M16 18v4'],
      grid: ['M4 3h6a1 1 0 0 1 1 1v6a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1z', 'M14 3h6a1 1 0 0 1 1 1v6a1 1 0 0 1-1 1h-6a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1z', 'M14 13h6a1 1 0 0 1 1 1v6a1 1 0 0 1-1 1h-6a1 1 0 0 1-1-1v-6a1 1 0 0 1 1-1z', 'M4 13h6a1 1 0 0 1 1 1v6a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1v-6a1 1 0 0 1 1-1z'],
      save: ['M15.2 3a2 2 0 0 1 1.4.6l3.8 3.8a2 2 0 0 1 .6 1.4V19a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z', 'M17 21v-7a1 1 0 0 0-1-1H8a1 1 0 0 0-1 1v7', 'M7 3v4a1 1 0 0 0 1 1h7'],
      file: ['M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7z', 'M14 2v4a2 2 0 0 0 2 2h4', 'M10 9H8', 'M16 13H8', 'M16 17H8'],
      star: ['M11.525 2.295a.53.53 0 0 1 .95 0l2.31 4.679a2.123 2.123 0 0 0 1.595 1.16l5.166.756a.53.53 0 0 1 .294.904l-3.736 3.638a2.123 2.123 0 0 0-.611 1.878l.882 5.14a.53.53 0 0 1-.771.56l-4.618-2.428a2.122 2.122 0 0 0-1.973 0L6.396 21.01a.53.53 0 0 1-.77-.56l.881-5.139a2.122 2.122 0 0 0-.611-1.879L2.16 9.795a.53.53 0 0 1 .294-.906l5.165-.755a2.122 2.122 0 0 0 1.597-1.16z'],
      calendar: ['M8 2v4', 'M16 2v4', 'M5 4h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z', 'M3 10h18'],
      wind: ['M12.8 19.6A2 2 0 1 0 14 16H2', 'M17.5 8a2.5 2.5 0 1 1 2 4H2', 'M9.8 4.4A2 2 0 1 1 11 8H2'],
      code: ['m18 16 4-4-4-4', 'm6 8-4 4 4 4', 'm14.5 4-5 16'],
      sparkles: ['M9.937 15.5A2 2 0 0 0 8.5 14.063l-6.135-1.582a.5.5 0 0 1 0-.962L8.5 9.936A2 2 0 0 0 9.937 8.5l1.582-6.135a.5.5 0 0 1 .963 0L14.063 8.5A2 2 0 0 0 15.5 9.937l6.135 1.581a.5.5 0 0 1 0 .964L15.5 14.063a2 2 0 0 0-1.437 1.437l-1.582 6.135a.5.5 0 0 1-.963 0z', 'M20 3v4', 'M22 5h-4'],
      home: ['M15 21v-8a1 1 0 0 0-1-1h-4a1 1 0 0 0-1 1v8', 'M3 10a2 2 0 0 1 .709-1.528l7-5.999a2 2 0 0 1 2.582 0l7 5.999A2 2 0 0 1 21 10v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z'],
      bot: ['M12 8V4H8', 'M4 8h16a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2z', 'M2 14h2', 'M20 14h2', 'M15 13v2', 'M9 13v2'],
      blocks: ['M14 2h7v7h-7z', 'M3 14h7v7H3z', 'M14 14h7v7h-7z', 'M3 5a2 2 0 0 1 2-2h3a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z'],
      fileText: ['M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7z', 'M14 2v4a2 2 0 0 0 2 2h4', 'M10 9H8', 'M16 13H8', 'M16 17H8'],
      settings: ['M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z', 'M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z'],
      bell: ['M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9', 'M10.3 21a1.94 1.94 0 0 0 3.4 0'],
      checkCircle: ['M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20z', 'm9 12 2 2 4-4'],
      alertCircle: ['M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20z', 'M12 8v4', 'M12 16h.01'],
      playCircle: ['M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20z', 'm10 8 6 4-6 4V8z'],
      clock: ['M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20z', 'M12 6v6l4 2'],
      barChart2: ['M18 20V10', 'M12 20V4', 'M6 20v-6'],
      circleDot: ['M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20z', 'M12 13a1 1 0 1 0 0-2 1 1 0 0 0 0 2z'],
      pause: ['M14 4h4v16h-4z', 'M6 4h4v16H6z'],
      alertTriangle: ['m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3', 'M12 9v4', 'M12 17h.01'],
      zap: ['M4 14a1 1 0 0 1-.78-1.63l9.9-10.2a.5.5 0 0 1 .86.46l-1.92 6.02A1 1 0 0 0 13 10h7a1 1 0 0 1 .78 1.63l-9.9 10.2a.5.5 0 0 1-.86-.46l1.92-6.02A1 1 0 0 0 11 14z'],
      heartPulse: ['M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z', 'M3.22 12H9.5l.5-1 2 4.5 2-7 1.5 3.5h5.27'],
      wand2: ['m21.64 3.64-1.28-1.28a1.21 1.21 0 0 0-1.72 0L2.36 18.64a1.21 1.21 0 0 0 0 1.72l1.28 1.28a1.2 1.2 0 0 0 1.72 0L21.64 5.36a1.2 1.2 0 0 0 0-1.72', 'm14 7 3 3', 'M5 6v4', 'M19 14v4', 'M10 2v2', 'M7 8H3', 'M21 16h-4', 'M11 3H9'],
      puzzle: ['M19.439 7.85c-.049.322.059.648.289.878l1.568 1.568c.47.47.706 1.087.706 1.704s-.235 1.233-.706 1.704l-1.611 1.611a.98.98 0 0 1-.837.276c-.47-.07-.802-.48-.968-.925a2.501 2.501 0 1 0-3.214 3.214c.446.166.855.497.925.968a.979.979 0 0 1-.276.837l-1.61 1.61a2.404 2.404 0 0 1-1.705.707 2.402 2.402 0 0 1-1.704-.706l-1.568-1.568a1.026 1.026 0 0 0-.877-.29c-.493.074-.84.504-1.02.968a2.5 2.5 0 1 1-3.237-3.237c.464-.18.894-.527.967-1.02a1.026 1.026 0 0 0-.289-.877l-1.568-1.568A2.402 2.402 0 0 1 1.998 12c0-.617.236-1.234.706-1.704L4.23 8.77c.24-.24.581-.353.917-.303.515.077.877.528 1.073 1.01a2.5 2.5 0 1 0 3.259-3.259c-.482-.196-.933-.558-1.01-1.073-.05-.336.062-.676.303-.917l1.525-1.525A2.402 2.402 0 0 1 12 1.998c.617 0 1.234.236 1.704.706l1.568 1.568c.23.23.556.338.877.29.493-.074.84-.504 1.02-.968a2.5 2.5 0 1 1 3.237 3.237c-.464.18-.894.527-.967 1.02Z'],
      arrowRight: ['M5 12h14', 'm12 5 7 7-7 7'],
      chevronRight: ['m9 18 6-6-6-6'],
      circle: ['M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20z'],
      history: ['M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8', 'M3 3v5h5', 'M12 7v5l4 2'],
      gitBranch: ['M6 3v12', 'M18 9a3 3 0 1 0 0-6 3 3 0 0 0 0 6z', 'M6 21a3 3 0 1 0 0-6 3 3 0 0 0 0 6z', 'M18 9a9 9 0 0 1-9 9'],
      info: ['M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20z', 'M12 16v-4', 'M12 8h.01'],
      link2: ['M9 17H7A5 5 0 0 1 7 7h2', 'M15 7h2a5 5 0 1 1 0 10h-2', 'M8 12h8'],
      server: ['M2 2h20v8H2z', 'M2 14h20v8H2z', 'M6 6h.01', 'M6 18h.01'],
      flame: ['M8.5 14.5A2.5 2.5 0 0 0 11 12c0-1.38-.5-2-1-3-1.072-2.143-.224-4.054 2-6 .5 2.5 2 4.9 4 6.5 2 1.6 3 3.5 3 5.5a7 7 0 1 1-14 0c0-1.153.433-2.294 1-3a2.5 2.5 0 0 0 2.5 2.5z'],
      circleSlash: ['M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20z', 'm4.93 4.93 14.14 14.14'],
    };

    const KNOWN_ICON_MAP = {
      'ac.anticheat/ocean-anticheat': 'https://anticheat.ac/icons/app-icon-512.png',
      'ac.colleague/meeting-polls': 'https://colleague.ac/polls/assets/colleague-logo.png',
      'ac.compare/air-conditioners': 'https://www.google.com/s2/favicons?domain=compare.ac&sz=128',
      'ac.mizan/registry': 'https://mizan.ac/icon-512.png',
      'n8n-io/n8n': 'https://avatars.githubusercontent.com/u/45487711?v=4',
      'D4Vinci/Scrapling': 'https://avatars.githubusercontent.com/u/20604835?v=4',
      'google-gemini/gemini-cli': 'https://avatars.githubusercontent.com/u/161781182?v=4',
      'punkpeye/awesome-mcp-servers': 'https://avatars.githubusercontent.com/u/108313943?v=4',
      'koala73/worldmonitor': 'https://avatars.githubusercontent.com/u/996596?v=4',
      'mvanhorn/last30days-skill': 'https://avatars.githubusercontent.com/u/455140?v=4',
      'ruvnet/ruflo': 'https://avatars.githubusercontent.com/u/2934394?v=4',
      'headroomlabs-ai/headroom': 'https://avatars.githubusercontent.com/u/294291659?v=4',
      'slackapi/slack-skills-plugin': 'https://avatars.githubusercontent.com/u/6962987?v=4',
      'ConnectChats/ConnectChats': 'https://avatars.githubusercontent.com/u/363749161?v=4',
      'makenotion/notion-mcp-server': 'https://avatars.githubusercontent.com/u/4792552?v=4',
      'awkoy/notion-mcp-server': 'https://avatars.githubusercontent.com/u/13995636?v=4',
      'microsoft/SkillOpt': 'https://avatars.githubusercontent.com/u/6154722?v=4',
      'WenyuChiou/ai-research-skills': 'https://avatars.githubusercontent.com/u/162016108?v=4',
      'emrekgn/tailored-resume-skill': 'https://avatars.githubusercontent.com/u/10262700?v=4',
      'OpenGHz/embodied-ai-paper-writer': 'https://avatars.githubusercontent.com/u/72548967?v=4',
      'wasp-lang/open-saas': 'https://avatars.githubusercontent.com/u/55102317?v=4',
    };

    function pickFallbackSvg(item) {
      const text = ((item?.name || '') + ' ' + (item?.description || '') + ' ' + (item?.capabilityType || '')).toLowerCase();
      if (/anticheat|security|guard|audit|shield|auth|vault/.test(text)) return 'shield';
      if (/poll|meeting|calendar|schedule|vote/.test(text)) return 'calendar';
      if (/air-condition|hvac|climate|heat|cool|weather|heater/.test(text)) return 'wind';
      if (/world|monitor|map|globe|news|geo|browser|web/.test(text)) return 'globe';
      if (/scrap|crawl|search|fetch|research|defuddle/.test(text)) return 'search';
      if (/chat|slack|message|discord|connectchat|talk/.test(text)) return 'chat';
      if (/notion|doc|wiki|note|book|markdown|paper|resume|obsidian|canvas/.test(text)) return 'book';
      if (/sql|postgres|mysql|sqlite|db|database|data|analytics/.test(text)) return 'database';
      if (/gemini|llm|claude|gpt|ai|opt|skill|karpathy|ponytail|superpower|untangle|plan|workflow/.test(text)) return 'sparkles';
      if (/git|repo|code|dev|cli|sdk|api|saas|framework/.test(text)) return 'code';
      if (item?.capabilityType === 'agent_skill') return 'book';
      return 'plug';
    }

    function resolveItemIconUrl(item) {
      if (!item) return null;
      if (item.iconUrl && /^https?:\\/\\//i.test(item.iconUrl)) return item.iconUrl;
      if (item.name && KNOWN_ICON_MAP[item.name]) return KNOWN_ICON_MAP[item.name];
      if (item.externalId && KNOWN_ICON_MAP[item.externalId]) return KNOWN_ICON_MAP[item.externalId];
      const ghSrc = item.repoUrl || item.sourceUrl || '';
      const ghMatch = String(ghSrc).match(/https?:\\/\\/github\\.com\\/([^/\\s#?]+)\\/[^/\\s#?]+/i);
      if (ghMatch) return 'https://github.com/' + encodeURIComponent(ghMatch[1]) + '.png?size=96';
      if (item.websiteUrl && /^https?:\\/\\//i.test(item.websiteUrl)) {
        try {
          const host = new URL(item.websiteUrl).hostname.replace(/^www\\./, '');
          if (host) return 'https://www.google.com/s2/favicons?domain=' + encodeURIComponent(host) + '&sz=128';
        } catch {}
      }
      return null;
    }

    function createCapabilityIcon(item, sizeCls = '', svgSize = 18) {
      const box = el('div', 'mkt-icon' + (sizeCls ? ' ' + sizeCls : ''));
      const fallback = () => {
        box.classList.remove('has-img');
        box.replaceChildren(createSvgIcon(pickFallbackSvg(item), svgSize));
      };
      const iconUrl = resolveItemIconUrl(item);
      if (!iconUrl) {
        fallback();
        return box;
      }
      const img = document.createElement('img');
      img.src = iconUrl;
      img.alt = '';
      img.loading = 'lazy';
      img.referrerPolicy = 'no-referrer';
      img.addEventListener('load', () => box.classList.add('has-img'));
      img.addEventListener('error', fallback);
      box.appendChild(img);
      if (img.complete && img.naturalWidth > 0) box.classList.add('has-img');
      return box;
    }

    function createSvgIcon(name, size = 16) {
      const strokeWidth = size <= 14 ? '1.9' : size >= 18 ? '1.6' : '1.75';
      const svg = document.createElementNS(SVG_NS, 'svg');
      svg.setAttribute('class', 'lucide-icon icon-' + name);
      svg.setAttribute('width', String(size));
      svg.setAttribute('height', String(size));
      svg.setAttribute('viewBox', '0 0 24 24');
      svg.setAttribute('fill', 'none');
      svg.setAttribute('stroke', 'currentColor');
      svg.setAttribute('stroke-width', strokeWidth);
      svg.setAttribute('stroke-linecap', 'round');
      svg.setAttribute('stroke-linejoin', 'round');
      svg.setAttribute('aria-hidden', 'true');
      for (const d of ICON_PATHS[name] || ICON_PATHS.box) {
        const p = document.createElementNS(SVG_NS, 'path');
        p.setAttribute('d', d);
        svg.appendChild(p);
      }
      return svg;
    }

    function setBtnContent(btn, iconName, text, size = 14) {
      btn.replaceChildren();
      if (iconName) {
        const ic = el('span', 'nav-icon');
        ic.appendChild(createSvgIcon(iconName, size));
        btn.appendChild(ic);
      }
      if (text !== undefined && text !== '') {
        btn.appendChild(el('span', '', text));
      }
      return btn;
    }

    function iconBtn(iconName, text, cls = 'ghost', size = 14) {
      const b = document.createElement('button');
      b.type = 'button';
      if (cls) b.className = cls;
      if (cls === 'ghost') {
        if (iconName === 'play') b.dataset.tone = 'emerald';
        else if (iconName === 'refresh') b.dataset.tone = 'sky';
        else if (iconName === 'eye') b.dataset.tone = 'indigo';
        else if (iconName === 'star' || iconName === 'shield') b.dataset.tone = 'amber';
      }
      return setBtnContent(b, iconName, text, size);
    }

    document.getElementById('sidebar-collapse-btn').appendChild(createSvgIcon('sidebar', 16));
    document.querySelectorAll('[data-icon]').forEach((slot) => {
      slot.appendChild(createSvgIcon(slot.dataset.icon, 16));
    });

    const el = (tag, cls, text) => {
      const node = document.createElement(tag);
      if (cls) node.className = cls;
      if (text !== undefined) node.textContent = String(text);
      return node;
    };

    function formatRelativeTime(iso) {
      if (!iso) return 'unknown';
      const ms = Date.now() - Date.parse(iso);
      if (!Number.isFinite(ms)) return 'unknown';
      const days = Math.max(0, Math.floor(ms / 86400000));
      if (days === 0) return 'today';
      if (days < 30) return days + 'd ago';
      const months = Math.floor(days / 30);
      if (months < 12) return months + 'mo ago';
      return Math.floor(months / 12) + 'y ago';
    }

    const CHAT_HISTORY_KEY = 'harness.chatHistory.v1';
    const MAX_SAVED_CHATS = 50;

    const state = {
      messages: [],
      chatHistory: [],
      currentChatId: null,
      models: [],
      selectedModelId: 'harness-local',
      mktTab: 'all',
      installedMap: new Map(),
      currentSearchItems: [],
      searchReqSeq: 0,
      chatReqSeq: 0,
      chatBusy: false,
      chatLoadingTimer: null,
      chatStreamTimer: null,
    };

    function loadChatHistory() {
      try {
        const raw = localStorage.getItem(CHAT_HISTORY_KEY);
        const parsed = raw ? JSON.parse(raw) : [];
        state.chatHistory = Array.isArray(parsed)
          ? parsed.filter((c) => c && c.id && Array.isArray(c.messages))
          : [];
      } catch {
        state.chatHistory = [];
      }
      renderChatHistory();
    }

    function saveChatHistory() {
      try {
        localStorage.setItem(CHAT_HISTORY_KEY, JSON.stringify(state.chatHistory.slice(0, MAX_SAVED_CHATS)));
      } catch {
        // Ignore storage quota or private mode errors.
      }
    }

    function deriveChatTitle(messages) {
      const firstUser = (messages || []).find((m) => m.role === 'user' && m.content);
      const raw = (firstUser?.content || 'Untitled chat').replace(/\\s+/g, ' ').trim();
      return raw.length > 44 ? raw.slice(0, 41) + '…' : raw;
    }

    function upsertCurrentChat() {
      if (!state.messages.length) return;
      const now = new Date().toISOString();
      if (!state.currentChatId) {
        state.currentChatId = 'chat-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6);
      }
      const title = deriveChatTitle(state.messages);
      const idx = state.chatHistory.findIndex((c) => c.id === state.currentChatId);
      const record = {
        id: state.currentChatId,
        title,
        createdAt: idx >= 0 ? state.chatHistory[idx].createdAt : now,
        updatedAt: now,
        messages: state.messages.map((m) => ({ role: m.role, content: m.content })),
      };
      if (idx >= 0) state.chatHistory.splice(idx, 1);
      state.chatHistory.unshift(record);
      state.chatHistory = state.chatHistory.slice(0, MAX_SAVED_CHATS);
      saveChatHistory();
      document.getElementById('chat-section-title').textContent = title;
      renderChatHistory();
    }

    function renderChatHistory() {
      const list = document.getElementById('chat-history-list');
      const count = document.getElementById('chat-history-count');
      if (!list || !count) return;
      count.textContent = String(state.chatHistory.length);
      list.replaceChildren();
      if (!state.chatHistory.length) {
        list.appendChild(el('div', 'history-empty', 'No previous chats yet.'));
        return;
      }
      for (const chat of state.chatHistory) {
        const row = el('div', 'history-item' + (chat.id === state.currentChatId ? ' active' : ''));
        row.setAttribute('role', 'button');
        row.setAttribute('tabindex', '0');
        row.title = chat.title;

        const ic = el('span', 'nav-icon');
        ic.appendChild(createSvgIcon('chat', 14));
        ic.style.color = 'var(--muted)';
        row.appendChild(ic);

        const body = el('div', 'history-item-body');
        body.appendChild(el('div', 'history-item-title', chat.title));
        const msgCount = chat.messages?.length || 0;
        body.appendChild(el('div', 'history-item-meta num', msgCount + (msgCount === 1 ? ' msg' : ' msgs') + ' · ' + formatRelativeTime(chat.updatedAt)));
        row.appendChild(body);

        const delBtn = el('button', 'history-del-btn');
        delBtn.type = 'button';
        delBtn.title = 'Delete chat';
        delBtn.setAttribute('aria-label', 'Delete chat');
        delBtn.appendChild(createSvgIcon('trash', 13));
        delBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          state.chatHistory = state.chatHistory.filter((c) => c.id !== chat.id);
          saveChatHistory();
          if (state.currentChatId === chat.id) {
            resetChatView();
          } else {
            renderChatHistory();
          }
        });
        row.appendChild(delBtn);

        const open = () => openSavedChat(chat.id);
        row.addEventListener('click', open);
        row.addEventListener('keydown', (e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            open();
          }
        });
        list.appendChild(row);
      }
    }

    function openSavedChat(chatId) {
      const chat = state.chatHistory.find((c) => c.id === chatId);
      if (!chat) return;
      state.chatReqSeq += 1;
      clearChatTimers();
      setChatBusy(false);
      state.currentChatId = chat.id;
      state.messages = (chat.messages || []).map((m) => ({ role: m.role, content: m.content }));
      const thread = document.getElementById('chat-thread');
      const welcome = document.getElementById('chat-welcome');
      if (welcome) welcome.style.display = 'none';
      thread.replaceChildren();
      if (welcome) thread.appendChild(welcome);
      for (const m of state.messages) {
        appendMessage(m.role, m.content, '', null, true);
      }
      document.getElementById('chat-section-title').textContent = chat.title;
      renderChatHistory();
      document.querySelector('#nav-tabs button[data-view="chat"]').click();
      scrollChatToBottom(true);
    }

    function resetChatView() {
      state.chatReqSeq += 1;
      clearChatTimers();
      setChatBusy(false);
      state.currentChatId = null;
      state.messages = [];
      const thread = document.getElementById('chat-thread');
      const welcome = document.getElementById('chat-welcome');
      thread.replaceChildren();
      if (welcome) {
        welcome.style.display = 'block';
        thread.appendChild(welcome);
      }
      document.getElementById('chat-section-title').textContent = 'New Conversation';
      renderChatHistory();
      updateScrollButton();
    }

    function scrollChatToBottom(smooth = true) {
      const scroll = document.getElementById('chat-scroll');
      if (!scroll) return;
      const reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      scroll.scrollTo({
        top: scroll.scrollHeight,
        behavior: smooth && !reduced ? 'smooth' : 'auto',
      });
    }

    function updateScrollButton() {
      const scroll = document.getElementById('chat-scroll');
      const btn = document.getElementById('chat-scroll-btn');
      if (!scroll || !btn) return;
      const distance = scroll.scrollHeight - scroll.scrollTop - scroll.clientHeight;
      btn.classList.toggle('visible', distance > 120);
    }

    const VIEW_TITLES = {
      dashboard: 'Dashboard',
      chat: 'Chat',
      agents: 'Agents',
      browser: 'Browser',
      skills: 'Skills',
      marketplace: 'Marketplace',
      models: 'Models & Usage',
      installed: 'Installed',
      vault: 'Memory / Vault',
      audit: 'Audit Logs',
      settings: 'Settings',
      status: 'System Status',
    };

    function showToast(message, tone = 'ok') {
      const box = document.getElementById('toast-container');
      if (!box) return;
      const t = el('div', 'toast ' + tone, String(message || ''));
      box.appendChild(t);
      setTimeout(() => {
        t.style.opacity = '0';
        t.style.transform = 'translateX(8px)';
        t.style.transition = 'opacity 180ms ease-out, transform 180ms ease-out';
        setTimeout(() => t.remove(), 200);
      }, 3200);
    }

    function focusAndFlashSection(id) {
      if (!id) return;
      requestAnimationFrame(() => {
        const node = document.getElementById(id);
        if (!node) return;
        node.scrollIntoView({ behavior: 'smooth', block: 'start' });
        node.classList.remove('dash-section-flash');
        void node.offsetWidth;
        node.classList.add('dash-section-flash');
      });
    }

    let currentAuditFilter = 'all';
    let currentAuditDate = '';
    let currentAgentsFilter = 'all';
    let currentInstalledFilter = 'all';
    let lastAuditEvents = [];
    let lastAgentsList = [];
    let isPopRouting = false;

    function parseHashRoute() {
      const raw = (window.location.hash || '').replace(/^#/, '');
      if (!raw) return { view: 'dashboard', opts: {} };
      const [vPart, qPart] = raw.split('?');
      const view = VIEW_TITLES[vPart] ? vPart : 'dashboard';
      const params = new URLSearchParams(qPart || '');
      const opts = {};
      if (params.get('filter')) {
        if (view === 'audit') opts.auditFilter = params.get('filter');
        if (view === 'agents') opts.agentsFilter = params.get('filter');
        if (view === 'installed') opts.installedFilter = params.get('filter');
      }
      if (params.get('date')) opts.auditDate = params.get('date');
      if (params.get('tab') && view === 'marketplace') opts.mktTab = params.get('tab');
      if (params.get('q') && view === 'marketplace') opts.mktQuery = params.get('q');
      if (params.get('scroll')) opts.scrollTo = params.get('scroll');
      return { view, opts };
    }

    function buildHashForView(v, opts = {}) {
      const params = new URLSearchParams();
      if (v === 'audit') {
        const f = opts.auditFilter ?? currentAuditFilter;
        const dt = opts.auditDate ?? currentAuditDate;
        if (f && f !== 'all') params.set('filter', f);
        if (dt) params.set('date', dt);
      } else if (v === 'agents') {
        const f = opts.agentsFilter ?? currentAgentsFilter;
        if (f && f !== 'all') params.set('filter', f);
      } else if (v === 'installed') {
        const f = opts.installedFilter ?? currentInstalledFilter;
        if (f && f !== 'all') params.set('filter', f);
      } else if (v === 'marketplace') {
        const t = opts.mktTab ?? state.mktTab;
        if (t && t !== 'all') params.set('tab', t);
        if (opts.mktQuery) params.set('q', opts.mktQuery);
      }
      if (opts.scrollTo) params.set('scroll', opts.scrollTo);
      const qs = params.toString();
      return '#' + v + (qs ? '?' + qs : '');
    }

    function syncFilterPills(containerId, attrName, value) {
      document.querySelectorAll('#' + containerId + ' button[' + attrName + ']').forEach((b) => {
        b.classList.toggle('active', b.getAttribute(attrName) === value);
      });
    }

    function activateView(v, opts = {}) {
      if (!VIEW_TITLES[v]) v = 'dashboard';
      if (v === 'audit') {
        if (opts.auditFilter !== undefined) currentAuditFilter = opts.auditFilter || 'all';
        if (opts.auditDate !== undefined) currentAuditDate = opts.auditDate || '';
        syncFilterPills('audit-filter-bar', 'data-audit-filter', currentAuditFilter);
      }
      if (v === 'agents' && opts.agentsFilter !== undefined) {
        currentAgentsFilter = opts.agentsFilter || 'all';
        syncFilterPills('agents-filter-bar', 'data-agent-filter', currentAgentsFilter);
      }
      if (v === 'installed' && opts.installedFilter !== undefined) {
        currentInstalledFilter = opts.installedFilter || 'all';
        syncFilterPills('installed-filter-bar', 'data-inst-filter', currentInstalledFilter);
      }
      if (v === 'marketplace') {
        if (opts.mktTab !== undefined) {
          state.mktTab = opts.mktTab || 'all';
          document.querySelectorAll('#mkt-type-tabs button').forEach((b) => {
            b.classList.toggle('active', b.dataset.mktTab === state.mktTab);
          });
        }
        if (opts.mktQuery !== undefined) {
          const qi = document.getElementById('mkt-query');
          if (qi) qi.value = opts.mktQuery;
        }
      }

      document.querySelectorAll('#nav-tabs button').forEach((b) => {
        b.classList.toggle('active', b.dataset.view === v);
      });
      document.querySelectorAll('.view').forEach((sec) => sec.classList.remove('active'));
      const target = document.getElementById('view-' + v);
      if (target) target.classList.add('active');
      document.getElementById('topbar-title').textContent = VIEW_TITLES[v] || 'EvoHarness';

      if (!isPopRouting && !opts.skipHash) {
        const nextHash = buildHashForView(v, opts);
        if (window.location.hash !== nextHash) {
          window.history.pushState(null, '', nextHash);
        }
      }

      if (v === 'dashboard') loadDashboard();
      if (v === 'agents') loadAgentsView();
      if (v === 'browser') loadBrowserView();
      if (v === 'settings') loadSettingsView();
      if (v === 'marketplace') refreshMarketplaceView();
      if (v === 'installed') loadInstalledView();
      if (v === 'skills') loadSkillsView();
      if (v === 'models') { loadProvidersOverview(); loadProfiles(); loadModels(false); loadUsage(); }
      if (v === 'vault') loadVault();
      if (v === 'audit') loadAuditView();
      if (v === 'status') loadStatus();

      if (opts.scrollTo) focusAndFlashSection(opts.scrollTo);
      if (opts.focusHierInput) {
        requestAnimationFrame(() => {
          const inp = document.getElementById('hier-obj-input');
          if (inp) inp.focus();
        });
      }
    }

    window.addEventListener('hashchange', () => {
      isPopRouting = true;
      const route = parseHashRoute();
      activateView(route.view, { ...route.opts, skipHash: true });
      isPopRouting = false;
    });

    document.getElementById('sidebar-collapse-btn').addEventListener('click', () => {
      document.getElementById('sidebar').classList.toggle('collapsed');
    });

    document.getElementById('nav-tabs').addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-view]');
      if (!btn) return;
      activateView(btn.dataset.view);
    });

    document.addEventListener('click', (e) => {
      const gotoBtn = e.target.closest('[data-goto]');
      if (gotoBtn) activateView(gotoBtn.dataset.goto);
    });

    document.getElementById('topbar-health-pill').addEventListener('click', () => {
      activateView('status');
    });
    document.getElementById('topbar-notif-btn').addEventListener('click', () => {
      const failedCount = lastDashboardData?.tasks?.failed || 0;
      const totalNotif = Number(lastDashboardData?.notificationsCount) || 0;
      activateView('audit', {
        auditFilter: failedCount > 0 ? 'errors' : totalNotif > 0 ? 'pending' : 'all',
        auditDate: '',
      });
    });
    document.getElementById('settings-open-keys-btn').addEventListener('click', () => openKeysModal());
    document.getElementById('refresh-dashboard-btn').addEventListener('click', async () => {
      const btn = document.getElementById('refresh-dashboard-btn');
      btn.disabled = true;
      btn.setAttribute('aria-busy', 'true');
      try {
        const ok = await loadDashboard();
        showToast(ok ? 'Dashboard refreshed.' : 'Failed to refresh dashboard.', ok ? 'ok' : 'err');
      } finally {
        btn.disabled = false;
        btn.removeAttribute('aria-busy');
      }
    });
    document.getElementById('refresh-agents-btn').addEventListener('click', loadAgentsView);

    document.getElementById('new-chat-btn').addEventListener('click', () => {
      resetChatView();
      document.querySelector('#nav-tabs button[data-view="chat"]').click();
      document.getElementById('chat-input').focus();
    });
    document.getElementById('chat-scroll').addEventListener('scroll', updateScrollButton);
    document.getElementById('chat-scroll-btn').addEventListener('click', () => scrollChatToBottom(true));

    // --- Keys Modal ---
    function openKeysModal(prefillKeyName = '', prefillCapId = '') {
      document.getElementById('keys-modal').classList.add('open');
      if (prefillKeyName) {
        switchKeysTab('api');
        document.getElementById('api-key-name').value = prefillKeyName;
        document.getElementById('api-key-cap').value = prefillCapId || '';
      } else {
        loadSecretsVault();
      }
    }
    function switchKeysTab(tab) {
      const isLlm = tab === 'llm';
      const isApi = tab === 'api';
      const isOauth = tab === 'oauth';
      const isVoice = tab === 'voice';
      document.getElementById('keys-tab-llm').style.display = isLlm ? 'block' : 'none';
      document.getElementById('keys-tab-api').style.display = isApi ? 'block' : 'none';
      document.getElementById('keys-tab-oauth').style.display = isOauth ? 'block' : 'none';
      document.getElementById('keys-tab-voice').style.display = isVoice ? 'block' : 'none';
      document.getElementById('keys-tab-llm-btn').classList.toggle('active', isLlm);
      document.getElementById('keys-tab-api-btn').classList.toggle('active', isApi);
      document.getElementById('keys-tab-oauth-btn').classList.toggle('active', isOauth);
      document.getElementById('keys-tab-voice-btn').classList.toggle('active', isVoice);
      if (isVoice) loadVoiceConfigUi();
      else if (isOauth) loadGoogleOAuthUi();
      else loadSecretsVault();
    }
    document.getElementById('open-keys-btn').addEventListener('click', () => openKeysModal());
    document.getElementById('close-keys-btn').addEventListener('click', () => document.getElementById('keys-modal').classList.remove('open'));
    document.getElementById('keys-tab-llm-btn').addEventListener('click', () => switchKeysTab('llm'));
    document.getElementById('keys-tab-api-btn').addEventListener('click', () => switchKeysTab('api'));
    document.getElementById('keys-tab-oauth-btn').addEventListener('click', () => switchKeysTab('oauth'));
    document.getElementById('keys-tab-voice-btn').addEventListener('click', () => switchKeysTab('voice'));
    document.getElementById('close-detail-btn').addEventListener('click', () => document.getElementById('detail-modal').classList.remove('open'));

    async function loadSecretsVault() {
      const res = await fetch('/api/secrets');
      const data = await res.json();
      const total = data.badge?.totalConfigured || 0;
      const kb = document.getElementById('keys-badge');
      kb.textContent = String(total);
      kb.className = 'count-inline num' + (total > 0 ? ' ok' : '');
      const okb = document.getElementById('open-keys-btn');
      if (okb) okb.dataset.hasKeys = total > 0 ? 'true' : 'false';

      const llmList = document.getElementById('vault-llm-list');
      llmList.replaceChildren();
      const pers = data.persistence;
      if (pers) {
        const bannerId = 'vault-persistence-banner';
        let banner = document.getElementById(bannerId);
        if (!banner && llmList.parentElement) {
          banner = el('div', '');
          banner.id = bannerId;
          banner.style.cssText = 'margin:0 0 10px;padding:8px 12px;border-radius:8px;font-size:12.5px;line-height:1.45;';
          llmList.parentElement.insertBefore(banner, llmList);
        }
        if (banner) {
          if (pers.mode === 'supabase') {
            banner.style.background = 'rgba(16,185,129,0.08)';
            banner.style.border = '1px solid rgba(16,185,129,0.3)';
            banner.textContent = pers.lastError
              ? ('Supabase sync warning: ' + pers.lastError)
              : 'Persistent Storage: Supabase encrypted vault connected (keys survive refreshes and redeploys).';
          } else if (pers.mode === 'ephemeral') {
            banner.style.background = 'rgba(245,158,11,0.10)';
            banner.style.border = '1px solid rgba(245,158,11,0.35)';
            banner.textContent = 'Storage Warning: Running on ephemeral /tmp storage. Add SUPABASE_SERVICE_ROLE_KEY in Vercel Environment Variables to persist saved API keys permanently.';
          } else {
            banner.style.background = 'rgba(37,99,235,0.06)';
            banner.style.border = '1px solid rgba(37,99,235,0.2)';
            banner.textContent = 'Persistent Storage: Local encrypted vault file.';
          }
        }
      }
      for (const p of data.llmProviders || []) {
        const li = el('li');
        const left = el('div', '');
        left.style.flex = '1';
        left.appendChild(el('strong', '', p.name + ' '));
        left.appendChild(el('span', 'badge ' + (p.configured ? 'ok' : 'warn'), p.configured ? p.maskedPreview : 'unset'));
        if (p.isDefault) left.appendChild(el('span', 'badge accent', 'default'));
        if (p.isFallback) left.appendChild(el('span', 'badge info', 'fallback'));
        if (p.configured) left.appendChild(el('span', 'badge', p.status));
        left.appendChild(el('div', 'muted num', (p.modelId || 'default') + (p.lastVerifiedAt ? ' · ' + p.lastVerifiedAt : '')));

        const formRow = el('div', 'row');
        formRow.style.marginTop = '6px';
        const keyIn = el('input', '');
        keyIn.type = 'password';
        keyIn.placeholder = p.configured ? 'Rotate key...' : 'Paste key...';
        const saveBtn = iconBtn('save', p.configured ? 'Update' : 'Save', 'primary');
        saveBtn.addEventListener('click', async () => {
          if (!keyIn.value.trim()) return;
          saveBtn.disabled = true;
          try {
            const saveRes = await fetch('/api/secrets/llm', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ providerId: p.providerId, apiKey: keyIn.value.trim() }),
            });
            const saveJson = await saveRes.json().catch(() => ({}));
            if (!saveRes.ok) throw new Error(saveJson.error || ('HTTP ' + saveRes.status));
            keyIn.value = '';
            showToast(p.name + ' key saved.', 'ok');
          } catch (err) {
            showToast('Failed to save key: ' + (err?.message || err), 'err');
          } finally {
            saveBtn.disabled = false;
            loadSecretsVault();
          }
        });
        formRow.appendChild(keyIn);
        formRow.appendChild(saveBtn);

        if (p.configured) {
          const testBtn = iconBtn('play', 'Test Key', 'ghost');
          testBtn.addEventListener('click', async () => {
            testBtn.disabled = true;
            await fetch('/api/secrets/llm/test', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ providerId: p.providerId }),
            });
            loadSecretsVault();
          });
          const defBtn = iconBtn('star', 'Default', 'ghost');
          defBtn.addEventListener('click', async () => {
            await fetch('/api/secrets/llm/default', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ providerId: p.providerId }),
            });
            loadSecretsVault();
          });
          const fbBtn = iconBtn('shield', 'Fallback', 'ghost');
          fbBtn.addEventListener('click', async () => {
            await fetch('/api/secrets/llm/fallback', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ providerId: p.providerId }),
            });
            loadSecretsVault();
          });
          const delBtn = iconBtn('trash', 'Delete', 'danger');
          delBtn.addEventListener('click', async () => {
            await fetch('/api/secrets/llm?providerId=' + encodeURIComponent(p.providerId), { method: 'DELETE' });
            loadSecretsVault();
          });
          formRow.appendChild(testBtn);
          formRow.appendChild(defBtn);
          formRow.appendChild(fbBtn);
          formRow.appendChild(delBtn);
        }
        left.appendChild(formRow);
        li.appendChild(left);
        llmList.appendChild(li);
      }

      const presetBox = document.getElementById('api-key-presets');
      presetBox.replaceChildren();
      for (const preset of data.presets || []) {
        const chip = iconBtn('key', preset.keyName, 'chip', 13);
        chip.type = 'button';
        chip.title = preset.description || '';
        chip.addEventListener('click', () => {
          document.getElementById('api-key-name').value = preset.keyName;
          document.getElementById('api-key-desc').value = preset.description || '';
        });
        presetBox.appendChild(chip);
      }

      const apiList = document.getElementById('vault-api-list');
      apiList.replaceChildren();
      for (const k of data.apiKeys || []) {
        const li = el('li');
        const left = el('div', '');
        left.appendChild(el('strong', '', k.keyName + ' '));
        left.appendChild(el('span', 'badge ok', k.maskedPreview));
        left.appendChild(el('div', 'muted', (k.description || '') + ((k.boundCapabilities || []).length ? ' · bound: ' + k.boundCapabilities.join(', ') : '')));
        li.appendChild(left);
        const delBtn = iconBtn('trash', 'Delete', 'danger');
        delBtn.addEventListener('click', async () => {
          await fetch('/api/secrets/api?keyName=' + encodeURIComponent(k.keyName), { method: 'DELETE' });
          loadSecretsVault();
        });
        li.appendChild(delBtn);
        apiList.appendChild(li);
      }
      if (!(data.apiKeys || []).length) {
        apiList.appendChild(el('li', 'muted', 'No integration keys stored.'));
      }
    }

    document.getElementById('api-key-save-btn').addEventListener('click', async () => {
      const msg = document.getElementById('api-key-msg');
      const keyName = document.getElementById('api-key-name').value.trim();
      const value = document.getElementById('api-key-val').value.trim();
      const description = document.getElementById('api-key-desc').value.trim();
      const capabilityId = document.getElementById('api-key-cap').value.trim() || null;
      const approved = document.getElementById('api-key-approve-chk').checked;
      const res = await fetch('/api/secrets/api', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ keyName, value, description, capabilityId, approved }),
      });
      const data = await res.json();
      msg.textContent = res.ok ? 'Saved ' + keyName : (data.error || 'Failed');
      if (res.ok) {
        document.getElementById('api-key-val').value = '';
        loadSecretsVault();
      }
    });

    // --- Chat & Capability Recommendations ---
    document.getElementById('starter-chips').addEventListener('click', (e) => {
      const chip = e.target.closest('.chip');
      if (!chip) return;
      document.getElementById('chat-input').value = chip.dataset.prompt || '';
      sendChat();
    });
    document.getElementById('skills-toggle-btn').addEventListener('click', (e) => {
      const isOpen = document.getElementById('skills-popover').classList.toggle('open');
      e.currentTarget.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        document.getElementById('skills-popover').classList.remove('open');
        document.getElementById('skills-toggle-btn').setAttribute('aria-expanded', 'false');
      }
    });
    document.getElementById('model-select').addEventListener('change', (e) => {
      if (e.target.value === '__add_model__') {
        e.target.value = state.selectedModelId;
        document.querySelector('#nav-tabs button[data-view="models"]').click();
        return;
      }
      state.selectedModelId = e.target.value;
      const found = state.models.find((m) => m.id === state.selectedModelId);
      const sideModel = document.getElementById('side-model-name');
      if (sideModel) sideModel.textContent = found ? found.name : state.selectedModelId;
    });

    const chatInput = document.getElementById('chat-input');
    chatInput.addEventListener('input', () => {
      chatInput.style.height = 'auto';
      chatInput.style.height = Math.min(180, chatInput.scrollHeight) + 'px';
    });
    chatInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        sendChat();
      }
    });
    document.getElementById('chat-send-btn').addEventListener('click', sendChat);

    function appendInlineMarkdown(parent, text) {
      const re = new RegExp('(\\\\*\\\\*[^*]+\\\\*\\\\*|\\\\x60[^\\\\x60]+\\\\x60|\\\\*[^*\\\\n]+\\\\*|\\\\[[^\\\\]]+\\\\]\\\\(https?:\\\\/\\\\/[^)\\\\s]+\\\\)|https?:\\\\/\\\\/[^\\\\s<>)]+)', 'g');
      let last = 0;
      let m;
      while ((m = re.exec(text)) !== null) {
        if (m.index > last) parent.appendChild(document.createTextNode(text.slice(last, m.index)));
        const tok = m[0];
        if (tok.startsWith('**') && tok.endsWith('**')) {
          parent.appendChild(el('strong', '', tok.slice(2, -2)));
        } else if (tok.charCodeAt(0) === 96 && tok.charCodeAt(tok.length - 1) === 96) {
          parent.appendChild(el('code', '', tok.slice(1, -1)));
        } else if (tok.startsWith('*') && tok.endsWith('*')) {
          parent.appendChild(el('em', '', tok.slice(1, -1)));
        } else if (tok.startsWith('[')) {
          const lm = tok.match(/^\\[([^\\]]+)\\]\\((https?:\\/\\/[^)\\s]+)\\)$/);
          if (lm) {
            const a = el('a', '', lm[1]);
            a.href = lm[2];
            a.target = '_blank';
            a.rel = 'noopener noreferrer';
            parent.appendChild(a);
          } else {
            parent.appendChild(document.createTextNode(tok));
          }
        } else if (/^https?:\\/\\//.test(tok)) {
          const a = el('a', '', tok);
          a.href = tok;
          a.target = '_blank';
          a.rel = 'noopener noreferrer';
          parent.appendChild(a);
        }
        last = re.lastIndex;
      }
      if (last < text.length) parent.appendChild(document.createTextNode(text.slice(last)));
    }

    function renderSafeMarkdown(text) {
      const root = el('div', 'md-body');
      const lines = String(text || '').replace(/\\r\\n/g, '\\n').split('\\n');
      const fence = String.fromCharCode(96, 96, 96);
      let i = 0;
      while (i < lines.length) {
        const line = lines[i];
        if (line.trimStart().startsWith(fence)) {
          const codeLines = [];
          i += 1;
          while (i < lines.length && !lines[i].trimStart().startsWith(fence)) {
            codeLines.push(lines[i]);
            i += 1;
          }
          i += 1;
          const pre = document.createElement('pre');
          pre.appendChild(el('code', '', codeLines.join('\\n')));
          root.appendChild(pre);
          continue;
        }
        const hm = line.match(/^(#{1,4})\\s+(.*)$/);
        if (hm) {
          const tag = hm[1].length <= 2 ? 'h2' : hm[1].length === 3 ? 'h3' : 'h4';
          const h = document.createElement(tag);
          appendInlineMarkdown(h, hm[2]);
          root.appendChild(h);
          i += 1;
          continue;
        }
        if (/^\\s*[-*]\\s+/.test(line)) {
          const ul = document.createElement('ul');
          while (i < lines.length && /^\\s*[-*]\\s+/.test(lines[i])) {
            const li = document.createElement('li');
            appendInlineMarkdown(li, lines[i].replace(/^\\s*[-*]\\s+/, ''));
            ul.appendChild(li);
            i += 1;
          }
          root.appendChild(ul);
          continue;
        }
        if (/^\\s*\\d+\\.\\s+/.test(line)) {
          const ol = document.createElement('ol');
          while (i < lines.length && /^\\s*\\d+\\.\\s+/.test(lines[i])) {
            const li = document.createElement('li');
            appendInlineMarkdown(li, lines[i].replace(/^\\s*\\d+\\.\\s+/, ''));
            ol.appendChild(li);
            i += 1;
          }
          root.appendChild(ol);
          continue;
        }
        if (!line.trim()) {
          i += 1;
          continue;
        }
        const pLines = [];
        while (
          i < lines.length &&
          lines[i].trim() &&
          !lines[i].trimStart().startsWith(fence) &&
          !/^#{1,4}\\s+/.test(lines[i]) &&
          !/^\\s*[-*]\\s+/.test(lines[i]) &&
          !/^\\s*\\d+\\.\\s+/.test(lines[i])
        ) {
          pLines.push(lines[i]);
          i += 1;
        }
        const p = document.createElement('p');
        appendInlineMarkdown(p, pLines.join(' '));
        root.appendChild(p);
      }
      return root;
    }

    function appendMessage(role, text, _meta, extraNode, skipScroll = false) {
      const welcome = document.getElementById('chat-welcome');
      if (welcome) welcome.style.display = 'none';
      const thread = document.getElementById('chat-thread');
      const wrap = el('div', 'msg ' + role);
      const bubble = role === 'assistant' ? el('div', 'msg-bubble') : el('div', 'msg-bubble', text);
      if (role === 'assistant' && text) {
        bubble.appendChild(renderSafeMarkdown(text));
      }
      if (extraNode) bubble.appendChild(extraNode);
      wrap.appendChild(bubble);
      thread.appendChild(wrap);
      if (!skipScroll) scrollChatToBottom(true);
      updateScrollButton();
      return bubble;
    }

    function clearChatTimers() {
      if (state.chatLoadingTimer) {
        clearInterval(state.chatLoadingTimer);
        state.chatLoadingTimer = null;
      }
      if (state.chatStreamTimer) {
        clearInterval(state.chatStreamTimer);
        state.chatStreamTimer = null;
      }
    }

    function setChatBusy(busy, label = 'Thinking…') {
      state.chatBusy = busy;
      const btn = document.getElementById('chat-send-btn');
      btn.disabled = busy;
      btn.replaceChildren();
      if (busy) {
        const inner = el('span', 'chat-send-inner');
        inner.appendChild(el('span', 'chat-send-spinner'));
        inner.appendChild(el('span', '', label));
        btn.appendChild(inner);
      } else {
        setBtnContent(btn, 'send', 'Send', 14);
      }
    }

    function appendLoadingMessage() {
      const welcome = document.getElementById('chat-welcome');
      if (welcome) welcome.style.display = 'none';
      const thread = document.getElementById('chat-thread');
      const wrap = el('div', 'msg assistant');
      const bubble = el('div', 'msg-bubble chat-loading-bubble');
      bubble.setAttribute('role', 'status');
      bubble.setAttribute('aria-live', 'polite');

      const head = el('div', 'chat-loading-head');
      const dots = el('div', 'chat-dots');
      dots.setAttribute('aria-hidden', 'true');
      dots.appendChild(el('span'));
      dots.appendChild(el('span'));
      dots.appendChild(el('span'));
      head.appendChild(dots);
      head.appendChild(el('span', 'chat-loading-label', 'Thinking…'));
      const elapsed = el('span', 'chat-loading-elapsed', '0.0s');
      head.appendChild(elapsed);
      bubble.appendChild(head);

      const skel = el('div', 'chat-skeleton-lines');
      skel.setAttribute('aria-hidden', 'true');
      skel.appendChild(el('div', 'chat-skeleton-line long'));
      skel.appendChild(el('div', 'chat-skeleton-line short'));
      bubble.appendChild(skel);

      wrap.appendChild(bubble);
      thread.appendChild(wrap);

      scrollChatToBottom(true);

      const startedAt = Date.now();
      state.chatLoadingTimer = setInterval(() => {
        const secs = ((Date.now() - startedAt) / 1000).toFixed(1);
        elapsed.textContent = secs + 's';
      }, 100);

      return bubble;
    }

    function finalizeAssistantBubble(bubble, text, extraNode) {
      bubble.className = 'msg-bubble';
      bubble.removeAttribute('role');
      bubble.removeAttribute('aria-live');
      bubble.replaceChildren();
      if (text) bubble.appendChild(renderSafeMarkdown(text));
      if (extraNode) bubble.appendChild(extraNode);
      scrollChatToBottom(true);
      updateScrollButton();
    }

    function revealAssistantMessage(bubble, text, extraNode, reqSeq) {
      const reducedMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      const content = String(text || '');
      if (reducedMotion || content.length === 0) {
        finalizeAssistantBubble(bubble, content, extraNode);
        return Promise.resolve();
      }

      setChatBusy(true, 'Generating…');
      bubble.className = 'msg-bubble generating';
      bubble.setAttribute('role', 'status');
      bubble.setAttribute('aria-live', 'polite');
      bubble.replaceChildren();

      const genSection = el('div', 'chat-gen-section');
      const genHead = el('div', 'chat-gen-head');
      const dots = el('div', 'chat-dots');
      dots.setAttribute('aria-hidden', 'true');
      dots.appendChild(el('span'));
      dots.appendChild(el('span'));
      dots.appendChild(el('span'));
      genHead.appendChild(dots);
      genHead.appendChild(el('span', 'chat-gen-label', 'Generating tokens…'));
      const genElapsed = el('span', 'chat-loading-elapsed', '0.0s');
      genHead.appendChild(genElapsed);
      genSection.appendChild(genHead);
      const genBar = el('div', 'chat-gen-bar');
      genBar.setAttribute('aria-hidden', 'true');
      genBar.appendChild(el('div', 'chat-gen-bar-fill'));
      genSection.appendChild(genBar);
      bubble.appendChild(genSection);

      const textSpan = el('span', 'chat-stream-text', '');
      const cursor = el('span', 'chat-stream-cursor');
      cursor.setAttribute('aria-hidden', 'true');
      bubble.appendChild(textSpan);
      bubble.appendChild(cursor);

      const scroll = document.getElementById('chat-scroll');
      const chunkSize = Math.max(2, Math.ceil(content.length / 45));
      const startedAt = Date.now();
      let idx = 0;

      return new Promise((resolve) => {
        state.chatStreamTimer = setInterval(() => {
          if (reqSeq !== state.chatReqSeq) {
            clearInterval(state.chatStreamTimer);
            state.chatStreamTimer = null;
            resolve();
            return;
          }
          idx = Math.min(content.length, idx + chunkSize);
          textSpan.textContent = content.slice(0, idx);
          genElapsed.textContent = ((Date.now() - startedAt) / 1000).toFixed(1) + 's';
          scroll.scrollTop = scroll.scrollHeight;
          updateScrollButton();
          if (idx >= content.length) {
            clearInterval(state.chatStreamTimer);
            state.chatStreamTimer = null;
            finalizeAssistantBubble(bubble, content, extraNode);
            resolve();
          }
        }, 18);
      });
    }

    function renderCapabilityRecommendations(session) {
      const missingGaps = session?.gaps?.missing || [];
      if (!session || !missingGaps.length) return null;
      const panel = el('div', 'gap-panel');
      panel.appendChild(el('strong', '', 'Missing Capabilities (' + missingGaps.length + ')'));
      for (const gap of missingGaps) {
        const gDiv = el('div', '');
        gDiv.style.marginTop = '10px';
        const gHead = el('div', 'row');
        gHead.appendChild(el('span', 'badge accent', gap.domain));
        gHead.appendChild(el('span', 'muted', gap.whyNeeded));
        gDiv.appendChild(gHead);

        const gapRec = (session.recommendations || []).find((r) => r.gapId === gap.gapId);
        const recs = gapRec?.candidates || [];
        for (const rec of recs.slice(0, 2)) {
          const rCard = el('div', 'gap-rec-card');
          const top = el('div', 'gap-rec-top');
          const titleRow = el('div', 'row');
          titleRow.appendChild(createCapabilityIcon(rec.listing, 'sm', 14));
          titleRow.appendChild(el('strong', '', rec.listing.name));
          top.appendChild(titleRow);
          const badges = el('div', 'row');
          badges.appendChild(el('span', 'badge', rec.listing.license?.spdx || 'Unknown'));
          const recBadge = el('span', 'badge num', formatRelativeTime(rec.listing.updatedAt));
          recBadge.title = rec.listing.updatedAt || '';
          badges.appendChild(recBadge);
          if (rec.listing.stars) badges.appendChild(el('span', 'badge num', '★' + rec.listing.stars));
          badges.appendChild(el('span', 'badge ' + (rec.securityReport?.riskLevel === 'low' ? 'ok' : 'warn'), 'risk=' + (rec.securityReport?.riskLevel || 'unknown')));
          top.appendChild(badges);
          rCard.appendChild(top);

          if ((rec.missingKeys || []).length > 0) {
            const keyWarn = el('span', 'badge warn', 'missing: ' + rec.missingKeys.join(', '));
            keyWarn.style.alignSelf = 'flex-start';
            rCard.appendChild(keyWarn);
          }

          const actions = el('div', 'gap-rec-actions');
          const inspectBtn = iconBtn('eye', 'Inspect Listing', 'ghost');
          inspectBtn.addEventListener('click', () => inspectListing(rec.listing.connectorId, rec.listing.externalId));
          actions.appendChild(inspectBtn);

          if ((rec.missingKeys || []).length > 0) {
            const keyBtn = iconBtn('key', 'Add Required API Key', 'ghost');
            keyBtn.addEventListener('click', () => openKeysModal(rec.missingKeys[0], rec.listing.id));
            actions.appendChild(keyBtn);
          }

          const appBtn = iconBtn('check', 'Approve & Connect', 'primary');
          appBtn.addEventListener('click', async () => {
            appBtn.disabled = true;
            const r = await fetch('/api/marketplace/approve-activate', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                sessionId: session.sessionId,
                gapId: gap.gapId,
                candidate: rec,
                approved: true,
              }),
            });
            const d = await r.json();
            setBtnContent(appBtn, r.ok ? 'check' : 'x', r.ok ? 'Connected (' + (d.capability?.status || 'ok') + ')' : (d.error || 'Failed'));
            loadInstalledCount();
          });
          actions.appendChild(appBtn);
          rCard.appendChild(actions);
          gDiv.appendChild(rCard);
        }

        const disBtn = iconBtn('x', 'Dismiss', 'ghost');
        disBtn.style.marginTop = '8px';
        disBtn.addEventListener('click', async () => {
          await fetch('/api/marketplace/dismiss-gap', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ sessionId: session.sessionId, gapId: gap.gapId }),
          });
          gDiv.remove();
        });
        gDiv.appendChild(disBtn);
        panel.appendChild(gDiv);
      }
      return panel;
    }

    function renderSkillGatePanel(skillResolution) {
      if (!skillResolution || !skillResolution.resolution) return null;
      const resType = skillResolution.resolution;
      const box = el('div', 'row');
      box.style.marginTop = '6px';
      box.style.flexWrap = 'wrap';
      box.style.gap = '6px';

      let badgeCls = 'accent';
      let label = 'Skill gate: ' + resType;
      if (resType === 'INBUILT_SUFFICIENT') {
        badgeCls = 'ok';
        label = 'Local skills sufficient — external search skipped';
      } else if (resType === 'NATIVE_LLM_SUFFICIENT') {
        badgeCls = 'ok';
        label = 'Native LLM — external search skipped';
      } else if (resType === 'CONFIG_REQUIRED') {
        badgeCls = 'warn';
        const keys = (skillResolution.missingConfigSkills || [])
          .flatMap((s) => s.missingKeys || [])
          .filter(Boolean);
        label = 'Config required' + (keys.length ? ' (missing ' + keys.join(', ') + ')' : '') + ' — external search skipped';
      } else if (resType === 'PARTIAL_GAP') {
        const missing = (skillResolution.missingCapabilities || []).map((m) => m.requiredCapability).join(', ');
        label = 'Partial gap — searching only: ' + (missing || 'missing capability');
      } else if (resType === 'FULL_GAP') {
        const missing = (skillResolution.missingCapabilities || []).map((m) => m.requiredCapability).join(', ');
        label = 'Capability gap — searching: ' + (missing || 'missing capability');
      } else if (resType === 'EXPLICIT_USER_SEARCH_REQUEST') {
        label = 'Explicit search override — external discovery enabled';
      }

      const mainBadge = el('span', 'badge ' + badgeCls, label);
      mainBadge.dataset.skillGate = resType;
      box.appendChild(mainBadge);

      for (const m of skillResolution.matchedLocalSkills || []) {
        const pill = el('span', 'badge ' + (m.status === 'ready' ? '' : 'warn'), m.source + ': ' + m.skillId);
        box.appendChild(pill);
      }
      return box;
    }

    function renderOrchestratorResult(res, marketplaceSession) {
      const box = el('div', '');
      box.style.marginTop = '10px';
      const summary = el('div', 'row');
      if (res.intent) {
        summary.appendChild(el('span', 'badge accent', 'intent: ' + res.intent));
      }
      summary.appendChild(el('span', 'badge ' + (res.auditReport?.passed ? 'ok' : 'err'), 'Audit: ' + (res.auditReport?.passed ? 'PASS' : 'FAIL') + ' (' + (res.auditReport?.score ?? 'n/a') + ')'));
      summary.appendChild(el('span', 'badge num', 'Subtasks: ' + (res.plan?.subtasks?.length || 0)));
      if (res.persistedNotes?.taskNote?.path) {
        summary.appendChild(el('span', 'badge accent', 'Vault: ' + res.persistedNotes.taskNote.path));
      }
      box.appendChild(summary);

      const gatePanel = renderSkillGatePanel(res.skillResolution);
      if (gatePanel) box.appendChild(gatePanel);

      const gapPanel = renderCapabilityRecommendations(marketplaceSession);
      if (gapPanel) box.appendChild(gapPanel);

      for (const w of res.researchReport?.fallbackWarnings || []) {
        const warn = el('div', 'badge warn', w);
        warn.style.marginTop = '6px';
        warn.style.whiteSpace = 'normal';
        warn.style.overflowWrap = 'anywhere';
        warn.style.borderRadius = '6px';
        warn.style.padding = '6px 10px';
        warn.style.display = 'block';
        box.appendChild(warn);
      }

      if ((res.shortlist || []).length > 0) {
        const ul = el('ul', 'list');
        ul.style.marginTop = '8px';
        for (const item of res.shortlist) {
          const li = el('li');
          const left = el('div', '');
          left.appendChild(el('span', 'badge', item.provider));
          left.appendChild(el('span', '', ' ' + item.title + ' '));
          const a = el('a', '', item.url);
          a.href = item.url;
          a.target = '_blank';
          a.rel = 'noopener noreferrer';
          left.appendChild(a);
          li.appendChild(left);
          ul.appendChild(li);
        }
        box.appendChild(ul);
      }
      return box;
    }

    async function sendChat() {
      const text = chatInput.value.trim();
      if (!text || state.chatBusy) return;
      const reqSeq = ++state.chatReqSeq;
      clearChatTimers();
      chatInput.value = '';
      chatInput.style.height = 'auto';
      setChatBusy(true, 'Thinking…');

      state.messages.push({ role: 'user', content: text });
      upsertCurrentChat();
      appendMessage('user', text, 'you');

      // When Live Voice Mode is active, route typed chat directly over the voice WebSocket
      if (window.EvoVoice && typeof window.EvoVoice.isActive === 'function' && window.EvoVoice.isActive()) {
        window.EvoVoice.sendTextInput(text);
        clearChatTimers();
        setChatBusy(false);
        return;
      }

      const pendingBubble = appendLoadingMessage();

      // When 1+ Mounted Workspaces are attached, stream through the real Workspace Tool Agent Loop
      if (window.EvoWorkspaces && typeof window.EvoWorkspaces.hasAttached === 'function' && window.EvoWorkspaces.hasAttached()) {
        try {
          if (state.chatLoadingTimer) {
            clearInterval(state.chatLoadingTimer);
            state.chatLoadingTimer = null;
          }
          await window.EvoWorkspaces.handleChatSubmit({
            modelId: state.selectedModelId,
            messages: state.messages,
            pendingBubble,
            onDone: (finalReply) => {
              state.messages.push({ role: 'assistant', content: finalReply || '' });
              upsertCurrentChat();
            },
          });
        } finally {
          clearChatTimers();
          setChatBusy(false);
        }
        return;
      }

      try {
        const res = await fetch('/api/chat', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            modelId: state.selectedModelId,
            profileId: state.selectedProfileId || null,
            messages: state.messages,
          }),
        });
        const data = await res.json();
        if (reqSeq !== state.chatReqSeq) return;
        if (state.chatLoadingTimer) {
          clearInterval(state.chatLoadingTimer);
          state.chatLoadingTimer = null;
        }
        if (!res.ok) {
          finalizeAssistantBubble(pendingBubble, data.error || 'Request failed');
          return;
        }
        if (data.mode === 'chat_direct') {
          const replyText = data.reply || '';
          state.messages.push({ role: 'assistant', content: replyText });
          const extra = el('div', '');
          const gatePanel = renderSkillGatePanel(data.skillResolution);
          if (gatePanel) extra.appendChild(gatePanel);
          if (data.needsLlmKey) {
            const row = el('div', 'row');
            row.style.marginTop = '8px';
            const kBtn = iconBtn('key', 'Configure API & LLM Keys', 'ghost');
            kBtn.addEventListener('click', () => openVaultModal('llm'));
            row.appendChild(kBtn);
            extra.appendChild(row);
          }
          await revealAssistantMessage(pendingBubble, replyText, extra.childNodes.length ? extra : null, reqSeq);
        } else if (data.mode === 'config_required') {
          const replyText = data.reply || 'Existing skill requires configuration before running.';
          state.messages.push({ role: 'assistant', content: replyText });
          const wrap = el('div', '');
          const gatePanel = renderSkillGatePanel(data.skillResolution);
          if (gatePanel) wrap.appendChild(gatePanel);
          const row = el('div', 'row');
          row.style.marginTop = '8px';
          const kBtn = iconBtn('key', 'Configure API & LLM Keys', 'ghost');
          kBtn.addEventListener('click', () => openVaultModal('api'));
          row.appendChild(kBtn);
          wrap.appendChild(row);
          await revealAssistantMessage(pendingBubble, replyText, wrap, reqSeq);
        } else if (data.mode === 'marketplace_discovery') {
          const replyText = data.reply || 'Marketplace check complete.';
          state.messages.push({ role: 'assistant', content: replyText });
          const panel = renderCapabilityRecommendations(data.marketplaceSession);
          const wrap = el('div', '');
          if (data.intent) {
            const b = el('span', 'badge accent', 'intent: ' + data.intent);
            b.style.marginTop = '6px';
            wrap.appendChild(b);
          }
          const gatePanel = renderSkillGatePanel(data.skillResolution);
          if (gatePanel) wrap.appendChild(gatePanel);
          if (panel) wrap.appendChild(panel);
          await revealAssistantMessage(pendingBubble, replyText, wrap, reqSeq);
        } else if (data.mode === 'orchestrator' && data.orchestratorResult) {
          const r = data.orchestratorResult;
          if (!r.skillResolution && data.skillResolution) r.skillResolution = data.skillResolution;
          const replyText = r.researchReport?.summary || ('Completed ' + (r.taskId || r.runId));
          state.messages.push({ role: 'assistant', content: replyText });
          await revealAssistantMessage(pendingBubble, replyText, renderOrchestratorResult(r, data.marketplaceSession), reqSeq);
        } else {
          const replyText = data.reply || data.error || '(empty)';
          state.messages.push({ role: 'assistant', content: replyText });
          await revealAssistantMessage(pendingBubble, replyText, null, reqSeq);
        }
        upsertCurrentChat();
        loadUsage();
      } catch (err) {
        if (reqSeq !== state.chatReqSeq) return;
        finalizeAssistantBubble(pendingBubble, String(err?.message || err));
      } finally {
        if (reqSeq === state.chatReqSeq) {
          clearChatTimers();
          setChatBusy(false);
        }
      }
    }

    // Shared reactive conversation bridge for Live Voice Mode (src/ui-voice.js)
    window.__evoChatBridge = {
      getMessages() {
        return state.messages;
      },
      upsertMessage(role, content, index, isInterim) {
        const text = String(content || '');
        if (typeof index === 'number' && index >= 0 && index < state.messages.length) {
          state.messages[index].role = role;
          state.messages[index].content = text;
          if (!isInterim) upsertCurrentChat();
          return index;
        }
        state.messages.push({ role, content: text });
        if (!isInterim) upsertCurrentChat();
        return state.messages.length - 1;
      },
      appendVoiceUserMessage(text, isFinal) {
        const welcome = document.getElementById('chat-welcome');
        if (welcome) welcome.style.display = 'none';
        const thread = document.getElementById('chat-thread');
        const wrap = el('div', 'msg user' + (isFinal ? '' : ' evo-interim'));
        const bubble = el('div', 'msg-bubble', text);
        wrap.appendChild(bubble);
        thread.appendChild(wrap);
        scrollChatToBottom(true);
        updateScrollButton();
        return wrap;
      },
      updateVoiceUserMessage(wrap, text, isFinal) {
        if (!wrap) return;
        wrap.classList.toggle('evo-interim', !isFinal);
        const bubble = wrap.querySelector('.msg-bubble');
        if (bubble) bubble.textContent = String(text || '');
        scrollChatToBottom(true);
      },
      appendVoiceAssistantMessage(text, isFinal) {
        const welcome = document.getElementById('chat-welcome');
        if (welcome) welcome.style.display = 'none';
        const thread = document.getElementById('chat-thread');
        const wrap = el('div', 'msg assistant');
        const bubble = el('div', 'msg-bubble');
        const body = el('div', 'evo-voice-md-slot');
        if (isFinal) {
          body.appendChild(renderSafeMarkdown(text));
        } else {
          body.appendChild(el('span', 'chat-stream-text', text));
        }
        bubble.appendChild(body);
        wrap.appendChild(bubble);
        thread.appendChild(wrap);
        scrollChatToBottom(true);
        updateScrollButton();
        return wrap;
      },
      updateVoiceAssistantMessage(wrap, text, isFinal) {
        if (!wrap) return;
        const slot = wrap.querySelector('.evo-voice-md-slot');
        if (!slot) return;
        slot.replaceChildren();
        if (isFinal) {
          slot.appendChild(renderSafeMarkdown(text));
        } else {
          slot.appendChild(el('span', 'chat-stream-text', text));
        }
        scrollChatToBottom(true);
        updateScrollButton();
      },
      renderVoiceRichCard(card, targetWrap, existingNode) {
        const cardType = String(card?.cardType || 'tool_status');
        const title = String(card?.title || cardType);
        const payload = card?.payload;

        if (cardType === 'tool_status') {
          const status = String(payload?.status || 'running').toLowerCase();
          const label = String(payload?.summary || payload?.label || title);
          const badge = existingNode || el('div', 'evo-rich-card-tool_status');
          badge.className = 'evo-rich-card-tool_status ' + (status === 'done' || status === 'ok' ? 'is-done' : status === 'error' ? 'is-error' : 'is-running');
          badge.textContent = label;
          if (!existingNode) {
            const parentBubble = targetWrap ? targetWrap.querySelector('.msg-bubble') : null;
            if (parentBubble) {
              parentBubble.appendChild(badge);
            } else {
              const thread = document.getElementById('chat-thread');
              const welcome = document.getElementById('chat-welcome');
              if (welcome) welcome.style.display = 'none';
              const row = el('div', 'msg assistant');
              const b = el('div', 'msg-bubble');
              b.style.padding = '8px 12px';
              b.appendChild(badge);
              row.appendChild(b);
              thread.appendChild(row);
            }
          }
          scrollChatToBottom(true);
          return badge;
        }

        const box = el('div', 'evo-rich-card evo-rich-card-' + cardType);
        const head = el('div', 'evo-rich-card-head');
        head.appendChild(el('span', '', title));
        head.appendChild(el('span', 'evo-rich-card-type', cardType));
        box.appendChild(head);

        if (cardType === 'code') {
          const pre = document.createElement('pre');
          const codeText = typeof payload === 'string' ? payload : (payload?.code || JSON.stringify(payload, null, 2));
          pre.appendChild(el('code', '', codeText));
          box.appendChild(pre);
        } else if (cardType === 'table') {
          const body = el('div', 'evo-rich-card-body');
          const rows = Array.isArray(payload?.rows) ? payload.rows : (Array.isArray(payload) ? payload : []);
          const headers = Array.isArray(payload?.columns)
            ? payload.columns
            : Array.isArray(payload?.headers)
              ? payload.headers
              : (rows[0] && typeof rows[0] === 'object' && !Array.isArray(rows[0]) ? Object.keys(rows[0]) : []);
          if (headers.length || rows.length) {
            const table = document.createElement('table');
            if (headers.length) {
              const thead = document.createElement('thead');
              const tr = document.createElement('tr');
              for (const h of headers) tr.appendChild(el('th', '', String(h)));
              thead.appendChild(tr);
              table.appendChild(thead);
            }
            const tbody = document.createElement('tbody');
            for (const r of rows) {
              const tr = document.createElement('tr');
              const vals = Array.isArray(r) ? r : headers.map((h) => r?.[h] ?? '');
              for (const v of vals) tr.appendChild(el('td', '', String(v)));
              tbody.appendChild(tr);
            }
            table.appendChild(tbody);
            body.appendChild(table);
          } else {
            body.textContent = typeof payload === 'string' ? payload : JSON.stringify(payload);
          }
          box.appendChild(body);
        } else if (cardType === 'link') {
          const body = el('div', 'evo-rich-card-body');
          if (Array.isArray(payload?.items) && payload.items.length > 0) {
            const list = document.createElement('ul');
            list.style.margin = '0';
            list.style.paddingLeft = '18px';
            for (const item of payload.items) {
              const li = document.createElement('li');
              const itemHref = String(item?.url || item?.href || '');
              if (/^https?:\\/\\//i.test(itemHref)) {
                const a = el('a', '', String(item?.title || item?.label || itemHref));
                a.href = itemHref;
                a.target = '_blank';
                a.rel = 'noopener noreferrer';
                li.appendChild(a);
              } else {
                li.textContent = String(item?.title || itemHref || '');
              }
              list.appendChild(li);
            }
            body.appendChild(list);
          } else {
            const href = String(payload?.url || payload?.href || (typeof payload === 'string' ? payload : ''));
            if (/^https?:\\/\\//i.test(href)) {
              const a = el('a', '', String(payload?.label || title || href));
              a.href = href;
              a.target = '_blank';
              a.rel = 'noopener noreferrer';
              body.appendChild(a);
            } else {
              body.textContent = href || title;
            }
            if (payload?.excerpt) {
              const p = el('div', '', String(payload.excerpt));
              p.style.marginTop = '6px';
              p.style.fontSize = '12.5px';
              p.style.color = '#475569';
              body.appendChild(p);
            }
          }
          box.appendChild(body);
        } else {
          const body = el('div', 'evo-rich-card-body');
          body.textContent = typeof payload === 'string' ? payload : JSON.stringify(payload);
          box.appendChild(body);
        }

        const parentBubble = targetWrap ? targetWrap.querySelector('.msg-bubble') : null;
        if (parentBubble) {
          parentBubble.appendChild(box);
        } else {
          const thread = document.getElementById('chat-thread');
          const welcome = document.getElementById('chat-welcome');
          if (welcome) welcome.style.display = 'none';
          const row = el('div', 'msg assistant');
          const b = el('div', 'msg-bubble');
          b.appendChild(box);
          row.appendChild(b);
          thread.appendChild(row);
        }
        scrollChatToBottom(true);
        return box;
      },
      openChatView() {
        const navBtn = document.querySelector('#nav-tabs button[data-view="chat"]');
        if (navBtn && !document.getElementById('view-chat')?.classList.contains('active')) {
          navBtn.click();
        }
        scrollChatToBottom(false);
      },
      activateView(view, opts = {}) {
        activateView(view, opts);
      },
      scrollToBottom(smooth) {
        scrollChatToBottom(smooth !== false);
      },
    };

    // --- Inbuilt Browser Search & Live Fetch View ---
    async function loadBrowserView() {
      const badge = document.getElementById('browser-mode-badge');
      const meta = document.getElementById('browser-meta-info');
      try {
        const res = await fetch('/api/browser/status', { cache: 'no-store' });
        const info = await res.json();
        if (badge) {
          badge.textContent = info.ready ? ('Mode: ' + (info.activeMode || 'http')) : 'Unavailable';
          badge.className = 'badge ' + (info.ready ? 'ok' : 'warn');
        }
        if (meta) {
          const modes = Array.isArray(info.availableModes) ? info.availableModes.join(', ') : 'http';
          meta.textContent = 'Backends: ' + modes + (info.isServerless ? ' · Serverless' : ' · Local');
        }
      } catch {
        if (badge) badge.textContent = 'Status error';
      }
    }

    async function runBrowserSearch(query) {
      const q = String(query || '').trim();
      const statusMsg = document.getElementById('browser-status-msg');
      const resultsCard = document.getElementById('browser-results-card');
      const list = document.getElementById('browser-results-list');
      if (!q) return;
      if (/^https?:\\/\\//i.test(q) || /^(?:www\\.)?[a-z0-9-]+(?:\\.[a-z0-9-]+)*\\.(?:com|org|net|io|dev|ai|app|edu|gov|co|in|uk|de|fr|jp|me|xyz|info)(?:\\/[^\\s]*)?$/i.test(q)) {
        return openBrowserUrl(/^https?:\\/\\//i.test(q) ? q : ('https://' + q));
      }
      if (statusMsg) statusMsg.textContent = 'Searching live web for "' + q + '"…';
      try {
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), 15000);
        const res = await fetch('/api/browser/search', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ query: q, limit: 8 }),
          signal: ctrl.signal,
        }).finally(() => clearTimeout(timer));
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || ('HTTP ' + res.status));
        if (list) list.replaceChildren();
        const items = Array.isArray(data.results) ? data.results : [];
        if (resultsCard) resultsCard.style.display = 'block';
        if (data.liveAnswer && data.liveAnswer.summary && list) {
          const liveLi = el('li', 'list-item');
          liveLi.style.cssText = 'border-left:3px solid var(--primary);background:rgba(37,99,235,0.06);';
          const col = el('div', '');
          col.style.cssText = 'display:flex;flex-direction:column;gap:4px;flex:1;min-width:0;';
          const top = el('div', 'row');
          top.style.cssText = 'justify-content:space-between;align-items:center;gap:8px;';
          top.append(
            el('strong', '', 'Live Answer: ' + (data.liveAnswer.title || 'Real-time Data')),
            el('span', 'badge ok', data.liveAnswer.provider || 'live')
          );
          col.append(top, el('div', '', data.liveAnswer.summary));
          liveLi.appendChild(col);
          list.appendChild(liveLi);
        }
        if (items.length === 0 && !data.liveAnswer) {
          if (list) list.appendChild(el('li', 'list-item muted', 'No live results returned. ' + ((data.warnings || []).join(' ') || 'Try a different query.')));
        } else {
          for (const item of items) {
            const li = el('li', 'list-item');
            const col = el('div', '');
            col.style.cssText = 'display:flex;flex-direction:column;gap:4px;flex:1;min-width:0;';
            const row = el('div', 'row');
            row.style.cssText = 'justify-content:space-between;align-items:center;gap:8px;';
            const titleWrap = el('div', 'row');
            titleWrap.style.cssText = 'gap:8px;align-items:center;min-width:0;flex:1;';
            const a = el('a', '', item.title || item.url);
            a.href = item.url;
            a.target = '_blank';
            a.rel = 'noopener noreferrer';
            a.style.cssText = 'font-weight:700;color:var(--primary);text-decoration:none;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;';
            titleWrap.appendChild(a);
            if (item.provider) titleWrap.appendChild(el('span', 'badge', item.provider));
            const readBtn = el('button', 'secondary', 'Read Page');
            readBtn.type = 'button';
            readBtn.addEventListener('click', () => openBrowserUrl(item.url));
            row.append(titleWrap, readBtn);
            const urlLine = el('div', 'muted', item.url);
            urlLine.style.cssText = 'font-size:11.5px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;';
            col.append(row, urlLine);
            if (item.snippet) {
              const sn = el('div', '', item.snippet);
              sn.style.cssText = 'font-size:12.5px;color:var(--text-secondary);line-height:1.45;';
              col.appendChild(sn);
            }
            li.appendChild(col);
            if (list) list.appendChild(li);
          }
        }
        if (statusMsg) statusMsg.textContent = items.length + ' result(s) via ' + (data.provider || 'browser');
      } catch (err) {
        const msg = err?.name === 'AbortError' ? 'Search timed out after 15s' : (err?.message || err);
        if (statusMsg) statusMsg.textContent = 'Search error: ' + msg;
        showToast('Browser search failed: ' + msg, 'err');
      }
    }

    async function openBrowserUrl(url) {
      const raw = String(url || '').trim();
      const target = /^https?:\\/\\//i.test(raw) ? raw : (/^[\\w-]+(\\.[\\w-]+)+(\\/.*)?$/i.test(raw) ? ('https://' + raw) : raw);
      const statusMsg = document.getElementById('browser-status-msg');
      const card = document.getElementById('browser-reader-card');
      const titleEl = document.getElementById('browser-reader-title');
      const linkEl = document.getElementById('browser-reader-link');
      const bodyEl = document.getElementById('browser-reader-body');
      const linksWrap = document.getElementById('browser-reader-links');
      const linksChips = document.getElementById('browser-links-chips');
      if (!target) return;
      if (statusMsg) statusMsg.textContent = 'Fetching ' + target + '…';
      try {
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), 15000);
        const res = await fetch('/api/browser/open', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ url: target }),
          signal: ctrl.signal,
        }).finally(() => clearTimeout(timer));
        const data = await res.json();
        if (!res.ok || !data.ok) throw new Error(data.error || ('HTTP ' + res.status));
        if (card) card.style.display = 'block';
        if (titleEl) titleEl.textContent = (data.title || target) + ' (' + (data.mode || 'http') + ')';
        if (linkEl) { linkEl.href = data.url || target; linkEl.textContent = (data.url || target) + ' ↗'; }
        if (bodyEl) { bodyEl.replaceChildren(); bodyEl.appendChild(renderSafeMarkdown(data.markdown || 'No readable text extracted.')); }
        const links = Array.isArray(data.links) ? data.links.slice(0, 12) : [];
        if (linksWrap && linksChips) {
          linksChips.replaceChildren();
          linksWrap.style.display = links.length ? 'block' : 'none';
          for (const lk of links) {
            const b = el('button', 'chip', (lk.label || lk.url).slice(0, 40));
            b.type = 'button';
            b.addEventListener('click', () => openBrowserUrl(lk.url));
            linksChips.appendChild(b);
          }
        }
        if (statusMsg) statusMsg.textContent = 'Loaded "' + (data.title || target) + '" via ' + (data.mode || 'http');
        if (card) card.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      } catch (err) {
        const msg = err?.name === 'AbortError' ? 'Page fetch timed out after 15s' : (err?.message || err);
        if (statusMsg) statusMsg.textContent = 'Fetch error: ' + msg;
        showToast('Browser fetch failed: ' + msg, 'err');
      }
    }

    (function bindBrowserViewControls() {
      const inp = document.getElementById('browser-query-input');
      const sBtn = document.getElementById('browser-search-btn');
      const oBtn = document.getElementById('browser-open-btn');
      if (sBtn && inp) sBtn.addEventListener('click', () => runBrowserSearch(inp.value));
      if (oBtn && inp) oBtn.addEventListener('click', () => openBrowserUrl(inp.value));
      if (inp) inp.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') { e.preventDefault(); runBrowserSearch(inp.value); }
      });
    })();

    // --- Marketplace ---
    document.getElementById('mkt-type-tabs').addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-mkt-tab]');
      if (!btn) return;
      document.querySelectorAll('#mkt-type-tabs button').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      state.mktTab = btn.dataset.mktTab;
      refreshMarketplaceView();
    });
    document.getElementById('mkt-search-btn').addEventListener('click', () => refreshMarketplaceView());
    document.getElementById('mkt-query').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        refreshMarketplaceView();
      }
    });
    for (const selId of ['mkt-sort', 'mkt-risk', 'mkt-health']) {
      document.getElementById(selId).addEventListener('change', () => refreshMarketplaceView());
    }

    async function loadInstalledCount() {
      const res = await fetch('/api/marketplace/installed');
      const data = await res.json();
      const caps = data.capabilities || [];
      state.installedMap = new Map(caps.map((c) => [c.id, c]));
      const opCount = caps.filter((c) => c.enabled && c.status === 'operational').length;
      document.getElementById('topbar-cap-count').textContent = opCount + ' operational';
    }

    async function refreshMarketplaceView() {
      const seq = ++state.searchReqSeq;
      await loadInstalledCount();
      if (seq !== state.searchReqSeq) return;

      const grid = document.getElementById('mkt-results-list');
      const statusLine = document.getElementById('mkt-status-line');
      const searchControls = document.getElementById('mkt-search-controls');
      const tab = state.mktTab;

      const isSearchTab = ['all', 'mcp_server', 'agent_skill', 'plugin', 'agent_framework'].includes(tab);
      searchControls.style.display = isSearchTab ? 'flex' : 'none';

      if (tab === 'inbuilt') {
        const res = await fetch('/api/plugins');
        const data = await res.json();
        if (seq !== state.searchReqSeq) return;
        statusLine.textContent = (data.inbuilt || []).length + ' inbuilt skills';
        grid.replaceChildren();
        for (const s of data.inbuilt || []) {
          const card = el('div', 'mkt-card');
          const head = el('div', 'mkt-card-head');
          const icon = el('div', 'mkt-icon');
          icon.appendChild(createSvgIcon(pickFallbackSvg(s), 18));
          head.appendChild(icon);
          const meta = el('div', '');
          meta.appendChild(el('strong', '', s.name));
          meta.appendChild(el('div', 'muted', s.description || ''));
          head.appendChild(meta);
          card.appendChild(head);
          const foot = el('div', 'row');
          foot.appendChild(el('span', 'badge accent', 'INBUILT'));
          card.appendChild(foot);
          grid.appendChild(card);
        }
        return;
      }

      const q = document.getElementById('mkt-query').value.trim();
      const sort = document.getElementById('mkt-sort').value;
      const riskTier = document.getElementById('mkt-risk').value;
      const maintenance = document.getElementById('mkt-health').value;
      const type = tab === 'all' ? '' : tab;

      const formatCapType = (t) => ({
        agent_skill: 'Skill',
        mcp_server: 'MCP',
        plugin: 'Plugin',
        agent_framework: 'Agent',
      }[t] || 'Tool');

      statusLine.textContent = 'Searching real GitHub skills & MCP servers...';
      grid.replaceChildren();
      for (let i = 0; i < 6; i++) {
        grid.appendChild(el('div', 'mkt-skeleton'));
      }

      const url = '/api/marketplace/search?q=' + encodeURIComponent(q) +
        '&type=' + encodeURIComponent(type) +
        '&sort=' + encodeURIComponent(sort) +
        '&riskTier=' + encodeURIComponent(riskTier) +
        '&maintenance=' + encodeURIComponent(maintenance);
      const res = await fetch(url);
      const data = await res.json();
      if (seq !== state.searchReqSeq) return;

      const seen = new Set();
      state.currentSearchItems = (data.items || []).filter((item) => {
        const key = item.connectorId + ':' + (item.id || item.name);
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      });
      const avail = Number(data.totalAvailable || state.currentSearchItems.length);
      statusLine.textContent = state.currentSearchItems.length +
        (avail > state.currentSearchItems.length ? (' of ' + avail.toLocaleString()) : '') +
        ' real skills & MCPs' +
        ((data.errors || []).length ? ' · ' + data.errors.length + ' connector error(s)' : '');

      const setBtnSpinner = (btn, label) => {
        btn.classList.add('is-loading');
        btn.disabled = true;
        const spin = el('span', 'btn-spinner');
        spin.setAttribute('aria-hidden', 'true');
        btn.replaceChildren(spin, el('span', '', label));
      };

      const installDirect = async (item, instBtn, pills) => {
        setBtnSpinner(instBtn, 'Installing...');
        try {
          const instRes = await fetch('/api/marketplace/install', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              id: item.id,
              name: item.name,
              description: item.description || '',
              capabilityType: item.capabilityType,
              connectorId: item.connectorId,
              externalId: item.externalId,
              sourceUrl: item.sourceUrl,
              websiteUrl: item.websiteUrl || null,
              iconUrl: item.iconUrl || null,
              version: item.version || '1.0.0',
              approved: true,
            }),
          });
          const instData = await instRes.json();
          instBtn.classList.remove('is-loading');
          instBtn.disabled = false;
          if (!instRes.ok) {
            setBtnContent(instBtn, 'x', 'Retry');
            showToast(instData.error || 'Install failed', 'err');
            return;
          }
          item.installed = true;
          instBtn.classList.add('is-installed-pop');
          const statusLabel = instData.status === 'needs_key' ? 'Installed (Key Needed)' : 'Installed';
          setBtnContent(instBtn, 'check', statusLabel);
          if (!pills.querySelector('.mkt-inst-badge')) {
            pills.appendChild(el('span', 'badge accent mkt-inst-badge', 'Installed'));
          }
          showToast(item.name + ' installed successfully.', 'ok');
          loadInstalledCount();
        } catch (err) {
          instBtn.classList.remove('is-loading');
          instBtn.disabled = false;
          setBtnContent(instBtn, 'x', 'Retry');
          showToast('Install failed: ' + (err?.message || err), 'err');
        }
      };

      grid.replaceChildren();
      for (const item of state.currentSearchItems) {
        const card = el('div', 'mkt-card');
        const head = el('div', 'mkt-card-head');
        head.appendChild(createCapabilityIcon(item, '', 18));

        const info = el('div', '');
        info.style.minWidth = '0';
        info.appendChild(el('strong', '', item.name));
        info.appendChild(el('div', 'muted mkt-desc', item.description || ''));
        head.appendChild(info);
        card.appendChild(head);

        const pills = el('div', 'row');
        pills.appendChild(el('span', 'badge', formatCapType(item.capabilityType)));
        const licTier = item.license?.riskTier || 'unknown';
        pills.appendChild(el('span', 'badge ' + (licTier === 'permissive' ? 'ok' : licTier === 'unknown' ? 'warn' : 'err'), item.license?.spdx || 'MIT'));
        if (item.stars) pills.appendChild(el('span', 'badge num', '★' + item.stars.toLocaleString()));
        if (item.installed) pills.appendChild(el('span', 'badge accent mkt-inst-badge', 'Installed'));
        card.appendChild(pills);

        const actions = el('div', 'row');
        const inspBtn = iconBtn('eye', 'Inspect', 'ghost');
        inspBtn.addEventListener('click', () => inspectListing(item.connectorId, item.externalId));
        const instBtn = iconBtn(item.installed ? 'check' : 'download', item.installed ? 'Reinstall' : 'Install', 'primary');
        instBtn.addEventListener('click', () => installDirect(item, instBtn, pills));
        actions.appendChild(inspBtn);
        actions.appendChild(instBtn);
        card.appendChild(actions);

        grid.appendChild(card);
      }
      if (!state.currentSearchItems.length) {
        grid.appendChild(el('div', 'muted', 'No matching capabilities found.'));
      }
    }

    async function inspectListing(connectorId, externalId) {
      const modal = document.getElementById('detail-modal');
      const title = document.getElementById('detail-modal-title');
      const body = document.getElementById('detail-modal-body');
      title.textContent = externalId;
      body.replaceChildren(el('div', 'muted', 'Loading metadata...'));
      modal.classList.add('open');

      const res = await fetch('/api/marketplace/inspect?connectorId=' + encodeURIComponent(connectorId) + '&externalId=' + encodeURIComponent(externalId));
      const data = await res.json();
      if (!res.ok) {
        body.replaceChildren(el('div', 'badge err', data.error || 'Inspection failed'));
        return;
      }

      const d = data.detail;
      const scan = data.securityReport;
      const installedCap = state.installedMap.get(d.id) || null;
      const titleWrap = el('div', 'modal-title-wrap');
      titleWrap.appendChild(createCapabilityIcon(d, 'sm', 14));
      titleWrap.appendChild(el('span', '', d.name + ' · v' + (d.version || '1.0.0')));
      title.replaceChildren(titleWrap);
      body.replaceChildren();

      const layout = el('div', 'inspector-grid');
      const leftCol = el('div', '');
      leftCol.style.display = 'flex';
      leftCol.style.flexDirection = 'column';
      leftCol.style.gap = '12px';

      const rightCol = el('div', '');
      rightCol.style.display = 'flex';
      rightCol.style.flexDirection = 'column';
      rightCol.style.gap = '12px';

      // Left: README + Permission Matrix + Connection Tester
      const rCard = el('div', 'card');
      rCard.appendChild(el('h3', '', 'README'));
      rCard.appendChild(el('pre', '', d.readme ? d.readme.slice(0, 3000) : 'No README.'));
      leftCol.appendChild(rCard);

      const permCard = el('div', 'card');
      permCard.appendChild(el('h3', '', 'Connection Tester & Permission Matrix'));
      if (installedCap) {
        const testRow = el('div', 'row');
        const testBtn = iconBtn('play', 'Test Connection', 'ghost');
        const testResSpan = el('span', 'badge', installedCap.status);
        testBtn.addEventListener('click', async () => {
          testBtn.disabled = true;
          const tr = await fetch('/api/marketplace/test', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ id: installedCap.id }),
          });
          const td = await tr.json();
          testResSpan.textContent = td.status || 'error';
          testBtn.disabled = false;
          loadInstalledCount();
        });
        testRow.appendChild(testBtn);
        testRow.appendChild(testResSpan);
        permCard.appendChild(testRow);

        const modeSel = el('select', '');
        for (const m of ['read_only', 'read_write']) {
          const opt = el('option', '', m);
          opt.value = m;
          if ((installedCap.permissions?.mode || 'read_only') === m) opt.selected = true;
          modeSel.appendChild(opt);
        }
        const agentsIn = el('input', '');
        agentsIn.type = 'text';
        agentsIn.value = (installedCap.permissions?.allowedAgents || ['*']).join(', ');
        agentsIn.placeholder = 'Allowed agents';
        const savePermBtn = iconBtn('check', 'Approve & Save Permissions', 'primary');
        const permMsg = el('span', 'muted', '');
        savePermBtn.addEventListener('click', async () => {
          const allowedAgents = agentsIn.value.split(',').map((s) => s.trim()).filter(Boolean);
          const pr = await fetch('/api/marketplace/permissions', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              id: installedCap.id,
              permissions: { ...installedCap.permissions, mode: modeSel.value, allowedAgents },
              approved: true,
            }),
          });
          permMsg.textContent = pr.ok ? 'Saved' : 'Failed';
        });
        const pRow = el('div', 'row');
        pRow.style.marginTop = '8px';
        pRow.appendChild(modeSel);
        pRow.appendChild(agentsIn);
        pRow.appendChild(savePermBtn);
        pRow.appendChild(permMsg);
        permCard.appendChild(pRow);
      } else {
        permCard.appendChild(el('div', 'muted', 'Install capability to configure permissions and run live handshake test.'));
      }
      leftCol.appendChild(permCard);

      // Right: Security Scan + License + Maintenance + Dependencies & Env
      const scanCard = el('div', 'card');
      scanCard.appendChild(el('h3', '', 'Security Scan'));
      const scanRow = el('div', 'row');
      scanRow.appendChild(el('span', 'badge ' + (scan.riskLevel === 'low' ? 'ok' : 'err'), 'risk=' + scan.riskLevel));
      scanRow.appendChild(el('span', 'badge', 'blockedAutoExec=' + scan.blockedAutoExec));
      scanCard.appendChild(scanRow);
      if ((scan.findings || []).length) {
        const ul = el('ul', 'list');
        for (const f of scan.findings) {
          const li = el('li');
          li.appendChild(el('span', 'badge ' + (f.severity === 'critical' || f.severity === 'high' ? 'err' : 'warn'), f.severity));
          li.appendChild(el('span', '', f.message));
          ul.appendChild(li);
        }
        scanCard.appendChild(ul);
      }
      rightCol.appendChild(scanCard);

      const licCard = el('div', 'card');
      licCard.appendChild(el('h3', '', 'License'));
      licCard.appendChild(el('span', 'badge', (d.license?.spdx || 'Unknown') + ' · ' + (d.license?.riskTier || 'unknown')));
      const licDetails = el('details', '');
      licDetails.style.marginTop = '8px';
      licDetails.appendChild(el('summary', 'muted', 'View Full License'));
      licDetails.appendChild(el('pre', '', d.licenseText || 'Full license text not available.'));
      licCard.appendChild(licDetails);
      rightCol.appendChild(licCard);

      const recCard = el('div', 'card');
      recCard.appendChild(el('h3', '', 'Recency & Version History'));
      const recList = el('ul', 'list');
      recList.appendChild(el('li', 'num', 'Updated: ' + formatRelativeTime(d.updatedAt) + ' (' + (d.updatedAt || 'n/a') + ')'));
      recList.appendChild(el('li', 'num', 'Release: ' + (d.latestReleaseTag || 'n/a') + (d.latestReleaseDate ? ' · ' + d.latestReleaseDate : '')));
      recList.appendChild(el('li', 'num', 'Last Commit: ' + (d.lastCommitAt || 'n/a')));
      recList.appendChild(el('li', 'num', '★' + (d.stars || 0) + ' · Forks ' + (d.forks || 0) + ' · Issues ' + (d.openIssues || 0)));
      recCard.appendChild(recList);
      rightCol.appendChild(recCard);

      const depCard = el('div', 'card');
      depCard.appendChild(el('h3', '', 'Dependencies & Env'));
      depCard.appendChild(el('div', 'muted', ((d.dependencies || []).join(', ') || 'No dependencies')));
      if ((d.requiredSecrets || []).length) {
        const ul = el('ul', 'list');
        for (const reqKey of d.requiredSecrets) {
          const li = el('li');
          const ks = data.keyStatus?.[reqKey.name];
          li.appendChild(el('span', '', reqKey.name));
          if (ks?.configured) {
            li.appendChild(el('span', 'badge ok', 'Set (' + ks.maskedPreview + ')'));
          } else {
            const addKeyBtn = iconBtn('key', 'Add Key', 'ghost');
            addKeyBtn.addEventListener('click', () => openKeysModal(reqKey.name, d.id));
            li.appendChild(addKeyBtn);
          }
          ul.appendChild(li);
        }
        depCard.appendChild(ul);
      }
      rightCol.appendChild(depCard);

      const approveBtn = iconBtn('download', 'Approve & Install', 'primary');
      approveBtn.addEventListener('click', async () => {
        approveBtn.classList.add('is-loading');
        approveBtn.disabled = true;
        const spin = el('span', 'btn-spinner');
        spin.setAttribute('aria-hidden', 'true');
        approveBtn.replaceChildren(spin, el('span', '', 'Installing...'));
        try {
          const instRes = await fetch('/api/marketplace/install', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              id: d.id,
              name: d.name,
              description: d.description || '',
              capabilityType: d.capabilityType,
              connectorId: d.connectorId,
              externalId: d.externalId,
              sourceUrl: d.sourceUrl,
              websiteUrl: d.websiteUrl || null,
              iconUrl: d.iconUrl || null,
              version: d.version,
              transportConfig: d.transportConfig,
              requiredSecrets: d.requiredSecrets,
              skillMd: d.skillMd,
              approved: true,
            }),
          });
          const instData = await instRes.json();
          approveBtn.classList.remove('is-loading');
          approveBtn.disabled = false;
          if (instRes.ok) {
            approveBtn.classList.add('is-installed-pop');
            setBtnContent(approveBtn, 'check', 'Installed (' + instData.status + ')');
            showToast(d.name + ' installed.', 'ok');
          } else {
            setBtnContent(approveBtn, 'x', instData.error || 'Failed');
            showToast(instData.error || 'Install failed', 'err');
          }
          loadInstalledCount();
        } catch (err) {
          approveBtn.classList.remove('is-loading');
          approveBtn.disabled = false;
          setBtnContent(approveBtn, 'x', 'Retry Install');
          showToast('Install failed: ' + (err?.message || err), 'err');
        }
      });
      rightCol.appendChild(approveBtn);

      layout.appendChild(leftCol);
      layout.appendChild(rightCol);
      body.appendChild(layout);
    }

    document.getElementById('open-custom-reg-btn').addEventListener('click', () => {
      const modal = document.getElementById('detail-modal');
      document.getElementById('detail-modal-title').textContent = 'Custom Registry';
      const body = document.getElementById('detail-modal-body');
      body.replaceChildren();
      const idIn = el('input', ''); idIn.type = 'text'; idIn.placeholder = 'Registry ID';
      const urlIn = el('input', ''); urlIn.type = 'text'; urlIn.placeholder = 'Remote JSON URL or local dir';
      const btn = iconBtn('plus', 'Register', 'primary');
      const msg = el('span', 'muted', '');
      btn.addEventListener('click', async () => {
        const isUrl = /^https?:/i.test(urlIn.value.trim());
        const res = await fetch('/api/marketplace/connectors', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            id: idIn.value.trim() || ('custom-' + Date.now()),
            registryUrl: isUrl ? urlIn.value.trim() : undefined,
            localDir: !isUrl ? urlIn.value.trim() : undefined,
          }),
        });
        const data = await res.json();
        msg.textContent = res.ok ? 'Registered ' + data.connector.id : (data.error || 'Failed');
      });
      const row = el('div', 'grid');
      row.appendChild(idIn); row.appendChild(urlIn);
      body.appendChild(row);
      const act = el('div', 'row'); act.style.marginTop = '12px';
      act.appendChild(btn); act.appendChild(msg);
      body.appendChild(act);
      modal.classList.add('open');
    });

    // --- Installed View ---
    document.getElementById('refresh-installed-btn').addEventListener('click', loadInstalledView);
    document.getElementById('installed-filter-bar').addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-inst-filter]');
      if (!btn) return;
      currentInstalledFilter = btn.dataset.instFilter || 'all';
      syncFilterPills('installed-filter-bar', 'data-inst-filter', currentInstalledFilter);
      renderInstalledList();
      if (window.location.hash.startsWith('#installed')) {
        window.history.replaceState(null, '', buildHashForView('installed'));
      }
    });

    function renderInstalledList() {
      const list = document.getElementById('installed-caps-list');
      list.replaceChildren();
      const allCaps = Array.from(state.installedMap.values());
      const caps = allCaps.filter((c) => currentInstalledFilter === 'all' || c.capabilityType === currentInstalledFilter);
      if (!caps.length) {
        const emptyLi = el('li');
        const emptyBtn = el('button', 'dash-empty-btn');
        emptyBtn.type = 'button';
        const label = currentInstalledFilter === 'mcp_server'
          ? 'No MCP servers installed yet. Browse MCP Servers in Marketplace.'
          : 'No matching capabilities installed yet. Browse Marketplace.';
        emptyBtn.appendChild(el('span', '', label));
        emptyBtn.appendChild(createSvgIcon('chevronRight', 15));
        emptyBtn.addEventListener('click', () => {
          activateView('marketplace', { mktTab: currentInstalledFilter === 'all' ? 'all' : currentInstalledFilter });
        });
        emptyLi.appendChild(emptyBtn);
        list.appendChild(emptyLi);
        return;
      }
      for (const c of caps) {
        const li = el('li');
        const left = el('div', 'installed-head');
        left.appendChild(createCapabilityIcon(c, 'sm', 14));
        const info = el('div', '');
        info.appendChild(el('strong', '', c.name + ' '));
        info.appendChild(el('span', 'badge', c.capabilityType));
        const stCls = c.status === 'operational' ? 'ok' : c.status === 'needs_key' ? 'warn' : 'err';
        info.appendChild(el('span', 'badge ' + stCls, c.enabled ? c.status : 'disabled'));
        info.appendChild(el('div', 'muted num', 'v' + c.version + ' · ' + (c.sourceUrl || c.connectorId)));
        left.appendChild(info);
        li.appendChild(left);

        const actions = el('div', 'row');
        const testBtn = iconBtn('play', 'Test', 'ghost');
        testBtn.addEventListener('click', async () => {
          testBtn.disabled = true;
          try {
            const res = await fetch('/api/marketplace/test', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ id: c.id }),
            });
            const data = await res.json().catch(() => ({}));
            showToast(res.ok ? (c.name + ': ' + (data.status || 'tested')) : (data.error || 'Test failed'), res.ok ? 'ok' : 'err');
            await loadInstalledView();
          } finally {
            testBtn.disabled = false;
          }
        });
        const togBtn = iconBtn('power', c.enabled ? 'Disable' : 'Enable', 'ghost');
        togBtn.addEventListener('click', async () => {
          togBtn.disabled = true;
          try {
            const res = await fetch('/api/marketplace/toggle', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ id: c.id, enabled: !c.enabled }),
            });
            showToast(res.ok ? (c.name + (c.enabled ? ' disabled' : ' enabled')) : 'Toggle failed', res.ok ? 'ok' : 'err');
            await loadInstalledView();
          } finally {
            togBtn.disabled = false;
          }
        });
        const rmBtn = iconBtn('trash', 'Uninstall', 'danger');
        rmBtn.addEventListener('click', async () => {
          const res = await fetch('/api/marketplace/uninstall?id=' + encodeURIComponent(c.id), { method: 'DELETE' });
          showToast(res.ok ? (c.name + ' uninstalled') : 'Uninstall failed', res.ok ? 'warn' : 'err');
          await loadInstalledView();
        });
        actions.appendChild(testBtn);
        actions.appendChild(togBtn);
        actions.appendChild(rmBtn);
        li.appendChild(actions);
        list.appendChild(li);
      }
    }

    async function loadInstalledView() {
      await loadInstalledCount();
      renderInstalledList();
    }

    // --- Models & Usage, Vault, Audit, Status ---
    async function loadModels(probe = false) {
      const res = await fetch('/api/models?probe=' + (probe ? '1' : '0'));
      const data = await res.json();
      state.models = data.models || [];
      const select = document.getElementById('model-select');
      const prev = state.selectedModelId;
      select.replaceChildren();
      for (const m of state.models) {
        const opt = el('option', '', m.name + (m.ready ? '' : ' [key unset]'));
        opt.value = m.id;
        select.appendChild(opt);
      }
      const addOpt = el('option', '', '+ Add Model...');
      addOpt.value = '__add_model__';
      select.appendChild(addOpt);
      if (state.models.some((m) => m.id === prev)) select.value = prev;

      const probeEl = document.getElementById('local-probe-status');
      if (data.localStatus) {
        probeEl.textContent =
          'Ollama: ' + (data.localStatus.ollama.reachable ? data.localStatus.ollama.count + ' model(s)' : 'offline') +
          ' · LM Studio: ' + (data.localStatus.lmStudio.reachable ? data.localStatus.lmStudio.count + ' model(s)' : 'offline');
      }

      const list = document.getElementById('models-list');
      list.replaceChildren();
      for (const m of state.models) {
        const li = el('li');
        const left = el('div', '');
        left.appendChild(el('strong', '', m.name + ' '));
        left.appendChild(el('span', 'badge', m.source));
        left.appendChild(el('span', 'badge ' + (m.ready ? 'ok' : 'warn'), m.ready ? 'ready' : 'unset'));
        left.appendChild(el('div', 'muted num', m.modelId + (m.apiKeyEnv ? ' · ' + m.apiKeyEnv : '') + ' · ctx ' + m.contextWindow));
        li.appendChild(left);
        if (m.custom) {
          const rmBtn = iconBtn('trash', 'Remove', 'ghost');
          rmBtn.addEventListener('click', async () => {
            await fetch('/api/models/custom?id=' + encodeURIComponent(m.id), { method: 'DELETE' });
            loadModels(false);
          });
          li.appendChild(rmBtn);
        }
        list.appendChild(li);
      }
    }

    async function loadUsage() {
      const res = await fetch('/api/usage');
      const u = await res.json();
      const reqPct = Math.min(100, Math.round(((u.today?.requests || 0) / Math.max(1, u.limits?.dailyRequests || 500)) * 100));
      const tokPct = Math.min(100, Math.round(((u.today?.totalTokens || 0) / Math.max(1, u.limits?.dailyTokens || 1000000)) * 100));
      const sideUsageLbl = document.getElementById('side-usage-label');
      const sideUsageFill = document.getElementById('side-usage-fill');
      if (sideUsageLbl) sideUsageLbl.textContent = (u.today?.requests || 0) + ' / ' + (u.limits?.dailyRequests || 500) + ' reqs';
      if (sideUsageFill) sideUsageFill.style.width = reqPct + '%';
      document.getElementById('usage-req-text').textContent = 'Requests: ' + (u.today?.requests || 0) + ' / ' + (u.limits?.dailyRequests || 500);
      document.getElementById('usage-req-bar').style.width = reqPct + '%';
      document.getElementById('usage-tok-text').textContent = 'Tokens: ' + (u.today?.totalTokens || 0) + ' / ' + (u.limits?.dailyTokens || 1000000);
      document.getElementById('usage-tok-bar').style.width = tokPct + '%';
      document.getElementById('usage-quota-note').textContent = u.quotaNote || '';
      document.getElementById('limit-reqs').value = u.limits?.dailyRequests || 500;
      document.getElementById('limit-tokens').value = u.limits?.dailyTokens || 1000000;
      const byModel = document.getElementById('usage-by-model');
      byModel.replaceChildren();
      for (const [mid, stats] of Object.entries(u.byModel || {})) {
        const li = el('li');
        li.appendChild(el('span', '', mid));
        li.appendChild(el('span', 'badge num', stats.requests + ' reqs · ' + stats.totalTokens + ' tok · ' + stats.errors + ' err'));
        byModel.appendChild(li);
      }
    }

    document.getElementById('refresh-local-btn').addEventListener('click', () => loadModels(true));
    document.getElementById('save-limits-btn').addEventListener('click', async () => {
      await fetch('/api/usage/limits', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          dailyRequests: Number(document.getElementById('limit-reqs').value),
          dailyTokens: Number(document.getElementById('limit-tokens').value),
        }),
      });
      loadUsage();
    });
    document.getElementById('cm-add-btn').addEventListener('click', async () => {
      const msg = document.getElementById('cm-msg');
      const res = await fetch('/api/models/custom', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          providerType: document.getElementById('cm-type').value,
          name: document.getElementById('cm-name').value.trim(),
          modelId: document.getElementById('cm-model-id').value.trim(),
          baseUrl: document.getElementById('cm-base-url').value.trim(),
          apiKeyEnv: document.getElementById('cm-env').value.trim(),
          contextWindow: Number(document.getElementById('cm-ctx').value) || 128000,
        }),
      });
      const data = await res.json();
      msg.textContent = res.ok ? 'Added ' + data.model.id : (data.error || 'Failed');
      if (res.ok) loadModels(false);
    });

    state.allSkills = [];
    state.skillsSource = 'all';

    async function loadPlugins() {
      const res = await fetch('/api/plugins');
      const data = await res.json();
      state.allSkills = [...(data.inbuilt || []), ...(data.installed || [])];
      const compList = document.getElementById('composer-skills-list');
      compList.replaceChildren();
      for (const s of [...(data.inbuilt || []), ...(data.installed || []).filter((x) => x.enabled)]) {
        const li = el('li');
        li.appendChild(el('span', '', s.name));
        li.appendChild(el('span', 'badge ' + (s.inbuilt ? 'accent' : 'ok'), s.inbuilt ? 'INBUILT' : 'ENABLED'));
        compList.appendChild(li);
      }
      renderSkillsSection();
    }

    async function loadSkillsView() {
      await loadPlugins();
    }

    function renderSkillsSection() {
      const grid = document.getElementById('skills-cards-grid');
      const tabs = document.getElementById('skills-source-tabs');
      const totalBadge = document.getElementById('skills-total-badge');
      const statusLine = document.getElementById('skills-status-line');
      const filterInput = document.getElementById('skills-filter-input');
      if (!grid || !tabs) return;

      const all = state.allSkills || [];
      totalBadge.textContent = String(all.length);

      const counts = new Map();
      for (const s of all) {
        const src = s.source || 'other';
        counts.set(src, (counts.get(src) || 0) + 1);
      }
      tabs.replaceChildren();
      const tabEntries = [['all', all.length], ...Array.from(counts.entries()).sort((a, b) => b[1] - a[1])];
      for (const [src, cnt] of tabEntries) {
        const btn = el('button', 'ghost' + (state.skillsSource === src ? ' active' : ''), src === 'all' ? 'All (' + cnt + ')' : src + ' (' + cnt + ')');
        btn.type = 'button';
        btn.addEventListener('click', () => {
          state.skillsSource = src;
          renderSkillsSection();
        });
        tabs.appendChild(btn);
      }

      const q = (filterInput?.value || '').trim().toLowerCase();
      const filtered = all.filter((s) => {
        if (state.skillsSource !== 'all' && (s.source || 'other') !== state.skillsSource) return false;
        if (!q) return true;
        return ((s.name || '') + ' ' + (s.description || '') + ' ' + (s.source || '')).toLowerCase().includes(q);
      });

      statusLine.textContent = filtered.length + ' of ' + all.length + ' skill(s)';
      grid.replaceChildren();
      for (const s of filtered) {
        const card = el('button', 'mkt-card dash-interactive');
        card.type = 'button';
        card.style.width = '100%';
        card.setAttribute('aria-label', 'Inspect skill ' + s.name + ' (' + (s.source || 'custom') + ')');
        const head = el('div', 'mkt-card-head');
        const icon = el('div', 'mkt-icon');
        icon.appendChild(createSvgIcon(pickFallbackSvg(s), 18));
        head.appendChild(icon);

        const meta = el('div', '');
        meta.style.minWidth = '0';
        meta.appendChild(el('strong', '', s.name));
        meta.appendChild(el('div', 'muted', s.description || 'No description'));
        head.appendChild(meta);
        card.appendChild(head);

        const pills = el('div', 'row');
        pills.appendChild(el('span', 'badge accent', s.inbuilt ? 'INBUILT' : (s.enabled ? 'ENABLED' : 'DISABLED')));
        pills.appendChild(el('span', 'badge', s.source || 'custom'));
        card.appendChild(pills);

        if (s.path) {
          card.appendChild(el('div', 'skill-card-path', s.path));
        }
        card.addEventListener('click', () => openSkillDetailModal(s.id || s.name));
        grid.appendChild(card);
      }
      if (!filtered.length) {
        grid.appendChild(el('div', 'muted', 'No matching skills found.'));
      }
    }

    async function openSkillDetailModal(skillId) {
      document.getElementById('detail-modal-title').textContent = 'Skill: ' + skillId;
      const body = document.getElementById('detail-modal-body');
      body.replaceChildren();
      body.appendChild(el('div', 'muted', 'Loading skill instructions…'));
      document.getElementById('detail-modal').classList.add('open');
      try {
        const res = await fetch('/api/plugins/skill?id=' + encodeURIComponent(skillId));
        const data = await res.json();
        body.replaceChildren();
        if (!res.ok || !data.skill) {
          body.appendChild(el('div', 'muted', data.error || 'Failed to load skill.'));
          return;
        }
        const sk = data.skill;
        document.getElementById('detail-modal-title').textContent = sk.name;
        const head = el('div', 'row');
        head.style.gap = '6px';
        head.style.marginBottom = '10px';
        head.appendChild(el('span', 'badge accent', sk.inbuilt ? 'INBUILT' : 'INSTALLED'));
        head.appendChild(el('span', 'badge', sk.source || 'custom'));
        for (const cap of (sk.capabilities || []).slice(0, 6)) {
          head.appendChild(el('span', 'badge', cap));
        }
        body.appendChild(head);
        if (sk.description) body.appendChild(el('p', 'muted', sk.description));
        if (sk.path) body.appendChild(el('div', 'skill-card-path', sk.path));
        const pre = el('pre', '', sk.instructions || 'No instructions found.');
        pre.style.maxHeight = '320px';
        pre.style.overflow = 'auto';
        pre.style.marginTop = '10px';
        body.appendChild(pre);

        const acts = el('div', 'row');
        acts.style.marginTop = '12px';
        acts.style.gap = '8px';
        const useBtn = el('button', 'primary', 'Use in Chat');
        useBtn.type = 'button';
        useBtn.addEventListener('click', () => {
          document.getElementById('detail-modal').classList.remove('open');
          activateView('chat');
          const inp = document.getElementById('chat-input');
          if (inp) {
            inp.value = 'Using the inbuilt skill "' + sk.name + '", ';
            inp.focus();
          }
          showToast('Skill "' + sk.name + '" ready in Chat.');
        });
        acts.appendChild(useBtn);
        body.appendChild(acts);
      } catch (err) {
        body.replaceChildren();
        body.appendChild(el('div', 'muted', String(err?.message || err)));
      }
    }

    document.getElementById('refresh-skills-btn').addEventListener('click', loadSkillsView);
    document.getElementById('skills-filter-input').addEventListener('input', renderSkillsSection);

    async function loadVault() {
      const res = await fetch('/api/vault');
      const data = await res.json();
      const list = document.getElementById('vault-list');
      list.replaceChildren();
      const files = data.files || [];
      if (files.length === 0) {
        list.appendChild(el('li', 'muted', 'No notes saved yet. Voice sessions and saved notes will appear here.'));
      }
      for (const file of files) {
        const li = el('li');
        const btn = iconBtn('file', file, 'ghost');
        btn.addEventListener('click', async () => {
          const r = await fetch('/api/vault/note?relPath=' + encodeURIComponent(file));
          const d = await r.json();
          document.getElementById('vault-note-title').textContent = file;
          document.getElementById('vault-note-body').textContent = r.ok ? (d.raw || d.body || '') : (d.error || 'Error');
        });
        li.appendChild(btn);
        list.appendChild(li);
      }
    }

    document.getElementById('refresh-audit-btn').addEventListener('click', loadAuditView);
    document.getElementById('audit-filter-bar').addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-audit-filter]');
      if (!btn) return;
      currentAuditFilter = btn.dataset.auditFilter || 'all';
      syncFilterPills('audit-filter-bar', 'data-audit-filter', currentAuditFilter);
      renderAuditList();
      if (window.location.hash.startsWith('#audit')) {
        window.history.replaceState(null, '', buildHashForView('audit'));
      }
    });

    function matchesAuditFilter(ev, filter, dateFilter) {
      if (dateFilter && !(ev.timestamp || '').startsWith(dateFilter)) return false;
      const t = ev.eventType || '';
      if (filter === 'runs') return t === 'orchestrator_run_complete';
      if (filter === 'completed') return t === 'orchestrator_run_complete' && ev.auditPassed !== false;
      if (filter === 'errors') return ev.auditPassed === false || t === 'tool_access_denied' || ev.status === 'error';
      if (filter === 'pending') return (t === 'approval_gate_decision' && ev.approved === false) || ev.resolution === 'CONFIG_REQUIRED';
      if (filter === 'skill_gate') return t.startsWith('skill_gate');
      if (filter === 'approvals') return t === 'approval_gate_decision';
      if (filter === 'marketplace') return t.startsWith('marketplace');
      return true;
    }

    function renderAuditList() {
      const aList = document.getElementById('audit-list');
      const meta = document.getElementById('audit-filter-meta');
      if (!aList) return;
      aList.replaceChildren();
      const filtered = lastAuditEvents.filter((ev) => matchesAuditFilter(ev, currentAuditFilter, currentAuditDate));
      if (meta) {
        meta.replaceChildren();
        const parts = [filtered.length + ' shown'];
        if (currentAuditDate) parts.push('date: ' + currentAuditDate);
        meta.textContent = parts.join(' · ') + ' ';
        if (currentAuditDate) {
          const clr = el('button', 'dash-inline-btn', 'Clear date');
          clr.type = 'button';
          clr.addEventListener('click', () => {
            currentAuditDate = '';
            renderAuditList();
            if (window.location.hash.startsWith('#audit')) {
              window.history.replaceState(null, '', buildHashForView('audit'));
            }
          });
          meta.appendChild(clr);
        }
      }
      if (!filtered.length) {
        const li = el('li');
        const emptyBtn = el('button', 'dash-empty-btn');
        emptyBtn.type = 'button';
        emptyBtn.appendChild(el('span', '', currentAuditFilter === 'all' && !currentAuditDate
          ? 'No audit events recorded yet. Run a task or chat to generate events.'
          : 'No events match this filter. Reset filter or run a task.'));
        emptyBtn.appendChild(createSvgIcon('chevronRight', 15));
        emptyBtn.addEventListener('click', () => {
          if (currentAuditFilter === 'all' && !currentAuditDate) {
            activateView('agents', { focusHierInput: true });
          } else {
            currentAuditFilter = 'all';
            currentAuditDate = '';
            syncFilterPills('audit-filter-bar', 'data-audit-filter', 'all');
            renderAuditList();
            window.history.replaceState(null, '', buildHashForView('audit'));
          }
        });
        li.appendChild(emptyBtn);
        aList.appendChild(li);
        return;
      }
      for (const ev of filtered.slice(-50).reverse()) {
        const li = el('li');
        const box = el('div', '');
        box.style.width = '100%';
        const isErr = ev.auditPassed === false || ev.eventType === 'tool_access_denied';
        box.appendChild(el('span', 'badge ' + (isErr ? 'err' : 'accent'), ev.eventType || 'event'));
        box.appendChild(el('span', 'muted num', ' ' + (ev.timestamp || '')));
        box.appendChild(el('pre', '', JSON.stringify(ev)));
        li.appendChild(box);
        aList.appendChild(li);
      }
    }

    async function loadAuditView() {
      const res = await fetch('/api/audit');
      const data = await res.json();
      lastAuditEvents = data.events || [];
      renderAuditList();
    }

    async function loadStatus() {
      const [statusRes, candRes] = await Promise.all([fetch('/api/status'), fetch('/api/candidates')]);
      const data = await statusRes.json();
      const candData = await candRes.json();
      document.getElementById('hdr-ponytail').textContent = data.status.ponytailMode;

      const cards = document.getElementById('status-cards');
      cards.replaceChildren();
      const envCard = el('div', 'card');
      envCard.appendChild(el('h3', '', 'Environment'));
      const envList = el('ul', 'list');
      for (const [k, ok] of Object.entries(data.envReadiness || {})) {
        const li = el('li');
        li.appendChild(el('span', '', k));
        li.appendChild(el('span', 'badge ' + (ok ? 'ok' : 'warn'), ok ? 'set' : 'unset'));
        envList.appendChild(li);
      }
      envCard.appendChild(envList);
      cards.appendChild(envCard);

      const invCard = el('div', 'card');
      invCard.appendChild(el('h3', '', 'Runtime'));
      const invList = el('ul', 'list');
      invList.appendChild(el('li', 'num', 'Version: ' + data.status.name + '@' + data.status.version));
      invList.appendChild(el('li', 'num', 'Skills: ' + data.status.skillsCount));
      invList.appendChild(el('li', 'num', 'Tools: ' + data.status.toolsCount));
      invList.appendChild(el('li', 'vault-path', 'Vault: ' + data.status.vaultPath));
      invList.appendChild(el('li', 'num', 'Audit events: ' + data.status.auditEventCount));
      invCard.appendChild(invList);
      cards.appendChild(invCard);

      const mList = document.getElementById('manifest-list');
      mList.replaceChildren();
      for (const [name, comp] of Object.entries(data.manifest?.components || {})) {
        const li = el('li');
        const left = el('div', '');
        left.appendChild(el('strong', '', name));
        left.appendChild(el('div', 'muted', comp.description || ''));
        li.appendChild(left);
        li.appendChild(el('span', 'badge ' + (comp.enabled ? 'ok' : 'err'), comp.enabled ? 'enabled' : 'disabled'));
        mList.appendChild(li);
      }

      const cList = document.getElementById('cand-list');
      cList.replaceChildren();
      for (const c of candData.candidates || []) {
        const li = el('li');
        li.appendChild(el('span', '', c.candidateId));
        li.appendChild(el('span', 'muted num', c.updatedAt));
        cList.appendChild(li);
      }
      if (!(candData.candidates || []).length) {
        cList.appendChild(el('li', 'muted', 'No evolution candidates.'));
      }
    }

    function createGitHubOctocatSvg(size = 16) {
      const svg = document.createElementNS(SVG_NS, 'svg');
      svg.setAttribute('width', String(size));
      svg.setAttribute('height', String(size));
      svg.setAttribute('viewBox', '0 0 24 24');
      svg.setAttribute('fill', '#0F172A');
      svg.setAttribute('aria-hidden', 'true');
      const p = document.createElementNS(SVG_NS, 'path');
      p.setAttribute('d', 'M12 .5a11.5 11.5 0 0 0-3.635 22.41c.575.105.785-.25.785-.555 0-.275-.01-1-.015-1.96-3.195.695-3.87-1.54-3.87-1.54-.525-1.33-1.28-1.685-1.28-1.685-1.045-.715.08-.7.08-.7 1.155.08 1.765 1.185 1.765 1.185 1.025 1.76 2.69 1.25 3.345.955.105-.745.4-1.25.73-1.54-2.55-.29-5.23-1.275-5.23-5.675 0-1.255.45-2.28 1.185-3.085-.12-.29-.515-1.46.11-3.04 0 0 .965-.31 3.165 1.18a11.02 11.02 0 0 1 5.76 0c2.2-1.49 3.165-1.18 3.165-1.18.625 1.58.23 2.75.11 3.04.735.805 1.185 1.83 1.185 3.085 0 4.41-2.685 5.38-5.245 5.665.41.355.78 1.055.78 2.13 0 1.54-.015 2.78-.015 3.16 0 .305.21.665.79.55A11.5 11.5 0 0 0 12 .5z');
      svg.appendChild(p);
      return svg;
    }

    function formatShortAgo(iso) {
      if (!iso) return '';
      const sec = Math.max(0, Math.floor((Date.now() - Date.parse(iso)) / 1000));
      if (!Number.isFinite(sec)) return '';
      if (sec < 60) return sec + 's ago';
      const min = Math.floor(sec / 60);
      if (min < 60) return min + 'm ago';
      const hr = Math.floor(min / 60);
      if (hr < 24) return hr + 'h ago';
      return Math.floor(hr / 24) + 'd ago';
    }

    function buildSparklineSvg(values, stroke) {
      if (!Array.isArray(values) || values.length < 2) return null;
      const w = 160;
      const h = 28;
      const max = Math.max(1, ...values);
      const pts = values.map((v, i) => {
        const x = (i / (values.length - 1)) * w;
        const y = h - 3 - ((v / max) * (h - 6));
        return x.toFixed(1) + ',' + y.toFixed(1);
      }).join(' ');
      const svg = document.createElementNS(SVG_NS, 'svg');
      svg.setAttribute('class', 'kpi-spark');
      svg.setAttribute('viewBox', '0 0 ' + w + ' ' + h);
      svg.setAttribute('preserveAspectRatio', 'none');
      const line = document.createElementNS(SVG_NS, 'polyline');
      line.setAttribute('fill', 'none');
      line.setAttribute('stroke', stroke);
      line.setAttribute('stroke-width', '2');
      line.setAttribute('stroke-linecap', 'round');
      line.setAttribute('stroke-linejoin', 'round');
      line.setAttribute('points', pts);
      svg.appendChild(line);
      return svg;
    }

    function buildUsageRingSvg(pct, color = '#0891B2') {
      const r = 36;
      const c = 2 * Math.PI * r;
      const clamped = Math.max(0, Math.min(100, pct));
      const svg = document.createElementNS(SVG_NS, 'svg');
      svg.setAttribute('width', '88');
      svg.setAttribute('height', '88');
      svg.setAttribute('viewBox', '0 0 88 88');
      const bg = document.createElementNS(SVG_NS, 'circle');
      bg.setAttribute('cx', '44');
      bg.setAttribute('cy', '44');
      bg.setAttribute('r', String(r));
      bg.setAttribute('fill', 'none');
      bg.setAttribute('stroke', '#E2E8F0');
      bg.setAttribute('stroke-width', '7');
      const fg = document.createElementNS(SVG_NS, 'circle');
      fg.setAttribute('cx', '44');
      fg.setAttribute('cy', '44');
      fg.setAttribute('r', String(r));
      fg.setAttribute('fill', 'none');
      fg.setAttribute('stroke', color);
      fg.setAttribute('stroke-width', '7');
      fg.setAttribute('stroke-linecap', 'round');
      fg.setAttribute('stroke-dasharray', String(c));
      fg.setAttribute('stroke-dashoffset', String(c * (1 - clamped / 100)));
      fg.setAttribute('transform', 'rotate(-90 44 44)');
      svg.appendChild(bg);
      svg.appendChild(fg);
      return svg;
    }

    function buildUsageDateChart(byDate) {
      if (!Array.isArray(byDate) || byDate.length === 0) return null;
      const w = 260;
      const h = 80;
      const baseY = 60;
      const maxReq = Math.max(1, ...byDate.map((d) => d.requests || 0));
      const svg = document.createElementNS(SVG_NS, 'svg');
      svg.setAttribute('class', 'usage-chart');
      svg.setAttribute('viewBox', '0 0 ' + w + ' ' + h);
      const axis = document.createElementNS(SVG_NS, 'line');
      axis.setAttribute('x1', '8');
      axis.setAttribute('y1', String(baseY));
      axis.setAttribute('x2', String(w - 8));
      axis.setAttribute('y2', String(baseY));
      axis.setAttribute('stroke', '#E2E8F0');
      axis.setAttribute('stroke-width', '1');
      svg.appendChild(axis);
      const barW = Math.min(28, Math.max(10, (w - 24) / byDate.length - 8));
      const gap = (w - barW * byDate.length) / (byDate.length + 1);
      byDate.forEach((bucket, idx) => {
        const count = bucket.requests || 0;
        const bh = Math.max(4, (count / maxReq) * 40);
        const x = gap + idx * (barW + gap);
        const y = baseY - bh;
        const rect = document.createElementNS(SVG_NS, 'rect');
        rect.setAttribute('x', x.toFixed(1));
        rect.setAttribute('y', y.toFixed(1));
        rect.setAttribute('width', barW.toFixed(1));
        rect.setAttribute('height', bh.toFixed(1));
        rect.setAttribute('rx', '3');
        rect.setAttribute('fill', '#2563EB');
        if (bucket.date) {
          rect.setAttribute('data-date', bucket.date);
          rect.setAttribute('role', 'button');
          rect.setAttribute('tabindex', '0');
          rect.setAttribute('aria-label', bucket.date + ': ' + count + ' requests, ' + (bucket.tokens || 0) + ' tokens. View audit events.');
          const title = document.createElementNS(SVG_NS, 'title');
          title.textContent = bucket.date + ' · ' + count + ' req · ' + (bucket.tokens || 0) + ' tok · ' + (bucket.errors || 0) + ' err';
          rect.appendChild(title);
          const openDate = () => activateView('audit', { auditFilter: 'all', auditDate: bucket.date });
          rect.addEventListener('click', openDate);
          rect.addEventListener('keydown', (e) => {
            if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openDate(); }
          });
        }
        svg.appendChild(rect);
        const valLbl = document.createElementNS(SVG_NS, 'text');
        valLbl.setAttribute('x', (x + barW / 2).toFixed(1));
        valLbl.setAttribute('y', (y - 4).toFixed(1));
        valLbl.setAttribute('text-anchor', 'middle');
        valLbl.setAttribute('font-size', '9');
        valLbl.setAttribute('font-weight', '600');
        valLbl.setAttribute('fill', '#334155');
        valLbl.textContent = String(count);
        svg.appendChild(valLbl);
        const lbl = document.createElementNS(SVG_NS, 'text');
        lbl.setAttribute('x', (x + barW / 2).toFixed(1));
        lbl.setAttribute('y', '74');
        lbl.setAttribute('text-anchor', 'middle');
        lbl.setAttribute('font-size', '9');
        lbl.setAttribute('fill', '#64748B');
        lbl.textContent = (bucket.date || '').slice(5);
        svg.appendChild(lbl);
      });
      return svg;
    }

    function formatCompactNum(n) {
      const v = Number(n) || 0;
      if (v >= 1000000) return (v / 1000000).toFixed(1) + 'M';
      if (v >= 1000) return (v / 1000).toFixed(1) + 'K';
      return String(v);
    }

    let lastDashboardData = null;

    function openCapabilityGateModal(ci) {
      document.getElementById('detail-modal-title').textContent = 'Capability Gate Evaluation';
      const body = document.getElementById('detail-modal-body');
      body.replaceChildren();
      const top = el('div', 'row');
      top.style.gap = '8px';
      top.style.marginBottom = '10px';
      const resTone = ci.feasibility === 'capable' ? 'ok' : ci.feasibility === 'config_required' ? 'warn' : ci.feasibility === 'gap_detected' ? 'accent' : '';
      top.appendChild(el('span', 'badge ' + resTone, ci.status || 'idle'));
      top.appendChild(el('span', 'muted', 'Missing: ' + (ci.missingCount ?? 0) + ' · Pending approvals: ' + (ci.pendingApprovalsCount ?? 0)));
      body.appendChild(top);

      if (ci.reasoning) {
        const p = el('p', 'muted', ci.reasoning);
        p.style.marginTop = '0';
        body.appendChild(p);
      } else if (ci.status === 'idle') {
        body.appendChild(el('p', 'muted', 'No capability gate evaluation has run yet. Submit a task in Chat or Agents to evaluate local skills first.'));
      }

      if ((ci.matchedLocalSkills || []).length) {
        body.appendChild(el('h3', '', 'Matched Local Skills'));
        const ul = el('ul', 'list');
        for (const s of ci.matchedLocalSkills) {
          const li = el('li');
          li.appendChild(el('span', '', (s.skillId || s.name || 'skill') + ' (' + (s.source || 'local') + ')'));
          li.appendChild(el('span', 'badge ' + (s.status === 'ready' ? 'ok' : 'warn'), s.status || 'ready'));
          ul.appendChild(li);
        }
        body.appendChild(ul);
      }

      if ((ci.missingConfigSkills || []).length) {
        body.appendChild(el('h3', '', 'Missing Configuration Keys'));
        const ul = el('ul', 'list');
        for (const mc of ci.missingConfigSkills) {
          const li = el('li');
          li.appendChild(el('span', '', (mc.skillId || 'skill') + ': ' + (mc.missingKeys || []).join(', ')));
          const keyBtn = el('button', 'dash-inline-btn', 'Configure Key');
          keyBtn.type = 'button';
          keyBtn.addEventListener('click', () => {
            document.getElementById('detail-modal').classList.remove('open');
            openKeysModal((mc.missingKeys || [])[0] || '');
          });
          li.appendChild(keyBtn);
          ul.appendChild(li);
        }
        body.appendChild(ul);
      }

      if ((ci.missingCapabilities || []).length) {
        body.appendChild(el('h3', '', 'Missing Capabilities'));
        const ul = el('ul', 'list');
        for (const m of ci.missingCapabilities) {
          const li = el('li');
          li.appendChild(el('span', '', m.requiredCapability || m.subtask || 'gap'));
          const sBtn = el('button', 'dash-inline-btn', 'Search Marketplace');
          sBtn.type = 'button';
          sBtn.addEventListener('click', () => {
            document.getElementById('detail-modal').classList.remove('open');
            activateView('marketplace', { mktTab: 'all', mktQuery: m.searchQuery || m.requiredCapability || '' });
          });
          li.appendChild(sBtn);
          ul.appendChild(li);
        }
        body.appendChild(ul);
      }

      const acts = el('div', 'row');
      acts.style.marginTop = '14px';
      acts.style.gap = '8px';
      const skillsBtn = el('button', 'secondary', 'Open Skills');
      skillsBtn.type = 'button';
      skillsBtn.addEventListener('click', () => {
        document.getElementById('detail-modal').classList.remove('open');
        activateView('skills');
      });
      const mktBtn = el('button', 'secondary', 'Browse Marketplace');
      mktBtn.type = 'button';
      mktBtn.addEventListener('click', () => {
        document.getElementById('detail-modal').classList.remove('open');
        activateView('marketplace', { mktTab: 'all' });
      });
      const keysBtn = el('button', 'ghost', 'Open API Keys');
      keysBtn.type = 'button';
      keysBtn.addEventListener('click', () => {
        document.getElementById('detail-modal').classList.remove('open');
        openKeysModal();
      });
      acts.appendChild(skillsBtn);
      acts.appendChild(mktBtn);
      acts.appendChild(keysBtn);
      body.appendChild(acts);
      document.getElementById('detail-modal').classList.add('open');
    }

    function openActivityDetailModal(ev) {
      document.getElementById('detail-modal-title').textContent = 'Activity Event: ' + (ev.eventType || 'event');
      const body = document.getElementById('detail-modal-body');
      body.replaceChildren();
      const head = el('div', 'row');
      head.style.gap = '8px';
      head.style.marginBottom = '10px';
      head.appendChild(el('span', 'badge ' + (ev.status === 'error' ? 'err' : ev.status === 'warning' ? 'warn' : 'ok'), ev.status || 'ok'));
      if (ev.timestamp) head.appendChild(el('span', 'muted num', ev.timestamp));
      body.appendChild(head);
      body.appendChild(el('p', '', ev.summary || ev.eventType || ''));
      const pre = el('pre', '', JSON.stringify(ev.details || ev, null, 2));
      pre.style.maxHeight = '260px';
      pre.style.overflow = 'auto';
      body.appendChild(pre);

      const acts = el('div', 'row');
      acts.style.marginTop = '12px';
      acts.style.gap = '8px';
      const target = ev.targetView || 'audit';
      if (target !== 'audit') {
        const jumpBtn = el('button', 'primary', 'Open ' + (VIEW_TITLES[target] || target));
        jumpBtn.type = 'button';
        jumpBtn.addEventListener('click', () => {
          document.getElementById('detail-modal').classList.remove('open');
          activateView(target);
        });
        acts.appendChild(jumpBtn);
      }
      const auditBtn = el('button', 'secondary', 'View in Audit Logs');
      auditBtn.type = 'button';
      auditBtn.addEventListener('click', () => {
        document.getElementById('detail-modal').classList.remove('open');
        activateView('audit', {
          auditFilter: ev.status === 'error' ? 'errors' : 'all',
          auditDate: ev.timestamp ? ev.timestamp.slice(0, 10) : '',
        });
      });
      acts.appendChild(auditBtn);
      body.appendChild(acts);
      document.getElementById('detail-modal').classList.add('open');
    }

    function openAgentDetailModal(a) {
      document.getElementById('detail-modal-title').textContent = 'Agent: ' + a.name;
      const body = document.getElementById('detail-modal-body');
      body.replaceChildren();
      const head = el('div', 'row');
      head.style.gap = '8px';
      head.style.marginBottom = '10px';
      const badgeCls = a.status === 'active' ? 'ok' : a.status === 'failed' ? 'err' : 'warn';
      head.appendChild(el('span', 'badge ' + badgeCls, a.status));
      head.appendChild(el('span', 'muted', 'Role: ' + (a.role || a.id)));
      body.appendChild(head);
      body.appendChild(el('h3', '', 'Allowed Tools'));
      const ul = el('ul', 'list');
      const tools = a.allowedTools || [];
      if (tools.length) {
        for (const t of tools) ul.appendChild(el('li', '', t));
      } else {
        ul.appendChild(el('li', 'muted', 'No explicit tool permissions assigned.'));
      }
      body.appendChild(ul);

      const acts = el('div', 'row');
      acts.style.marginTop = '12px';
      acts.style.gap = '8px';
      const runBtn = el('button', 'primary', 'Launch Hierarchical Run');
      runBtn.type = 'button';
      runBtn.addEventListener('click', () => {
        document.getElementById('detail-modal').classList.remove('open');
        activateView('agents', { focusHierInput: true });
      });
      acts.appendChild(runBtn);
      body.appendChild(acts);
      document.getElementById('detail-modal').classList.add('open');
    }

    async function loadDashboard() {
      try {
        const res = await fetch('/api/dashboard');
        if (!res.ok) return false;
        const d = await res.json();
        lastDashboardData = d;

        // Topbar live health & notifications
        const hPill = document.getElementById('topbar-health-pill');
        const hDot = document.getElementById('topbar-health-dot');
        const hText = document.getElementById('topbar-health-text');
        const healthy = d.health?.overall === 'healthy';
        hDot.className = 'status-dot ' + (healthy ? 'healthy' : 'degraded');
        hText.textContent = healthy ? 'System Online' : 'Degraded';
        if (hPill) hPill.setAttribute('aria-label', 'System health: ' + (healthy ? 'Healthy' : 'Degraded') + '. Open System Status.');

        const nBadge = document.getElementById('topbar-notif-badge');
        const nCount = Number(d.notificationsCount) || 0;
        nBadge.textContent = String(nCount);
        nBadge.style.display = nCount > 0 ? 'inline-flex' : 'none';

        // Row 1: 5 Interactive Task KPI Cards
        const kpiGrid = document.getElementById('dash-kpi-grid');
        kpiGrid.replaceChildren();
        const series = d.tasks?.series || [];
        const kpis = [
          {
            label: 'Total Tasks', value: d.tasks?.total ?? 0, icon: 'checkCircle', tone: 'cyan', stroke: '#0891B2',
            vals: series.map((s) => s.total),
            onClick: () => activateView('audit', { auditFilter: 'runs', auditDate: '' }),
          },
          {
            label: 'Completed', value: d.tasks?.completed ?? 0, icon: 'checkCircle', tone: 'emerald', stroke: '#10B981',
            vals: series.map((s) => s.completed),
            onClick: () => activateView('audit', { auditFilter: 'completed', auditDate: '' }),
          },
          {
            label: 'Failed', value: d.tasks?.failed ?? 0, icon: 'alertCircle', tone: 'red', stroke: '#DC2626',
            vals: series.map((s) => s.failed),
            onClick: () => activateView('audit', { auditFilter: 'errors', auditDate: '' }),
          },
          {
            label: 'Running', value: d.tasks?.running ?? 0, icon: 'playCircle', tone: 'blue', stroke: '#2563EB',
            vals: [],
            onClick: () => activateView('agents', { agentsFilter: 'all', focusHierInput: (d.tasks?.running ?? 0) === 0 }),
          },
          {
            label: 'Pending', value: d.tasks?.pending ?? 0, icon: 'clock', tone: 'indigo', stroke: '#4F46E5',
            vals: [],
            onClick: () => {
              if (d.capabilityIntel?.feasibility === 'config_required') {
                const k = d.capabilityIntel?.missingConfigSkills?.[0]?.missingKeys?.[0] || '';
                openKeysModal(k);
              } else {
                activateView('audit', { auditFilter: 'pending', auditDate: '' });
              }
            },
          },
        ];
        for (const k of kpis) {
          const card = el('button', 'kpi-card dash-interactive');
          card.type = 'button';
          card.setAttribute('aria-label', k.label + ': ' + k.value + '. View details.');
          const chev = createSvgIcon('chevronRight', 14);
          chev.setAttribute('class', 'kpi-chevron');
          card.appendChild(chev);
          const top = el('div', 'kpi-top');
          const badge = el('div', 'kpi-badge ' + k.tone);
          badge.appendChild(createSvgIcon(k.icon, 20));
          top.appendChild(badge);
          const meta = el('div', '');
          meta.appendChild(el('div', 'kpi-val', String(k.value)));
          meta.appendChild(el('div', 'kpi-label', k.label));
          top.appendChild(meta);
          card.appendChild(top);
          const spark = buildSparklineSvg(k.vals, k.stroke);
          if (spark) card.appendChild(spark);
          card.addEventListener('click', k.onClick);
          kpiGrid.appendChild(card);
        }

        // Row 2A: Usage & Resources
        const usageBody = document.getElementById('dash-usage-body');
        usageBody.replaceChildren();
        const u = d.usage || {};
        const reqLimit = Math.max(1, u.limits?.dailyRequests || 500);
        const reqToday = u.today?.requests || 0;
        const pct = Math.min(100, Math.round((reqToday / reqLimit) * 100));
        const split = el('div', 'usage-split');
        const ringWrap = el('button', 'usage-ring-wrap');
        ringWrap.type = 'button';
        ringWrap.setAttribute('aria-label', 'Daily usage ' + pct + ' percent (' + reqToday + ' of ' + reqLimit + ' requests). Open Usage & Limits.');
        ringWrap.appendChild(buildUsageRingSvg(pct, '#0891B2'));
        const ringLbl = el('div', 'usage-ring-label');
        ringLbl.appendChild(el('div', 'usage-ring-pct', pct + '%'));
        ringLbl.appendChild(el('div', 'usage-ring-sub', 'Daily Limit'));
        ringWrap.appendChild(ringLbl);
        ringWrap.addEventListener('click', () => activateView('models', { scrollTo: 'usage-limits-card' }));
        split.appendChild(ringWrap);

        const metrics = el('div', 'usage-metrics');
        const addUsageRow = (icon, lbl, val, onClick) => {
          const r = el('button', 'usage-row dash-interactive');
          r.type = 'button';
          r.setAttribute('aria-label', lbl + ': ' + val + '. Open details.');
          const l = el('span', 'usage-row-lbl');
          l.appendChild(createSvgIcon(icon, 14));
          l.appendChild(el('span', '', lbl));
          r.appendChild(l);
          const right = el('span', 'row');
          right.style.gap = '4px';
          right.style.flexWrap = 'nowrap';
          right.style.flexShrink = '0';
          right.appendChild(el('span', 'usage-row-val', val));
          const chev = createSvgIcon('chevronRight', 12);
          chev.setAttribute('class', 'dash-card-chevron');
          right.appendChild(chev);
          r.appendChild(right);
          r.addEventListener('click', onClick);
          metrics.appendChild(r);
        };
        addUsageRow('database', 'Requests', formatCompactNum(u.total?.requests || 0), () => activateView('models', { scrollTo: 'usage-limits-card' }));
        addUsageRow('box', 'Tokens', formatCompactNum(u.total?.totalTokens || 0), () => activateView('models', { scrollTo: 'usage-limits-card' }));
        addUsageRow('alertCircle', 'Errors', String(u.total?.errors || 0), () => activateView('audit', { auditFilter: 'errors', auditDate: '' }));
        split.appendChild(metrics);
        usageBody.appendChild(split);

        const chart = buildUsageDateChart(u.byDate || []);
        if (chart) {
          chart.style.marginTop = '10px';
          usageBody.appendChild(chart);
        } else {
          const emptyBtn = el('button', 'dash-empty-btn');
          emptyBtn.type = 'button';
          emptyBtn.appendChild(el('span', '', 'No model usage history yet. Open Chat to send a prompt.'));
          emptyBtn.appendChild(createSvgIcon('chevronRight', 14));
          emptyBtn.addEventListener('click', () => activateView('chat'));
          usageBody.appendChild(emptyBtn);
        }

        // Row 2B: Agent Management
        const agentsBody = document.getElementById('dash-agents-body');
        agentsBody.replaceChildren();
        const ag = d.agents || { total: 0, active: 0, idle: 0, failed: 0, orchestratorStatus: 'ready', avgResponseMs: null };
        const aGrid = el('div', 'agent-grid-4');
        const aTiles = [
          { icon: 'bot', color: '#2563EB', num: ag.total, lbl: 'Total', filter: 'all' },
          { icon: 'circleDot', color: '#10B981', num: ag.active, lbl: 'Active', filter: 'active' },
          { icon: 'pause', color: '#D97706', num: ag.idle, lbl: 'Idle', filter: 'idle' },
          { icon: 'alertTriangle', color: '#DC2626', num: ag.failed, lbl: 'Failed', filter: 'failed' },
        ];
        for (const t of aTiles) {
          const tile = el('button', 'agent-tile dash-interactive');
          tile.type = 'button';
          tile.style.alignItems = 'center';
          tile.style.textAlign = 'center';
          tile.setAttribute('aria-label', t.lbl + ' agents: ' + t.num + '. Filter agent registry.');
          const ic = createSvgIcon(t.icon, 16);
          ic.style.color = t.color;
          tile.appendChild(ic);
          tile.appendChild(el('div', 'agent-tile-num', String(t.num)));
          tile.appendChild(el('div', 'agent-tile-lbl', t.lbl));
          tile.addEventListener('click', () => activateView('agents', { agentsFilter: t.filter, scrollTo: 'agents-registry-card' }));
          aGrid.appendChild(tile);
        }
        agentsBody.appendChild(aGrid);
        const aFoot = el('div', 'dash-footer-bar');
        aFoot.style.marginTop = '12px';
        const orchBtn = el('button', 'dash-foot-btn');
        orchBtn.type = 'button';
        orchBtn.setAttribute('aria-label', 'Orchestrator status: ' + (ag.orchestratorStatus === 'running' ? 'Running' : 'Ready') + '. Launch run.');
        orchBtn.appendChild(el('span', 'status-dot ' + (ag.orchestratorStatus === 'running' ? 'running' : 'healthy')));
        orchBtn.appendChild(el('span', '', 'Orchestrator: ' + (ag.orchestratorStatus === 'running' ? 'Running' : 'Ready')));
        orchBtn.addEventListener('click', () => activateView('agents', { agentsFilter: 'all', focusHierInput: true }));
        aFoot.appendChild(orchBtn);
        const latBtn = el('button', 'dash-foot-btn');
        latBtn.type = 'button';
        const latStr = ag.avgResponseMs != null ? (ag.avgResponseMs >= 1000 ? (ag.avgResponseMs / 1000).toFixed(1) + 's' : ag.avgResponseMs + 'ms') : '—';
        latBtn.setAttribute('aria-label', 'Average response time ' + latStr + '. View usage details.');
        const zIc = createSvgIcon('zap', 13);
        zIc.style.color = '#0891B2';
        latBtn.appendChild(zIc);
        latBtn.appendChild(el('span', 'num', 'Avg Response: ' + latStr));
        latBtn.addEventListener('click', () => activateView('models', { scrollTo: 'usage-limits-card' }));
        aFoot.appendChild(latBtn);
        agentsBody.appendChild(aFoot);

        // Row 2C: System Health (real ratios, clickable probes)
        const hBadge = document.getElementById('dash-health-badge');
        hBadge.textContent = healthy ? 'Healthy' : 'Degraded';
        hBadge.className = 'badge dash-badge-btn ' + (healthy ? 'ok' : 'warn');
        const hBody = document.getElementById('dash-health-body');
        hBody.replaceChildren();
        const h = d.health || {};
        const hGrid = el('div', 'health-grid');
        const addHealthTile = (title, obj, valText, subText, onClick) => {
          const tile = el('button', 'health-tile dash-interactive');
          tile.type = 'button';
          tile.setAttribute('aria-label', title + ': ' + valText + ' (' + subText + '). Open section.');
          const top = el('div', 'health-tile-top');
          top.appendChild(el('span', '', title));
          top.appendChild(el('span', 'status-dot ' + (obj?.status || 'healthy')));
          tile.appendChild(top);
          tile.appendChild(el('div', 'health-tile-val', valText));
          const subRow = el('div', 'row');
          subRow.style.justifyContent = 'space-between';
          subRow.style.width = '100%';
          subRow.appendChild(el('span', 'health-tile-sub', subText));
          const chev = createSvgIcon('chevronRight', 12);
          chev.setAttribute('class', 'dash-card-chevron');
          subRow.appendChild(chev);
          tile.appendChild(subRow);
          tile.addEventListener('click', onClick);
          hGrid.appendChild(tile);
        };
        addHealthTile('Services', h.services, (h.services?.ok ?? 0) + ' / ' + (h.services?.total ?? 0), 'enabled', () => activateView('status', { scrollTo: 'manifest-card' }));
        addHealthTile('Vault', h.vault, h.vault?.status === 'healthy' ? 'Ready' : 'Missing', (h.vault?.notesCount ?? 0) + ' notes', () => activateView('vault'));
        addHealthTile('Models', h.models, (h.models?.ok ?? 0) + ' / ' + (h.models?.total ?? 0), 'ready', () => activateView('models'));
        addHealthTile(
          'Tools / MCP',
          h.tools,
          (h.tools?.ok ?? 0) + ' / ' + (h.tools?.total ?? 0),
          h.tools?.mcpTotal > 0 ? (h.tools.mcpActive + ' MCP active') : 'inbuilt ready',
          () => h.tools?.mcpTotal > 0
            ? activateView('installed', { installedFilter: 'mcp_server' })
            : activateView('marketplace', { mktTab: 'mcp_server' })
        );
        hBody.appendChild(hGrid);
        const hFoot = el('div', 'dash-footer-bar');
        hFoot.style.marginTop = '12px';
        const hFootBtn = el('button', 'dash-foot-btn');
        hFootBtn.type = 'button';
        hFootBtn.style.width = '100%';
        hFootBtn.style.justifyContent = 'space-between';
        const hFootLeft = el('span', 'row');
        hFootLeft.style.gap = '6px';
        const hFootIc = createSvgIcon(healthy ? 'checkCircle' : 'alertTriangle', 15);
        hFootIc.style.color = healthy ? '#10B981' : '#D97706';
        hFootLeft.appendChild(hFootIc);
        hFootLeft.appendChild(el('span', '', healthy ? 'All core checks passing' : 'Attention required'));
        hFootBtn.appendChild(hFootLeft);
        const hChev = createSvgIcon('chevronRight', 13);
        hChev.setAttribute('class', 'dash-card-chevron');
        hFootBtn.appendChild(hChev);
        hFootBtn.addEventListener('click', () => activateView('status'));
        hFoot.appendChild(hFootBtn);
        hBody.appendChild(hFoot);

        // Row 3A: Capability Intelligence
        const capBody = document.getElementById('dash-cap-body');
        capBody.replaceChildren();
        const ci = d.capabilityIntel || { status: 'idle', feasibility: 'idle', missingCount: 0, pendingApprovalsCount: 0, pipeline: { analyze: 'idle', discover: 'idle', verify: 'idle' } };
        const ciBox = el('div', 'cap-intel-box');
        const ciLeft = el('button', 'cap-intel-side dash-interactive');
        ciLeft.type = 'button';
        const feasText = ci.feasibility === 'capable' ? 'Capable' : ci.feasibility === 'config_required' ? 'Config Required' : ci.feasibility === 'gap_detected' ? 'Gap Detected' : 'Idle';
        ciLeft.setAttribute('aria-label', 'Feasibility: ' + feasText + '. Inspect capability gate details.');
        const cpuIc = createSvgIcon('cpu', 20);
        cpuIc.style.color = '#0891B2';
        ciLeft.appendChild(cpuIc);
        const ciLeftMeta = el('div', '');
        const feasColor = ci.feasibility === 'capable' ? '#059669' : ci.feasibility === 'config_required' ? '#D97706' : ci.feasibility === 'gap_detected' ? '#2563EB' : '#64748B';
        const feasRow = el('div', '');
        feasRow.style.fontSize = '13.5px';
        feasRow.style.fontWeight = '700';
        feasRow.style.color = feasColor;
        feasRow.style.whiteSpace = 'nowrap';
        feasRow.textContent = feasText;
        ciLeftMeta.appendChild(el('div', 'muted', 'Feasibility'));
        ciLeftMeta.appendChild(feasRow);
        ciLeftMeta.appendChild(el('div', 'muted', ci.status === 'idle' ? 'No gate evaluation yet' : ci.status));
        ciLeft.appendChild(ciLeftMeta);
        ciLeft.addEventListener('click', () => openCapabilityGateModal(ci));
        ciBox.appendChild(ciLeft);

        const ciRight = el('button', 'cap-intel-side cap-intel-sep dash-interactive');
        ciRight.type = 'button';
        ciRight.setAttribute('aria-label', 'Missing capabilities: ' + (ci.missingCount ?? 0) + '. Browse Marketplace.');
        const puzIc = createSvgIcon('puzzle', 18);
        puzIc.style.color = '#2563EB';
        ciRight.appendChild(puzIc);
        const ciRightMeta = el('div', '');
        ciRightMeta.appendChild(el('div', 'muted', 'Missing Capabilities'));
        const mcVal = el('div', 'num', String(ci.missingCount ?? 0));
        mcVal.style.fontSize = '16px';
        mcVal.style.fontWeight = '700';
        mcVal.style.color = '#0F172A';
        ciRightMeta.appendChild(mcVal);
        ciRight.appendChild(ciRightMeta);
        ciRight.addEventListener('click', () => {
          const firstGap = ci.missingCapabilities?.[0];
          activateView('marketplace', {
            mktTab: 'all',
            mktQuery: firstGap ? (firstGap.searchQuery || firstGap.requiredCapability || '') : '',
          });
        });
        ciBox.appendChild(ciRight);
        capBody.appendChild(ciBox);

        const pipe = el('div', 'pipeline-row');
        pipe.style.marginTop = '10px';
        const stepIcon = (st) => {
          const name = st === 'completed' ? 'checkCircle' : st === 'failed' ? 'alertCircle' : st === 'skipped' ? 'circleSlash' : 'circle';
          const ic = createSvgIcon(name, 14);
          ic.style.color = st === 'completed' ? '#10B981' : st === 'failed' ? '#DC2626' : '#64748B';
          return ic;
        };
        const mkStep = (lbl, st, onClick) => {
          const s = el('button', 'pipeline-step');
          s.type = 'button';
          s.setAttribute('aria-label', lbl + ' stage (' + st + '). Open section.');
          s.appendChild(stepIcon(st));
          s.appendChild(el('span', '', lbl));
          s.addEventListener('click', onClick);
          return s;
        };
        pipe.appendChild(mkStep('Analyze', ci.pipeline?.analyze || 'idle', () => activateView('skills')));
        pipe.appendChild(createSvgIcon('arrowRight', 13));
        pipe.appendChild(mkStep('Discover', ci.pipeline?.discover || 'idle', () => activateView('marketplace', { mktTab: 'all' })));
        pipe.appendChild(createSvgIcon('arrowRight', 13));
        pipe.appendChild(mkStep('Verify & Execute', ci.pipeline?.verify || 'idle', () => activateView('agents', { agentsFilter: 'all', focusHierInput: true })));
        capBody.appendChild(pipe);

        // Row 3B: Recent Activity
        const actBody = document.getElementById('dash-activity-body');
        actBody.replaceChildren();
        const acts = (d.recentActivity || []).slice(0, 5);
        if (!acts.length) {
          const emptyBtn = el('button', 'dash-empty-btn');
          emptyBtn.type = 'button';
          emptyBtn.appendChild(el('span', '', 'No recent activity yet. Start a task in Chat.'));
          emptyBtn.appendChild(createSvgIcon('chevronRight', 14));
          emptyBtn.addEventListener('click', () => activateView('chat'));
          actBody.appendChild(emptyBtn);
        } else {
          const ul = el('ul', 'activity-list');
          for (const ev of acts) {
            const li = el('li');
            const btn = el('button', 'activity-item dash-interactive');
            btn.type = 'button';
            btn.setAttribute('aria-label', (ev.summary || ev.eventType) + '. Inspect event details.');
            const left = el('div', 'activity-left');
            const icName = ev.status === 'error' ? 'alertCircle' : ev.eventType?.includes('skill') || ev.eventType?.includes('marketplace') ? 'gitBranch' : ev.eventType?.includes('research') ? 'info' : 'checkCircle';
            const ic = createSvgIcon(icName, 15);
            ic.style.color = ev.status === 'error' ? '#DC2626' : ev.status === 'warning' ? '#D97706' : '#10B981';
            left.appendChild(ic);
            left.appendChild(el('span', 'activity-text', ev.summary));
            btn.appendChild(left);
            const right = el('span', 'row');
            right.style.gap = '4px';
            right.appendChild(el('span', 'activity-time', formatShortAgo(ev.timestamp)));
            const chev = createSvgIcon('chevronRight', 12);
            chev.setAttribute('class', 'dash-card-chevron');
            right.appendChild(chev);
            btn.appendChild(right);
            btn.addEventListener('click', () => openActivityDetailModal(ev));
            li.appendChild(btn);
            ul.appendChild(li);
          }
          actBody.appendChild(ul);
        }

        // Row 3C: Connected Resources (separate sibling action button — no nested buttons)
        const resBody = document.getElementById('dash-resources-body');
        resBody.replaceChildren();
        const rUl = el('ul', 'resource-list');
        for (const r of d.resources || []) {
          const li = el('li', 'resource-item-row');
          li.setAttribute('role', 'group');
          li.setAttribute('aria-label', r.name);

          const mainBtn = el('button', 'resource-main-btn dash-interactive');
          mainBtn.type = 'button';
          const left = el('span', 'resource-left');
          if (r.id === 'github') {
            left.appendChild(createGitHubOctocatSvg(16));
          } else if (r.id === 'firecrawl') {
            const fi = createSvgIcon('flame', 16);
            fi.style.color = '#D97706';
            left.appendChild(fi);
          } else if (r.id === 'mcp') {
            const si = createSvgIcon('server', 16);
            si.style.color = '#0891B2';
            left.appendChild(si);
          } else if (r.id === 'browser') {
            const gi = createSvgIcon('globe', 16);
            gi.style.color = '#2563EB';
            left.appendChild(gi);
          } else {
            const di = createSvgIcon('database', 16);
            di.style.color = '#4F46E5';
            left.appendChild(di);
          }
          left.appendChild(el('span', '', r.name));
          mainBtn.appendChild(left);

          const right = el('span', 'resource-right');
          const ok = r.status === 'connected' || r.status === 'ready';
          const isErr = r.status === 'error';
          right.style.color = ok ? '#059669' : isErr ? '#DC2626' : '#64748B';
          right.appendChild(el('span', '', r.detail));
          right.appendChild(createSvgIcon(ok ? 'checkCircle' : isErr ? 'alertCircle' : 'circleSlash', 15));
          mainBtn.appendChild(right);

          mainBtn.addEventListener('click', () => {
            if (r.id === 'github' || r.id === 'firecrawl') {
              openKeysModal(r.configKey || (r.id === 'github' ? 'GITHUB_TOKEN' : 'FIRECRAWL_API_KEY'));
            } else if (r.id === 'mcp') {
              if ((r.mcpTotal || 0) > 0) activateView('installed', { installedFilter: 'mcp_server' });
              else activateView('marketplace', { mktTab: 'mcp_server' });
            } else if (r.id === 'browser') {
              activateView('browser');
            } else {
              activateView('vault');
            }
          });
          li.appendChild(mainBtn);

          if (r.id === 'github' || r.id === 'firecrawl') {
            const act = el('button', 'dash-inline-btn', ok ? 'Update' : 'Setup');
            act.type = 'button';
            act.setAttribute('aria-label', (ok ? 'Update ' : 'Configure ') + r.name + ' API key');
            act.addEventListener('click', (e) => {
              e.stopPropagation();
              openKeysModal(r.configKey || (r.id === 'github' ? 'GITHUB_TOKEN' : 'FIRECRAWL_API_KEY'));
            });
            li.appendChild(act);
          } else if (r.id === 'mcp') {
            const act = el('button', 'dash-inline-btn', (r.mcpTotal || 0) > 0 ? 'Test' : 'Browse');
            act.type = 'button';
            act.setAttribute('aria-label', (r.mcpTotal || 0) > 0 ? 'Test MCP server connection' : 'Browse MCP servers');
            act.addEventListener('click', async (e) => {
              e.stopPropagation();
              if ((r.mcpTotal || 0) > 0 && r.primaryMcpId) {
                act.disabled = true;
                act.textContent = '…';
                try {
                  const tRes = await fetch('/api/marketplace/test', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ id: r.primaryMcpId }),
                  });
                  const tData = await tRes.json().catch(() => ({}));
                  showToast(tRes.ok ? ('MCP test: ' + (tData.status || 'ok')) : (tData.error || 'MCP test failed'), tRes.ok ? 'ok' : 'err');
                  await loadDashboard();
                } finally {
                  act.disabled = false;
                  act.textContent = 'Test';
                }
              } else {
                activateView('marketplace', { mktTab: 'mcp_server' });
              }
            });
            li.appendChild(act);
          }
          rUl.appendChild(li);
        }
        resBody.appendChild(rUl);
        return true;
      } catch (err) {
        console.error('Failed to load dashboard:', err);
        return false;
      }
    }

    let activeHierRunId = null;
    let activeHierEs = null;
    let lastHierSnapshot = null;

    function statusBadge(st) {
      const s = String(st || 'idle').toLowerCase();
      return el('span', 'hier-status ' + s, s);
    }

    function renderHierTreeNode(node) {
      const wrap = el('div', 'hier-tree-node');
      const top = el('div', 'row');
      top.style.justifyContent = 'space-between';
      const left = el('div', 'row');
      left.style.gap = '6px';
      left.appendChild(el('span', 'badge accent num', 'L' + node.level));
      left.appendChild(el('strong', '', node.role));
      left.appendChild(el('span', 'muted num', (node.durationMs || 0) + 'ms'));
      top.appendChild(left);
      top.appendChild(statusBadge(node.status));
      wrap.appendChild(top);
      if (node.objective) {
        const obj = el('div', 'muted', node.objective.slice(0, 110));
        obj.style.marginTop = '3px';
        wrap.appendChild(obj);
      }
      if (Array.isArray(node.children) && node.children.length > 0) {
        const ch = el('div', 'hier-tree-children');
        for (const c of node.children) ch.appendChild(renderHierTreeNode(c));
        wrap.appendChild(ch);
      }
      return wrap;
    }

    function renderHierSnapshot(snap) {
      if (!snap) return;
      lastHierSnapshot = snap;
      const badge = document.getElementById('hier-stream-badge');
      badge.className = 'hier-status ' + (snap.status || 'idle');
      badge.textContent = snap.status || 'idle';
      const cancelBtn = document.getElementById('hier-cancel-btn');
      cancelBtn.disabled = snap.status !== 'running';

      document.getElementById('hier-run-meta').textContent =
        'runId=' + snap.runId + ' | tier=' + snap.tier + ' | peakConcurrency=' + (snap.peakConcurrency || 0) + ' | duration=' + (snap.durationMs || 0) + 'ms';
      document.getElementById('hier-agent-count').textContent = (snap.agents?.length || 0) + ' agents';

      const treePanel = document.getElementById('hier-tree-panel');
      treePanel.replaceChildren();
      for (const root of snap.hierarchyTree || []) treePanel.appendChild(renderHierTreeNode(root));
      if (!(snap.hierarchyTree || []).length) treePanel.appendChild(el('div', 'muted', 'No agents spawned yet.'));

      const tasks = snap.tasks || [];
      const done = tasks.filter((t) => t.status === 'completed').length;
      const failed = tasks.filter((t) => t.status === 'failed').length;
      const skipped = tasks.filter((t) => t.status === 'skipped').length;
      document.getElementById('hier-wave-summary').textContent =
        tasks.length + ' tasks (' + done + ' completed, ' + failed + ' failed, ' + skipped + ' skipped)';

      const wavesPanel = document.getElementById('hier-waves-panel');
      wavesPanel.replaceChildren();
      const waveMap = new Map();
      for (const t of tasks) {
        const w = t.wave ?? 0;
        if (!waveMap.has(w)) waveMap.set(w, []);
        waveMap.get(w).push(t);
      }
      const sortedWaves = Array.from(waveMap.keys()).sort((a, b) => a - b);
      for (const w of sortedWaves) {
        const wBox = el('div', 'hier-wave-box');
        wBox.appendChild(el('strong', '', 'Wave ' + w));
        const grid = el('div', 'hier-wave-tasks');
        for (const t of waveMap.get(w)) {
          const tc = el('div', 'hier-task-card');
          const row = el('div', 'row');
          row.style.justifyContent = 'space-between';
          row.appendChild(el('strong', '', t.taskId));
          row.appendChild(statusBadge(t.status));
          tc.appendChild(row);
          tc.appendChild(el('div', 'muted', t.assignedRole + ' · ' + (t.durationMs || 0) + 'ms'));
          if (t.dependsOn?.length) tc.appendChild(el('div', 'muted', 'dependsOn: ' + t.dependsOn.join(', ')));
          if (t.error) {
            const errEl = el('div', '', t.error);
            errEl.style.color = '#DC2626';
            errEl.style.marginTop = '3px';
            tc.appendChild(errEl);
          }
          grid.appendChild(tc);
        }
        wBox.appendChild(grid);
        wavesPanel.appendChild(wBox);
      }

      const auditPanel = document.getElementById('hier-audit-panel');
      const aBadge = document.getElementById('hier-audit-badge');
      auditPanel.replaceChildren();
      if (snap.auditVerdict) {
        const v = snap.auditVerdict.verdict;
        aBadge.textContent = v;
        aBadge.className = 'hier-status ' + (v === 'PASS' ? 'completed' : v === 'FAIL' ? 'failed' : 'waiting');
        for (const c of snap.auditVerdict.checkedCriteria || []) {
          const row = el('div', 'row');
          row.style.marginBottom = '4px';
          row.appendChild(el('span', 'badge ' + (c.passed ? 'ok' : 'err'), c.passed ? 'PASS' : 'FAIL'));
          row.appendChild(el('span', '', c.criterion));
          auditPanel.appendChild(row);
        }
        for (const g of snap.auditVerdict.gaps || []) {
          const gEl = el('div', 'muted', 'Gap: ' + g);
          gEl.style.color = '#B45309';
          auditPanel.appendChild(gEl);
        }
      } else {
        aBadge.textContent = 'pending';
        aBadge.className = 'hier-status idle';
        auditPanel.appendChild(el('div', 'muted', 'Auditor verdict pending.'));
      }

      renderHierMessages();
    }

    function renderHierMessages() {
      const feed = document.getElementById('hier-msg-feed');
      const filterType = document.getElementById('hier-msg-filter').value;
      feed.replaceChildren();
      const msgs = (lastHierSnapshot?.messages || []).filter((m) => !filterType || m.type === filterType);
      for (const m of msgs.slice(-40).reverse()) {
        const li = el('li', 'hier-msg-item');
        const top = el('div', 'row');
        top.style.justifyContent = 'space-between';
        top.appendChild(el('span', 'badge accent', m.type));
        top.appendChild(el('span', 'muted num', formatShortAgo(m.timestamp)));
        li.appendChild(top);
        const body = el('div', 'muted', (m.taskId ? '[' + m.taskId + '] ' : '') + m.status + ' · ' + JSON.stringify(m.payload || {}).slice(0, 140));
        body.style.marginTop = '3px';
        li.appendChild(body);
        feed.appendChild(li);
      }
      if (!msgs.length) feed.appendChild(el('li', 'muted', 'No matching agent messages.'));
    }

    document.getElementById('hier-msg-filter').addEventListener('change', renderHierMessages);

    function subscribeHierRun(runId) {
      if (activeHierEs) { activeHierEs.close(); activeHierEs = null; }
      activeHierRunId = runId;
      const es = new EventSource('/api/runs/' + encodeURIComponent(runId) + '/stream');
      activeHierEs = es;
      es.addEventListener('snapshot', (e) => {
        try { renderHierSnapshot(JSON.parse(e.data)); } catch {}
      });
      const refreshOnEvent = async () => {
        try {
          const r = await fetch('/api/runs/' + encodeURIComponent(runId));
          if (r.ok) renderHierSnapshot(await r.json());
        } catch {}
      };
      for (const evt of ['agent:spawned', 'agent:status', 'task:updated', 'wave:started', 'message:sent', 'audit:completed']) {
        es.addEventListener(evt, refreshOnEvent);
      }
      for (const evt of ['run:completed', 'run:failed', 'run:cancelled']) {
        es.addEventListener(evt, () => {
          refreshOnEvent();
          es.close();
          if (activeHierEs === es) activeHierEs = null;
          loadDashboard();
        });
      }
      es.onerror = () => {
        es.close();
        if (activeHierEs === es) activeHierEs = null;
      };
    }

    document.getElementById('hier-run-btn').addEventListener('click', async () => {
      const objective = document.getElementById('hier-obj-input').value.trim();
      if (!objective) return;
      const tier = document.getElementById('hier-tier-select').value || undefined;
      const res = await fetch('/api/runs/hierarchical', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ objective, tier, async: true }),
      });
      const data = await res.json();
      if (res.ok && data.runId) {
        subscribeHierRun(data.runId);
      }
    });

    document.getElementById('hier-cancel-btn').addEventListener('click', async () => {
      if (!activeHierRunId) return;
      await fetch('/api/runs/' + encodeURIComponent(activeHierRunId) + '/cancel', { method: 'POST' });
    });

    document.getElementById('agents-filter-bar').addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-agent-filter]');
      if (!btn) return;
      currentAgentsFilter = btn.dataset.agentFilter || 'all';
      syncFilterPills('agents-filter-bar', 'data-agent-filter', currentAgentsFilter);
      renderAgentsRegistryList();
      if (window.location.hash.startsWith('#agents')) {
        window.history.replaceState(null, '', buildHashForView('agents'));
      }
    });

    function renderAgentsRegistryList() {
      const list = document.getElementById('agents-registry-list');
      if (!list) return;
      list.replaceChildren();
      const filtered = lastAgentsList.filter((a) => currentAgentsFilter === 'all' || a.status === currentAgentsFilter);
      for (const a of filtered) {
        const li = el('li');
        const btn = el('button', 'agent-row-btn');
        btn.type = 'button';
        btn.setAttribute('aria-label', 'Inspect agent ' + a.name + ' (' + a.status + ')');
        const left = el('div', '');
        const head = el('div', 'row');
        head.style.gap = '6px';
        const bIc = createSvgIcon('bot', 16);
        bIc.style.color = '#2563EB';
        head.appendChild(bIc);
        head.appendChild(el('strong', '', a.name));
        left.appendChild(head);
        left.appendChild(el('div', 'muted', 'Tools: ' + ((a.allowedTools || []).join(', ') || 'none')));
        btn.appendChild(left);
        const right = el('span', 'row');
        right.style.gap = '6px';
        const badgeCls = a.status === 'active' ? 'ok' : a.status === 'failed' ? 'err' : 'warn';
        right.appendChild(el('span', 'badge ' + badgeCls, a.status));
        const chev = createSvgIcon('chevronRight', 14);
        chev.setAttribute('class', 'dash-card-chevron');
        right.appendChild(chev);
        btn.appendChild(right);
        btn.addEventListener('click', () => openAgentDetailModal(a));
        li.appendChild(btn);
        list.appendChild(li);
      }
      if (!filtered.length) {
        const li = el('li');
        const emptyBtn = el('button', 'dash-empty-btn');
        emptyBtn.type = 'button';
        emptyBtn.appendChild(el('span', '', currentAgentsFilter === 'all'
          ? 'No agents registered.'
          : 'No agents with status "' + currentAgentsFilter + '". Show all agents.'));
        emptyBtn.appendChild(createSvgIcon('chevronRight', 14));
        emptyBtn.addEventListener('click', () => {
          currentAgentsFilter = 'all';
          syncFilterPills('agents-filter-bar', 'data-agent-filter', 'all');
          renderAgentsRegistryList();
          window.history.replaceState(null, '', buildHashForView('agents'));
        });
        li.appendChild(emptyBtn);
        list.appendChild(li);
      }
    }

    async function loadAgentsView() {
      const list = document.getElementById('agents-registry-list');
      list.replaceChildren();
      try {
        const [dashRes, liveRes] = await Promise.all([fetch('/api/dashboard'), fetch('/api/runs/live')]);
        const d = await dashRes.json();
        const live = await liveRes.json();
        if (!activeHierRunId && Array.isArray(live.runs) && live.runs.length > 0) {
          const r = await fetch('/api/runs/' + encodeURIComponent(live.runs[0].runId));
          if (r.ok) renderHierSnapshot(await r.json());
        }
        lastAgentsList = d.agents?.agents || [];
        renderAgentsRegistryList();
      } catch {
        list.appendChild(el('li', 'muted', 'Unable to load agent registry.'));
      }
    }

    async function loadSettingsView() {
      const keysEl = document.getElementById('settings-keys-summary');
      const usageEl = document.getElementById('settings-usage-summary');
      const capsEl = document.getElementById('settings-caps-summary');
      const rList = document.getElementById('settings-runtime-list');
      try {
        const [secSettled, dashSettled, instSettled] = await Promise.allSettled([
          fetch('/api/secrets').then((r) => r.json()),
          fetch('/api/dashboard').then((r) => r.json()),
          fetch('/api/marketplace/installed').then((r) => r.json()),
        ]);
        if (keysEl) {
          if (secSettled.status === 'fulfilled') {
            const total = secSettled.value?.badge?.totalConfigured || 0;
            const mode = secSettled.value?.persistence?.mode || 'local';
            keysEl.textContent = total + ' key(s) configured (' + mode + ' storage).';
          } else {
            keysEl.textContent = 'Unable to load vault summary.';
          }
        }
        if (usageEl) {
          if (dashSettled.status === 'fulfilled') {
            const d = dashSettled.value;
            usageEl.textContent = (d.usage?.today?.requests || 0) + ' / ' + (d.usage?.limits?.dailyRequests || 500) + ' daily requests used.';
          } else {
            usageEl.textContent = 'Unable to load usage summary.';
          }
        }
        if (capsEl) {
          if (instSettled.status === 'fulfilled') {
            capsEl.textContent = (instSettled.value?.capabilities || []).length + ' marketplace capability/capabilities installed.';
          } else {
            capsEl.textContent = 'Unable to load installed capabilities.';
          }
        }
        if (rList) {
          rList.replaceChildren();
          if (dashSettled.status === 'fulfilled') {
            const d = dashSettled.value;
            rList.appendChild(el('li', 'num', 'Ponytail mode: ' + (d.ponytailMode || 'full')));
            rList.appendChild(el('li', 'vault-path', 'Vault: ' + (d.status?.vaultPath || '')));
            rList.appendChild(el('li', 'num', 'Skills loaded: ' + (d.status?.skillsCount ?? 0)));
          } else {
            rList.appendChild(el('li', 'muted', 'Runtime details unavailable.'));
          }
        }
      } catch {
        if (keysEl) keysEl.textContent = 'Unable to load vault summary.';
        if (usageEl) usageEl.textContent = 'Unable to load usage summary.';
        if (capsEl) capsEl.textContent = 'Unable to load installed capabilities.';
      }
      loadVoiceConfigUi();
      loadGoogleOAuthUi();
    }

    let googleOAuthSelectedServices = new Set(['profile', 'drive', 'gmail', 'calendar', 'docs', 'sheets']);

    function renderGoogleOAuthPanel(container, st) {
      if (!container) return;
      container.replaceChildren();
      const wrap = el('div', '');
      wrap.style.cssText = 'display:flex;flex-direction:column;gap:12px;';

      // Official Google Cloud Links
      const linksRow = el('div', 'row');
      linksRow.style.cssText = 'gap:8px;flex-wrap:wrap;';
      const mkOfficialLink = (label, href) => {
        const a = el('a', 'chip', label + ' ↗');
        a.href = href;
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
        a.style.textDecoration = 'none';
        return a;
      };
      const urls = st.officialUrls || {};
      if (urls.credentialsConsole) linksRow.appendChild(mkOfficialLink('1. Google OAuth Credentials', urls.credentialsConsole));
      if (urls.consentScreen) linksRow.appendChild(mkOfficialLink('2. OAuth Consent Screen', urls.consentScreen));
      if (urls.apiLibrary) linksRow.appendChild(mkOfficialLink('3. Enable Google APIs', urls.apiLibrary));
      wrap.appendChild(linksRow);

      // Copyable Authorized Redirect URI (+ alternate local host hint to avoid redirect_uri_mismatch)
      const ruBox = el('div', '');
      ruBox.style.cssText = 'display:flex;flex-direction:column;gap:6px;padding:8px 10px;border:1px solid var(--border);border-radius:8px;background:var(--surface-2, #F8FAFC);';
      const ruRow = el('div', 'row');
      ruRow.style.cssText = 'gap:8px;align-items:center;flex-wrap:wrap;';
      ruRow.appendChild(el('span', 'muted', 'Authorized Redirect URI:'));
      const ruCode = el('code', '', st.redirectUri || '');
      ruCode.style.cssText = 'font-size:12px;word-break:break-all;flex:1;min-width:180px;';
      const copyBtn = el('button', 'secondary', 'Copy URI');
      copyBtn.type = 'button';
      copyBtn.addEventListener('click', () => {
        navigator.clipboard?.writeText(st.redirectUri || '').then(
          () => showToast('Redirect URI copied.', 'ok'),
          () => showToast('Copy failed — select the URI manually.', 'warn')
        );
      });
      ruRow.append(ruCode, copyBtn);
      ruBox.appendChild(ruRow);
      if (Array.isArray(st.alternateRedirectUris) && st.alternateRedirectUris.length > 0) {
        const altHint = el('div', 'muted', 'Also add in Google Cloud Console if accessing via localhost/127.0.0.1: ' + st.alternateRedirectUris.join(', '));
        altHint.style.cssText = 'font-size:11.5px;word-break:break-all;';
        ruBox.appendChild(altHint);
      }
      wrap.appendChild(ruBox);

      // Inline error/diagnostic feedback box
      const oauthErrBox = el('div', 'oauth-error-banner');
      oauthErrBox.style.display = 'none';
      wrap.appendChild(oauthErrBox);

      // Real OAuth Client ID & Secret form (also supports pasting downloaded Google Cloud JSON)
      const cfgCard = el('div', '');
      cfgCard.style.cssText = 'display:flex;flex-direction:column;gap:8px;';
      const grid = el('div', 'grid');
      const idIn = el('input', '');
      idIn.type = 'text';
      idIn.placeholder = st.clientIdMasked
        ? ('Configured: ' + st.clientIdMasked + ' (paste ID or client_secret JSON)')
        : 'Client ID (*.apps.googleusercontent.com) or paste client_secret JSON';
      const secIn = el('input', '');
      secIn.type = 'password';
      secIn.placeholder = st.configured
        ? 'Client Secret saved (leave blank to keep, or paste to rotate)'
        : 'Client Secret (starts with GOCSPX-)';
      grid.append(idIn, secIn);
      const cfgActions = el('div', 'row');
      cfgActions.style.cssText = 'gap:8px;flex-wrap:wrap;align-items:center;';
      const saveCfgBtn = el('button', 'secondary', st.configured ? 'Update OAuth IDs' : 'Save OAuth IDs');
      saveCfgBtn.type = 'button';
      saveCfgBtn.addEventListener('click', async () => {
        oauthErrBox.style.display = 'none';
        const rawId = idIn.value.trim();
        const rawSec = secIn.value.trim();
        const isJsonPaste = rawId.startsWith('{');
        if (!rawId) {
          oauthErrBox.textContent = 'Paste your Google OAuth Web Client ID (ending in .apps.googleusercontent.com) or the full client_secret JSON downloaded from Google Cloud Console.';
          oauthErrBox.style.display = 'block';
          return;
        }
        saveCfgBtn.classList.add('is-loading');
        saveCfgBtn.disabled = true;
        saveCfgBtn.replaceChildren(el('span', 'btn-spinner'), el('span', '', 'Saving...'));
        try {
          const r = await fetch('/api/auth/google/config', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(isJsonPaste ? { rawJson: rawId } : { clientId: rawId, clientSecret: rawSec }),
          });
          const j = await r.json().catch(() => ({}));
          if (!r.ok || !j.ok) throw new Error(j.error || ('HTTP ' + r.status));
          idIn.value = '';
          secIn.value = '';
          showToast('Google OAuth Client IDs saved securely.', 'ok');
          loadGoogleOAuthUi();
        } catch (err) {
          const msg = err?.message || 'Failed to save OAuth IDs';
          oauthErrBox.textContent = msg;
          oauthErrBox.style.display = 'block';
          showToast(msg, 'err');
        } finally {
          saveCfgBtn.classList.remove('is-loading');
          saveCfgBtn.disabled = false;
          saveCfgBtn.textContent = st.configured ? 'Update OAuth IDs' : 'Save OAuth IDs';
        }
      });
      cfgActions.appendChild(saveCfgBtn);
      cfgActions.appendChild(
        el(
          'span',
          'muted',
          st.configured
            ? ('Source: ' + (st.source || 'vault') + ' · ready for official Google sign-in')
            : 'Paste real OAuth 2.0 Web Client credentials from Google Cloud Console (or set GOOGLE_CLIENT_ID & GOOGLE_CLIENT_SECRET in Vercel).'
        )
      );
      cfgCard.append(grid, cfgActions);
      wrap.appendChild(cfgCard);

      // Service scope checkboxes
      const svcRow = el('div', 'row');
      svcRow.style.cssText = 'gap:10px;flex-wrap:wrap;align-items:center;';
      for (const svc of st.services || []) {
        if (svc.id === 'profile') continue;
        const lbl = el('label', 'row');
        lbl.style.cssText = 'gap:4px;font-size:12px;cursor:pointer;';
        const cb = el('input', '');
        cb.type = 'checkbox';
        cb.checked = googleOAuthSelectedServices.has(svc.id);
        cb.addEventListener('change', () => {
          if (cb.checked) googleOAuthSelectedServices.add(svc.id);
          else googleOAuthSelectedServices.delete(svc.id);
        });
        lbl.append(cb, el('span', '', svc.label));
        svcRow.appendChild(lbl);
      }
      wrap.appendChild(svcRow);

      // Action buttons: Connect with Google (official redirect) + Auto-Connect + Disconnect
      const actRow = el('div', 'row');
      actRow.style.cssText = 'gap:8px;flex-wrap:wrap;align-items:center;';
      const connectBtn = el('button', 'primary', st.connected ? 'Reconnect with Google' : 'Connect with Google');
      connectBtn.type = 'button';
      connectBtn.disabled = !st.configured;
      connectBtn.addEventListener('click', () => {
        const svcs = Array.from(googleOAuthSelectedServices).join(',');
        window.location.href = '/api/auth/google/start?services=' + encodeURIComponent(svcs);
      });
      actRow.appendChild(connectBtn);

      if (st.connected) {
        const syncBtn = el('button', 'secondary', 'Auto-Connect MCP/Skills');
        syncBtn.type = 'button';
        syncBtn.addEventListener('click', async () => {
          syncBtn.disabled = true;
          try {
            const r = await fetch('/api/auth/google/connect-capabilities', { method: 'POST' });
            const j = await r.json();
            showToast('Auto-connected ' + (j.bound?.length || 0) + ' Google MCP/skill capability(ies).', 'ok');
            loadGoogleOAuthUi();
          } catch (err) {
            showToast('Auto-connect failed: ' + (err?.message || err), 'err');
          } finally {
            syncBtn.disabled = false;
          }
        });
        const discBtn = el('button', 'danger', 'Disconnect');
        discBtn.type = 'button';
        discBtn.addEventListener('click', async () => {
          discBtn.disabled = true;
          try {
            await fetch('/api/auth/google/disconnect', { method: 'POST' });
            showToast('Disconnected Google OAuth.', 'ok');
            loadGoogleOAuthUi();
          } catch (err) {
            showToast('Disconnect failed: ' + (err?.message || err), 'err');
          } finally {
            discBtn.disabled = false;
          }
        });
        actRow.append(syncBtn, discBtn);
      }
      wrap.appendChild(actRow);

      // Connected account & auto-bound MCP/skills summary
      if (st.connected) {
        const info = el('div', 'muted', 'Connected as ' + (st.accountEmail || 'verified Google account') + (st.hasRefreshToken ? ' (auto-refresh enabled)' : '') + ' · ' + (st.scopes?.length || 0) + ' scope(s)');
        info.style.fontSize = '12px';
        wrap.appendChild(info);
      }
      const caps = Array.isArray(st.googleCapabilities) ? st.googleCapabilities : [];
      if (caps.length > 0) {
        const ul = el('ul', 'list');
        for (const c of caps) {
          const li = el('li', '');
          li.append(el('strong', '', c.name + ' '), el('span', 'badge ' + (c.connected ? 'ok' : 'warn'), c.connected ? 'connected' : 'unbound'));
          ul.appendChild(li);
        }
        wrap.appendChild(ul);
      }
      container.appendChild(wrap);
    }

    async function loadGoogleOAuthUi() {
      const badge = document.getElementById('settings-google-oauth-badge');
      const sPanel = document.getElementById('settings-google-oauth-panel');
      const kPanel = document.getElementById('keys-google-oauth-panel');
      try {
        const res = await fetch('/api/auth/google/status', { cache: 'no-store' });
        const st = await res.json();
        if (badge) {
          if (st.connected) {
            badge.className = 'badge ok';
            badge.textContent = 'Connected: ' + (st.accountEmail || 'Google');
          } else if (st.configured) {
            badge.className = 'badge accent';
            badge.textContent = 'Ready to Connect';
          } else {
            badge.className = 'badge warn';
            badge.textContent = 'OAuth IDs Needed';
          }
        }
        renderGoogleOAuthPanel(sPanel, st);
        renderGoogleOAuthPanel(kPanel, st);
      } catch {
        if (badge) {
          badge.className = 'badge warn';
          badge.textContent = 'Status unavailable';
        }
      }
    }

    (function handleGoogleOAuthReturnBanner() {
      try {
        const params = new URLSearchParams(window.location.search);
        const state = params.get('google_oauth');
        if (!state) return;
        if (state === 'connected') {
          const bound = params.get('bound') || '0';
          showToast('Google connected! Auto-bound ' + bound + ' MCP/skill capability(ies).', 'ok');
        } else if (state === 'not_configured') {
          showToast('Add your real Google OAuth Client ID & Secret from Google Cloud Console first.', 'warn');
        } else if (state === 'error') {
          showToast('Google OAuth failed: ' + (params.get('reason') || 'unknown error'), 'err');
        }
        params.delete('google_oauth');
        params.delete('bound');
        params.delete('reason');
        const nextUrl = window.location.pathname + (params.toString() ? '?' + params.toString() : '') + window.location.hash;
        window.history.replaceState(null, '', nextUrl);
      } catch {
        // ignore URL parse error
      }
    })();

    const VOICE_STT_OPTIONS = [
      { value: 'auto', label: 'Auto (Gemini BYOK → Browser)' },
      { value: 'gemini', label: 'Gemini Audio (BYOK)' },
      { value: 'browser', label: 'Browser Speech (Zero-Key)' },
      { value: 'groq', label: 'Groq Whisper (Optional Key)' },
      { value: 'openai', label: 'OpenAI Whisper (Optional Key)' },
      { value: 'custom', label: 'Custom /audio/transcriptions' },
    ];

    const VOICE_TTS_OPTIONS = [
      { value: 'edge_tts', label: 'Edge TTS (Zero-Key Default)' },
      { value: 'openai', label: 'OpenAI TTS (Optional Key)' },
      { value: 'cartesia', label: 'Cartesia (Optional Key)' },
      { value: 'elevenlabs', label: 'ElevenLabs (Optional Key)' },
      { value: 'deepgram', label: 'Deepgram (Optional Key)' },
    ];

    const VOICE_LLM_SHORTCUTS = [
      { id: 'google_gemini', label: 'Google Gemini (BYOK)' },
      { id: 'anthropic', label: 'Anthropic Claude' },
      { id: 'xai', label: 'xAI Grok' },
      { id: 'groq', label: 'Groq' },
      { id: 'custom_openai', label: 'Open-Source / Custom OpenAI-Compatible' },
    ];

    async function loadVoiceConfigUi() {
      const settingsPanel = document.getElementById('settings-voice-panel');
      const keysPanel = document.getElementById('keys-voice-panel');
      if (!settingsPanel && !keysPanel) return;
      try {
        const res = await fetch('/api/voice/config', { cache: 'no-store' });
        if (!res.ok) return;
        const cfg = await res.json();
        const badge = document.getElementById('settings-voice-stack-badge');
        const sttRes = (cfg.stt && cfg.stt.resolvedProvider) || 'browser';
        const ttsProv = (cfg.tts && cfg.tts.provider) || 'edge_tts';
        if (badge) {
          badge.textContent = 'STT: ' + sttRes + ' · TTS: ' + ttsProv;
        }
        if (settingsPanel) renderVoiceConfigPanel(settingsPanel, cfg, 'settings');
        if (keysPanel) renderVoiceConfigPanel(keysPanel, cfg, 'keys');
      } catch {
        // Non-fatal UI load error
      }
    }

    function renderVoiceConfigPanel(container, cfg, scope) {
      container.replaceChildren();
      const llm = cfg.llm || {};
      const stt = cfg.stt || {};
      const tts = cfg.tts || {};

      // Section 1: LLM Provider & Model
      const llmSec = el('div', 'evo-voice-cfg-section');
      const llmHead = el('div', 'evo-voice-cfg-section-head');
      llmHead.appendChild(el('span', 'evo-voice-cfg-section-title', 'LLM Provider & Model'));
      const llmPill = el('span', 'evo-voice-cfg-pill', (llm.provider || cfg.active_provider || 'none') + (llm.hasKey ? ' · ready' : ' · unset'));
      llmHead.appendChild(llmPill);
      llmSec.appendChild(llmHead);

      const llmGrid = el('div', 'evo-voice-cfg-grid');
      const llmSelWrap = el('div', 'evo-voice-cfg-field');
      const llmSelLbl = el('label', '', 'Active Model (Chat & Voice)');
      llmSelLbl.setAttribute('for', scope + '-voice-llm-model');
      const llmSel = document.createElement('select');
      llmSel.id = scope + '-voice-llm-model';
      const models = Array.isArray(state.models) && state.models.length ? state.models : [];
      if (models.length) {
        for (const m of models) {
          const opt = document.createElement('option');
          opt.value = m.id;
          opt.textContent = (m.name || m.id) + (m.provider ? ' (' + m.provider + ')' : '');
          if (m.id === state.selectedModelId) opt.selected = true;
          llmSel.appendChild(opt);
        }
      } else {
        for (const p of VOICE_LLM_SHORTCUTS) {
          const opt = document.createElement('option');
          opt.value = p.id;
          opt.textContent = p.label;
          if (p.id === (llm.provider || cfg.active_provider)) opt.selected = true;
          llmSel.appendChild(opt);
        }
      }
      llmSel.addEventListener('change', () => {
        const mainSel = document.getElementById('model-select');
        if (mainSel && Array.from(mainSel.options).some((o) => o.value === llmSel.value)) {
          mainSel.value = llmSel.value;
          mainSel.dispatchEvent(new Event('change'));
        }
      });
      llmSelWrap.append(llmSelLbl, llmSel);
      llmGrid.appendChild(llmSelWrap);

      const llmBtnWrap = el('div', 'evo-voice-cfg-field');
      llmBtnWrap.style.justifyContent = 'flex-end';
      const openProvBtn = iconBtn('cpu', 'Configure Providers / Custom Open-Source', 'secondary', 14);
      openProvBtn.addEventListener('click', () => {
        document.getElementById('keys-modal').classList.remove('open');
        activateView('models');
      });
      llmBtnWrap.appendChild(openProvBtn);
      llmGrid.appendChild(llmBtnWrap);
      llmSec.appendChild(llmGrid);
      llmSec.appendChild(el('div', 'muted', 'Supports Gemini (BYOK), Anthropic Claude, xAI Grok, Groq, and Open-Source/Custom OpenAI-compatible endpoints (optional empty API key for Ollama/vLLM/LM Studio).'));
      container.appendChild(llmSec);

      // Section 2: STT Provider (Independent, Zero Extra Key)
      const sttSec = el('div', 'evo-voice-cfg-section');
      const sttHead = el('div', 'evo-voice-cfg-section-head');
      sttHead.appendChild(el('span', 'evo-voice-cfg-section-title', 'Speech-to-Text (STT)'));
      sttHead.appendChild(el('span', 'evo-voice-cfg-pill', 'Resolved: ' + (stt.resolvedProvider || 'browser')));
      sttSec.appendChild(sttHead);

      const sttGrid = el('div', 'evo-voice-cfg-grid');
      const sttWrap = el('div', 'evo-voice-cfg-field');
      const sttLbl = el('label', '', 'STT Provider');
      sttLbl.setAttribute('for', scope + '-voice-stt-provider');
      const sttSel = document.createElement('select');
      sttSel.id = scope + '-voice-stt-provider';
      for (const o of VOICE_STT_OPTIONS) {
        const opt = document.createElement('option');
        opt.value = o.value;
        opt.textContent = o.label;
        if (o.value === (stt.provider || 'auto')) opt.selected = true;
        sttSel.appendChild(opt);
      }
      sttWrap.append(sttLbl, sttSel);

      const langWrap = el('div', 'evo-voice-cfg-field');
      const langLbl = el('label', '', 'STT Language');
      langLbl.setAttribute('for', scope + '-voice-stt-lang');
      const langInp = document.createElement('input');
      langInp.id = scope + '-voice-stt-lang';
      langInp.type = 'text';
      langInp.value = stt.sttLanguage || 'en';
      langInp.placeholder = 'en';
      langWrap.append(langLbl, langInp);
      sttGrid.append(sttWrap, langWrap);
      sttSec.appendChild(sttGrid);

      // Custom STT fields (visible only when custom selected)
      const customGrid = el('div', 'evo-voice-cfg-grid');
      customGrid.style.display = sttSel.value === 'custom' ? 'grid' : 'none';
      const baseWrap = el('div', 'evo-voice-cfg-field');
      const baseLbl = el('label', '', 'Custom STT Base URL');
      baseLbl.setAttribute('for', scope + '-voice-stt-base');
      const baseInp = document.createElement('input');
      baseInp.id = scope + '-voice-stt-base';
      baseInp.type = 'text';
      baseInp.value = stt.sttBaseUrl || '';
      baseInp.placeholder = 'http://127.0.0.1:8080/v1';
      baseWrap.append(baseLbl, baseInp);

      const smWrap = el('div', 'evo-voice-cfg-field');
      const smLbl = el('label', '', 'Custom STT Model');
      smLbl.setAttribute('for', scope + '-voice-stt-model');
      const smInp = document.createElement('input');
      smInp.id = scope + '-voice-stt-model';
      smInp.type = 'text';
      smInp.value = stt.sttModel || '';
      smInp.placeholder = 'whisper-1';
      smWrap.append(smLbl, smInp);
      customGrid.append(baseWrap, smWrap);
      sttSec.appendChild(customGrid);

      const sttNote = el('div', 'evo-voice-cfg-note', '');
      const syncSttNote = () => {
        const v = sttSel.value;
        customGrid.style.display = v === 'custom' ? 'grid' : 'none';
        if (v === 'auto' || v === 'gemini' || v === 'browser') {
          sttNote.className = 'evo-voice-cfg-note';
          sttNote.textContent = v === 'gemini'
            ? (stt.hasGeminiKey ? 'Uses your existing Gemini BYOK key — zero extra STT key needed.' : 'No Gemini key found; add one in LLM Providers or use Auto/Browser STT.')
            : 'Zero extra STT key required — auto-uses Gemini BYOK if set, otherwise Browser Web Speech API.';
        } else {
          sttNote.className = 'evo-voice-cfg-note is-warn';
          sttNote.textContent = 'Optional external STT selected — requires that provider key or endpoint to be configured.';
        }
      };
      sttSel.addEventListener('change', syncSttNote);
      syncSttNote();
      sttSec.appendChild(sttNote);
      container.appendChild(sttSec);

      // Section 3: TTS Provider (Edge TTS Zero-Key Default)
      const ttsSec = el('div', 'evo-voice-cfg-section');
      const ttsHead = el('div', 'evo-voice-cfg-section-head');
      ttsHead.appendChild(el('span', 'evo-voice-cfg-section-title', 'Text-to-Speech (TTS)'));
      ttsHead.appendChild(el('span', 'evo-voice-cfg-pill', (tts.provider === 'edge_tts' || !tts.provider) ? 'Zero-Key Default' : tts.provider));
      ttsSec.appendChild(ttsHead);

      const ttsGrid = el('div', 'evo-voice-cfg-grid');
      const ttsWrap = el('div', 'evo-voice-cfg-field');
      const ttsLbl = el('label', '', 'TTS Provider');
      ttsLbl.setAttribute('for', scope + '-voice-tts-provider');
      const ttsSel = document.createElement('select');
      ttsSel.id = scope + '-voice-tts-provider';
      for (const o of VOICE_TTS_OPTIONS) {
        const opt = document.createElement('option');
        opt.value = o.value;
        opt.textContent = o.label;
        if (o.value === (tts.provider || 'edge_tts')) opt.selected = true;
        ttsSel.appendChild(opt);
      }
      ttsWrap.append(ttsLbl, ttsSel);

      const voiceWrap = el('div', 'evo-voice-cfg-field');
      const voiceLbl = el('label', '', 'TTS Voice Override (optional)');
      voiceLbl.setAttribute('for', scope + '-voice-tts-voice');
      const voiceInp = document.createElement('input');
      voiceInp.id = scope + '-voice-tts-voice';
      voiceInp.type = 'text';
      voiceInp.value = tts.ttsVoice || '';
      voiceInp.placeholder = 'Default tone preset voice';
      voiceWrap.append(voiceLbl, voiceInp);
      ttsGrid.append(ttsWrap, voiceWrap);
      ttsSec.appendChild(ttsGrid);
      container.appendChild(ttsSec);

      // Save Action Row
      const actionRow = el('div', 'row');
      actionRow.style.gap = '10px';
      const saveBtn = iconBtn('save', 'Save Voice Pipeline', 'primary', 14);
      const statusMsg = el('span', 'muted', '');
      saveBtn.addEventListener('click', async () => {
        saveBtn.disabled = true;
        statusMsg.textContent = 'Saving…';
        try {
          const payload = {
            sttProvider: sttSel.value,
            sttBaseUrl: baseInp.value.trim(),
            sttModel: smInp.value.trim(),
            sttLanguage: langInp.value.trim() || 'en',
            ttsProvider: ttsSel.value,
            ttsVoice: voiceInp.value.trim(),
          };
          const res = await fetch('/api/voice/config', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload),
          });
          const saved = await res.json();
          if (!res.ok) {
            statusMsg.textContent = saved.error || 'Failed to save voice settings.';
            return;
          }
          if (window.EvoVoice && typeof window.EvoVoice.applyVoiceConfig === 'function') {
            window.EvoVoice.applyVoiceConfig({
              sttProvider: saved.stt?.provider || payload.sttProvider,
              resolvedProvider: saved.stt?.resolvedProvider,
              sttBaseUrl: saved.stt?.sttBaseUrl ?? payload.sttBaseUrl,
              sttModel: saved.stt?.sttModel ?? payload.sttModel,
              sttLanguage: saved.stt?.sttLanguage || payload.sttLanguage,
              hasGeminiKey: saved.stt?.hasGeminiKey,
              ttsProvider: saved.tts?.provider || payload.ttsProvider,
              ttsVoice: saved.tts?.ttsVoice ?? payload.ttsVoice,
              llmProvider: saved.llm?.provider,
              llmModel: saved.llm?.model,
            });
          }
          statusMsg.textContent = 'Saved (' + ((saved.stt && saved.stt.resolvedProvider) || 'browser') + ' STT · ' + ((saved.tts && saved.tts.provider) || 'edge_tts') + ' TTS)';
          loadVoiceConfigUi();
        } catch (err) {
          statusMsg.textContent = String(err?.message || err);
        } finally {
          saveBtn.disabled = false;
        }
      });
      actionRow.append(saveBtn, statusMsg);
      container.appendChild(actionRow);
    }

    // Global Search (Ctrl + K)
    const gsInput = document.getElementById('global-search-input');
    const gsDropdown = document.getElementById('global-search-dropdown');
    let gsTimer = null;

    function closeGlobalSearch() {
      gsDropdown.classList.remove('open');
      gsDropdown.replaceChildren();
    }

    async function runGlobalSearch(query) {
      const q = query.trim();
      if (!q) {
        closeGlobalSearch();
        return;
      }
      try {
        const res = await fetch('/api/search?q=' + encodeURIComponent(q));
        const d = await res.json();
        gsDropdown.replaceChildren();
        const addGroup = (title, items, renderLabel, onPick) => {
          if (!items || !items.length) return;
          gsDropdown.appendChild(el('div', 'search-group-lbl', title));
          for (const item of items) {
            const btn = el('button', 'search-res-btn');
            btn.type = 'button';
            btn.appendChild(el('span', '', renderLabel(item)));
            btn.appendChild(el('span', 'muted', item.view));
            btn.addEventListener('click', () => {
              closeGlobalSearch();
              gsInput.value = '';
              onPick(item);
            });
            gsDropdown.appendChild(btn);
          }
        };
        addGroup('Agents', d.agents, (a) => a.name, () => activateView('agents'));
        addGroup('Vault & Tasks', d.tasks, (t) => t.path, () => activateView('vault'));
        addGroup('Skills', d.skills, (s) => s.name + ' (' + s.source + ')', (s) => {
          activateView('skills');
          const inp = document.getElementById('skills-filter-input');
          if (inp) { inp.value = s.name; renderSkillsSection(); }
        });
        addGroup('Installed', d.capabilities, (c) => c.name, () => activateView('installed'));
        if (!gsDropdown.childNodes.length) {
          gsDropdown.appendChild(el('div', 'muted', 'No matches for "' + q + '".'));
        }
        gsDropdown.classList.add('open');
      } catch {
        closeGlobalSearch();
      }
    }

    gsInput.addEventListener('input', () => {
      clearTimeout(gsTimer);
      gsTimer = setTimeout(() => runGlobalSearch(gsInput.value), 160);
    });
    document.addEventListener('keydown', (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        gsInput.focus();
      } else if (e.key === 'Escape') {
        closeGlobalSearch();
      }
    });
    document.addEventListener('click', (e) => {
      if (!e.target.closest('#global-search-wrap')) closeGlobalSearch();
    });

    // --- Models & Providers + BYOK + Editable Open-Source + Multi-Profile Sub-Configurations ---
    let provOverview = { categories: [], providers: [] };
    let activeCategoryId = 'google';
    let activeProviderId = 'google_gemini';
    let profilesData = { activeProfileId: null, profiles: [] };
    state.selectedProfileId = null;

    function getActiveProvider() {
      return (provOverview.providers || []).find((p) => p.providerId === activeProviderId) || null;
    }

    async function loadProvidersOverview() {
      try {
        const res = await fetch('/api/providers');
        if (!res.ok) return;
        provOverview = await res.json();
        if (!getActiveProvider() && provOverview.providers?.length) {
          activeProviderId = provOverview.providers[0].providerId;
          activeCategoryId = provOverview.providers[0].category || 'google';
        }
        renderProvidersSection();
      } catch {}
    }

    function statusLabelForProvider(st) {
      if (st === 'connected') return 'Connected';
      if (st === 'configured') return 'Configured';
      if (st === 'error') return 'Error';
      return 'Key Needed';
    }

    function renderProvidersSection() {
      const tabsEl = document.getElementById('prov-category-tabs');
      const subEl = document.getElementById('prov-sub-pills');
      if (!tabsEl || !subEl) return;
      tabsEl.replaceChildren();

      for (const cat of provOverview.categories || []) {
        const catProvs = (provOverview.providers || []).filter((p) => p.category === cat.id);
        const anyConn = catProvs.some((p) => p.connectionState === 'connected' || p.connectionState === 'configured');
        const anyErr = catProvs.some((p) => p.connectionState === 'error');
        const modelTotal = catProvs.reduce((s, p) => s + (p.modelCount || 0), 0);

        const btn = el('button', 'prov-tab' + (activeCategoryId === cat.id ? ' active' : ''));
        btn.type = 'button';
        btn.dataset.cat = cat.id;
        btn.appendChild(el('span', 'status-dot ' + (anyErr ? 'error' : anyConn ? 'connected' : 'not_configured')));
        btn.appendChild(el('span', '', cat.label));
        btn.appendChild(el('span', 'muted num', String(modelTotal)));
        btn.addEventListener('click', () => {
          activeCategoryId = cat.id;
          const first = catProvs[0];
          if (first) activeProviderId = first.providerId;
          document.getElementById('prov-key-input').value = '';
          document.getElementById('prov-action-msg').textContent = '';
          renderProvidersSection();
        });
        tabsEl.appendChild(btn);
      }

      const activeCatProvs = (provOverview.providers || []).filter((p) => p.category === activeCategoryId);
      subEl.replaceChildren();
      if (activeCatProvs.length > 1) {
        subEl.style.display = 'flex';
        for (const p of activeCatProvs) {
          const pill = el('button', 'chip' + (p.providerId === activeProviderId ? ' active' : ''));
          pill.type = 'button';
          if (p.providerId === activeProviderId) {
            pill.style.background = '#EFF6FF';
            pill.style.borderColor = '#BFDBFE';
            pill.style.color = '#2563EB';
          }
          pill.appendChild(el('span', 'status-dot ' + (p.connectionState === 'error' ? 'error' : p.connected ? 'connected' : 'not_configured')));
          pill.appendChild(el('span', '', p.name));
          pill.addEventListener('click', () => {
            activeProviderId = p.providerId;
            document.getElementById('prov-key-input').value = '';
            document.getElementById('prov-action-msg').textContent = '';
            renderProvidersSection();
          });
          subEl.appendChild(pill);
        }
      } else {
        subEl.style.display = 'none';
      }

      const prov = getActiveProvider();
      if (!prov) return;
      document.getElementById('prov-active-name').textContent = prov.name;
      const stBadge = document.getElementById('prov-active-status');
      stBadge.className = 'prov-status ' + prov.connectionState;
      stBadge.textContent = statusLabelForProvider(prov.connectionState);
      document.getElementById('prov-active-masked').textContent = prov.maskedPreview ? ('Saved: ' + prov.maskedPreview) : (prov.envConfigured ? 'Using env key' : '');
      const metaParts = [];
      if (prov.lastLatencyMs != null) metaParts.push(prov.lastLatencyMs + 'ms');
      if (prov.fetchedAt) metaParts.push('synced ' + formatShortAgo(prov.fetchedAt));
      if (prov.lastError) metaParts.push(prov.lastError);
      document.getElementById('prov-active-meta').textContent = metaParts.join(' · ');

      document.getElementById('prov-baseurl-input').value = prov.baseUrl || prov.defaultBaseUrl || '';
      const lblWrap = document.getElementById('prov-label-wrap');
      lblWrap.style.display = prov.providerId === 'custom_openai' ? 'block' : 'none';
      if (prov.providerId === 'custom_openai') {
        document.getElementById('prov-label-input').value = prov.name || '';
      }

      renderProviderModels(prov);
    }

    function renderProviderModels(prov) {
      const list = document.getElementById('prov-models-list');
      if (!list) return;
      list.replaceChildren();
      const q = (document.getElementById('prov-model-search').value || '').trim().toLowerCase();
      const showHidden = document.getElementById('prov-show-hidden-chk').checked;
      const items = (prov.models || []).filter((m) => {
        if (!showHidden && m.hidden) return false;
        if (!q) return true;
        return ((m.name || '') + ' ' + (m.modelId || '') + ' ' + (m.tags || []).join(' ')).toLowerCase().includes(q);
      });

      items.sort((a, b) => (b.favorite ? 1 : 0) - (a.favorite ? 1 : 0));

      for (const m of items) {
        const row = el('div', 'model-row' + (m.hidden ? ' hidden-model' : ''));
        const main = el('div', 'model-row-main');
        const head = el('div', 'row');
        head.style.gap = '6px';
        head.appendChild(el('strong', '', m.name));
        if (m.origin === 'custom') head.appendChild(el('span', 'badge accent', 'Custom'));
        else if (m.origin === 'live') head.appendChild(el('span', 'badge ok', 'Live'));
        if ((m.tags || []).includes('open-source')) head.appendChild(el('span', 'badge', 'Open Source'));
        if (m.favorite) head.appendChild(el('span', 'badge warn', 'Fav'));
        main.appendChild(head);
        main.appendChild(el('div', 'model-row-id', m.modelId));
        row.appendChild(main);

        const actions = el('div', 'row');
        actions.style.gap = '5px';

        const favBtn = el('button', 'ghost', m.favorite ? 'Unfav' : 'Fav');
        favBtn.type = 'button';
        favBtn.addEventListener('click', async () => {
          if (m.custom) {
            await fetch('/api/models/custom/update', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ id: m.id, favorite: !m.favorite }),
            });
          } else {
            await fetch('/api/models/override', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ providerId: prov.providerId, modelId: m.modelId, favorite: !m.favorite }),
            });
          }
          loadProvidersOverview();
        });
        actions.appendChild(favBtn);

        const editBtn = el('button', 'ghost', 'Edit');
        editBtn.type = 'button';
        editBtn.addEventListener('click', () => openModelEditModal(prov, m));
        actions.appendChild(editBtn);

        const hideBtn = el('button', 'ghost', m.hidden ? 'Show' : 'Hide');
        hideBtn.type = 'button';
        hideBtn.addEventListener('click', async () => {
          if (m.custom) {
            await fetch('/api/models/custom/update', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ id: m.id, hidden: !m.hidden }),
            });
          } else {
            await fetch('/api/models/override', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ providerId: prov.providerId, modelId: m.modelId, hidden: !m.hidden }),
            });
          }
          loadProvidersOverview();
        });
        actions.appendChild(hideBtn);

        if (m.custom) {
          const delBtn = el('button', 'danger', 'Delete');
          delBtn.type = 'button';
          delBtn.addEventListener('click', async () => {
            await fetch('/api/models/custom?id=' + encodeURIComponent(m.id), { method: 'DELETE' });
            loadProvidersOverview();
            loadModels(false);
          });
          actions.appendChild(delBtn);
        }

        row.appendChild(actions);
        list.appendChild(row);
      }

      if (!items.length) {
        list.appendChild(el('div', 'muted', 'No models match this filter. Click "Add Custom Model" or "Fetch Live Models".'));
      }
    }

    function openModelEditModal(prov, m) {
      document.getElementById('detail-modal-title').textContent = 'Edit Model: ' + m.name;
      const body = document.getElementById('detail-modal-body');
      body.replaceChildren();
      const wrap = el('div', 'grid');
      wrap.style.gridTemplateColumns = '1fr';
      wrap.style.gap = '10px';
      const nameInp = el('input', '');
      nameInp.type = 'text';
      nameInp.value = m.name || '';
      nameInp.placeholder = 'Display Name';
      const idInp = el('input', '');
      idInp.type = 'text';
      idInp.value = m.modelId || '';
      idInp.placeholder = 'Exact Model ID';
      idInp.disabled = !m.custom;

      const lbl1 = el('label', 'muted', 'Display Name');
      lbl1.appendChild(nameInp);
      const lbl2 = el('label', 'muted', m.custom ? 'Exact API Model ID' : 'Exact API Model ID (read-only for starter/live)');
      lbl2.appendChild(idInp);
      nameInp.style.width = '100%';
      nameInp.style.marginTop = '4px';
      idInp.style.width = '100%';
      idInp.style.marginTop = '4px';
      wrap.appendChild(lbl1);
      wrap.appendChild(lbl2);

      const btnRow = el('div', 'row');
      const saveBtn = el('button', 'primary', 'Save Changes');
      saveBtn.type = 'button';
      saveBtn.addEventListener('click', async () => {
        if (m.custom) {
          await fetch('/api/models/custom/update', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ id: m.id, name: nameInp.value.trim(), modelId: idInp.value.trim() }),
          });
        } else {
          await fetch('/api/models/override', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ providerId: prov.providerId, modelId: m.modelId, displayName: nameInp.value.trim() }),
          });
        }
        document.getElementById('detail-modal').classList.remove('open');
        await loadProvidersOverview();
        loadModels(false);
      });
      btnRow.appendChild(saveBtn);
      wrap.appendChild(btnRow);
      body.appendChild(wrap);
      document.getElementById('detail-modal').classList.add('open');
    }

    document.getElementById('prov-key-toggle-btn').addEventListener('click', () => {
      const inp = document.getElementById('prov-key-input');
      const isPwd = inp.type === 'password';
      inp.type = isPwd ? 'text' : 'password';
      document.getElementById('prov-key-toggle-btn').textContent = isPwd ? 'Hide' : 'Show';
    });

    document.getElementById('prov-save-test-btn').addEventListener('click', async () => {
      const prov = getActiveProvider();
      if (!prov) return;
      const msg = document.getElementById('prov-action-msg');
      const apiKey = document.getElementById('prov-key-input').value.trim();
      const baseUrl = document.getElementById('prov-baseurl-input').value.trim();
      const label = prov.providerId === 'custom_openai' ? document.getElementById('prov-label-input').value.trim() : undefined;
      msg.textContent = 'Saving…';
      try {
        const saveRes = await fetch('/api/secrets/llm', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ providerId: prov.providerId, apiKey: apiKey || undefined, baseUrl, label }),
        });
        const saveJson = await saveRes.json();
        if (!saveRes.ok) {
          msg.textContent = saveJson.error || 'Failed to save key.';
          return;
        }
        document.getElementById('prov-key-input').value = '';
        msg.textContent = 'Testing connection…';
        const testRes = await fetch('/api/secrets/llm/test', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ providerId: prov.providerId }),
        });
        const testJson = await testRes.json();
        msg.textContent = testJson.status === 'valid'
          ? ('Connected (' + (testJson.latencyMs ?? 0) + 'ms)')
          : (testJson.error || ('Status: ' + testJson.status));
        if (testJson.status === 'valid') {
          await fetch('/api/providers/' + encodeURIComponent(prov.providerId) + '/models/fetch', { method: 'POST' }).catch(() => {});
        }
        await Promise.all([loadProvidersOverview(), loadSecretsVault(), loadModels(false)]);
      } catch (err) {
        msg.textContent = String(err?.message || err);
      }
    });

    document.getElementById('prov-clear-key-btn').addEventListener('click', async () => {
      const prov = getActiveProvider();
      if (!prov) return;
      await fetch('/api/secrets/llm?providerId=' + encodeURIComponent(prov.providerId), { method: 'DELETE' });
      document.getElementById('prov-action-msg').textContent = 'Key cleared.';
      await Promise.all([loadProvidersOverview(), loadSecretsVault(), loadModels(false)]);
    });

    document.getElementById('prov-fetch-models-btn').addEventListener('click', async () => {
      const prov = getActiveProvider();
      if (!prov) return;
      const msg = document.getElementById('prov-action-msg');
      msg.textContent = 'Fetching live models…';
      const res = await fetch('/api/providers/' + encodeURIComponent(prov.providerId) + '/models/fetch', { method: 'POST' });
      const data = await res.json();
      msg.textContent = data.ok
        ? ('Fetched ' + data.count + ' live model(s) (' + (data.latencyMs ?? 0) + 'ms)')
        : (data.error || 'Fetch failed.');
      await loadProvidersOverview();
    });

    document.getElementById('prov-refresh-all-btn').addEventListener('click', () => {
      loadProvidersOverview();
      loadProfiles();
    });
    document.getElementById('prov-model-search').addEventListener('input', () => {
      const p = getActiveProvider();
      if (p) renderProviderModels(p);
    });
    document.getElementById('prov-show-hidden-chk').addEventListener('change', () => {
      const p = getActiveProvider();
      if (p) renderProviderModels(p);
    });
    document.getElementById('prov-toggle-add-model-btn').addEventListener('click', () => {
      const f = document.getElementById('prov-add-model-form');
      f.style.display = f.style.display === 'none' ? 'block' : 'none';
    });
    document.getElementById('pm-cancel-btn').addEventListener('click', () => {
      document.getElementById('prov-add-model-form').style.display = 'none';
    });
    document.getElementById('pm-save-btn').addEventListener('click', async () => {
      const prov = getActiveProvider();
      if (!prov) return;
      const msg = document.getElementById('pm-msg');
      const name = document.getElementById('pm-name').value.trim();
      const modelId = document.getElementById('pm-model-id').value.trim();
      const baseUrlOverride = document.getElementById('pm-baseurl').value.trim();
      const base = baseUrlOverride || prov.baseUrl || prov.defaultBaseUrl || 'https://openrouter.ai/api/v1';
      const chatUrl = prov.adapter === 'anthropic'
        ? (base.endsWith('/messages') ? base : base.replace(/\\/$/, '') + '/messages')
        : prov.adapter === 'gemini'
          ? base
          : (base.endsWith('/chat/completions') ? base : base.replace(/\\/$/, '') + '/chat/completions');
      const res = await fetch('/api/models/custom', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          providerId: prov.providerId,
          name,
          modelId,
          providerType: prov.adapter || 'openai-compatible',
          baseUrl: chatUrl,
          contextWindow: Number(document.getElementById('pm-ctx').value) || 128000,
          tags: prov.category === 'opensource' ? ['open-source'] : [],
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        msg.textContent = data.error || 'Failed to add model';
        return;
      }
      document.getElementById('pm-name').value = '';
      document.getElementById('pm-model-id').value = '';
      document.getElementById('pm-baseurl').value = '';
      msg.textContent = '';
      document.getElementById('prov-add-model-form').style.display = 'none';
      await Promise.all([loadProvidersOverview(), loadModels(false)]);
    });

    // --- Profiles (Sub-Configurations) ---
    async function loadProfiles() {
      try {
        const res = await fetch('/api/profiles');
        if (!res.ok) return;
        profilesData = await res.json();
        renderProfilesGrid();
        renderProfileQuickSwitcher();
      } catch {}
    }

    function renderProfileQuickSwitcher() {
      const wrap = document.getElementById('profile-quick-wrap');
      const sel = document.getElementById('profile-quick-select');
      if (!wrap || !sel) return;
      const list = profilesData.profiles || [];
      if (!list.length) {
        wrap.style.display = 'none';
        state.selectedProfileId = null;
        return;
      }
      wrap.style.display = 'inline-flex';
      sel.replaceChildren();
      const noneOpt = el('option', '', 'No Profile Override');
      noneOpt.value = '';
      sel.appendChild(noneOpt);
      for (const p of list) {
        const opt = el('option', '', p.name + ' (' + p.modelId + ')');
        opt.value = p.id;
        sel.appendChild(opt);
      }
      sel.value = state.selectedProfileId || '';
    }

    document.getElementById('profile-quick-select').addEventListener('change', (e) => {
      state.selectedProfileId = e.target.value || null;
    });

    function renderProfilesGrid() {
      const grid = document.getElementById('profiles-grid');
      if (!grid) return;
      grid.replaceChildren();
      const list = profilesData.profiles || [];
      for (const p of list) {
        const card = el('div', 'profile-card' + (p.isDefault ? ' is-default' : ''));
        const top = el('div', 'row');
        top.style.justifyContent = 'space-between';
        top.appendChild(el('strong', '', p.name));
        if (p.isDefault) top.appendChild(el('span', 'badge ok', 'Default'));
        card.appendChild(top);
        card.appendChild(el('div', 'muted', p.providerId + ' · ' + (p.displayName || p.modelId)));
        card.appendChild(el('div', 'model-row-id', 'role: ' + p.assignedRole + ' · temp: ' + (p.parameters?.temperature ?? 0.7) + ' · maxTok: ' + (p.parameters?.maxTokens ?? 2048)));
        if (p.apiKeySource === 'dedicated') {
          card.appendChild(el('div', 'muted', 'Key: dedicated ' + (p.dedicatedKeyMasked || '(not set)')));
        }
        const acts = el('div', 'row');
        acts.style.gap = '6px';
        if (!p.isDefault) {
          const defBtn = el('button', 'secondary', 'Set Default');
          defBtn.type = 'button';
          defBtn.addEventListener('click', async () => {
            await fetch('/api/profiles/' + encodeURIComponent(p.id) + '/activate', { method: 'POST' });
            loadProfiles();
          });
          acts.appendChild(defBtn);
        }
        const editBtn = el('button', 'ghost', 'Edit');
        editBtn.type = 'button';
        editBtn.addEventListener('click', () => openProfileModal(p));
        acts.appendChild(editBtn);
        const dupBtn = el('button', 'ghost', 'Duplicate');
        dupBtn.type = 'button';
        dupBtn.addEventListener('click', async () => {
          await fetch('/api/profiles/' + encodeURIComponent(p.id) + '/duplicate', { method: 'POST' });
          loadProfiles();
        });
        acts.appendChild(dupBtn);
        const delBtn = el('button', 'danger', 'Delete');
        delBtn.type = 'button';
        delBtn.addEventListener('click', async () => {
          await fetch('/api/profiles/' + encodeURIComponent(p.id), { method: 'DELETE' });
          loadProfiles();
        });
        acts.appendChild(delBtn);
        card.appendChild(acts);
        grid.appendChild(card);
      }
      if (!list.length) {
        grid.appendChild(el('div', 'muted', 'No sub-configurations yet. Click "New Profile" to create one.'));
      }
    }

    function openProfileModal(existing = null) {
      document.getElementById('detail-modal-title').textContent = existing ? ('Edit Profile: ' + existing.name) : 'New Model Sub-Configuration';
      const body = document.getElementById('detail-modal-body');
      body.replaceChildren();
      const form = el('div', 'grid');
      form.style.gridTemplateColumns = 'repeat(auto-fit, minmax(220px, 1fr))';
      form.style.gap = '10px';

      const mkField = (labelText, node) => {
        const l = el('label', 'muted', labelText);
        node.style.width = '100%';
        node.style.marginTop = '4px';
        l.appendChild(node);
        form.appendChild(l);
        return node;
      };

      const nameInp = mkField('Profile Name', Object.assign(document.createElement('input'), { type: 'text', value: existing?.name || '', placeholder: 'e.g. Fast Coding' }));
      const provSel = mkField('Provider', document.createElement('select'));
      for (const p of provOverview.providers || []) {
        const opt = el('option', '', p.name);
        opt.value = p.providerId;
        provSel.appendChild(opt);
      }
      provSel.value = existing?.providerId || activeProviderId || 'google_gemini';

      const modelInp = mkField('Model ID', Object.assign(document.createElement('input'), { type: 'text', value: existing?.modelId || '', placeholder: 'e.g. gemini-3.5-flash-lite' }));
      const roleSel = mkField('Assigned Role / Scope', document.createElement('select'));
      for (const r of ['default', 'orchestrator', 'supervisor', 'planner', 'researcher', 'browser', 'memory', 'evolution', 'auditor']) {
        const opt = el('option', '', r);
        opt.value = r;
        roleSel.appendChild(opt);
      }
      roleSel.value = existing?.assignedRole || 'default';

      const tempInp = mkField('Temperature', Object.assign(document.createElement('input'), { type: 'number', step: '0.1', min: '0', max: '2', value: String(existing?.parameters?.temperature ?? 0.7) }));
      const maxTokInp = mkField('Max Tokens', Object.assign(document.createElement('input'), { type: 'number', min: '1', value: String(existing?.parameters?.maxTokens ?? 2048) }));
      const baseInp = mkField('Base URL Override (optional)', Object.assign(document.createElement('input'), { type: 'text', value: existing?.baseUrlOverride || '', placeholder: 'Optional override' }));
      const keySrcSel = mkField('API Key Source', document.createElement('select'));
      keySrcSel.appendChild(Object.assign(el('option', '', 'Use Provider Key'), { value: 'provider' }));
      keySrcSel.appendChild(Object.assign(el('option', '', 'Override with Dedicated Key'), { value: 'dedicated' }));
      keySrcSel.value = existing?.apiKeySource || 'provider';
      const dedKeyInp = mkField('Dedicated Key (if overriding)', Object.assign(document.createElement('input'), { type: 'password', placeholder: existing?.dedicatedKeyMasked ? ('Saved: ' + existing.dedicatedKeyMasked) : 'Optional dedicated key' }));
      const fbSel = mkField('Fallback Profile', document.createElement('select'));
      fbSel.appendChild(Object.assign(el('option', '', 'None'), { value: '' }));
      for (const p of profilesData.profiles || []) {
        if (existing && p.id === existing.id) continue;
        fbSel.appendChild(Object.assign(el('option', '', p.name), { value: p.id }));
      }
      fbSel.value = existing?.fallbackProfileId || '';

      body.appendChild(form);
      const errSpan = el('div', 'muted', '');
      errSpan.style.marginTop = '8px';
      const btnRow = el('div', 'row');
      btnRow.style.marginTop = '12px';
      const saveBtn = el('button', 'primary', existing ? 'Save Profile' : 'Create Profile');
      saveBtn.type = 'button';
      saveBtn.addEventListener('click', async () => {
        const payload = {
          name: nameInp.value.trim(),
          providerId: provSel.value,
          modelId: modelInp.value.trim(),
          assignedRole: roleSel.value,
          apiKeySource: keySrcSel.value,
          baseUrlOverride: baseInp.value.trim(),
          fallbackProfileId: fbSel.value || null,
          parameters: {
            temperature: Number(tempInp.value) || 0.7,
            maxTokens: Number(maxTokInp.value) || 2048,
          },
          ...(dedKeyInp.value.trim() ? { dedicatedApiKey: dedKeyInp.value.trim() } : {}),
        };
        const res = await fetch(existing ? ('/api/profiles/' + encodeURIComponent(existing.id)) : '/api/profiles', {
          method: existing ? 'PUT' : 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
        const data = await res.json();
        if (!res.ok) {
          errSpan.textContent = data.error || 'Failed to save profile.';
          return;
        }
        document.getElementById('detail-modal').classList.remove('open');
        await loadProfiles();
      });
      btnRow.appendChild(saveBtn);
      body.appendChild(btnRow);
      body.appendChild(errSpan);
      document.getElementById('detail-modal').classList.add('open');
    }

    document.getElementById('prof-new-btn').addEventListener('click', () => openProfileModal(null));

    loadChatHistory();
    Promise.all([loadDashboard(), loadProvidersOverview(), loadProfiles(), loadModels(false), loadUsage(), loadPlugins(), loadStatus(), loadSecretsVault(), loadInstalledCount(), loadVoiceConfigUi()]);
    const initialRoute = parseHashRoute();
    if (initialRoute.view !== 'dashboard' || Object.keys(initialRoute.opts).length > 0) {
      activateView(initialRoute.view, { ...initialRoute.opts, skipHash: true });
    }
  </script>
</body>
</html>`;
}
