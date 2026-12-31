/* EvoHarness Real-Time Voice Mode Client Engine & UI Controller
 * Zero-bundler ES module loaded via <script type="module" src="/ui-voice.js">
 * Shares single source of truth with ui-client.js via window.__evoChatBridge
 * and exposes window.EvoVoiceStore, window.EvoVoice, and read-only window.__evoVoiceDebug.
 */

const SVG_NS = 'http://www.w3.org/2000/svg';

const TONE_PRESETS = [
  {
    id: 'calm_studio',
    name: 'Calm Studio',
    tag: 'Warm & Even',
    description: 'Measured pacing, relaxed clarity, ideal for long thinking sessions.',
  },
  {
    id: 'crisp_assistant',
    name: 'Crisp Assistant',
    tag: 'Direct',
    description: 'Concise, sharp articulation tuned for rapid back-and-forth tasks.',
  },
  {
    id: 'energetic_partner',
    name: 'Energetic Partner',
    tag: 'Upbeat',
    description: 'Lively cadence and bright inflection for brainstorming and momentum.',
  },
  {
    id: 'deep_analytical',
    name: 'Deep Analytical',
    tag: 'Structured',
    description: 'Deliberate, grounded tone suited for architecture and debugging reviews.',
  },
];

const STATE_LABELS = {
  idle: 'Ready to talk',
  listening: 'Listening…',
  thinking: 'Thinking…',
  tool_running: 'Running tool…',
  speaking: 'Speaking',
  interrupted: 'Interrupted',
};

const INCOMPLETE_END_RE = /\b(and|but|or|so|because|if|when|while|then|that|which|with|for|to|of|in|on|at|from|by|like|um|uh|the|a|an|my|your|our|we|i|is|are|was|were|should|could|would|maybe|well|actually|also)\s*$/i;
const COMPLETE_END_RE = /[.?!]\s*$/;

const STT_LABELS = {
  auto: 'Auto',
  gemini: 'Gemini',
  browser: 'Browser',
  groq: 'Groq',
  openai: 'OpenAI',
  custom: 'Custom',
};

const TTS_LABELS = {
  edge_tts: 'Edge',
  openai: 'OpenAI',
  cartesia: 'Cartesia',
  elevenlabs: 'ElevenLabs',
  deepgram: 'Deepgram',
};

function isExternalSttProvider(provider) {
  return provider === 'groq' || provider === 'openai' || provider === 'custom';
}

function normalizeBcp47(lang) {
  const raw = String(lang || 'en').trim();
  if (!raw) return 'en-US';
  if (raw.includes('-')) return raw;
  if (raw.toLowerCase() === 'en') return 'en-US';
  return raw;
}

function formatStackChip(sttResolved, ttsProvider) {
  const stt = STT_LABELS[sttResolved] || String(sttResolved || 'Browser');
  const tts = TTS_LABELS[ttsProvider] || String(ttsProvider || 'Edge');
  return `STT: ${stt} · TTS: ${tts}`;
}

const ICON_PATHS = {
  mic: [
    'M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z',
    'M19 10v2a7 7 0 0 1-14 0v-2',
    'M12 19v3',
  ],
  micOff: [
    'm2 2 20 20',
    'M18.89 13.23A7.12 7.12 0 0 0 19 12v-2',
    'M5 10v2a7 7 0 0 0 12 5',
    'M15 9.34V5a3 3 0 0 0-5.68-1.33',
    'M9 9v3a3 3 0 0 0 5.12 2.12',
    'M12 19v3',
  ],
  square: ['M6 6h12v12H6z'],
  sliders: [
    'M21 4h-7', 'M10 4H3', 'M21 12h-9', 'M8 12H3', 'M21 20h-5', 'M12 20H3',
    'M14 2v4', 'M8 10v4', 'M16 18v4',
  ],
  rotate: [
    'M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8',
    'M3 3v5h5',
  ],
  x: ['M18 6 6 18', 'm6 6 12 12'],
  check: ['M20 6 9 17l-5-5'],
  chevronDown: ['m6 9 6 6 6-6'],
  chevronUp: ['m18 15-6-6-6 6'],
  alertTriangle: [
    'm21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3',
    'M12 9v4',
    'M12 17h.01',
  ],
  shieldAlert: [
    'M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z',
    'M12 8v4',
    'M12 16h.01',
  ],
  waveform: [
    'M2 12h1',
    'M6 8v8',
    'M10 4v16',
    'M14 7v10',
    'M18 9v6',
    'M22 12h-1',
  ],
  wrench: [
    'M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z',
  ],
};

function createIcon(name, size = 18, strokeWidth = 1.9) {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('width', String(size));
  svg.setAttribute('height', String(size));
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', String(strokeWidth));
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  for (const d of ICON_PATHS[name] || []) {
    const p = document.createElementNS(SVG_NS, 'path');
    p.setAttribute('d', d);
    svg.appendChild(p);
  }
  return svg;
}

function createEvoLogoSvg(gradId, className = 'evo-voice-logo-svg') {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('class', className);
  svg.setAttribute('viewBox', '0 0 64 40');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('aria-hidden', 'true');

  const defs = document.createElementNS(SVG_NS, 'defs');
  const grad = document.createElementNS(SVG_NS, 'linearGradient');
  grad.setAttribute('id', gradId);
  grad.setAttribute('x1', '4');
  grad.setAttribute('y1', '20');
  grad.setAttribute('x2', '60');
  grad.setAttribute('y2', '20');
  grad.setAttribute('gradientUnits', 'userSpaceOnUse');

  const s1 = document.createElementNS(SVG_NS, 'stop');
  s1.setAttribute('offset', '0%');
  s1.setAttribute('stop-color', '#06B6D4');
  const s2 = document.createElementNS(SVG_NS, 'stop');
  s2.setAttribute('offset', '100%');
  s2.setAttribute('stop-color', '#2563EB');
  grad.append(s1, s2);
  defs.appendChild(grad);
  svg.appendChild(defs);

  const mk = (tag, attrs) => {
    const n = document.createElementNS(SVG_NS, tag);
    for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, String(v));
    return n;
  };

  const paint = `url(#${gradId})`;
  svg.append(
    mk('line', { x1: 32, y1: 2.5, x2: 32, y2: 6.5, stroke: paint, 'stroke-width': 2, 'stroke-linecap': 'round' }),
    mk('circle', { cx: 32, cy: 2.2, r: 2, fill: paint }),
    mk('rect', { x: 20, y: 9.5, width: 3, height: 5, rx: 1.5, fill: paint }),
    mk('rect', { x: 41, y: 9.5, width: 3, height: 5, rx: 1.5, fill: paint }),
    mk('rect', { x: 23, y: 6.5, width: 18, height: 11, rx: 5.5, fill: paint }),
    mk('rect', { x: 26, y: 9.2, width: 12, height: 5.6, rx: 2.8, fill: '#0F172A' }),
    mk('circle', { cx: 29.4, cy: 12, r: 1.35, fill: '#FFFFFF' }),
    mk('circle', { cx: 34.6, cy: 12, r: 1.35, fill: '#FFFFFF' }),
    mk('path', {
      d: 'M32 25.5 C26.5 18.5, 16.5 17.5, 11.5 21.5 C6.5 25.5, 7 32.5, 13.5 34.5 C20 36.5, 27.5 31.5, 32 25.5 C36.5 19.5, 44 14.5, 50.5 16.5 C57 18.5, 57.5 25.5, 52.5 29.5 C47.5 33.5, 37.5 32.5, 32 25.5 Z',
      stroke: paint,
      'stroke-width': 4.5,
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round',
      fill: 'none',
    })
  );

  return { svg, stop1: s1, stop2: s2 };
}

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined && text !== null) node.textContent = String(text);
  return node;
}

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function generateSessionId() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return 'voice-' + crypto.randomUUID();
  }
  return 'voice-' + Date.now() + '-' + Math.random().toString(36).slice(2, 10);
}

/* --- Damped Physics Spring Solver (stiffness: 320, damping: 28) --- */
class SpringSolver {
  constructor(stiffness = 320, damping = 28, mass = 1) {
    this.stiffness = stiffness;
    this.damping = damping;
    this.mass = mass;
    this.value = 0;
    this.velocity = 0;
    this.target = 0;
  }

  snap(val) {
    this.value = val;
    this.target = val;
    this.velocity = 0;
  }

  step(dt) {
    const safeDt = Math.min(0.032, Math.max(0.001, dt));
    const subSteps = 2;
    const h = safeDt / subSteps;
    for (let i = 0; i < subSteps; i += 1) {
      const displacement = this.value - this.target;
      const springForce = -this.stiffness * displacement;
      const dampingForce = -this.damping * this.velocity;
      const accel = (springForce + dampingForce) / this.mass;
      this.velocity += accel * h;
      this.value += this.velocity * h;
    }
    return this.value;
  }

  isSettled(eps = 0.002) {
    return Math.abs(this.value - this.target) < eps && Math.abs(this.velocity) < eps;
  }
}

/* --- Shared Reactive Conversation Store synced with ui-client.js --- */
class VoiceConversationStore {
  constructor() {
    this.listeners = new Set();
    this.activeUserNode = null;
    this.activeUserMsgIndex = -1;
    this.activeUserTurnId = null;

    this.activeAssistantNode = null;
    this.activeAssistantMsgIndex = -1;
    this.activeAssistantTurnId = null;
    this.activeAssistantText = '';
    this.toolCardNodes = new Map();
    this.fallbackMessages = [];
  }

  _bridge() {
    return window.__evoChatBridge || null;
  }

  subscribe(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  _notify(event = 'change') {
    for (const fn of this.listeners) {
      try {
        fn(event, this.getMessages());
      } catch {
        // Listener errors must not disrupt voice loop.
      }
    }
  }

  getMessages() {
    const b = this._bridge();
    if (b && typeof b.getMessages === 'function') {
      return b.getMessages() || [];
    }
    return this.fallbackMessages;
  }

  addOrUpdateUserTranscript(text, isFinal, turnId) {
    const clean = String(text || '').trim();
    if (!clean) return;
    const b = this._bridge();
    const sameTurn =
      this.activeUserNode &&
      (turnId == null || this.activeUserTurnId == null || this.activeUserTurnId === turnId);

    if (b) {
      if (!sameTurn) {
        this.activeUserTurnId = turnId ?? null;
        this.activeUserNode = b.appendVoiceUserMessage(clean, isFinal);
        this.activeUserMsgIndex = b.upsertMessage('user', clean, -1, !isFinal);
      } else {
        b.updateVoiceUserMessage(this.activeUserNode, clean, isFinal);
        this.activeUserMsgIndex = b.upsertMessage('user', clean, this.activeUserMsgIndex, !isFinal);
      }
    } else {
      if (!sameTurn) {
        this.fallbackMessages.push({ role: 'user', content: clean });
        this.activeUserMsgIndex = this.fallbackMessages.length - 1;
        this.activeUserTurnId = turnId ?? null;
        this.activeUserNode = { role: 'user' };
      } else if (this.activeUserMsgIndex >= 0) {
        this.fallbackMessages[this.activeUserMsgIndex].content = clean;
      }
    }

    if (isFinal) {
      this.activeUserNode = null;
      this.activeUserMsgIndex = -1;
      this.activeUserTurnId = null;
    }
    this._notify('user_transcript');
  }

  addSubmittedUserText(text) {
    // Text was already added to ui-client.js thread by sendChat(), just reset active user turn slot.
    this.activeUserNode = null;
    this.activeUserMsgIndex = -1;
    this.activeUserTurnId = null;
    this._notify('user_text');
  }

  appendAssistantDelta(delta, turnId) {
    const piece = String(delta || '');
    if (!piece) return this.activeAssistantText;
    const b = this._bridge();

    const needsNewBubble =
      !this.activeAssistantNode ||
      (turnId != null && this.activeAssistantTurnId != null && this.activeAssistantTurnId !== turnId);

    if (needsNewBubble) {
      this.activeAssistantTurnId = turnId ?? null;
      this.activeAssistantText = piece;
      if (b) {
        this.activeAssistantNode = b.appendVoiceAssistantMessage(this.activeAssistantText, false);
        this.activeAssistantMsgIndex = b.upsertMessage('assistant', this.activeAssistantText, -1, true);
      } else {
        this.fallbackMessages.push({ role: 'assistant', content: this.activeAssistantText });
        this.activeAssistantMsgIndex = this.fallbackMessages.length - 1;
        this.activeAssistantNode = { role: 'assistant' };
      }
    } else {
      this.activeAssistantText += piece;
      if (b) {
        b.updateVoiceAssistantMessage(this.activeAssistantNode, this.activeAssistantText, false);
        this.activeAssistantMsgIndex = b.upsertMessage(
          'assistant',
          this.activeAssistantText,
          this.activeAssistantMsgIndex,
          true
        );
      } else if (this.activeAssistantMsgIndex >= 0) {
        this.fallbackMessages[this.activeAssistantMsgIndex].content = this.activeAssistantText;
      }
    }
    this._notify('assistant_delta');
    return this.activeAssistantText;
  }

  finalizeAssistant(fullText = null) {
    if (fullText !== null && fullText !== undefined && String(fullText).length > 0) {
      this.activeAssistantText = String(fullText);
    }
    const b = this._bridge();
    if (b && this.activeAssistantNode) {
      b.updateVoiceAssistantMessage(this.activeAssistantNode, this.activeAssistantText, true);
      if (this.activeAssistantText) {
        b.upsertMessage('assistant', this.activeAssistantText, this.activeAssistantMsgIndex, false);
      }
    } else if (this.activeAssistantMsgIndex >= 0 && this.activeAssistantText) {
      this.fallbackMessages[this.activeAssistantMsgIndex].content = this.activeAssistantText;
    }
    this.activeAssistantNode = null;
    this.activeAssistantMsgIndex = -1;
    this.activeAssistantTurnId = null;
    this.activeAssistantText = '';
    this._notify('assistant_final');
  }

  addRichCard(card) {
    const b = this._bridge();
    if (!b || !card) return;
    const cardType = card.card_type || card.type || 'tool_status';
    const title = card.title || card.tool_name || cardType;
    const payload = card.payload !== undefined ? card.payload : card;

    // Update existing tool_status badge in-place if same tool name transitions running -> done
    const toolKey =
      cardType === 'tool_status' ? (payload?.tool_name || payload?.name || title) : null;
    const targetBubble = this.activeAssistantNode || null;
    const existing = toolKey ? this.toolCardNodes.get(toolKey) : null;
    const node = b.renderVoiceRichCard({ cardType, title, payload }, targetBubble, existing);
    if (toolKey && node) {
      this.toolCardNodes.set(toolKey, node);
    }
    this._notify('rich_card');
  }

  resetTurnRefs() {
    this.activeUserNode = null;
    this.activeUserMsgIndex = -1;
    this.activeUserTurnId = null;
    this.activeAssistantNode = null;
    this.activeAssistantMsgIndex = -1;
    this.activeAssistantTurnId = null;
    this.activeAssistantText = '';
    this.toolCardNodes.clear();
  }
}

/* --- Main Voice Mode Controller --- */
class EvoVoiceController {
  constructor() {
    this.store = new VoiceConversationStore();
    window.EvoVoiceStore = this.store;

    // Session & protocol state
    this.sessionId = generateSessionId();
    this.directMode = false;
    this.directAbortCtrl = null;
    this.directSentenceBuf = '';
    this.directSpeakingCount = 0;
    this.directSpeakTimers = new Set();
    this.directPulseRms = 0;
    this.isOpen = false;
    this.isMinimized = false;
    this.isActive = false;
    this.agentState = 'idle';
    this.tone = 'calm_studio';
    this.muted = false;
    this.activeTool = '';
    this.activeTurnId = 0;
    this.cancelledTurnId = -1;
    this.droppedStaleChunks = 0;
    this.gatewayConfig = null;
    this.gatewayHealthy = false;
    this.missingEnvVars = [];
    this.errorCode = null;
    this.pendingApproval = null;

    // Independent LLM / STT / TTS pipeline state
    this.sttProvider = 'auto';
    this.sttResolved = 'browser';
    this.sttBaseUrl = '';
    this.sttModel = '';
    this.sttLanguage = 'en';
    this.ttsProvider = 'edge_tts';
    this.ttsVoice = '';
    this.llmProvider = '';
    this.llmModel = '';
    this.hasGeminiKey = false;
    this.browserSttActive = false;
    this.speechRec = null;
    this.speechRecRestartTimer = null;
    this.lastSpeechRecFinal = '';
    this.speechRecPermDenied = false;

    this.lastCaption = '';
    this.lastCaptionIsUser = false;
    this.lastCutoffMs = null;
    this.lastTtfaMs = null;
    this.lastUtteranceAt = 0;
    this.awaitingFirstAudio = false;
    this.lastUserTranscript = '';

    // WebSocket & heartbeat auto-reconnect (same session_id preserved across reconnects)
    this.ws = null;
    this.wsConnecting = false;
    this.intentionalClose = false;
    this.reconnectAttempts = 0;
    this.reconnectTimer = null;
    this.heartbeatWatchdog = null;
    this.lastHeartbeatAt = 0;
    this.lastAudioMeta = null;
    this.lastDiag = null;

    // Web Audio API (AnalyserNode fftSize=256, smoothingTimeConstant=0.75)
    this.audioCtx = null;
    this.ttsGain = null;
    this.ttsAnalyser = null;
    this.ttsTimeData = null;
    this.micStream = null;
    this.micSource = null;
    this.micAnalyser = null;
    this.micTimeData = null;
    this.workletNode = null;
    this.scriptNode = null;
    this.hasWorklet = false;
    this.silentGain = null;

    // Playback queue
    this.activeSources = new Set();
    this.nextPlayTime = 0;
    this.decodeChain = Promise.resolve();
    this.pendingEncodedChunks = [];
    this.pendingEncodedTurnId = null;
    this.decodePendingCount = 0;
    this.isSpeakingPlayback = false;
    this.lastPlaybackStartedAt = 0;
    this._deferredListening = false;
    this.audioPlayStarts = 0;
    this.audioPlayEnds = 0;
    this.lastDecodeError = null;
    this.lastAssistantSpokenText = '';
    this.audioCtxNoticeShown = false;

    // VAD state
    this.noiseFloor = 0.006;
    this.vadSpeechFrames = 0;
    this.vadSilenceStartedAt = 0;
    this.vadSpeaking = false;

    // Visual engine & spring morph state
    this.rafId = null;
    this.lastFrameTime = performance.now();
    this.lastRms = 0;
    this.smoothRms = 0;
    this.logoScale = 1.0;
    this.interruptedFlashUntil = 0;
    this.scrubSpring = new SpringSolver(320, 28, 1);
    this.scrubActive = false;
    this.springAnimating = false;
    this.dragState = null;

    // Reduced motion
    this.reducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    // DOM refs
    this.dom = {};
    this._mount();
    this._exposeDebug();
    this._exposePublicApi();
  }

