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
      height: 56px;
      flex-shrink: 0;
      padding: 0 24px;
      border-bottom: 1px solid var(--border);
      background: var(--surface);
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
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

    /* Nano Micro-Animations */
    @keyframes nanoFadeUp {
      from { opacity: 0; transform: translateY(6px); }
      to { opacity: 1; transform: translateY(0); }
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
      0%, 100% { box-shadow: 0 0 0 0 rgba(4, 120, 87, 0.4); }
      50% { box-shadow: 0 0 0 4px rgba(4, 120, 87, 0); }
    }
    .sidebar { transition: width 180ms cubic-bezier(0.22, 1, 0.36, 1); }
    .brand-mark { transition: transform 160ms cubic-bezier(0.22, 1, 0.36, 1), box-shadow 160ms ease-out; }
    .brand-mark:hover { transform: scale(1.06) rotate(-2deg); box-shadow: 0 4px 10px rgba(79, 70, 229, 0.25); }
    .icon-btn { transition: background 120ms ease-out, color 120ms ease-out, transform 120ms cubic-bezier(0.22, 1, 0.36, 1); }
    .icon-btn:active { transform: scale(0.9); }
    .nav-item .nav-icon { transition: transform 140ms cubic-bezier(0.22, 1, 0.36, 1); }
    .nav-item:hover .nav-icon { transform: translateX(1.5px) scale(1.06); }
    .nav-item:active { transform: scale(0.985); }
    .view.active { animation: nanoFadeUp 180ms cubic-bezier(0.22, 1, 0.36, 1) both; }
    .msg { animation: nanoMsgIn 200ms cubic-bezier(0.22, 1, 0.36, 1) both; }
    .welcome h1 { animation: nanoFadeUp 220ms cubic-bezier(0.22, 1, 0.36, 1) both; }
    .chip { transition: color 120ms ease-out, background 120ms ease-out, transform 140ms cubic-bezier(0.22, 1, 0.36, 1); }
    .chip:hover { transform: translateY(-1.5px); }
    .chip:active { transform: translateY(0) scale(0.96); }
    button.primary, button.ghost, button.danger, .chat-scroll-btn {
      transition: background 120ms ease-out, color 120ms ease-out, filter 120ms ease-out, transform 120ms cubic-bezier(0.22, 1, 0.36, 1), opacity 160ms ease-out;
    }
    button.primary:active:not(:disabled),
    button.ghost:active:not(:disabled),
    button.danger:active:not(:disabled),
    .chat-scroll-btn:active { transform: scale(0.96); }
    .mkt-card {
      animation: nanoFadeUp 200ms cubic-bezier(0.22, 1, 0.36, 1) both;
      transition: border-color 140ms ease-out, transform 160ms cubic-bezier(0.22, 1, 0.36, 1), box-shadow 160ms ease-out;
    }
    .mkt-card:hover { transform: translateY(-2px); box-shadow: 0 6px 18px rgba(15, 23, 42, 0.06); }
    .mkt-icon { transition: transform 160ms cubic-bezier(0.22, 1, 0.36, 1); }
    .mkt-card:hover .mkt-icon { transform: scale(1.06); }
    .mkt-icon img { opacity: 0; transition: opacity 180ms ease-out; }
    .mkt-icon.has-img img { opacity: 1; }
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
      .view.active, .msg, .welcome h1, .mkt-card, .skills-popover.open, .modal-backdrop.open, .modal-backdrop.open .modal { animation: none; }
      #topbar-cap-count::before { animation: none; }
      .mkt-icon img { transition: none; }
      .sidebar, .brand-mark, .icon-btn, .nav-item .nav-icon, .chip, button.primary, button.ghost, button.danger, .mkt-card, .mkt-icon, .usage-mini-fill, .progress > div { transition: none; }
    }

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
    .usage-ring-wrap { position: relative; width: 88px; height: 88px; flex-shrink: 0; display: flex; align-items: center; justify-content: center; }
    .usage-ring-label { position: absolute; text-align: center; font-variant-numeric: tabular-nums; }
    .usage-ring-pct { font-size: 17px; font-weight: 700; color: #0F172A; line-height: 1.1; }
    .usage-ring-sub { font-size: 10px; color: #64748B; font-weight: 500; }
    .usage-metrics { flex: 1; display: flex; flex-direction: column; gap: 8px; min-width: 0; }
    .usage-row { display: flex; align-items: center; justify-content: space-between; gap: 8px; font-size: 12.5px; }
    .usage-row-lbl { display: inline-flex; align-items: center; gap: 6px; color: #64748B; font-weight: 500; }
    .usage-row-val { color: #0F172A; font-weight: 700; font-variant-numeric: tabular-nums; }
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
    .global-search-wrap { position: relative; flex: 1; max-width: 380px; min-width: 180px; }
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
    .hier-grid-2 { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 16px; }
    @media (max-width: 960px) { .hier-grid-2 { grid-template-columns: 1fr; } }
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
                <circle cx="32" cy="2.2" r="2" fill="url(#evo-logo-grad)" />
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
        <div class="row" style="flex:1;min-width:0;gap:14px;">
          <span class="topbar-title" id="topbar-title" style="white-space:nowrap;">Dashboard</span>
          <div class="global-search-wrap" id="global-search-wrap">
            <div class="global-search-box">
              <span class="nav-icon" data-icon="search"></span>
              <input id="global-search-input" type="text" placeholder="Search agents, tasks, or skills..." autocomplete="off" aria-label="Search agents, tasks, or skills" />
              <span class="search-kbd">Ctrl + K</span>
            </div>
            <div class="global-search-dropdown" id="global-search-dropdown"></div>
          </div>
        </div>
        <div class="row" style="gap:10px;">
          <span class="health-pill" id="topbar-health-pill"><span class="status-dot healthy" id="topbar-health-dot"></span><span id="topbar-health-text">Healthy</span></span>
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
                  <span class="badge ok" id="dash-health-badge">Healthy</span>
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

            <div class="card">
              <div class="row" style="justify-content:space-between;margin-bottom:10px;">
                <h2 style="margin:0;">Registered Agents</h2>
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
          <button type="button" class="secondary" id="new-chat-btn" data-tooltip="Start a new conversation" data-tooltip-pos="bottom"><span class="nav-icon" data-icon="plus"></span><span>New Chat</span></button>
          <div class="chat-section-title" id="chat-section-title">New Conversation</div>
        </div>
        <div class="chat-scroll-wrap">
          <div class="chat-scroll" id="chat-scroll">
            <div class="chat-thread" id="chat-thread">
              <div class="welcome" id="chat-welcome">
                <h1>EvoHarness</h1>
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
              </div>
              <button type="button" class="primary" id="chat-send-btn"><span class="nav-icon" data-icon="send"></span><span>Send</span></button>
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
            <div class="row" style="justify-content:space-between;margin-bottom:8px;">
              <h2 style="margin:0;">Installed Capabilities</h2>
              <button class="ghost" data-tone="sky" id="refresh-installed-btn"><span class="nav-icon" data-icon="refresh"></span><span>Refresh</span></button>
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

      <!-- MODELS & USAGE VIEW -->
      <section id="view-models" class="view">
        <div class="container">
          <div class="card">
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

          <div class="card">
            <div class="row" style="justify-content:space-between;">
              <h2 style="margin:0;">Models</h2>
              <button class="ghost" data-tone="sky" id="refresh-local-btn"><span class="nav-icon" data-icon="refresh"></span><span>Refresh Local</span></button>
            </div>
            <div class="muted" id="local-probe-status" style="margin:6px 0 10px;"></div>
            <ul class="list" id="models-list"></ul>
          </div>

          <div class="card">
            <h2>Add Model</h2>
            <div class="grid">
              <select id="cm-type">
                <option value="local">Local (Ollama / OpenAI-compatible)</option>
                <option value="openai-compatible">Cloud (OpenAI-compatible)</option>
                <option value="anthropic">Cloud (Anthropic)</option>
                <option value="gemini">Cloud (Gemini)</option>
              </select>
              <input id="cm-name" type="text" placeholder="Display Name" />
              <input id="cm-model-id" type="text" placeholder="Model ID" />
              <input id="cm-base-url" type="text" placeholder="Base URL" />
              <input id="cm-env" type="text" placeholder="API Key Env Var (e.g. OPENAI_API_KEY)" />
              <input id="cm-ctx" type="number" value="128000" placeholder="Context Window" />
            </div>
            <div class="row" style="margin-top:12px;">
              <button class="primary" id="cm-add-btn"><span class="nav-icon" data-icon="plus"></span><span>Add Model</span></button>
              <span id="cm-msg" class="muted"></span>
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
            <div class="row" style="justify-content:space-between;margin-bottom:8px;">
              <h2 style="margin:0;">Audit Logs</h2>
              <button class="ghost" data-tone="sky" id="refresh-audit-btn"><span class="nav-icon" data-icon="refresh"></span><span>Refresh</span></button>
            </div>
            <ul class="list" id="audit-list"></ul>
          </div>
        </div>
      </section>

      <!-- SYSTEM STATUS VIEW -->
      <section id="view-status" class="view">
        <div class="container">
          <div class="grid" id="status-cards"></div>
          <div class="card">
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
      </div>
      <div id="keys-tab-llm">
        <ul class="list" id="vault-llm-list"></ul>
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
      skills: 'Skills',
      marketplace: 'Marketplace',
      models: 'Models & Usage',
      installed: 'Installed',
      vault: 'Memory / Vault',
      audit: 'Audit Logs',
      settings: 'Settings',
      status: 'System Status',
    };

    function activateView(v) {
      document.querySelectorAll('#nav-tabs button').forEach((b) => {
        b.classList.toggle('active', b.dataset.view === v);
      });
      document.querySelectorAll('.view').forEach((sec) => sec.classList.remove('active'));
      const target = document.getElementById('view-' + v);
      if (target) target.classList.add('active');
      document.getElementById('topbar-title').textContent = VIEW_TITLES[v] || 'EvoHarness';
      if (v === 'dashboard') loadDashboard();
      if (v === 'agents') loadAgentsView();
      if (v === 'settings') loadSettingsView();
      if (v === 'marketplace') refreshMarketplaceView();
      if (v === 'installed') loadInstalledView();
      if (v === 'skills') loadSkillsView();
      if (v === 'models') { loadModels(false); loadUsage(); }
      if (v === 'vault') loadVault();
      if (v === 'audit') loadAuditView();
      if (v === 'status') loadStatus();
    }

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

    document.getElementById('topbar-notif-btn').addEventListener('click', () => activateView('audit'));
    document.getElementById('settings-open-keys-btn').addEventListener('click', () => openKeysModal());
    document.getElementById('refresh-dashboard-btn').addEventListener('click', loadDashboard);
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
      document.getElementById('keys-tab-llm').style.display = isLlm ? 'block' : 'none';
      document.getElementById('keys-tab-api').style.display = isLlm ? 'none' : 'block';
      document.getElementById('keys-tab-llm-btn').classList.toggle('active', isLlm);
      document.getElementById('keys-tab-api-btn').classList.toggle('active', !isLlm);
      loadSecretsVault();
    }
    document.getElementById('open-keys-btn').addEventListener('click', () => openKeysModal());
    document.getElementById('close-keys-btn').addEventListener('click', () => document.getElementById('keys-modal').classList.remove('open'));
    document.getElementById('keys-tab-llm-btn').addEventListener('click', () => switchKeysTab('llm'));
    document.getElementById('keys-tab-api-btn').addEventListener('click', () => switchKeysTab('api'));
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
          await fetch('/api/secrets/llm', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ providerId: p.providerId, apiKey: keyIn.value.trim() }),
          });
          loadSecretsVault();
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
      const pendingBubble = appendLoadingMessage();

      try {
        const res = await fetch('/api/chat', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ modelId: state.selectedModelId, messages: state.messages }),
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

      statusLine.textContent = 'Searching...';
      grid.replaceChildren();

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
      statusLine.textContent = state.currentSearchItems.length + ' listing(s)' +
        ((data.errors || []).length ? ' · ' + data.errors.length + ' connector error(s)' : '');

      grid.replaceChildren();
      for (const item of state.currentSearchItems) {
        const card = el('div', 'mkt-card');
        const head = el('div', 'mkt-card-head');
        head.appendChild(createCapabilityIcon(item, '', 18));

        const info = el('div', '');
        info.style.minWidth = '0';
        info.appendChild(el('strong', '', item.name));
        info.appendChild(el('div', 'muted num', 'v' + (item.version || '1.0.0') + ' · ' + item.connectorId));
        info.appendChild(el('div', 'muted mkt-desc', item.description || ''));
        head.appendChild(info);
        card.appendChild(head);

        const pills = el('div', 'row');
        pills.appendChild(el('span', 'badge', item.capabilityType));
        const licTier = item.license?.riskTier || 'unknown';
        pills.appendChild(el('span', 'badge ' + (licTier === 'permissive' ? 'ok' : licTier === 'unknown' ? 'warn' : 'err'), item.license?.spdx || 'Unknown'));
        const recPill = el('span', 'badge num', formatRelativeTime(item.updatedAt));
        recPill.title = item.updatedAt || '';
        pills.appendChild(recPill);
        pills.appendChild(el('span', 'badge ' + (item.maintenanceHealth === 'active' ? 'ok' : 'warn'), item.maintenanceHealth));
        if (item.stars) pills.appendChild(el('span', 'badge num', '★' + item.stars));
        if (item.installed) pills.appendChild(el('span', 'badge accent', 'Installed'));
        card.appendChild(pills);

        const actions = el('div', 'row');
        const inspBtn = iconBtn('eye', 'Inspect', 'ghost');
        inspBtn.addEventListener('click', () => inspectListing(item.connectorId, item.externalId));
        const instBtn = iconBtn('download', item.installed ? 'Reinstall' : 'Install', 'primary');
        instBtn.addEventListener('click', () => inspectListing(item.connectorId, item.externalId));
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
        approveBtn.disabled = true;
        const instRes = await fetch('/api/marketplace/install', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            id: d.id,
            name: d.name,
            capabilityType: d.capabilityType,
            connectorId: d.connectorId,
            externalId: d.externalId,
            sourceUrl: d.sourceUrl,
            websiteUrl: d.websiteUrl || null,
            iconUrl: d.iconUrl || null,
            version: d.version,
            requiredSecrets: d.requiredSecrets,
            skillMd: d.skillMd,
            approved: true,
          }),
        });
        const instData = await instRes.json();
        setBtnContent(approveBtn, instRes.ok ? 'check' : 'x', instRes.ok ? 'Installed (' + instData.status + ')' : (instData.error || 'Failed'));
        loadInstalledCount();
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
    async function loadInstalledView() {
      await loadInstalledCount();
      const list = document.getElementById('installed-caps-list');
      list.replaceChildren();
      const caps = Array.from(state.installedMap.values());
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
          await fetch('/api/marketplace/test', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ id: c.id }),
          });
          loadInstalledView();
        });
        const togBtn = iconBtn('power', c.enabled ? 'Disable' : 'Enable', 'ghost');
        togBtn.addEventListener('click', async () => {
          await fetch('/api/marketplace/toggle', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ id: c.id, enabled: !c.enabled }),
          });
          loadInstalledView();
        });
        const rmBtn = iconBtn('trash', 'Uninstall', 'danger');
        rmBtn.addEventListener('click', async () => {
          await fetch('/api/marketplace/uninstall?id=' + encodeURIComponent(c.id), { method: 'DELETE' });
          loadInstalledView();
        });
        actions.appendChild(testBtn);
        actions.appendChild(togBtn);
        actions.appendChild(rmBtn);
        li.appendChild(actions);
        list.appendChild(li);
      }
      if (!caps.length) list.appendChild(el('li', 'muted', 'No installed capabilities.'));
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
        const card = el('div', 'mkt-card');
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
        grid.appendChild(card);
      }
      if (!filtered.length) {
        grid.appendChild(el('div', 'muted', 'No matching skills found.'));
      }
    }

    document.getElementById('refresh-skills-btn').addEventListener('click', loadSkillsView);
    document.getElementById('skills-filter-input').addEventListener('input', renderSkillsSection);

    async function loadVault() {
      const res = await fetch('/api/vault');
      const data = await res.json();
      const list = document.getElementById('vault-list');
      list.replaceChildren();
      for (const file of data.files || []) {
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
    async function loadAuditView() {
      const res = await fetch('/api/audit');
      const data = await res.json();
      const aList = document.getElementById('audit-list');
      aList.replaceChildren();
      for (const ev of (data.events || []).slice(-30).reverse()) {
        const li = el('li');
        const box = el('div', '');
        box.style.width = '100%';
        box.appendChild(el('span', 'badge', ev.eventType || 'event'));
        box.appendChild(el('span', 'muted num', ' ' + (ev.timestamp || '')));
        box.appendChild(el('pre', '', JSON.stringify(ev)));
        li.appendChild(box);
        aList.appendChild(li);
      }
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

    async function loadDashboard() {
      try {
        const res = await fetch('/api/dashboard');
        if (!res.ok) return;
        const d = await res.json();
        lastDashboardData = d;

        // Topbar live health & notifications
        const hDot = document.getElementById('topbar-health-dot');
        const hText = document.getElementById('topbar-health-text');
        const healthy = d.health?.overall === 'healthy';
        hDot.className = 'status-dot ' + (healthy ? 'healthy' : 'degraded');
        hText.textContent = healthy ? 'System Online' : 'Degraded';

        const nBadge = document.getElementById('topbar-notif-badge');
        const nCount = Number(d.notificationsCount) || 0;
        nBadge.textContent = String(nCount);
        nBadge.style.display = nCount > 0 ? 'inline-flex' : 'none';

        // Row 1: 5 Task KPI cards
        const kpiGrid = document.getElementById('dash-kpi-grid');
        kpiGrid.replaceChildren();
        const series = d.tasks?.series || [];
        const kpis = [
          { label: 'Total Tasks', value: d.tasks?.total ?? 0, icon: 'checkCircle', tone: 'cyan', stroke: '#0891B2', vals: series.map((s) => s.total) },
          { label: 'Completed', value: d.tasks?.completed ?? 0, icon: 'checkCircle', tone: 'emerald', stroke: '#10B981', vals: series.map((s) => s.completed) },
          { label: 'Failed', value: d.tasks?.failed ?? 0, icon: 'alertCircle', tone: 'red', stroke: '#DC2626', vals: series.map((s) => s.failed) },
          { label: 'Running', value: d.tasks?.running ?? 0, icon: 'playCircle', tone: 'blue', stroke: '#2563EB', vals: [] },
          { label: 'Pending', value: d.tasks?.pending ?? 0, icon: 'clock', tone: 'indigo', stroke: '#4F46E5', vals: [] },
        ];
        for (const k of kpis) {
          const card = el('div', 'kpi-card');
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
        const ringWrap = el('div', 'usage-ring-wrap');
        ringWrap.appendChild(buildUsageRingSvg(pct, '#0891B2'));
        const ringLbl = el('div', 'usage-ring-label');
        ringLbl.appendChild(el('div', 'usage-ring-pct', pct + '%'));
        ringLbl.appendChild(el('div', 'usage-ring-sub', 'Daily Limit'));
        ringWrap.appendChild(ringLbl);
        split.appendChild(ringWrap);

        const metrics = el('div', 'usage-metrics');
        const addUsageRow = (icon, lbl, val) => {
          const r = el('div', 'usage-row');
          const l = el('span', 'usage-row-lbl');
          l.appendChild(createSvgIcon(icon, 14));
          l.appendChild(el('span', '', lbl));
          r.appendChild(l);
          r.appendChild(el('span', 'usage-row-val', val));
          metrics.appendChild(r);
        };
        addUsageRow('database', 'API Requests', formatCompactNum(u.total?.requests || 0));
        addUsageRow('box', 'Tokens Consumed', formatCompactNum(u.total?.totalTokens || 0));
        addUsageRow('alertCircle', 'Errors', String(u.total?.errors || 0));
        split.appendChild(metrics);
        usageBody.appendChild(split);

        const chart = buildUsageDateChart(u.byDate || []);
        if (chart) {
          chart.style.marginTop = '10px';
          usageBody.appendChild(chart);
        } else {
          const empty = el('div', 'muted');
          empty.style.marginTop = '10px';
          empty.style.fontWeight = '500';
          empty.textContent = 'No model usage history yet.';
          usageBody.appendChild(empty);
        }

        // Row 2B: Agent Management
        const agentsBody = document.getElementById('dash-agents-body');
        agentsBody.replaceChildren();
        const ag = d.agents || { total: 0, active: 0, idle: 0, failed: 0, orchestratorStatus: 'ready', avgResponseMs: null };
        const aGrid = el('div', 'agent-grid-4');
        const aTiles = [
          { icon: 'bot', color: '#2563EB', num: ag.total, lbl: 'Total' },
          { icon: 'circleDot', color: '#10B981', num: ag.active, lbl: 'Active' },
          { icon: 'pause', color: '#D97706', num: ag.idle, lbl: 'Idle' },
          { icon: 'alertTriangle', color: '#DC2626', num: ag.failed, lbl: 'Failed' },
        ];
        for (const t of aTiles) {
          const tile = el('div', 'agent-tile');
          const ic = createSvgIcon(t.icon, 16);
          ic.style.color = t.color;
          tile.appendChild(ic);
          tile.appendChild(el('div', 'agent-tile-num', String(t.num)));
          tile.appendChild(el('div', 'agent-tile-lbl', t.lbl));
          aGrid.appendChild(tile);
        }
        agentsBody.appendChild(aGrid);
        const aFoot = el('div', 'dash-footer-bar');
        aFoot.style.marginTop = '12px';
        const orchLeft = el('span', 'row');
        orchLeft.style.gap = '6px';
        orchLeft.appendChild(el('span', 'status-dot ' + (ag.orchestratorStatus === 'running' ? 'running' : 'healthy')));
        orchLeft.appendChild(el('span', '', 'Orchestrator: ' + (ag.orchestratorStatus === 'running' ? 'Running' : 'Ready')));
        aFoot.appendChild(orchLeft);
        const latRight = el('span', 'row');
        latRight.style.gap = '4px';
        const zIc = createSvgIcon('zap', 13);
        zIc.style.color = '#0891B2';
        latRight.appendChild(zIc);
        latRight.appendChild(el('span', 'num', 'Avg Response: ' + (ag.avgResponseMs != null ? (ag.avgResponseMs >= 1000 ? (ag.avgResponseMs / 1000).toFixed(1) + 's' : ag.avgResponseMs + 'ms') : '—')));
        aFoot.appendChild(latRight);
        agentsBody.appendChild(aFoot);

        // Row 2C: System Health (real ratios, zero fake percentages)
        const hBadge = document.getElementById('dash-health-badge');
        hBadge.textContent = healthy ? 'Healthy' : 'Degraded';
        hBadge.className = 'badge ' + (healthy ? 'ok' : 'warn');
        const hBody = document.getElementById('dash-health-body');
        hBody.replaceChildren();
        const h = d.health || {};
        const hGrid = el('div', 'health-grid');
        const addHealthTile = (title, obj, valText, subText) => {
          const tile = el('div', 'health-tile');
          const top = el('div', 'health-tile-top');
          top.appendChild(el('span', '', title));
          top.appendChild(el('span', 'status-dot ' + (obj?.status || 'healthy')));
          tile.appendChild(top);
          tile.appendChild(el('div', 'health-tile-val', valText));
          tile.appendChild(el('div', 'health-tile-sub', subText));
          hGrid.appendChild(tile);
        };
        addHealthTile('Services', h.services, (h.services?.ok ?? 0) + ' / ' + (h.services?.total ?? 0), 'enabled');
        addHealthTile('Vault', h.vault, h.vault?.status === 'healthy' ? 'Ready' : 'Missing', (h.vault?.notesCount ?? 0) + ' notes');
        addHealthTile('Models', h.models, (h.models?.ok ?? 0) + ' / ' + (h.models?.total ?? 0), 'ready');
        addHealthTile('Tools / MCP', h.tools, (h.tools?.ok ?? 0) + ' / ' + (h.tools?.total ?? 0), h.tools?.mcpTotal > 0 ? (h.tools.mcpActive + ' MCP active') : 'inbuilt ready');
        hBody.appendChild(hGrid);
        const hFoot = el('div', 'dash-footer-bar');
        hFoot.style.marginTop = '12px';
        const hFootRow = el('span', 'row');
        hFootRow.style.gap = '6px';
        const hFootIc = createSvgIcon(healthy ? 'checkCircle' : 'alertTriangle', 15);
        hFootIc.style.color = healthy ? '#10B981' : '#D97706';
        hFootRow.appendChild(hFootIc);
        hFootRow.appendChild(el('span', '', healthy ? 'All core checks passing' : 'Attention required'));
        hFoot.appendChild(hFootRow);
        hBody.appendChild(hFoot);

        // Row 3A: Capability Intelligence
        const capBody = document.getElementById('dash-cap-body');
        capBody.replaceChildren();
        const ci = d.capabilityIntel || { status: 'idle', feasibility: 'idle', missingCount: 0, pendingApprovalsCount: 0, pipeline: { analyze: 'idle', discover: 'idle', verify: 'idle' } };
        const ciBox = el('div', 'cap-intel-box');
        const ciLeft = el('div', 'cap-intel-side');
        const cpuIc = createSvgIcon('cpu', 20);
        cpuIc.style.color = '#0891B2';
        ciLeft.appendChild(cpuIc);
        const ciLeftMeta = el('div', '');
        const feasText = ci.feasibility === 'capable' ? 'Capable' : ci.feasibility === 'config_required' ? 'Config Required' : ci.feasibility === 'gap_detected' ? 'Gap Detected' : 'Idle';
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
        ciBox.appendChild(ciLeft);

        const ciRight = el('div', 'cap-intel-side cap-intel-sep');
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
        const mkStep = (lbl, st) => {
          const s = el('span', 'pipeline-step');
          s.appendChild(stepIcon(st));
          s.appendChild(el('span', '', lbl));
          return s;
        };
        pipe.appendChild(mkStep('Analyze', ci.pipeline?.analyze || 'idle'));
        pipe.appendChild(createSvgIcon('arrowRight', 13));
        pipe.appendChild(mkStep('Discover', ci.pipeline?.discover || 'idle'));
        pipe.appendChild(createSvgIcon('arrowRight', 13));
        pipe.appendChild(mkStep('Verify & Execute', ci.pipeline?.verify || 'idle'));
        capBody.appendChild(pipe);

        // Row 3B: Recent Activity
        const actBody = document.getElementById('dash-activity-body');
        actBody.replaceChildren();
        const acts = (d.recentActivity || []).slice(0, 5);
        if (!acts.length) {
          actBody.appendChild(el('div', 'muted', 'No recent activity yet.'));
        } else {
          const ul = el('ul', 'activity-list');
          for (const ev of acts) {
            const li = el('li', 'activity-item');
            const left = el('div', 'activity-left');
            const icName = ev.status === 'error' ? 'alertCircle' : ev.eventType?.includes('skill') || ev.eventType?.includes('marketplace') ? 'gitBranch' : ev.eventType?.includes('research') ? 'info' : 'checkCircle';
            const ic = createSvgIcon(icName, 15);
            ic.style.color = ev.status === 'error' ? '#DC2626' : ev.status === 'warning' ? '#D97706' : '#10B981';
            left.appendChild(ic);
            left.appendChild(el('span', 'activity-text', ev.summary));
            li.appendChild(left);
            li.appendChild(el('span', 'activity-time', formatShortAgo(ev.timestamp)));
            ul.appendChild(li);
          }
          actBody.appendChild(ul);
        }

        // Row 3C: Connected Resources
        const resBody = document.getElementById('dash-resources-body');
        resBody.replaceChildren();
        const rUl = el('ul', 'resource-list');
        for (const r of d.resources || []) {
          const li = el('li', 'resource-item');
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
          li.appendChild(left);

          const right = el('span', 'resource-right');
          const ok = r.status === 'connected' || r.status === 'ready';
          const isErr = r.status === 'error';
          right.style.color = ok ? '#059669' : isErr ? '#DC2626' : '#64748B';
          right.appendChild(el('span', '', r.detail));
          right.appendChild(createSvgIcon(ok ? 'checkCircle' : isErr ? 'alertCircle' : 'circleSlash', 15));
          li.appendChild(right);
          rUl.appendChild(li);
        }
        resBody.appendChild(rUl);
      } catch (err) {
        console.error('Failed to load dashboard:', err);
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
        const agents = d.agents?.agents || [];
        for (const a of agents) {
          const li = el('li');
          const left = el('div', '');
          const head = el('div', 'row');
          head.style.gap = '6px';
          const bIc = createSvgIcon('bot', 16);
          bIc.style.color = '#2563EB';
          head.appendChild(bIc);
          head.appendChild(el('strong', '', a.name));
          left.appendChild(head);
          left.appendChild(el('div', 'muted', 'Tools: ' + ((a.allowedTools || []).join(', ') || 'none')));
          li.appendChild(left);
          const badgeCls = a.status === 'active' ? 'ok' : a.status === 'failed' ? 'err' : 'warn';
          li.appendChild(el('span', 'badge ' + badgeCls, a.status));
          list.appendChild(li);
        }
        if (!agents.length) {
          list.appendChild(el('li', 'muted', 'No agents registered.'));
        }
      } catch {
        list.appendChild(el('li', 'muted', 'Unable to load agent registry.'));
      }
    }

    async function loadSettingsView() {
      try {
        const [secRes, dashRes, instRes] = await Promise.all([
          fetch('/api/secrets'),
          fetch('/api/dashboard'),
          fetch('/api/marketplace/installed'),
        ]);
        const sec = await secRes.json();
        const d = await dashRes.json();
        const inst = await instRes.json();
        document.getElementById('settings-keys-summary').textContent = (sec.badge?.totalConfigured || 0) + ' key(s) configured in encrypted vault.';
        document.getElementById('settings-usage-summary').textContent = (d.usage?.today?.requests || 0) + ' / ' + (d.usage?.limits?.dailyRequests || 500) + ' daily requests used.';
        document.getElementById('settings-caps-summary').textContent = (inst.capabilities || []).length + ' marketplace capability/capabilities installed.';
        const rList = document.getElementById('settings-runtime-list');
        rList.replaceChildren();
        rList.appendChild(el('li', 'num', 'Ponytail mode: ' + (d.ponytailMode || 'full')));
        rList.appendChild(el('li', 'vault-path', 'Vault: ' + (d.status?.vaultPath || '')));
        rList.appendChild(el('li', 'num', 'Skills loaded: ' + (d.status?.skillsCount ?? 0)));
      } catch {
        // Non-fatal UI load error
      }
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

    loadChatHistory();
    Promise.all([loadDashboard(), loadModels(false), loadUsage(), loadPlugins(), loadStatus(), loadSecretsVault(), loadInstalledCount()]);
  </script>
</body>
</html>`;
}