  _exposeDebug() {
    const self = this;
    const debugObj = {
      get state() { return self.agentState; },
      get activeTurnId() { return self.activeTurnId; },
      get wsReadyState() { return self.ws ? self.ws.readyState : -1; },
      get lastRms() { return Number(self.lastRms.toFixed(4)); },
      get logoScale() { return Number(self.logoScale.toFixed(4)); },
      get isMinimized() { return self.isMinimized; },
      get isOpen() { return self.isOpen; },
      get isActive() { return self.isActive; },
      get tone() { return self.tone; },
      get muted() { return self.muted; },
      get messagesCount() { return self.store.getMessages().length; },
      get droppedStaleChunks() { return self.droppedStaleChunks; },
      get activeTool() { return self.activeTool; },
      get gatewayHealthy() { return self.gatewayHealthy; },
      get missingEnvVars() { return [...self.missingEnvVars]; },
      get lastCutoffMs() { return self.lastCutoffMs; },
      get lastTtfaMs() { return self.lastTtfaMs; },
      get sessionId() { return self.sessionId; },
      get scrubProgress() { return Number(self.scrubSpring.value.toFixed(4)); },
      get analyserFftSize() {
        return self.ttsAnalyser ? self.ttsAnalyser.fftSize : (self.micAnalyser ? self.micAnalyser.fftSize : 0);
      },
      get hasWorklet() { return self.hasWorklet; },
      get pendingApprovalId() { return self.pendingApproval ? self.pendingApproval.approval_id : null; },
      get sttProvider() { return self.sttProvider; },
      get sttResolved() { return self.sttResolved; },
      get ttsProvider() { return self.ttsProvider; },
      get llmProvider() { return self.llmProvider; },
      get llmModel() { return self.llmModel; },
      get browserSttActive() { return self.browserSttActive; },
      get errorCode() { return self.errorCode; },
      get audioCtxState() { return self.audioCtx ? self.audioCtx.state : 'uninitialized'; },
      get audioPlayStarts() { return self.audioPlayStarts; },
      get audioPlayEnds() { return self.audioPlayEnds; },
      get activeSourcesCount() { return self.activeSources.size; },
      get lastDecodeError() { return self.lastDecodeError; },
      get ttsVoice() { return self.ttsVoice; },
      get ttsGainValue() { return self.ttsGain ? Number(self.ttsGain.gain.value) : 0; },
      get deferredListening() { return self._deferredListening; },
      get directMode() { return self.directMode; },
    };
    window.__evoVoiceDebug = debugObj;
  }

  _exposePublicApi() {
    window.EvoVoice = {
      open: () => this.open(),
      close: () => this.endSession(),
      toggle: () => (this.isOpen ? (this.isMinimized ? this.expand() : this.minimize()) : this.open()),
      minimize: () => this.minimize(),
      expand: () => this.expand(),
      setTone: (toneId) => this.setTone(toneId),
      applyVoiceConfig: (cfg) => this.applyVoiceConfig(cfg),
      triggerCutoff: (reason) => this.triggerCutoff(reason || 'api'),
      restartSession: () => this.restartSession(),
      sendTextInput: (text) => this.sendTextInput(text),
      isActive: () => this.isActive && Boolean(this.ws && this.ws.readyState === WebSocket.OPEN),
      getStore: () => this.store,
    };
  }

  _mount() {
    this._mountComposerButton();
    this._mountOverlay();
    this._mountToneDrawer();
    this._mountMinibar();
    this._bindSwipeHandlers();
    this._bindKeyboard();
  }

  _mountComposerButton() {
    const sendBtn = document.getElementById('chat-send-btn');
    if (!sendBtn || !sendBtn.parentElement) return;
    if (document.getElementById('voice-mode-btn')) {
      const existing = document.getElementById('voice-mode-btn');
      if (!existing.dataset.evoVoiceBound) {
        existing.dataset.evoVoiceBound = '1';
        existing.addEventListener('click', () => {
          if (this.isActive && this.isMinimized) {
            this.expand();
          } else {
            this.open();
          }
        });
      }
      this.dom.triggerBtn = existing;
      return;
    }

    const wrap = el('div', 'evo-voice-composer-actions');
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.id = 'voice-mode-btn';
    btn.className = 'evo-voice-trigger-btn';
    btn.setAttribute('aria-label', 'Start live voice mode');
    btn.setAttribute('data-tooltip', 'Live Voice Mode');
    const wave = createIcon('waveform', 17, 2);
    wave.classList.add('evo-waveform-icon');
    const dot = el('span', 'evo-voice-live-dot');
    dot.setAttribute('aria-hidden', 'true');
    const label = el('span', '', 'Voice');
    btn.append(dot, wave, label);
    btn.addEventListener('click', () => {
      if (this.isActive && this.isMinimized) {
        this.expand();
      } else {
        this.open();
      }
    });

    sendBtn.parentElement.insertBefore(wrap, sendBtn);
    wrap.append(btn, sendBtn);
    this.dom.triggerBtn = btn;
  }

  _mountOverlay() {
    const overlay = el('div', 'evo-voice-overlay');
    overlay.id = 'evo-voice-overlay';
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-label', 'EvoHarness Live Voice Mode');
    overlay.dataset.state = 'idle';

    const backdrop = el('div', 'evo-voice-backdrop');
    const shell = el('div', 'evo-voice-shell');

    // Top Header
    const header = el('div', 'evo-voice-header');
    const hLeft = el('div', 'evo-voice-header-left');
    const gwPill = el('div', 'evo-voice-gw-pill');
    const gwDot = el('span', 'evo-voice-gw-dot');
    const gwLabel = el('span', 'evo-voice-gw-label', 'Connecting…');
    gwPill.append(gwDot, gwLabel);
    hLeft.appendChild(gwPill);

    const dragPill = document.createElement('button');
    dragPill.type = 'button';
    dragPill.className = 'evo-voice-drag-pill';
    dragPill.setAttribute('aria-label', 'Swipe down to minimize voice mode');
    dragPill.append(el('span', 'evo-voice-drag-bar'), el('span', 'evo-voice-drag-hint', 'Swipe down for chat'));

    const hRight = el('div', 'evo-voice-header-right');
    const stackWrap = el('div', 'evo-voice-stack-wrap');
    const stackChip = document.createElement('button');
    stackChip.type = 'button';
    stackChip.className = 'evo-voice-stack-chip';
    stackChip.id = 'evo-voice-stack-chip';
    stackChip.setAttribute('aria-label', 'Switch speech-to-text provider');
    stackChip.setAttribute('aria-haspopup', 'menu');
    stackChip.setAttribute('aria-expanded', 'false');
    const stackChipText = el('span', '', formatStackChip(this.sttResolved, this.ttsProvider));
    stackChip.append(stackChipText, createIcon('chevronDown', 12, 2.2));
    stackChip.addEventListener('click', (e) => {
      e.stopPropagation();
      this.toggleStackPopover();
    });

    const stackPopover = el('div', 'evo-stack-popover');
    stackPopover.id = 'evo-stack-popover';
    stackPopover.setAttribute('role', 'menu');
    stackPopover.appendChild(el('div', 'evo-stack-popover-title', 'Speech-to-Text (STT)'));
    const sttMenuChoices = [
      { id: 'auto', name: 'Auto (Gemini → Browser)', desc: 'Uses Gemini BYOK if set, else zero-key Browser Speech' },
      { id: 'gemini', name: 'Gemini Audio (BYOK)', desc: 'Reuses your EvoHarness Gemini key (no extra STT key)' },
      { id: 'browser', name: 'Browser Speech (Zero-Key)', desc: 'Web Speech API directly in Chrome — zero API key' },
    ];
    this.dom.stackOptions = new Map();
    for (const ch of sttMenuChoices) {
      const opt = document.createElement('button');
      opt.type = 'button';
      opt.className = 'evo-stack-option' + (ch.id === this.sttProvider ? ' is-selected' : '');
      opt.setAttribute('role', 'menuitemradio');
      opt.setAttribute('aria-checked', String(ch.id === this.sttProvider));
      opt.dataset.sttId = ch.id;
      opt.append(el('span', 'evo-stack-option-name', ch.name), el('span', 'evo-stack-option-desc', ch.desc));
      opt.addEventListener('click', async (e) => {
        e.stopPropagation();
        this.toggleStackPopover(false);
        await this.switchSttProviderLive(ch.id);
      });
      stackPopover.appendChild(opt);
      this.dom.stackOptions.set(ch.id, opt);
    }
    stackWrap.append(stackChip, stackPopover);

    const tonePill = document.createElement('button');
    tonePill.type = 'button';
    tonePill.className = 'evo-voice-tone-pill';
    tonePill.id = 'evo-voice-tone-pill';
    tonePill.setAttribute('aria-label', 'Change voice tone');
    const tonePillText = el('span', '', this._getTonePreset(this.tone).name);
    tonePill.append(createIcon('sliders', 14, 2), tonePillText);
    tonePill.addEventListener('click', () => {
      this.toggleStackPopover(false);
      this.toggleToneDrawer(true);
    });

    const minBtn = document.createElement('button');
    minBtn.type = 'button';
    minBtn.className = 'evo-voice-minimize-btn';
    minBtn.setAttribute('aria-label', 'Minimize voice overlay');
    minBtn.appendChild(createIcon('chevronDown', 17, 2));
    minBtn.addEventListener('click', () => this.minimize());

    hRight.append(stackWrap, tonePill, minBtn);
    header.append(hLeft, dragPill, hRight);

    // Actionable Error Banner
    const errBanner = el('div', 'evo-voice-error-banner');
    errBanner.id = 'evo-voice-error-banner';
    errBanner.setAttribute('role', 'alert');
    const errHead = el('div', 'evo-voice-error-head');
    const errTitle = el('div', 'evo-voice-error-title');
    errTitle.append(createIcon('alertTriangle', 15, 2), el('span', '', 'Voice Gateway Notice'));
    const errDismiss = document.createElement('button');
    errDismiss.type = 'button';
    errDismiss.className = 'evo-voice-err-dismiss';
    errDismiss.setAttribute('aria-label', 'Dismiss notice');
    errDismiss.appendChild(createIcon('x', 15, 2));
    errDismiss.addEventListener('click', () => this.clearError());
    errHead.append(errTitle, errDismiss);
    const errMsg = el('div', 'evo-voice-error-msg', '');
    const errCmd = el('code', 'evo-voice-error-cmd', '');
    errCmd.style.display = 'none';
    const errActions = el('div', 'evo-voice-error-actions');
    errBanner.append(errHead, errMsg, errCmd, errActions);

    // Center Audio-Reactive Stage
    const stage = el('div', 'evo-voice-stage');
    const orbField = el('div', 'evo-voice-orb-field');
    const glow = el('div', 'evo-voice-glow');
    const ringOuter = el('div', 'evo-ring evo-ring-outer');
    const ringMid = el('div', 'evo-ring evo-ring-mid');
    const ringInner = el('div', 'evo-ring evo-ring-inner');
    const orbitRing = el('div', 'evo-orbit-ring');
    const logoCore = el('div', 'evo-voice-logo-core');
    const logo = createEvoLogoSvg('evo-voice-logo-grad-main', 'evo-voice-logo-svg');
    logoCore.appendChild(logo.svg);
    orbField.append(glow, ringOuter, ringMid, ringInner, orbitRing, logoCore);

    const meta = el('div', 'evo-voice-meta');
    const stateRow = el('div', 'evo-voice-state-row');
    const stateLabel = el('span', 'evo-voice-state-label', STATE_LABELS.idle);
    const toolChip = el('span', 'evo-voice-tool-chip');
    const toolChipText = el('span', '', '');
    toolChip.append(createIcon('wrench', 13, 2), toolChipText);
    stateRow.append(stateLabel, toolChip);
    const caption = el('p', 'evo-voice-caption', '');
    meta.append(stateRow, caption);
    stage.append(orbField, meta);

    // Approval Card Overlay
    const approvalCard = el('div', 'evo-voice-approval-card');
    approvalCard.id = 'evo-voice-approval-card';
    approvalCard.setAttribute('role', 'alertdialog');
    approvalCard.setAttribute('aria-label', 'Tool approval required');
    const appHead = el('div', 'evo-approval-head');
    const appTitle = el('div', 'evo-approval-title');
    appTitle.append(createIcon('shieldAlert', 17, 2), el('span', '', 'Approval Required'));
    const appRisk = el('span', 'evo-approval-risk', 'high');
    appHead.append(appTitle, appRisk);
    const appTool = el('div', 'evo-approval-tool', '');
    const appSummary = el('p', 'evo-approval-summary', '');
    const appActions = el('div', 'evo-approval-actions');
    const appCancel = document.createElement('button');
    appCancel.type = 'button';
    appCancel.className = 'evo-approval-btn cancel';
    appCancel.append(createIcon('x', 17, 2.2), el('span', '', 'Cancel'));
    appCancel.addEventListener('click', () => this.respondToApproval(false));
    const appConfirm = document.createElement('button');
    appConfirm.type = 'button';
    appConfirm.className = 'evo-approval-btn confirm';
    appConfirm.append(createIcon('check', 17, 2.2), el('span', '', 'Confirm'));
    appConfirm.addEventListener('click', () => this.respondToApproval(true));
    appActions.append(appCancel, appConfirm);
    const appHint = el('div', 'evo-approval-hint', 'Say "yes" to confirm or "cancel" to abort');
    approvalCard.append(appHead, appTool, appSummary, appActions, appHint);

    // Bottom Quick Prompt + 5-Control Bar
    const controlsWrap = el('div', 'evo-voice-controls-wrap');
    const quickForm = document.createElement('form');
    quickForm.className = 'evo-voice-quick-form';
    quickForm.setAttribute('aria-label', 'Send typed message in voice mode');
    const quickInput = document.createElement('input');
    quickInput.type = 'text';
    quickInput.id = 'evo-voice-quick-input';
    quickInput.className = 'evo-voice-quick-input';
    quickInput.placeholder = 'Or type a message to hear EvoHarness respond…';
    quickInput.autocomplete = 'off';
    const quickSend = document.createElement('button');
    quickSend.type = 'submit';
    quickSend.id = 'evo-voice-quick-send';
    quickSend.className = 'evo-voice-quick-send';
    quickSend.textContent = 'Send';
    quickForm.append(quickInput, quickSend);
    quickForm.addEventListener('submit', (e) => {
      e.preventDefault();
      const val = quickInput.value.trim();
      if (!val) return;
      quickInput.value = '';
      this.sendTextInput(val);
    });
    const controls = el('div', 'evo-voice-controls');

    const mkCtrl = (id, icon, label, cls = '', onClick) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.id = id;
      b.className = 'evo-vctrl-btn ' + cls;
      b.setAttribute('aria-label', label);
      const ic = createIcon(icon, 18, 2);
      const lb = el('span', '', label);
      b.append(ic, lb);
      b.addEventListener('click', onClick);
      return { btn: b, labelEl: lb };
    };

    const muteCtrl = mkCtrl('evo-vctrl-mute', 'mic', 'Mute', '', () => this.toggleMute());
    const cutoffCtrl = mkCtrl('evo-vctrl-cutoff', 'square', 'Cutoff', 'is-cutoff', () => this.triggerCutoff('manual'));
    const toneCtrl = mkCtrl('evo-vctrl-tone', 'sliders', 'Tone', '', () => this.toggleToneDrawer(true));
    const restartCtrl = mkCtrl('evo-vctrl-restart', 'rotate', 'Restart', '', () => this.restartSession());
    const endCtrl = mkCtrl('evo-vctrl-end', 'x', 'End', 'is-end', () => this.endSession());

    controls.append(muteCtrl.btn, cutoffCtrl.btn, toneCtrl.btn, restartCtrl.btn, endCtrl.btn);
    controlsWrap.append(quickForm, controls);

    shell.append(header, errBanner, stage, approvalCard, controlsWrap);
    overlay.append(backdrop, shell);
    document.body.appendChild(overlay);

    Object.assign(this.dom, {
      overlay,
      backdrop,
      shell,
      dragPill,
      stage,
      gwDot,
      gwLabel,
      stackChip,
      stackChipText,
      stackPopover,
      tonePill,
      tonePillText,
      errBanner,
      errTitleText: errTitle.querySelector('span'),
      errMsg,
      errCmd,
      errActions,
      orbField,
      logoCore,
      logoStop1: logo.stop1,
      logoStop2: logo.stop2,
      stateLabel,
      toolChip,
      toolChipText,
      caption,
      approvalCard,
      appRisk,
      appTool,
      appSummary,
      muteBtn: muteCtrl.btn,
      muteLabel: muteCtrl.labelEl,
      cutoffBtn: cutoffCtrl.btn,
      toneBtn: toneCtrl.btn,
      restartBtn: restartCtrl.btn,
      endBtn: endCtrl.btn,
    });
  }

  _mountToneDrawer() {
    const backdrop = el('div', 'evo-tone-drawer-backdrop');
    backdrop.addEventListener('click', () => this.toggleToneDrawer(false));

    const drawer = el('div', 'evo-tone-drawer');
    drawer.id = 'evo-tone-drawer';
    drawer.setAttribute('role', 'dialog');
    drawer.setAttribute('aria-label', 'Choose voice tone');

    const head = el('div', 'evo-tone-drawer-head');
    head.appendChild(el('div', 'evo-tone-drawer-title', 'Voice Tone'));
    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'evo-voice-minimize-btn';
    closeBtn.setAttribute('aria-label', 'Close tone picker');
    closeBtn.appendChild(createIcon('x', 16, 2));
    closeBtn.addEventListener('click', () => this.toggleToneDrawer(false));
    head.appendChild(closeBtn);

    const grid = el('div', 'evo-tone-grid');
    this.dom.toneCards = new Map();
    for (const preset of TONE_PRESETS) {
      const card = document.createElement('button');
      card.type = 'button';
      card.className = 'evo-tone-card' + (preset.id === this.tone ? ' is-selected' : '');
      card.dataset.toneId = preset.id;
      const top = el('div', 'evo-tone-card-top');
      top.append(el('span', 'evo-tone-card-name', preset.name), el('span', 'evo-tone-card-tag', preset.tag));
      card.append(top, el('span', 'evo-tone-card-desc', preset.description));
      card.addEventListener('click', () => {
        this.setTone(preset.id);
        this.toggleToneDrawer(false);
      });
      grid.appendChild(card);
      this.dom.toneCards.set(preset.id, card);
    }

    drawer.append(head, grid);
    document.body.append(backdrop, drawer);
    this.dom.toneBackdrop = backdrop;
    this.dom.toneDrawer = drawer;
  }

  _mountMinibar() {
    const bar = el('div', 'evo-voice-minibar');
    bar.id = 'evo-voice-minibar';
    bar.setAttribute('role', 'region');
    bar.setAttribute('aria-label', 'Minimized live voice controls');

    const expandBtn = document.createElement('button');
    expandBtn.type = 'button';
    expandBtn.className = 'evo-minibar-expand';
    expandBtn.setAttribute('aria-label', 'Expand live voice overlay');
    const orb = el('span', 'evo-minibar-orb');
    const miniLogo = createEvoLogoSvg('evo-voice-logo-grad-mini', '');
    orb.appendChild(miniLogo.svg);
    const textWrap = el('span', 'evo-minibar-text');
    const title = el('span', 'evo-minibar-title', 'Live Voice Active (Tap to Expand)');
    const sub = el('span', 'evo-minibar-sub', 'Ready · Calm Studio');
    textWrap.append(title, sub);
    expandBtn.append(orb, textWrap);
    expandBtn.addEventListener('click', () => this.expand());

    const actions = el('div', 'evo-minibar-actions');
    const mMute = document.createElement('button');
    mMute.type = 'button';
    mMute.className = 'evo-minibar-btn';
    mMute.setAttribute('aria-label', 'Mute or unmute microphone');
    mMute.appendChild(createIcon('mic', 14, 2));
    mMute.addEventListener('click', (e) => { e.stopPropagation(); this.toggleMute(); });

    const mCut = document.createElement('button');
    mCut.type = 'button';
    mCut.className = 'evo-minibar-btn is-cutoff';
    mCut.setAttribute('aria-label', 'Interrupt assistant');
    mCut.appendChild(createIcon('square', 12, 2));
    mCut.addEventListener('click', (e) => { e.stopPropagation(); this.triggerCutoff('manual'); });

    const mEnd = document.createElement('button');
    mEnd.type = 'button';
    mEnd.className = 'evo-minibar-btn is-end';
    mEnd.setAttribute('aria-label', 'End voice session');
    mEnd.appendChild(createIcon('x', 14, 2.2));
    mEnd.addEventListener('click', (e) => { e.stopPropagation(); this.endSession(); });

    actions.append(mMute, mCut, mEnd);
    bar.append(expandBtn, actions);
    document.body.appendChild(bar);

    Object.assign(this.dom, {
      minibar: bar,
      minibarOrb: orb,
      minibarSub: sub,
      minibarMuteBtn: mMute,
    });
  }

  _bindKeyboard() {
    document.addEventListener('keydown', (e) => {
      if (!this.isOpen || this.isMinimized) return;
      if (e.key === 'Escape') {
        if (this.dom.stackPopover && this.dom.stackPopover.classList.contains('is-open')) {
          this.toggleStackPopover(false);
        } else if (this.dom.toneDrawer.classList.contains('is-open')) {
          this.toggleToneDrawer(false);
        } else {
          this.minimize();
        }
      }
    });
    document.addEventListener('click', (e) => {
      if (this.dom.stackPopover && this.dom.stackPopover.classList.contains('is-open')) {
        if (!e.target.closest('.evo-voice-stack-wrap')) {
          this.toggleStackPopover(false);
        }
      }
    });
  }

  _bindSwipeHandlers() {
    const startDrag = (e) => {
      if (!this.isOpen || this.isMinimized) return;
      if (e.target.closest('button:not(.evo-voice-drag-pill), .evo-voice-approval-card, .evo-voice-error-banner, .evo-tone-drawer')) {
        return;
      }
      this.dragState = {
        pointerId: e.pointerId,
        startY: e.clientY,
        lastY: e.clientY,
        lastTime: performance.now(),
        velocityY: 0,
        moved: false,
      };
      this.scrubActive = true;
      this.springAnimating = false;
      this.dom.overlay.classList.add('is-scrubbing');
      try { e.currentTarget.setPointerCapture(e.pointerId); } catch {}
    };

    const moveDrag = (e) => {
      if (!this.dragState || e.pointerId !== this.dragState.pointerId) return;
      const now = performance.now();
      const deltaY = Math.max(0, e.clientY - this.dragState.startY);
      const dt = Math.max(1, now - this.dragState.lastTime);
      this.dragState.velocityY = ((e.clientY - this.dragState.lastY) / dt) * 1000;
      this.dragState.lastY = e.clientY;
      this.dragState.lastTime = now;
      if (deltaY > 4) this.dragState.moved = true;

      const progress = clamp(deltaY / 260, 0, 1);
      this.scrubSpring.snap(progress);
      this._applyScrubVisuals(progress);
    };

    const endDrag = (e) => {
      if (!this.dragState || e.pointerId !== this.dragState.pointerId) return;
      const deltaY = Math.max(0, e.clientY - this.dragState.startY);
      const vy = this.dragState.velocityY;
      try { e.currentTarget.releasePointerCapture(e.pointerId); } catch {}
      this.dragState = null;
      this.scrubActive = false;

      if (deltaY > 120 || vy > 500) {
        this._animateMorphTo(1, true);
      } else {
        this._animateMorphTo(0, false);
      }
    };

    for (const target of [this.dom.dragPill, this.dom.stage]) {
      target.addEventListener('pointerdown', startDrag);
      target.addEventListener('pointermove', moveDrag);
      target.addEventListener('pointerup', endDrag);
      target.addEventListener('pointercancel', endDrag);
    }
  }

  _applyScrubVisuals(progress) {
    const p = clamp(progress, 0, 1);
    const backdropOpacity = 1 - p;
    const sheetY = p * 220;
    const scaleFactor = 1 - p * 0.72; // 1.0 -> 0.28

    this.dom.overlay.style.setProperty('--evo-scrub-opacity', backdropOpacity.toFixed(4));
    this.dom.overlay.style.setProperty('--evo-sheet-y', `${sheetY.toFixed(1)}px`);
    this.dom.orbField.style.setProperty('--evo-scrub-scale', scaleFactor.toFixed(4));
    this.logoScale = Math.max(0.28, this.logoScale * (1 - p * 0.0) || 1);
    this.dom.orbField.style.transform = `scale(${(this._computeTargetScale() * scaleFactor).toFixed(4)})`;
  }

  _animateMorphTo(target, shouldMinimize) {
    this.scrubSpring.target = target;
    this.springAnimating = true;
    this._targetMinimizeOnSettle = shouldMinimize;
    this.dom.overlay.classList.add('is-scrubbing');
    this._ensureRafLoop();

    if (shouldMinimize) {
      // Reveal live synced chat thread underneath immediately
      const b = window.__evoChatBridge;
      if (b && typeof b.openChatView === 'function') b.openChatView();
    }
  }

  _getTonePreset(toneId) {
    return TONE_PRESETS.find((t) => t.id === toneId) || TONE_PRESETS[0];
  }

  _updateTriggerState() {
    if (!this.dom.triggerBtn) return;
    this.dom.triggerBtn.classList.toggle('is-live', this.isActive);
  }

  _updateMinibarText() {
    const preset = this._getTonePreset(this.tone);
    const label = STATE_LABELS[this.agentState] || this.agentState;
    this.dom.minibarSub.textContent = `${label} · ${preset.name}${this.muted ? ' · Muted' : ''}`;
  }

  _setGatewayStatus(level, text) {
    this.dom.gwDot.className = 'evo-voice-gw-dot ' + level;
    this.dom.gwLabel.textContent = text;
  }

  _setAgentState(nextState, toolLabel = '') {
    this.agentState = nextState;
    if (nextState === 'tool_running') {
      this.activeTool = toolLabel || this.activeTool || 'Tool';
    } else if (nextState !== 'thinking') {
      this.activeTool = '';
    }

    this.dom.overlay.dataset.state = nextState;
    this.dom.stateLabel.textContent =
      nextState === 'tool_running' && this.activeTool
        ? `Running ${this.activeTool}…`
        : STATE_LABELS[nextState] || nextState;

    const showTool = Boolean(this.activeTool) && (nextState === 'tool_running' || nextState === 'thinking');
    this.dom.toolChip.classList.toggle('is-visible', showTool);
    if (showTool) this.dom.toolChipText.textContent = this.activeTool;

    // Tint logo gradient subtly during thinking/tool or interrupted states
    if (nextState === 'thinking' || nextState === 'tool_running') {
      this.dom.logoStop1.setAttribute('stop-color', '#D97706');
      this.dom.logoStop2.setAttribute('stop-color', '#0891B2');
    } else if (nextState === 'interrupted') {
      this.dom.logoStop1.setAttribute('stop-color', '#DC2626');
      this.dom.logoStop2.setAttribute('stop-color', '#D97706');
      this.interruptedFlashUntil = performance.now() + 120;
    } else {
      this.dom.logoStop1.setAttribute('stop-color', '#06B6D4');
      this.dom.logoStop2.setAttribute('stop-color', '#2563EB');
    }

    this._updateMinibarText();
  }

  _setCaption(text, isUser = false) {
    this.lastCaption = String(text || '');
    this.lastCaptionIsUser = isUser;
    this.dom.caption.textContent = this.lastCaption;
    this.dom.caption.classList.toggle('is-user', isUser);
  }

  showError({ title = 'Voice Gateway Error', message = '', command = '', warn = false, code = null, actions = [] }) {
    this.errorCode = code || null;
    this.dom.errBanner.classList.add('is-visible');
    this.dom.errBanner.classList.toggle('is-warn', Boolean(warn));
    this.dom.errTitleText.textContent = title;
    this.dom.errMsg.textContent = message;
    if (command) {
      this.dom.errCmd.textContent = command;
      this.dom.errCmd.style.display = 'block';
    } else {
      this.dom.errCmd.style.display = 'none';
    }
    this.dom.errActions.replaceChildren();
    for (const act of actions) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'evo-voice-err-btn';
      btn.textContent = act.label;
      btn.addEventListener('click', act.onClick);
      this.dom.errActions.appendChild(btn);
    }
  }

  clearError() {
    this.errorCode = null;
    this.dom.errBanner.classList.remove('is-visible', 'is-warn');
  }

  toggleStackPopover(open) {
    if (!this.dom.stackPopover || !this.dom.stackChip) return;
    const next = open === undefined ? !this.dom.stackPopover.classList.contains('is-open') : Boolean(open);
    this.dom.stackPopover.classList.toggle('is-open', next);
    this.dom.stackChip.setAttribute('aria-expanded', String(next));
  }

  async switchSttProviderLive(provider) {
    const next = String(provider || 'auto').toLowerCase();
    try {
      const res = await fetch('/api/voice/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sttProvider: next }),
      });
      if (res.ok) {
        const saved = await res.json();
        this.applyVoiceConfig({
          sttProvider: saved.stt?.provider || next,
          resolvedProvider: saved.stt?.resolvedProvider,
          sttBaseUrl: saved.stt?.sttBaseUrl,
          sttModel: saved.stt?.sttModel,
          sttLanguage: saved.stt?.sttLanguage,
          hasGeminiKey: saved.stt?.hasGeminiKey,
          ttsProvider: saved.tts?.provider,
          ttsVoice: saved.tts?.ttsVoice,
          llmProvider: saved.llm?.provider,
          llmModel: saved.llm?.model,
        });
      } else {
        this.applyVoiceConfig({ sttProvider: next });
      }
    } catch {
      this.applyVoiceConfig({ sttProvider: next });
    }
    if (this.errorCode === 'stt_upstream_error' || this.errorCode === 'stt_missing_key') {
      this.clearError();
    }
  }

  _syncStackUi() {
    if (this.dom.stackChipText) {
      this.dom.stackChipText.textContent = formatStackChip(this.sttResolved, this.ttsProvider);
    } else if (this.dom.stackChip) {
      this.dom.stackChip.textContent = formatStackChip(this.sttResolved, this.ttsProvider);
    }
    if (this.dom.stackOptions) {
      for (const [id, opt] of this.dom.stackOptions.entries()) {
        const selected = id === this.sttProvider;
        opt.classList.toggle('is-selected', selected);
        opt.setAttribute('aria-checked', String(selected));
      }
    }
    this._updateMinibarText();
  }

  _resolveSttLocally(provider, hasGeminiKey) {
    const p = String(provider || 'auto').toLowerCase();
    if (p === 'auto') return hasGeminiKey ? 'gemini' : 'browser';
    if (['gemini', 'browser', 'groq', 'openai', 'custom'].includes(p)) return p;
    return hasGeminiKey ? 'gemini' : 'browser';
  }

  _syncCaptureMode() {
    if (!this.isActive) return;
    if (this.sttResolved === 'browser') {
      this._stopPcmPipeline();
      if (!this.muted) this._startBrowserSpeechRecognition();
      if (!this.micStream) this._startMicAnalyserOnly();
    } else {
      this._stopBrowserSpeechRecognition();
      if (!this.workletNode && !this.scriptNode) {
        this._startMicrophone();
      }
    }
  }

  async _startMicAnalyserOnly() {
    await this._ensureAudioContext();
    if (this.micStream || !navigator.mediaDevices?.getUserMedia) return;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
      if (!this.isActive) {
        for (const t of stream.getTracks()) t.stop();
        return;
      }
      this.micStream = stream;
      this.micSource = this.audioCtx.createMediaStreamSource(stream);
      this.micAnalyser = this.audioCtx.createAnalyser();
      this.micAnalyser.fftSize = 256;
      this.micAnalyser.smoothingTimeConstant = 0.75;
      this.micTimeData = new Uint8Array(this.micAnalyser.frequencyBinCount);
      this.micSource.connect(this.micAnalyser);
    } catch {
      // Optional visual analyser in browser STT mode; ignore quietly so SpeechRecognition still works.
    }
  }

  _stopPcmPipeline() {
    if (this.workletNode) {
      try { this.workletNode.port.onmessage = null; this.workletNode.disconnect(); } catch {}
      this.workletNode = null;
    }
    if (this.scriptNode) {
      try { this.scriptNode.onaudioprocess = null; this.scriptNode.disconnect(); } catch {}
      this.scriptNode = null;
    }
    if (this.silentGain) {
      try { this.silentGain.disconnect(); } catch {}
      this.silentGain = null;
    }
    this.hasWorklet = false;
  }

  _startBrowserSpeechRecognition() {
    if (this.speechRec || this.muted || this.speechRecPermDenied) return;
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) {
      this.browserSttActive = false;
      this.showError({
        title: 'Browser Speech API Unavailable',
        message: 'This browser does not support Web Speech API transcription. You can still type messages directly, or add a Gemini key to enable Gemini Audio STT.',
        warn: true,
        code: 'browser_stt_unavailable',
      });
      return;
    }

    try {
      const rec = new SR();
      rec.continuous = true;
      rec.interimResults = true;
      rec.lang = normalizeBcp47(this.sttLanguage);

      rec.onstart = () => {
        this.browserSttActive = true;
      };

      rec.onresult = (event) => {
        if (this.muted || !this.isActive) return;
        let interim = '';
        let finalText = '';
        for (let i = event.resultIndex; i < event.results.length; i += 1) {
          const res = event.results[i];
          const txt = res && res[0] ? String(res[0].transcript || '') : '';
          if (res.isFinal) finalText += txt;
          else interim += txt;
        }

        const cleanInterim = interim.trim();
        const cleanFinal = finalText.trim();

        // Echo-guarded barge-in cutoff when user speaks over TTS in browser STT mode
        if (this.agentState === 'speaking' || this.activeSources.size > 0) {
          const elapsedMs = this.lastPlaybackStartedAt > 0 ? performance.now() - this.lastPlaybackStartedAt : 9999;
          const candidate = cleanFinal || cleanInterim;
          const normCandidate = candidate.toLowerCase().replace(/[^a-z0-9\s]/g, '').trim();
          const normAssistant = String(this.lastAssistantSpokenText || '').toLowerCase().replace(/[^a-z0-9\s]/g, ' ').trim();
          const isEcho = normCandidate.length > 0 && normAssistant.includes(normCandidate);
          const interimWords = cleanInterim ? cleanInterim.split(/\s+/).filter(Boolean).length : 0;
          const strongSpeech =
            (cleanFinal.length >= 4 && !isEcho) ||
            (cleanInterim.length >= 6 && interimWords >= 2 && !isEcho);
          if (elapsedMs >= 450 && strongSpeech) {
            this.triggerCutoff('barge_in');
          } else {
            return; // Suppress speaker feedback echo during playback
          }
        }

        if (cleanInterim) {
          this.lastUserTranscript = cleanInterim;
          this.store.addOrUpdateUserTranscript(cleanInterim, false, this.activeTurnId);
          this._setCaption(cleanInterim, true);
          if (!this.directMode) {
            this._sendJson({ type: 'client_transcript', text: cleanInterim, is_final: false });
          }
        }

        if (cleanFinal && cleanFinal !== this.lastSpeechRecFinal) {
          this.lastSpeechRecFinal = cleanFinal;
          this.lastUserTranscript = cleanFinal;
          this.lastUtteranceAt = performance.now();
          this.awaitingFirstAudio = true;
          this.store.addOrUpdateUserTranscript(cleanFinal, true, this.activeTurnId);
          this._setCaption(cleanFinal, true);
          if (this.directMode) {
            this._directSubmitTurn(cleanFinal);
          } else {
            this._sendJson({ type: 'client_transcript', text: cleanFinal, is_final: true });
          }
          setTimeout(() => {
            if (this.lastSpeechRecFinal === cleanFinal) this.lastSpeechRecFinal = '';
          }, 1200);
        }
      };

      rec.onerror = (ev) => {
        const err = ev?.error || '';
        if (err === 'no-speech' || err === 'aborted') {
          // Expected during quiet pauses or intentional stop; do not spam error banners.
          return;
        }
        console.warn('[EvoVoice] SpeechRecognition error:', err);
        if (err === 'not-allowed' || err === 'service-not-allowed') {
          this.speechRecPermDenied = true;
          this.browserSttActive = false;
          this.showError({
            title: 'Microphone Permission Denied',
            message: 'Allow microphone access in your browser site settings for Browser Speech STT. Typed chat inside Voice Mode still works immediately.',
            warn: true,
            code: 'mic_permission_denied',
            actions: [
              {
                label: 'Retry Mic',
                onClick: () => {
                  this.speechRecPermDenied = false;
                  this.clearError();
                  this._startBrowserSpeechRecognition();
                },
              },
            ],
          });
        } else if (err === 'audio-capture') {
          this.browserSttActive = false;
          // Release duplicate visual analyser stream on Windows/Chrome mic contention, then retry once.
          if (this.micStream && !this.workletNode && !this.scriptNode) {
            this._stopMicStreamOnly();
            setTimeout(() => {
              if (this.isActive && !this.muted && this.sttResolved === 'browser' && !this.speechRecPermDenied) {
                this._startBrowserSpeechRecognition();
              }
            }, 300);
            return;
          }
          this.showError({
            title: 'Microphone Capture Unavailable',
            message: 'Browser Speech could not capture your microphone. Check that no other app holds it exclusively, or switch to Gemini Audio STT.',
            warn: true,
            code: 'mic_audio_capture',
            actions: [
              { label: 'Retry Mic', onClick: () => { this.clearError(); this._startBrowserSpeechRecognition(); } },
              ...(this.hasGeminiKey ? [{ label: 'Switch to Gemini STT', onClick: () => this.switchSttProviderLive('gemini') }] : []),
            ],
          });
        } else if (err === 'network' || err === 'language-not-supported') {
          this.browserSttActive = false;
          this.showError({
            title: err === 'network' ? 'Speech Service Unreachable' : 'Language Not Supported',
            message:
              err === 'network'
                ? 'Browser Speech Recognition could not reach its speech service. Try again or switch to Gemini Audio STT.'
                : `Browser Speech does not support "${this.sttLanguage}". Update STT Language in Settings or switch to Gemini Audio STT.`,
            warn: true,
            code: `browser_stt_${err}`,
            actions: [
              ...(this.hasGeminiKey ? [{ label: 'Switch to Gemini STT', onClick: () => this.switchSttProviderLive('gemini') }] : []),
            ],
          });
        }
      };

      rec.onend = () => {
        this.browserSttActive = false;
        if (this.speechRec === rec) this.speechRec = null;
        if (this.isActive && !this.muted && this.sttResolved === 'browser' && !this.speechRecPermDenied) {
          clearTimeout(this.speechRecRestartTimer);
          this.speechRecRestartTimer = setTimeout(() => {
            if (this.isActive && !this.muted && this.sttResolved === 'browser') {
              this._startBrowserSpeechRecognition();
            }
          }, 250);
        }
      };

      this.speechRec = rec;
      rec.start();
    } catch (err) {
      this.browserSttActive = false;
      console.warn('[EvoVoice] Failed to start Browser SpeechRecognition:', err);
      this.showError({
        title: 'Voice Input Could Not Start',
        message: `Browser SpeechRecognition failed to start (${err?.message || err}).`,
        warn: true,
        code: 'browser_stt_start_error',
        actions: [
          { label: 'Retry', onClick: () => { this.clearError(); this._startBrowserSpeechRecognition(); } },
          ...(this.hasGeminiKey ? [{ label: 'Switch to Gemini STT', onClick: () => this.switchSttProviderLive('gemini') }] : []),
        ],
      });
    }
  }

  _stopBrowserSpeechRecognition() {
    clearTimeout(this.speechRecRestartTimer);
    this.speechRecRestartTimer = null;
    this.browserSttActive = false;
    if (this.speechRec) {
      const rec = this.speechRec;
      this.speechRec = null;
      try {
        rec.onresult = null;
        rec.onerror = null;
        rec.onend = null;
        rec.stop();
      } catch {
        // Ignore already-stopped recognition.
      }
    }
  }

  toggleToneDrawer(open) {
    const next = open === undefined ? !this.dom.toneDrawer.classList.contains('is-open') : Boolean(open);
    this.dom.toneBackdrop.classList.toggle('is-open', next);
    this.dom.toneDrawer.classList.toggle('is-open', next);
  }

  /* --- Audio Engine Setup --- */
  async _ensureAudioContext() {
    if (!this.audioCtx || this.audioCtx.state === 'closed') {
      const AC = window.AudioContext || window.webkitAudioContext;
      this.audioCtx = new AC();
      this.ttsGain = this.audioCtx.createGain();
      this.ttsGain.gain.value = 1;
      this.ttsAnalyser = this.audioCtx.createAnalyser();
      this.ttsAnalyser.fftSize = 256;
      this.ttsAnalyser.smoothingTimeConstant = 0.75;
      this.ttsTimeData = new Uint8Array(this.ttsAnalyser.frequencyBinCount);
      this.ttsGain.connect(this.ttsAnalyser);
      this.ttsAnalyser.connect(this.audioCtx.destination);
    }
    if (this.audioCtx.state === 'suspended') {
      await this.audioCtx.resume().catch(() => {});
      if (this.audioCtx.state === 'suspended' && !this.audioCtxNoticeShown && this.isOpen) {
        this.audioCtxNoticeShown = true;
        this.showError({
          title: 'Audio Playback Paused',
          message: 'Your browser blocked autoplay until you interact with the page.',
          warn: true,
          code: 'audio_ctx_suspended',
          actions: [
            {
              label: 'Tap to Enable Audio',
              onClick: async () => {
                await this.audioCtx?.resume().catch(() => {});
                if (this.audioCtx?.state === 'running') {
                  this.audioCtxNoticeShown = false;
                  this.clearError();
                }
              },
            },
          ],
        });
      }
    } else if (this.audioCtx.state === 'running' && this.errorCode === 'audio_ctx_suspended') {
      this.audioCtxNoticeShown = false;
      this.clearError();
    }
  }

  async _startMicrophone() {
    await this._ensureAudioContext();

    if (this.sttResolved === 'browser') {
      await this._startMicAnalyserOnly();
      this._startBrowserSpeechRecognition();
      return true;
    }

    if (this.workletNode || this.scriptNode) {
      return true;
    }

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      this.showError({
        title: 'Microphone Unavailable',
        message: 'This browser does not expose microphone capture. You can still type messages and hear voice replies.',
        warn: true,
        code: 'mic_unavailable',
      });
      return false;
    }

    try {
      // Reuse existing micStream if _startMicAnalyserOnly() already acquired it during mode switch
      if (!this.micStream) {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
          },
        });
        this.micStream = stream;
      }
      if (!this.micSource) {
        this.micSource = this.audioCtx.createMediaStreamSource(this.micStream);
      }
      if (!this.micAnalyser) {
        this.micAnalyser = this.audioCtx.createAnalyser();
        this.micAnalyser.fftSize = 256;
        this.micAnalyser.smoothingTimeConstant = 0.75;
        this.micTimeData = new Uint8Array(this.micAnalyser.frequencyBinCount);
        this.micSource.connect(this.micAnalyser);
      }

      // Load AudioWorklet processor (16kHz mono PCM16, 30ms frames)
      if (this.audioCtx.audioWorklet && typeof AudioWorkletNode !== 'undefined') {
        try {
          await this.audioCtx.audioWorklet.addModule('/voice-worklet.js');
          this.workletNode = new AudioWorkletNode(this.audioCtx, 'pcm16-downsampler', {
            processorOptions: { targetSampleRate: 16000, frameSamples: 480 },
          });
          this.workletNode.port.onmessage = (event) => this._handleMicFrame(event.data);
          this.workletNode.port.postMessage({ type: 'setMuted', muted: this.muted });
          this.micSource.connect(this.workletNode);
          // Connect to silent gain to keep AudioWorklet pull graph active without mic feedback
          this.silentGain = this.audioCtx.createGain();
          this.silentGain.gain.value = 0;
          this.workletNode.connect(this.silentGain);
          this.silentGain.connect(this.audioCtx.destination);
          this.hasWorklet = true;
        } catch (workletErr) {
          console.warn('[EvoVoice] AudioWorklet blocked, falling back to ScriptProcessorNode:', workletErr);
          this.hasWorklet = false;
          this._startScriptProcessorFallback();
        }
      } else {
        console.warn('[EvoVoice] AudioWorklet unavailable, falling back to ScriptProcessorNode.');
        this.hasWorklet = false;
        this._startScriptProcessorFallback();
      }
      return true;
    } catch (err) {
      const denied = err && (err.name === 'NotAllowedError' || err.name === 'PermissionDeniedError');
      this.showError({
        title: denied ? 'Microphone Permission Denied' : 'Microphone Not Ready',
        message: denied
          ? 'Allow microphone access in your browser site settings to speak hands-free. Typed chat inside Voice Mode still works immediately.'
          : `Could not start microphone (${err?.message || 'unknown error'}). You can keep using text input while voice plays back.`,
        warn: true,
        code: denied ? 'mic_permission_denied' : 'mic_error',
        actions: [
          { label: 'Retry Mic', onClick: () => { this.clearError(); this._startMicrophone(); } },
        ],
      });
      return false;
    }
  }

  _startScriptProcessorFallback() {
    if (!this.audioCtx || !this.micSource) return;
    const node = this.audioCtx.createScriptProcessor(2048, 1, 1);
    const ratio = this.audioCtx.sampleRate / 16000;
    node.onaudioprocess = (e) => {
      if (this.muted) return;
      const input = e.inputBuffer.getChannelData(0);
      const outLen = Math.floor(input.length / ratio);
      const out = new Int16Array(outLen);
      let sumSq = 0;
      let zc = 0;
      let prev = 0;
      for (let i = 0; i < outLen; i += 1) {
        const s = clamp(input[Math.floor(i * ratio)] || 0, -1, 1);
        sumSq += s * s;
        if ((s >= 0 && prev < 0) || (s < 0 && prev >= 0)) zc += 1;
        prev = s;
        out[i] = s < 0 ? Math.round(s * 0x8000) : Math.round(s * 0x7fff);
      }
      this._handleMicFrame({
        type: 'pcm',
        buffer: out.buffer,
        samples: outLen,
        sampleRate: 16000,
        rms: Math.sqrt(sumSq / Math.max(1, outLen)),
        zcr: zc / Math.max(1, outLen),
      });
    };
    this.silentGain = this.audioCtx.createGain();
    this.silentGain.gain.value = 0;
    this.micSource.connect(node);
    node.connect(this.silentGain);
    this.silentGain.connect(this.audioCtx.destination);
    this.scriptNode = node;
  }

  _stopMicStreamOnly() {
    if (this.micSource) {
      try { this.micSource.disconnect(); } catch (err) { console.debug('[EvoVoice] micSource disconnect:', err?.message); }
      this.micSource = null;
    }
    if (this.micAnalyser) {
      try { this.micAnalyser.disconnect(); } catch (err) { console.debug('[EvoVoice] micAnalyser disconnect:', err?.message); }
      this.micAnalyser = null;
    }
    if (this.micStream) {
      for (const t of this.micStream.getTracks()) t.stop();
      this.micStream = null;
    }
  }

  _stopMicrophone() {
    this._stopBrowserSpeechRecognition();
    this._stopPcmPipeline();
    this._stopMicStreamOnly();
  }

  _handleMicFrame(msg) {
    if (!msg || msg.type !== 'pcm' || this.muted || this.sttResolved === 'browser') return;

    // 1. Send raw 16kHz mono PCM16 bytes over WS (no 4-byte prefix client->server)
    if (this.ws && this.ws.readyState === WebSocket.OPEN && msg.buffer) {
      this.ws.send(msg.buffer);
    }

    // 2. Calibrated RMS + Zero-Crossing VAD detector with semantic pause awareness
    const rms = Number(msg.rms) || 0;
    const zcr = Number(msg.zcr) || 0;
    const speechBand = zcr > 0.008 && zcr < 0.48;
    const startThreshold = Math.max(0.02, this.noiseFloor * 3.2);
    const isPlaybackActive = this.agentState === 'speaking' || this.activeSources.size > 0;
    const bargeThreshold = Math.max(0.08, this.noiseFloor * 6.5);
    const playbackElapsedMs = this.lastPlaybackStartedAt > 0 ? performance.now() - this.lastPlaybackStartedAt : 9999;

    if (!this.vadSpeaking) {
      // Slowly adapt noise floor during quiet frames
      this.noiseFloor = clamp(this.noiseFloor * 0.96 + Math.min(rms, 0.025) * 0.04, 0.003, 0.02);
    }

    const active = isPlaybackActive
      ? playbackElapsedMs >= 400 && rms > bargeThreshold && speechBand
      : rms > startThreshold && speechBand;

    if (active) {
      this.vadSpeechFrames += 1;
      this.vadSilenceStartedAt = 0;

      // Echo-safe zero-latency barge-in when speaking and user talks over TTS (~180ms sustained)
      if (isPlaybackActive && this.vadSpeechFrames >= 6) {
        this.triggerCutoff('barge_in');
        this.vadSpeaking = true;
      } else if (!this.vadSpeaking && !isPlaybackActive && this.vadSpeechFrames >= 2) {
        this.vadSpeaking = true;
        if (this.agentState === 'idle') this._setAgentState('listening');
      }
    } else if (this.vadSpeaking) {
      this.vadSpeechFrames = 0;
      const now = performance.now();
      if (!this.vadSilenceStartedAt) {
        this.vadSilenceStartedAt = now;
      } else {
        const pauseWindowMs = this._getSemanticPauseWindowMs(this.lastUserTranscript);
        if (now - this.vadSilenceStartedAt >= pauseWindowMs) {
          this.vadSpeaking = false;
          this.vadSilenceStartedAt = 0;
        }
      }
    } else {
      this.vadSpeechFrames = 0;
    }
  }

  _getSemanticPauseWindowMs(text) {
    const trimmed = String(text || '').trim();
    if (!trimmed) return 900;
    if (COMPLETE_END_RE.test(trimmed)) return 550;
    if (INCOMPLETE_END_RE.test(trimmed)) return 1100;
    return trimmed.split(/\s+/).length < 4 ? 1050 : 750;
  }

  /* --- 60fps Audio-Reactive Logo Engine --- */
  _ensureRafLoop() {
    if (this.rafId !== null) return;
    this.lastFrameTime = performance.now();
    const tick = (now) => {
      const dt = (now - this.lastFrameTime) / 1000;
      this.lastFrameTime = now;

      // 1. Sample real AnalyserNode RMS energy (decoupled from playback errors via try/catch)
      let rms = 0;
      try {
        if (this.agentState === 'speaking' && this.directMode) {
          rms = this.directPulseRms > 0 ? this.directPulseRms : 0.08 + 0.07 * Math.abs(Math.sin(now / 110));
        } else if (this.agentState === 'speaking' && this.ttsAnalyser && this.ttsTimeData) {
          this.ttsAnalyser.getByteTimeDomainData(this.ttsTimeData);
          let sum = 0;
          for (let i = 0; i < this.ttsTimeData.length; i += 1) {
            const norm = (this.ttsTimeData[i] - 128) / 128;
            sum += norm * norm;
          }
          rms = Math.sqrt(sum / this.ttsTimeData.length);
        } else if (
          (this.agentState === 'listening' || this.agentState === 'idle') &&
          !this.muted &&
          this.micAnalyser &&
          this.micTimeData
        ) {
          this.micAnalyser.getByteTimeDomainData(this.micTimeData);
          let sum = 0;
          for (let i = 0; i < this.micTimeData.length; i += 1) {
            const norm = (this.micTimeData[i] - 128) / 128;
            sum += norm * norm;
          }
          rms = Math.sqrt(sum / this.micTimeData.length);
        }
      } catch {
        rms = 0;
      }

      this.lastRms = rms;
      const smoothing = this.agentState === 'speaking' ? 0.34 : 0.24;
      this.smoothRms = this.smoothRms + (rms - this.smoothRms) * smoothing;

      // 2. Compute logo scale & ring energies per state
      let targetScale = this._computeTargetScale(now);
      if (this.agentState === 'interrupted' && now < this.interruptedFlashUntil) {
        targetScale = 0.88;
      }
      this.logoScale = targetScale;

      const energy = clamp(this.smoothRms * 3.8, 0, 1);
      const scrubProgress = this.scrubActive || this.springAnimating ? this.scrubSpring.value : (this.isMinimized ? 1 : 0);

      // Update spring morph animation if active
      if (this.springAnimating) {
        const val = this.scrubSpring.step(dt);
        this._applyScrubVisuals(val);
        if (this.scrubSpring.isSettled(0.004)) {
          this.springAnimating = false;
          const finalP = this.scrubSpring.target;
          this.scrubSpring.snap(finalP);
          this.dom.overlay.classList.remove('is-scrubbing');
          if (this._targetMinimizeOnSettle) {
            this.isMinimized = true;
            this.dom.overlay.classList.add('is-minimized');
            this.dom.minibar.classList.add('is-visible');
            this.dom.overlay.style.setProperty('--evo-sheet-y', '0px');
            this.dom.overlay.style.setProperty('--evo-scrub-opacity', '1');
            this.dom.orbField.style.transform = '';
          } else {
            this.isMinimized = false;
            this.dom.overlay.classList.remove('is-minimized');
            this.dom.minibar.classList.remove('is-visible');
            this.dom.overlay.style.setProperty('--evo-sheet-y', '0px');
            this.dom.overlay.style.setProperty('--evo-scrub-opacity', '1');
          }
        }
      }

      // Apply live RMS visuals to orb & concentric rings
      if (!this.scrubActive && !this.springAnimating) {
        const scrubScale = this.isMinimized ? 0.28 : 1;
        this.dom.orbField.style.transform = `scale(${(targetScale * scrubScale).toFixed(4)})`;
      }

      const ring1Scale = 1 + energy * 0.24;
      const ring2Scale = 1 + energy * 0.34;
      const ring3Scale = 1 + energy * 0.44;
      const glowScale = 1 + energy * 0.38;
      const idleAlpha = 0.14 + Math.sin(now / 1500) * 0.05;
      const ringAlpha = this.agentState === 'idle' ? idleAlpha : 0.18 + energy * 0.6;

      this.dom.overlay.style.setProperty('--evo-glow-scale', glowScale.toFixed(4));
      this.dom.overlay.style.setProperty('--evo-glow-alpha', clamp(0.18 + energy * 0.68, 0.15, 0.92).toFixed(3));
      this.dom.overlay.style.setProperty('--evo-ring1-scale', ring1Scale.toFixed(4));
      this.dom.overlay.style.setProperty('--evo-ring1-alpha', clamp(ringAlpha * 1.1, 0.1, 0.88).toFixed(3));
      this.dom.overlay.style.setProperty('--evo-ring2-scale', ring2Scale.toFixed(4));
      this.dom.overlay.style.setProperty('--evo-ring2-alpha', clamp(ringAlpha * 0.72, 0.08, 0.64).toFixed(3));
      this.dom.overlay.style.setProperty('--evo-ring3-scale', ring3Scale.toFixed(4));
      this.dom.overlay.style.setProperty('--evo-ring3-alpha', clamp(ringAlpha * 0.44, 0.05, 0.42).toFixed(3));

      // Mirror RMS pulse on minimized top docked mini-orb
      if (this.isMinimized && this.dom.minibarOrb) {
        const miniScale = clamp(1 + (targetScale - 1) * 0.65, 0.95, 1.2);
        this.dom.minibarOrb.style.transform = `scale(${miniScale.toFixed(3)})`;
      }

      // Stop loop cleanly if overlay closed & not active/animating
      if (!this.isOpen && !this.isActive && !this.springAnimating && !this.scrubActive) {
        this.rafId = null;
        return;
      }

      void scrubProgress;
      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  _computeTargetScale(now = performance.now()) {
    if (this.reducedMotion) return 1.0;
    const energy = clamp(this.smoothRms * 3.8, 0, 1);

    if (this.agentState === 'interrupted') {
      return now < this.interruptedFlashUntil ? 0.88 : 1.0;
    }
    if (this.agentState === 'speaking') {
      // Sharp 60fps RMS-synced pulse mapped cleanly to 1.00 - 1.28
      return clamp(1.0 + energy * 0.28, 1.0, 1.28);
    }
    if (this.agentState === 'listening') {
      // Inner ripple reacts to mic RMS (1.00 - 1.20)
      const gentle = 0.015 * (0.5 + 0.5 * Math.sin(now / 700));
      return clamp(1.0 + gentle + energy * 0.20, 1.0, 1.28);
    }
    if (this.agentState === 'thinking' || this.agentState === 'tool_running') {
      // Subtle amber-teal pulse (1.01 - 1.07)
      return 1.04 + 0.03 * Math.sin(now / 420);
    }
    // Idle: slow 3s breathing 1.00 - 1.05
    return 1.025 + 0.025 * Math.sin((now / 3000) * Math.PI * 2);
  }

  _stopRafLoop() {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  _isCancelledTurn(turnId) {
    return this.cancelledTurnId >= 0 && turnId != null && turnId <= this.cancelledTurnId;
  }

  /* --- Streaming TTS Audio Playback (4-byte big-endian uint32 turn_id prefix) --- */
  _handleBinaryAudioFrame(arrayBuffer) {
    if (!(arrayBuffer instanceof ArrayBuffer) || arrayBuffer.byteLength <= 4) return;
    const view = new DataView(arrayBuffer);
    const chunkTurnId = view.getUint32(0, false); // big-endian uint32

    // Drop ONLY explicitly cancelled turns so counter drift can never blackhole audio
    if (this._isCancelledTurn(chunkTurnId)) {
      this.droppedStaleChunks += 1;
      return;
    }
    if (chunkTurnId > this.activeTurnId) {
      this.activeTurnId = chunkTurnId;
    }

    if (this.awaitingFirstAudio && this.lastUtteranceAt > 0) {
      this.lastTtfaMs = Math.round(performance.now() - this.lastUtteranceAt);
      this.awaitingFirstAudio = false;
    }

    const payload = arrayBuffer.slice(4);
    const meta =
      this.lastAudioMeta && (this.lastAudioMeta.turn_id == null || this.lastAudioMeta.turn_id === chunkTurnId)
        ? this.lastAudioMeta
        : {};
    const mime = String(meta.mime_type || meta.mime || meta.codec || meta.format || '').toLowerCase();
    const isPcm16 =
      mime.includes('pcm') || mime.includes('l16') || mime.includes('s16le');

    if (isPcm16) {
      this._schedulePcm16Chunk(payload, Number(meta.sample_rate) || 24000, chunkTurnId);
    } else {
      this._enqueueEncodedChunk(payload, chunkTurnId);
    }
  }

  _schedulePcm16Chunk(pcmBuffer, sampleRate, chunkTurnId) {
    if (this._isCancelledTurn(chunkTurnId) || !this.audioCtx || !this.ttsGain) return;
    const int16 = new Int16Array(pcmBuffer);
    if (!int16.length) return;

    const audioBuffer = this.audioCtx.createBuffer(1, int16.length, sampleRate);
    const ch = audioBuffer.getChannelData(0);
    for (let i = 0; i < int16.length; i += 1) {
      ch[i] = int16[i] / 0x8000;
    }
    this._playDecodedBuffer(audioBuffer, chunkTurnId);
  }

  _enqueueEncodedChunk(arrayBuffer, chunkTurnId) {
    const metaAtEnqueue =
      this.lastAudioMeta && (this.lastAudioMeta.turn_id == null || this.lastAudioMeta.turn_id === chunkTurnId)
        ? { ...this.lastAudioMeta }
        : {};
    this.decodePendingCount += 1;
    this.decodeChain = this.decodeChain
      .then(async () => {
        if (this._isCancelledTurn(chunkTurnId)) {
          this.droppedStaleChunks += 1;
          return;
        }
        await this._ensureAudioContext();
        if (this.pendingEncodedTurnId !== chunkTurnId || metaAtEnqueue.complete_clause === true) {
          this.pendingEncodedChunks = [];
          this.pendingEncodedTurnId = chunkTurnId;
        }
        this.pendingEncodedChunks.push(new Uint8Array(arrayBuffer));

        const combined = this._concatUint8Arrays(this.pendingEncodedChunks);
        let decodeTimer = null;
        try {
          if (this.audioCtx && this.audioCtx.state === 'suspended') {
            await this.audioCtx.resume().catch(() => {});
          }
          const decodePromise = this.audioCtx.decodeAudioData(combined.buffer.slice(0));
          const timeoutPromise = new Promise((_, reject) => {
            decodeTimer = setTimeout(() => reject(new Error('Audio decode timed out after 4s')), 4000);
          });
          const decoded = await Promise.race([decodePromise, timeoutPromise]);
          this.pendingEncodedChunks = [];
          if (this._isCancelledTurn(chunkTurnId)) {
            this.droppedStaleChunks += 1;
            return;
          }
          await this._playDecodedBuffer(decoded, chunkTurnId);
        } catch (err) {
          const errText = String(err?.message || err);
          this.lastDecodeError = errText;
          console.warn('[EvoVoice] decodeAudioData failed:', err);
          // Drop corrupted frame so queue never stalls or freezes isSpeakingPlayback
          if (metaAtEnqueue.complete_clause === true || /timed out/i.test(errText)) {
            this.pendingEncodedChunks = [];
            this.showError({
              title: 'Audio Decode Error',
              message: `Skipped corrupted audio chunk (${errText}).`,
              warn: true,
              code: 'audio_decode_error',
            });
          }
        } finally {
          clearTimeout(decodeTimer);
        }
      })
      .catch((err) => {
        console.warn('[EvoVoice] decode chain error:', err);
      })
      .finally(() => {
        this.decodePendingCount = Math.max(0, this.decodePendingCount - 1);
        if (this.activeSources.size === 0 && this.decodePendingCount === 0 && this._deferredListening) {
          this._deferredListening = false;
          this.isSpeakingPlayback = false;
          this.store.finalizeAssistant();
          this._setAgentState('listening');
        }
      });
  }

  _concatUint8Arrays(parts) {
    let total = 0;
    for (const p of parts) total += p.byteLength;
    const out = new Uint8Array(total);
    let offset = 0;
    for (const p of parts) {
      out.set(p, offset);
      offset += p.byteLength;
    }
    return out;
  }

  async _playDecodedBuffer(audioBuffer, chunkTurnId) {
    if (this._isCancelledTurn(chunkTurnId)) return;
    await this._ensureAudioContext();
    if (this.audioCtx && this.audioCtx.state === 'suspended') {
      await this.audioCtx.resume().catch(() => {});
    }
    if (this._isCancelledTurn(chunkTurnId) || !this.audioCtx || !this.ttsGain) return;

    const src = this.audioCtx.createBufferSource();
    src.buffer = audioBuffer;
    src.connect(this.ttsGain);

    const now = this.audioCtx.currentTime;
    const startAt = Math.max(now + 0.02, this.nextPlayTime);
    this.nextPlayTime = startAt + audioBuffer.duration;
    if (!this.isSpeakingPlayback) {
      this.isSpeakingPlayback = true;
      this.lastPlaybackStartedAt = performance.now();
    }
    this.activeSources.add(src);
    if (this.agentState !== 'speaking' && this.agentState !== 'interrupted') {
      this._setAgentState('speaking');
    }

    let cleaned = false;
    let safetyTimer = null;
    const finishSource = () => {
      if (cleaned) return;
      cleaned = true;
      clearTimeout(safetyTimer);
      this.activeSources.delete(src);
      this.audioPlayEnds += 1;
      try { src.disconnect(); } catch {}
      if (this.activeSources.size === 0 && this.decodePendingCount === 0) {
        this.isSpeakingPlayback = false;
        if (this._deferredListening) {
          this._deferredListening = false;
          this.store.finalizeAssistant();
          this._setAgentState('listening');
        }
      }
    };

    src.onended = finishSource;
    const maxPlaybackMs = Math.max(Math.ceil(audioBuffer.duration * 1000) + 2500, 4000);
    safetyTimer = setTimeout(() => {
      try { src.stop(0); } catch {}
      finishSource();
    }, maxPlaybackMs);

    try {
      src.start(startAt);
      this.audioPlayStarts += 1;
    } catch (err) {
      finishSource();
      this.lastDecodeError = String(err?.message || err);
      console.warn('[EvoVoice] AudioBufferSourceNode.start failed:', err);
    }
  }

  _stopAllPlayback() {
    for (const src of this.activeSources) {
      try {
        src.onended = null;
        src.stop(0);
        src.disconnect();
      } catch {
        // Ignore already-stopped nodes.
      }
    }
    this.activeSources.clear();
    this.pendingEncodedChunks = [];
    this.pendingEncodedTurnId = null;
    this.nextPlayTime = 0;
    this.isSpeakingPlayback = false;
    this._deferredListening = false;
  }

  _resetSessionTurnState() {
    this.activeTurnId = 0;
    this.cancelledTurnId = -1;
    this.pendingEncodedChunks = [];
    this.pendingEncodedTurnId = null;
    this.lastAudioMeta = null;
    this.lastTtfaMs = null;
    this.droppedStaleChunks = 0;
    this.awaitingFirstAudio = false;
    this.isSpeakingPlayback = false;
    this.lastPlaybackStartedAt = 0;
    this._deferredListening = false;
    this.decodePendingCount = 0;
    this.lastDecodeError = null;
    this.lastAssistantSpokenText = '';
    this.audioCtxNoticeShown = false;
  }

  /* --- Gateway Health Check & WebSocket Lifecycle --- */
  async _fetchConfigAndHealth() {
    let cfg = null;
    try {
      const cfgRes = await fetch('/api/voice/config', { cache: 'no-store' });
      if (cfgRes.ok) {
        cfg = await cfgRes.json();
      } else {
        console.warn('[EvoVoice] /api/voice/config returned HTTP', cfgRes.status);
      }
    } catch (err) {
      console.warn('[EvoVoice] Failed to fetch /api/voice/config:', err?.message || err);
      cfg = null;
    }

    const rawGatewayUrl = String(cfg?.voice_gateway_url || '').trim().replace(/\/+$/, '');
    const isRemoteHost = !['localhost', '127.0.0.1', '::1', ''].includes(window.location.hostname);
    const pointsToLocalhost = /^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?(\/|$)/i.test(rawGatewayUrl);
    const useDirectMode =
      cfg?.mode === 'serverless_direct' ||
      cfg?.gateway_configured === false ||
      !rawGatewayUrl ||
      (isRemoteHost && pointsToLocalhost);

    if (useDirectMode) {
      this.directMode = true;
      this.gatewayConfig = { ...(cfg || {}), voice_gateway_url: '', ws_url: '', mode: 'serverless_direct' };
      if (cfg?.tone_presets_default && TONE_PRESETS.some((t) => t.id === cfg.tone_presets_default)) {
        this.tone = cfg.tone_presets_default;
        this._syncToneUi();
      }
      if (cfg?.llm) {
        this.llmProvider = cfg.llm.provider || this.llmProvider;
        this.llmModel = cfg.llm.model || this.llmModel;
      }
      this.sttProvider = 'browser';
      this.sttResolved = 'browser';
      this.sttLanguage = cfg?.stt?.sttLanguage || 'en';
      this.ttsProvider = 'browser_speech';
      this.gatewayHealthy = true;
      this.missingEnvVars = [];
      this._syncStackUi();
      this.dom.stackChipText.textContent = 'STT: Browser · TTS: Speech';
      this._setGatewayStatus('ok', 'Live · Direct');
      this.clearError();
      return { ok: true, direct: true };
    }

    this.directMode = false;
    const gatewayUrl = rawGatewayUrl;
    const wsBase = (cfg?.ws_url || gatewayUrl.replace(/^http/i, 'ws') + '/ws/voice').replace(/\/+$/, '');
    this.gatewayConfig = {
      ...(cfg || {}),
      voice_gateway_url: gatewayUrl,
      ws_url: wsBase,
    };
    if (cfg?.tone_presets_default && TONE_PRESETS.some((t) => t.id === cfg.tone_presets_default)) {
      this.tone = cfg.tone_presets_default;
      this._syncToneUi();
    }

    // Read independent LLM / STT / TTS config from EvoHarness
    if (cfg?.llm) {
      this.llmProvider = cfg.llm.provider || this.llmProvider;
      this.llmModel = cfg.llm.model || this.llmModel;
    } else if (cfg?.active_provider) {
      this.llmProvider = cfg.active_provider;
      this.llmModel = cfg.active_model || this.llmModel;
    }
    if (cfg?.stt) {
      this.sttProvider = cfg.stt.provider || 'auto';
      this.hasGeminiKey = Boolean(cfg.stt.hasGeminiKey);
      this.sttBaseUrl = cfg.stt.sttBaseUrl || '';
      this.sttModel = cfg.stt.sttModel || '';
      this.sttLanguage = cfg.stt.sttLanguage || 'en';
      this.sttResolved = cfg.stt.resolvedProvider || this._resolveSttLocally(this.sttProvider, this.hasGeminiKey);
    }
    if (cfg?.tts) {
      this.ttsProvider = cfg.tts.provider || 'edge_tts';
      this.ttsVoice = cfg.tts.ttsVoice || '';
    }
    this._syncStackUi();

    // Health check with strict timeout
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3500);
    try {
      const healthRes = await fetch(`${gatewayUrl}/health`, {
        signal: controller.signal,
        cache: 'no-store',
      });
      clearTimeout(timer);
      if (!healthRes.ok) throw new Error(`HTTP ${healthRes.status}`);
      const health = await healthRes.json();
      this.gatewayHealthy = health.status === 'ok' || health.status === 'healthy' || health.status === 'degraded';

      // Sync gateway-resolved STT/TTS/LLM state
      if (health.stt_provider) this.sttProvider = health.stt_provider;
      if (health.has_gemini_key !== undefined) this.hasGeminiKey = Boolean(health.has_gemini_key);
      if (health.stt_resolved) this.sttResolved = health.stt_resolved;
      else this.sttResolved = this._resolveSttLocally(this.sttProvider, this.hasGeminiKey);
      if (health.tts_engine) this.ttsProvider = health.tts_engine;
      if (health.llm_provider) this.llmProvider = health.llm_provider;
      if (health.llm_model) this.llmModel = health.llm_model;
      this._syncStackUi();

      // HARD GUARDRAIL: Never nag for external STT keys when Gemini or Browser STT is active
      const rawMissing = Array.isArray(health.missing_env_vars) ? health.missing_env_vars : [];
      const externalSttSelected = isExternalSttProvider(this.sttResolved);
      this.missingEnvVars = rawMissing.filter((v) => {
        const up = String(v || '').toUpperCase();
        if (!externalSttSelected && (up.includes('DEEPGRAM') || up.includes('ASSEMBLY') || up.includes('STT'))) {
          return false;
        }
        return true;
      });

      const hasLlmKey = cfg?.llm ? Boolean(cfg.llm.hasKey) : Boolean(cfg?.has_llm_key);
      if (externalSttSelected && this.missingEnvVars.some((v) => /DEEPGRAM|GROQ|OPENAI|STT/i.test(String(v)))) {
        this._setGatewayStatus('warn', 'STT key needed');
        this.showError({
          title: `Missing Key for ${STT_LABELS[this.sttResolved] || this.sttResolved} STT`,
          message: `You explicitly selected ${STT_LABELS[this.sttResolved] || this.sttResolved} STT, which needs: ${this.missingEnvVars.join(', ')}. Switch STT to Auto, Gemini Audio, or Browser Speech for zero extra keys.`,
          warn: true,
          code: 'stt_missing_key',
        });
      } else if (this.missingEnvVars.length > 0 && !hasLlmKey) {
        this._setGatewayStatus('warn', 'Keys needed');
        this.showError({
          title: 'LLM Key Needed',
          message: `Configure an LLM provider in "API & LLM Keys" (Gemini, Claude, Grok, Groq, or a keyless Open-Source endpoint). Missing: ${this.missingEnvVars.join(', ')}.`,
          warn: true,
          code: 'llm_missing_key',
        });
      } else {
        this._setGatewayStatus('ok', `Live · ${TTS_LABELS[this.ttsProvider] || this.ttsProvider}`);
        this.clearError();
      }
      return { ok: true, health };
    } catch (err) {
      clearTimeout(timer);
      this.gatewayHealthy = false;
      this._setGatewayStatus('err', 'Gateway offline');
      this.showError({
        title: 'Voice Gateway Unreachable',
        message: `Could not reach ${gatewayUrl}/health (${err?.name === 'AbortError' ? 'timed out' : err?.message || 'connection refused'}). Start the FastAPI Voice Gateway and retry:`,
        command: 'cd voice_gateway && .venv\\Scripts\\uvicorn.exe voice_gateway:app --host 0.0.0.0 --port 8001',
        code: 'gateway_offline',
        actions: [
          { label: 'Retry Connection', onClick: () => { this.clearError(); this._connectSession(); } },
        ],
      });
      return { ok: false, error: err };
    }
  }

  async _connectSession() {
    if (this.wsConnecting) return;
    this.wsConnecting = true;
    this._setGatewayStatus('warn', 'Connecting…');

    const healthCheck = await this._fetchConfigAndHealth();
    if (!healthCheck.ok) {
      this.wsConnecting = false;
      return;
    }

    // Serverless Direct Mode (Vercel / no external FastAPI WS gateway configured)
    if (healthCheck.direct || this.directMode) {
      this.wsConnecting = false;
      this.isActive = true;
      this._resetSessionTurnState();
      this._updateTriggerState();
      this._setGatewayStatus('ok', 'Live · Direct');
      this._setAgentState('listening');
      this._syncCaptureMode();
      return;
    }

    const wsUrl = `${this.gatewayConfig.ws_url}/${encodeURIComponent(this.sessionId)}`;
    this.intentionalClose = false;
    this._clearReconnectTimers();
    this._closeSocket();

    try {
      const ws = new WebSocket(wsUrl);
      ws.binaryType = 'arraybuffer';
      this.ws = ws;

      ws.onopen = () => {
        this.wsConnecting = false;
        this.isActive = true;
        this.reconnectAttempts = 0;
        this.lastHeartbeatAt = Date.now();
        this._startHeartbeatWatchdog();
        this._resetSessionTurnState();
        this._updateTriggerState();
        this._setGatewayStatus('ok', 'Connected');
        this._setAgentState('listening');
        // Push initial tone + independent STT/TTS config cleanly
        this._sendJson({
          type: 'config_update',
          tone: this.tone,
          tone_preset: this.tone,
          stt_provider: this.sttProvider,
          stt_language: this.sttLanguage,
          tts_provider: this.ttsProvider,
          tts_voice: this.ttsVoice || '',
          muted: this.muted,
        });
        this._syncCaptureMode();
      };

      ws.onmessage = (event) => {
        this.lastHeartbeatAt = Date.now();
        if (event.data instanceof ArrayBuffer) {
          this._handleBinaryAudioFrame(event.data);
          return;
        }
        if (typeof event.data === 'string') {
          this._handleServerEvent(event.data);
        }
      };

      ws.onerror = () => {
        this.wsConnecting = false;
        this._setGatewayStatus('warn', 'Reconnecting…');
      };

      ws.onclose = (ev) => {
        this.wsConnecting = false;
        this._stopHeartbeatWatchdog();
        if (this.ws === ws) this.ws = null;
        this.isActive = false;
        this._updateTriggerState();
        if (!this.intentionalClose && this.isOpen && !this.directMode) {
          this._scheduleReconnect(ev.code, ev.reason);
        } else if (ev.code !== 1000 && this.isOpen) {
          this._setGatewayStatus('err', 'Disconnected');
          this.showError({
            title: 'Voice Connection Closed',
            message: `WebSocket closed (code ${ev.code}${ev.reason ? ': ' + ev.reason : ''}).`,
            actions: [
              { label: 'Reconnect', onClick: () => { this.clearError(); this._connectSession(); } },
            ],
          });
        }
      };
    } catch (err) {
      this.wsConnecting = false;
      this._setGatewayStatus('err', 'Connect failed');
      this.showError({
        title: 'WebSocket Failed',
        message: String(err?.message || err),
        actions: [{ label: 'Retry', onClick: () => this._connectSession() }],
      });
    }
  }

  _startHeartbeatWatchdog() {
    this._stopHeartbeatWatchdog();
    this.heartbeatWatchdog = setInterval(() => {
      if (!this.ws || this.ws.readyState !== WebSocket.OPEN || this.intentionalClose || this.directMode) return;
      const silentMs = Date.now() - (this.lastHeartbeatAt || Date.now());
      if (silentMs > 28000) {
        console.warn('[EvoVoice] Missed server heartbeat (>28s), forcing reconnect with same session_id');
        try { this.ws.close(4000, 'heartbeat_timeout'); } catch {}
      }
    }, 5000);
  }

  _stopHeartbeatWatchdog() {
    if (this.heartbeatWatchdog) {
      clearInterval(this.heartbeatWatchdog);
      this.heartbeatWatchdog = null;
    }
  }

  _clearReconnectTimers() {
    this._stopHeartbeatWatchdog();
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }

  _scheduleReconnect(code, reason) {
    if (this.reconnectTimer || this.intentionalClose || !this.isOpen) return;
    const delays = [500, 1000, 2000, 5000];
    const delayMs = delays[Math.min(this.reconnectAttempts, delays.length - 1)];
    this.reconnectAttempts += 1;
    this._setGatewayStatus('warn', `Reconnecting (${Math.round(delayMs / 100) / 10}s)…`);
    console.info(`[EvoVoice] Auto-reconnect attempt #${this.reconnectAttempts} in ${delayMs}ms (code=${code} reason=${reason || ''}, session=${this.sessionId})`);
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      if (!this.intentionalClose && this.isOpen && !this.ws) {
        this._connectSession();
      }
    }, delayMs);
  }

  _closeSocket() {
    if (this.ws) {
      const s = this.ws;
      this.ws = null;
      try {
        s.onopen = null;
        s.onmessage = null;
        s.onerror = null;
        s.onclose = null;
        s.close(1000, 'client_closed');
      } catch {}
    }
  }

  _sendJson(obj) {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(obj));
      return true;
    }
    return false;
  }

  _handleServerEvent(raw) {
    let msg;
    try {
      msg = JSON.parse(raw);
    } catch {
      return;
    }
    if (!msg || typeof msg !== 'object') return;
    const type = msg.type;

    switch (type) {
      case 'ping': {
        this.lastHeartbeatAt = Date.now();
        this._sendJson({ type: 'pong', ts: msg.ts || Date.now() });
        break;
      }

      case 'ui_action': {
        if (msg.action === 'navigate' && msg.view) {
          const b = window.__evoChatBridge;
          if (b && typeof b.activateView === 'function') {
            b.activateView(msg.view);
            if (msg.view !== 'chat') this.minimize();
          }
        }
        break;
      }

      case 'agent_state': {
        const next = msg.state || 'idle';
        const tool = msg.tool_name || msg.active_tool || msg.label || '';
        // Authoritatively sync turn_id when server begins a new turn or confirms interrupt
        if (typeof msg.turn_id === 'number') {
          if (next === 'interrupted') {
            this.cancelledTurnId = Math.max(this.cancelledTurnId, msg.turn_id);
            this.activeTurnId = Math.max(this.activeTurnId, msg.turn_id);
          } else if (next === 'thinking' && msg.turn_id > this.cancelledTurnId) {
            this.activeTurnId = msg.turn_id;
          }
        }
        if (next === 'listening' && (this.activeSources.size > 0 || this.decodePendingCount > 0)) {
          // Defer switching to listening until queued TTS audio finishes playing!
          this._deferredListening = true;
          break;
        }
        if (next === 'listening' && this.agentState === 'speaking') {
          this.store.finalizeAssistant();
        }
        if (next === 'interrupted') {
          this._deferredListening = false;
          this._stopAllPlayback();
        }
        if (next === 'thinking' || next === 'speaking') {
          this._deferredListening = false;
        }
        this._setAgentState(next, tool);
        break;
      }

      case 'transcript_delta': {
        const text = msg.text ?? msg.delta ?? msg.transcript ?? '';
        const isFinal = Boolean(msg.is_final ?? msg.final ?? false);
        const turnId = msg.turn_id ?? null;
        this.lastUserTranscript = text;
        this.store.addOrUpdateUserTranscript(text, isFinal, turnId);
        this._setCaption(text, true);
        if (isFinal) {
          this.lastAssistantSpokenText = '';
          this.lastUtteranceAt = performance.now();
          this.awaitingFirstAudio = true;
        }
        break;
      }

      case 'stt_status': {
        if (msg.status === 'transcribing') {
          this.dom.stateLabel.textContent = 'Transcribing…';
        } else if (msg.status === 'empty' && this.agentState === 'listening') {
          this.dom.stateLabel.textContent = STATE_LABELS.listening;
          if (!this.lastCaption) {
            this._setCaption('Didn’t catch that — speak a bit louder, type below, or switch to Browser STT.', false);
          }
        }
        break;
      }

      case 'assistant_text_delta': {
        const delta = msg.delta ?? msg.text ?? msg.content ?? '';
        const isFinal = Boolean(msg.is_final ?? msg.final ?? msg.done ?? false);
        const turnId = msg.turn_id ?? null;
        if (this._isCancelledTurn(turnId)) {
          return; // Ignore explicitly cancelled turn tokens
        }
        if (turnId != null && turnId >= this.activeTurnId) {
          this.activeTurnId = turnId;
        }
        if (delta) {
          this.lastAssistantSpokenText += String(delta);
          let full = this.lastAssistantSpokenText;
          try {
            const bridged = this.store.appendAssistantDelta(delta, turnId);
            if (bridged) full = bridged;
          } catch (err) {
            console.warn('[EvoVoice] Chat store delta update failed:', err);
          }
          this._setCaption(full, false);
        }
        if (isFinal) {
          try {
            this.store.finalizeAssistant(msg.final_text ?? null);
          } catch (err) {
            console.warn('[EvoVoice] Chat store finalize failed:', err);
          }
          this.lastDiag = {
            turnId: this.activeTurnId,
            ttfaMs: this.lastTtfaMs,
            wsState: this.ws ? this.ws.readyState : -1,
            sessionId: this.sessionId,
            droppedStaleChunks: this.droppedStaleChunks,
          };
          console.debug('[EvoVoice] TURN_DIAG', this.lastDiag);
        }
        break;
      }

      case 'audio_meta': {
        this.lastAudioMeta = msg;
        if (msg.turn_id != null && msg.turn_id >= this.activeTurnId) {
          this.activeTurnId = msg.turn_id;
        }
        break;
      }

      case 'rich_card': {
        this.store.addRichCard(msg);
        break;
      }

      case 'tool_approval_req': {
        this._showApprovalCard(msg);
        break;
      }

      case 'config_ack': {
        const ackTone = msg.tone || msg.tone_preset || msg.voice_tone || this.tone;
        if (TONE_PRESETS.some((t) => t.id === ackTone)) {
          this.tone = ackTone;
          this._syncToneUi();
        }
        const prevStt = this.sttResolved;
        if (msg.stt_provider) this.sttProvider = msg.stt_provider;
        if (msg.stt_resolved) this.sttResolved = msg.stt_resolved;
        if (msg.tts_provider) this.ttsProvider = msg.tts_provider;
        if (msg.tts_voice !== undefined) this.ttsVoice = msg.tts_voice || '';
        if (msg.llm_provider) this.llmProvider = msg.llm_provider;
        if (msg.llm_model) this.llmModel = msg.llm_model;
        if (msg.restarted === true && typeof msg.turn_id === 'number') {
          this.activeTurnId = msg.turn_id;
          this.cancelledTurnId = -1;
        }
        this._syncStackUi();
        if (!isExternalSttProvider(this.sttResolved) && this.errorCode === 'stt_missing_key') {
          this.clearError();
        }
        if (prevStt !== this.sttResolved) {
          this._syncCaptureMode();
        }
        break;
      }

      case 'error': {
        const errCode = msg.code || '';
        const errMsg = msg.message || 'An error occurred in the voice gateway.';
        // HARD GUARDRAIL: Never display stt_missing_key nag when Gemini or Browser STT is active
        if (
          (errCode === 'stt_missing_key' || /DEEPGRAM_API_KEY|ASSEMBLYAI|stt.*key/i.test(errMsg)) &&
          !isExternalSttProvider(this.sttResolved)
        ) {
          break;
        }
        const recoverable = msg.recoverable !== false;
        const isSttErr = /stt/i.test(errCode) || errCode === 'stt_upstream_error';
        const actions = isSttErr && this.sttResolved !== 'browser'
          ? [{ label: 'Switch to Browser STT', onClick: () => this.switchSttProviderLive('browser') }]
          : [];
        this.showError({
          title: errCode ? `Voice Error (${errCode})` : 'Voice Error',
          message: errMsg,
          warn: recoverable,
          code: errCode || 'gateway_error',
          actions,
        });
        break;
      }

      default:
        break;
    }
  }

  _showApprovalCard(req) {
    this.pendingApproval = {
      approval_id: req.approval_id,
      tool_name: req.tool_name || 'Action',
      summary: req.summary || 'Confirm to proceed with this action.',
      risk_level: req.risk_level || 'high',
    };
    this.dom.appRisk.textContent = this.pendingApproval.risk_level;
    this.dom.appTool.textContent = this.pendingApproval.tool_name;
    this.dom.appSummary.textContent = this.pendingApproval.summary;
    this.dom.approvalCard.classList.add('is-visible');
    if (this.isMinimized) {
      this.expand();
    }
  }

  respondToApproval(approved) {
    if (!this.pendingApproval) return;
    const approvalId = this.pendingApproval.approval_id;
    const isApproved = Boolean(approved);
    if (this.directMode) {
      fetch('/api/harness/approval', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ approval_id: approvalId, approved: isApproved }),
      }).catch((err) => {
        console.warn('[EvoVoice] direct approval POST failed:', err?.message || err);
      });
    } else {
      this._sendJson({
        type: 'tool_approval_res',
        approval_id: approvalId,
        approved: isApproved,
      });
    }
    this.pendingApproval = null;
    this.dom.approvalCard.classList.remove('is-visible');
  }

  /* --- Public Controls --- */
  async open() {
    this.isOpen = true;
    this.isMinimized = false;
    this.scrubSpring.snap(0);
    this.dom.overlay.classList.add('is-open');
    this.dom.overlay.classList.remove('is-minimized', 'is-scrubbing');
    this.dom.overlay.style.setProperty('--evo-sheet-y', '0px');
    this.dom.overlay.style.setProperty('--evo-scrub-opacity', '1');
    this.dom.minibar.classList.remove('is-visible');
    this._ensureRafLoop();

    await this._ensureAudioContext();
    if (!this.ws || this.ws.readyState === WebSocket.CLOSED) {
      await this._connectSession();
    }
  }

  minimize() {
    if (!this.isOpen) return;
    this.toggleToneDrawer(false);
    this._animateMorphTo(1, true);
  }

  expand() {
    if (!this.isOpen) {
      this.open();
      return;
    }
    this.isMinimized = false;
    this.dom.overlay.classList.remove('is-minimized');
    this.dom.minibar.classList.remove('is-visible');
    this._animateMorphTo(0, false);
  }

  toggleMute() {
    this.muted = !this.muted;
    this.dom.muteBtn.classList.toggle('is-muted', this.muted);
    this.dom.muteLabel.textContent = this.muted ? 'Unmute' : 'Mute';
    this.dom.muteBtn.replaceChildren(
      createIcon(this.muted ? 'micOff' : 'mic', 18, 2),
      this.dom.muteLabel
    );
    if (this.dom.minibarMuteBtn) {
      this.dom.minibarMuteBtn.classList.toggle('is-muted', this.muted);
      this.dom.minibarMuteBtn.replaceChildren(createIcon(this.muted ? 'micOff' : 'mic', 14, 2));
    }
    if (this.workletNode) {
      this.workletNode.port.postMessage({ type: 'setMuted', muted: this.muted });
    }
    if (this.sttResolved === 'browser') {
      if (this.muted) this._stopBrowserSpeechRecognition();
      else this._startBrowserSpeechRecognition();
    }
    this._sendJson({ type: 'config_update', tone_preset: this.tone, muted: this.muted });
    this._updateMinibarText();
  }

  applyVoiceConfig(cfg = {}) {
    if (cfg.sttProvider) this.sttProvider = cfg.sttProvider;
    if (cfg.sttBaseUrl !== undefined) this.sttBaseUrl = cfg.sttBaseUrl;
    if (cfg.sttModel !== undefined) this.sttModel = cfg.sttModel;
    if (cfg.sttLanguage) this.sttLanguage = cfg.sttLanguage;
    if (cfg.ttsProvider) this.ttsProvider = cfg.ttsProvider;
    if (cfg.ttsVoice !== undefined) this.ttsVoice = cfg.ttsVoice;
    if (cfg.hasGeminiKey !== undefined) this.hasGeminiKey = Boolean(cfg.hasGeminiKey);
    if (cfg.llmProvider) this.llmProvider = cfg.llmProvider;
    if (cfg.llmModel) this.llmModel = cfg.llmModel;

    const prevResolved = this.sttResolved;
    this.sttResolved = cfg.resolvedProvider || this._resolveSttLocally(this.sttProvider, this.hasGeminiKey);
    this._syncStackUi();

    if (!isExternalSttProvider(this.sttResolved) && this.errorCode === 'stt_missing_key') {
      this.clearError();
    }

    if (this.isActive && prevResolved !== this.sttResolved) {
      this._syncCaptureMode();
    }

    return this._sendJson({
      type: 'config_update',
      tone_preset: this.tone,
      stt_provider: this.sttProvider,
      stt_language: this.sttLanguage,
      tts_provider: this.ttsProvider,
      tts_voice: this.ttsVoice || '',
      muted: this.muted,
    });
  }

  /* --- Serverless Direct Voice Mode (Browser STT + /api/voice/chat-stream SSE + Neural speechSynthesis) --- */
  _sanitizeForSpeech(text) {
    return String(text || '')
      .replace(/```[\s\S]*?```/g, ' Code block shown in chat. ')
      .replace(/`([^`]+)`/g, '$1')
      .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '$1')
      .replace(/https?:\/\/\S+/g, '')
      .replace(/^\s{0,3}#{1,6}\s+/gm, '')
      .replace(/^\s*[-*+]\s+/gm, '')
      .replace(/^\s*>\s*/gm, '')
      .replace(/[*_~]+/g, '')
      .replace(/\s+/g, ' ')
      .trim();
  }

  _pickNaturalBrowserVoice(lang) {
    if (typeof window === 'undefined' || !window.speechSynthesis) return null;
    const voices = window.speechSynthesis.getVoices() || [];
    if (!voices.length) return null;
    const want = normalizeBcp47(lang).toLowerCase();
    const wantPrefix = want.split('-')[0];
    const score = (v) => {
      const name = String(v.name || '');
      const vl = String(v.lang || '').toLowerCase();
      let s = 0;
      if (vl === want) s += 40;
      else if (vl.startsWith(wantPrefix)) s += 25;
      if (/natural|neural|online/i.test(name)) s += 50;
      if (/microsoft/i.test(name) && /aria|jenny|guy|andrew|emma|brian|sonia/i.test(name)) s += 30;
      if (/google/i.test(name)) s += 20;
      if (v.localService === false) s += 10;
      return s;
    };
    return voices.slice().sort((a, b) => score(b) - score(a))[0] || voices[0];
  }

  _speakBrowserSentence(rawText, turnId) {
    if (typeof window === 'undefined' || !window.speechSynthesis) return;
    if (this._isCancelledTurn(turnId)) return;
    const clean = this._sanitizeForSpeech(rawText);
    if (!clean) return;
    const utter = new SpeechSynthesisUtterance(clean);
    const voice = this._pickNaturalBrowserVoice(this.sttLanguage);
    if (voice) utter.voice = voice;
    utter.lang = normalizeBcp47(this.sttLanguage);
    const toneRates = { calm_studio: 0.98, crisp_assistant: 1.06, energetic_partner: 1.08, deep_analytical: 0.95 };
    const tonePitches = { calm_studio: 1.0, crisp_assistant: 1.0, energetic_partner: 1.06, deep_analytical: 0.92 };
    utter.rate = toneRates[this.tone] || 1.0;
    utter.pitch = tonePitches[this.tone] || 1.0;

    this.directSpeakingCount += 1;
    this._setAgentState('speaking');
    this.isSpeakingPlayback = true;
    this.lastPlaybackStartedAt = performance.now();
    this.audioPlayStarts += 1;

    utter.onboundary = () => {
      this.directPulseRms = 0.14 + Math.random() * 0.08;
      setTimeout(() => { this.directPulseRms = 0.05; }, 80);
    };
    let finished = false;
    let safetyTimer = null;
    const done = () => {
      if (finished) return;
      finished = true;
      if (safetyTimer) {
        clearTimeout(safetyTimer);
        this.directSpeakTimers.delete(safetyTimer);
        safetyTimer = null;
      }
      this.directSpeakingCount = Math.max(0, this.directSpeakingCount - 1);
      this.audioPlayEnds += 1;
      if (this.directSpeakingCount === 0) {
        this.directPulseRms = 0;
        this.isSpeakingPlayback = false;
        if (this.agentState === 'speaking') {
          this.store.finalizeAssistant();
          this._setAgentState('listening');
        }
      }
    };
    utter.onend = done;
    utter.onerror = done;
    // Chrome speechSynthesis occasionally drops onend or pauses silently; watchdog guarantees recovery
    const maxSpeakMs = Math.max(6000, Math.min(25000, clean.length * 100));
    safetyTimer = setTimeout(() => {
      if (finished) return;
      console.warn('[EvoVoice] speechSynthesis watchdog fired after', maxSpeakMs, 'ms');
      try { window.speechSynthesis.cancel(); } catch {}
      done();
    }, maxSpeakMs);
    this.directSpeakTimers.add(safetyTimer);
    try {
      if (window.speechSynthesis.paused) {
        window.speechSynthesis.resume();
      }
      window.speechSynthesis.speak(utter);
    } catch (err) {
      console.warn('[EvoVoice] speechSynthesis.speak failed:', err);
      done();
    }
  }

  _stopDirectModePlayback() {
    if (this.directAbortCtrl) {
      try { this.directAbortCtrl.abort(); } catch (err) { console.debug('[EvoVoice] abort:', err?.message); }
      this.directAbortCtrl = null;
    }
    if (this.directSpeakTimers) {
      for (const t of this.directSpeakTimers) clearTimeout(t);
      this.directSpeakTimers.clear();
    }
    this.directSentenceBuf = '';
    this.directSpeakingCount = 0;
    this.directPulseRms = 0;
    if (typeof window !== 'undefined' && window.speechSynthesis) {
      try { window.speechSynthesis.cancel(); } catch (err) { console.debug('[EvoVoice] synth cancel:', err?.message); }
    }
  }

  async _directSubmitTurn(text) {
    const clean = String(text || '').trim();
    if (!clean) return;
    this._stopDirectModePlayback();
    const turnId = (this.activeTurnId || 0) + 1;
    this.activeTurnId = turnId;
    this.cancelledTurnId = -1;
    this.lastAssistantSpokenText = '';
    this.lastUtteranceAt = performance.now();
    this.awaitingFirstAudio = true;
    this._setAgentState('thinking');

    const ctrl = new AbortController();
    this.directAbortCtrl = ctrl;
    let streamTimedOut = false;
    let idleTimer = setTimeout(() => {
      streamTimedOut = true;
      try { ctrl.abort(); } catch {}
    }, 20000);
    const totalTimer = setTimeout(() => {
      streamTimedOut = true;
      try { ctrl.abort(); } catch {}
    }, 45000);
    const resetIdleTimer = () => {
      clearTimeout(idleTimer);
      idleTimer = setTimeout(() => {
        streamTimedOut = true;
        try { ctrl.abort(); } catch {}
      }, 20000);
    };

    const history = (this.store.getMessages() || [])
      .slice(-12)
      .filter((m) => m && (m.role === 'user' || m.role === 'assistant') && m.content)
      .map((m) => ({ role: m.role, content: String(m.content) }));
    if (!history.length || history[history.length - 1].role !== 'user' || history[history.length - 1].content !== clean) {
      history.push({ role: 'user', content: clean });
    }

    const preset = this._getTonePreset(this.tone);
    const hotWindow = history.slice(-10).map((m) => ({ role: m.role, content: m.content }));
    void preset;

    let reader = null;
    try {
      const resp = await fetch('/api/harness/stream', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          session_id: this.sessionId || 'voice-direct',
          utterance: clean,
          channel: 'voice',
          voice_tone: this.tone,
          memory_context: { hot_window: hotWindow },
        }),
        signal: ctrl.signal,
      });
      resetIdleTimer();
      if (!resp.ok || !resp.body) {
        const errText = await resp.text().catch(() => '');
        throw new Error(`HTTP ${resp.status}${errText ? ': ' + errText.slice(0, 140) : ''}`);
      }

      reader = resp.body.getReader();
      const decoder = new TextDecoder();
      let rawBuf = '';
      let eventName = 'message';
      let fullText = '';

      const processLine = (line) => {
        if (line === '') {
          eventName = 'message';
          return;
        }
        if (line.startsWith('event:')) {
          eventName = line.slice(6).trim();
          return;
        }
        if (!line.startsWith('data:')) return;
        const payloadStr = line.slice(5).trim();
        if (!payloadStr) return;
        let data;
        try { data = JSON.parse(payloadStr); } catch { return; }
        if (eventName === 'tool_call_start') {
          this._setAgentState('tool_running', data.tool_name || 'Tool');
          this.store.addRichCard({
            card_type: 'tool_status',
            title: data.tool_name || 'Tool',
            payload: { tool_name: data.tool_name, status: 'running', summary: data.summary || `Running ${data.tool_name}...` },
          });
        } else if (eventName === 'tool_call_end') {
          this.store.addRichCard({
            card_type: 'tool_status',
            title: data.tool_name || 'Tool',
            payload: { tool_name: data.tool_name, status: data.status || 'done', summary: data.summary || `${data.tool_name} finished` },
          });
          if (this.directSpeakingCount === 0 && !this._isCancelledTurn(turnId)) {
            this._setAgentState('thinking');
          }
        } else if (eventName === 'rich_card') {
          this.store.addRichCard(data);
        } else if (eventName === 'tool_approval_req') {
          this._showApprovalCard(data);
        } else if (eventName === 'ui_action' && data.action === 'navigate' && data.view) {
          const b = window.__evoChatBridge;
          if (b && typeof b.activateView === 'function') {
            b.activateView(data.view);
            if (data.view !== 'chat') this.minimize();
          }
        } else if (eventName === 'token' && data.text) {
          if (this._isCancelledTurn(turnId)) return;
          const delta = String(data.text);
          fullText += delta;
          this.lastAssistantSpokenText = fullText;
          this.directSentenceBuf += delta;
          try { this.store.appendAssistantDelta(delta, turnId); } catch (err) { console.warn('[EvoVoice] delta:', err); }
          this._setCaption(fullText, false);
          const m = this.directSentenceBuf.match(/^([\s\S]*?[.!?\n]+)\s*/);
          if (m && m[1].trim()) {
            this.directSentenceBuf = this.directSentenceBuf.slice(m[0].length);
            this._speakBrowserSentence(m[1], turnId);
          }
        } else if (eventName === 'done') {
          if (!fullText && data.final_text && !this._isCancelledTurn(turnId)) {
            const ft = String(data.final_text);
            fullText = ft;
            this.lastAssistantSpokenText = ft;
            this.directSentenceBuf += ft;
            try { this.store.appendAssistantDelta(ft, turnId); } catch (err) { console.warn('[EvoVoice] done delta:', err); }
            this._setCaption(ft, false);
          }
        } else if (eventName === 'error') {
          throw new Error(data.message || data.error || data.code || 'Harness stream error');
        }
      };

      while (true) {
        const { value, done } = await reader.read();
        resetIdleTimer();
        if (done) break;
        rawBuf += decoder.decode(value, { stream: true });
        const lines = rawBuf.split(/\r?\n/);
        rawBuf = lines.pop() || '';
        for (const line of lines) {
          processLine(line);
        }
      }
      if (rawBuf.trim()) {
        processLine(rawBuf.trim());
      }

      if (this.directSentenceBuf.trim() && !this._isCancelledTurn(turnId)) {
        const tail = this.directSentenceBuf.trim();
        this.directSentenceBuf = '';
        this._speakBrowserSentence(tail, turnId);
      }
      if (!fullText && !this._isCancelledTurn(turnId)) {
        const fallback = "I couldn't find live data for that right now. Go ahead and ask another question.";
        fullText = fallback;
        this.lastAssistantSpokenText = fallback;
        try { this.store.appendAssistantDelta(fallback, turnId); } catch {}
        this._setCaption(fallback, false);
        this._speakBrowserSentence(fallback, turnId);
      }
      if (fullText) {
        try { this.store.finalizeAssistant(fullText); } catch (err) { console.warn('[EvoVoice] finalize:', err); }
      }
      if (this.directSpeakingCount === 0 && !this._isCancelledTurn(turnId)) {
        this._setAgentState('listening');
      }
    } catch (err) {
      if (err?.name === 'AbortError' && !streamTimedOut) return;
      const msg = streamTimedOut
        ? 'That took too long and timed out. Go ahead, I am listening.'
        : String(err?.message || err);
      console.warn('[EvoVoice] Direct harness/stream failed:', msg);
      this.showError({
        title: streamTimedOut ? 'Response Timed Out' : 'Voice Reply Error',
        message: msg,
        warn: true,
        code: streamTimedOut ? 'direct_timeout' : 'direct_llm_error',
      });
      if (!this._isCancelledTurn(turnId)) {
        const recovery = streamTimedOut ? "Sorry, that timed out. Go ahead, I'm listening." : '';
        if (recovery) {
          this._setCaption(recovery, false);
          this._speakBrowserSentence(recovery, turnId);
        } else {
          this._setAgentState('listening');
        }
      }
    } finally {
      clearTimeout(idleTimer);
      clearTimeout(totalTimer);
      if (reader) {
        try { reader.cancel().catch(() => {}); } catch {}
      }
      if (this.directAbortCtrl === ctrl) this.directAbortCtrl = null;
      if (
        this.activeTurnId === turnId &&
        this.directSpeakingCount === 0 &&
        (this.agentState === 'thinking' || this.agentState === 'tool_running')
      ) {
        this._setAgentState('listening');
      }
    }
  }

  triggerCutoff(reason = 'manual') {
    const start = performance.now();
    // Instant <20ms client cutoff without drifting activeTurnId past the server on idle/double cutoff
    const hadActiveTurn =
      this.activeTurnId > 0 &&
      (this.agentState === 'speaking' ||
        this.agentState === 'thinking' ||
        this.agentState === 'tool_running' ||
        this.activeSources.size > 0 ||
        this.directSpeakingCount > 0 ||
        this.decodePendingCount > 0 ||
        this.awaitingFirstAudio);
    this._stopAllPlayback();
    this._stopDirectModePlayback();
    if (hadActiveTurn) {
      this.cancelledTurnId = Math.max(this.cancelledTurnId, this.activeTurnId);
      this.activeTurnId = this.cancelledTurnId + 1;
    }
    this.awaitingFirstAudio = false;
    this.store.finalizeAssistant();
    if (!this.directMode) {
      this._sendJson({
        type: 'barge_in',
        turn_id: this.activeTurnId,
        reason,
      });
    }
    this._setAgentState('interrupted');
    this.lastCutoffMs = Math.round((performance.now() - start) * 100) / 100;

    setTimeout(() => {
      if (this.agentState === 'interrupted') {
        this._setAgentState('listening');
      }
    }, 120);
  }

  setTone(toneId) {
    if (!TONE_PRESETS.some((t) => t.id === toneId)) return;
    this.tone = toneId;
    this._syncToneUi();
    this._sendJson({
      type: 'config_update',
      tone: toneId,
      tone_preset: toneId,
    });
  }

  _syncToneUi() {
    const preset = this._getTonePreset(this.tone);
    this.dom.tonePillText.textContent = preset.name;
    for (const [id, card] of this.dom.toneCards.entries()) {
      card.classList.toggle('is-selected', id === this.tone);
    }
    this._updateMinibarText();
  }

  restartSession() {
    this._stopAllPlayback();
    this._stopDirectModePlayback();
    this.pendingApproval = null;
    this.dom.approvalCard.classList.remove('is-visible');
    this.clearError();
    this.store.resetTurnRefs();
    this.lastAssistantSpokenText = '';
    this.awaitingFirstAudio = false;
    this.lastUserTranscript = '';
    this._setCaption('Session restarted — go ahead whenever you are ready.', false);
    this._setAgentState('listening');
    if (this.directMode) {
      this._syncCaptureMode();
      return;
    }
    if (!this._sendJson({ type: 'restart_session', tone: this.tone })) {
      this._connectSession();
    }
  }

  sendTextInput(text) {
    const clean = String(text || '').trim();
    if (!clean) return false;
    this.lastUserTranscript = clean;
    this.lastAssistantSpokenText = '';
    this.lastUtteranceAt = performance.now();
    this.awaitingFirstAudio = true;
    this.store.addSubmittedUserText(clean);
    this._setCaption(clean, true);
    if (this.directMode) {
      this._directSubmitTurn(clean);
      return true;
    }
    return this._sendJson({
      type: 'text_input',
      text: clean,
      turn_id: this.activeTurnId,
    });
  }

  endSession() {
    this.intentionalClose = true;
    this._clearReconnectTimers();
    this.toggleToneDrawer(false);
    this.toggleStackPopover(false);
    this._stopAllPlayback();
    this._stopDirectModePlayback();
    this._resetSessionTurnState();
    this._stopMicrophone();
    this._closeSocket();
    this.store.finalizeAssistant();
    this.store.resetTurnRefs();
    this.pendingApproval = null;
    this.dom.approvalCard.classList.remove('is-visible');
    this.isActive = false;
    this.isOpen = false;
    this.isMinimized = false;
    this.springAnimating = false;
    this.scrubActive = false;
    this.dom.overlay.classList.remove('is-open', 'is-minimized', 'is-scrubbing');
    this.dom.minibar.classList.remove('is-visible');
    this.dom.overlay.style.setProperty('--evo-sheet-y', '0px');
    this.dom.overlay.style.setProperty('--evo-scrub-opacity', '1');
    this._setAgentState('idle');
    this._updateTriggerState();
    this._stopRafLoop();
    // Fresh session ID for next activation
    this.sessionId = generateSessionId();
  }
}

function bootVoiceUi() {
  if (window.__evoVoiceController) return;
  window.__evoVoiceController = new EvoVoiceController();
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', bootVoiceUi, { once: true });
} else {
  bootVoiceUi();
}
