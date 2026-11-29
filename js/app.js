import { UI_COPY, SCHEMES, matchUserQuery, devanagariToRoman, romanHindiToSpeech } from './schemes.js';

const STORAGE_KEYS = {
  theme: 'bolsaathi-theme',
  lang: 'bolsaathi-lang',
  textSize: 'bolsaathi-text-size',
  voiceSpeed: 'bolsaathi-voice-speed'
};

const VOICE_CONFIG = {
  maxListenMs: 18000,       // ~18s continuous speaking window
  silenceAfterSpeechMs: 4500, // ~4.5s silence after user stops speaking
  initialNoSpeechMs: 8000,  // patient initial wait before first word
  restartDelayMs: 150,      // brief cooldown before safe session restart
  maxSafeRestarts: 6,       // prevent runaway restart loops
  minDuplicateGapMs: 1400   // guard against accidental duplicate submission
};

const state = {
  lang: 'hi',
  theme: 'light',
  textSize: 'normal',
  voiceSpeed: 0.95,
  activeCategory: 'all',
  searchQuery: '',
  voiceState: 'idle', // idle | listening | processing | ready
  recognition: null,
  voiceSession: null,
  voiceSessionCounter: 0,
  lastSubmission: { text: '', time: 0 },
  thinkingNode: null,
  activeUtterance: null,
  activeReplayBtn: null,
  deferredInstallPrompt: null,
  timers: []
};

const HOW_STEPS = {
  hi: [
    {
      num: '1',
      title: 'Apni Bhasha Chunein',
      desc: 'Upar diye menu se Hindi, Bengali ya English chunein — sab kuch aapki bhasha mein dikhega.'
    },
    {
      num: '2',
      title: 'Mic Dabakar Aaram Se Bolein',
      desc: 'Bade gol mic button par tap karein aur poochhein, jaise: "PM-KISAN kaise milega?" Ya neeche likh kar poochhein.'
    },
    {
      num: '3',
      title: 'Step-by-Step Sunein Aur Padhein',
      desc: 'BolSaathi aapko zaroori kagaz, patrata aur aavedan ke aasaan kadam batayega — aap aawaz phir se sun sakte hain.'
    }
  ],
  bn: [
    {
      num: '1',
      title: 'আপনার ভাষা বেছে নিন',
      desc: 'উপরে থাকা মেনু থেকে বাংলা, হিন্দি অথবা ইংরেজি বেছে নিন — পুরো সাইট সহজ ভাষায় দেখা যাবে।'
    },
    {
      num: '2',
      title: 'মাইক বোতামে ট্যাপ করে বলুন',
      desc: 'বড় গোল মাইক বোতামে ট্যাপ করে নিজের প্রশ্ন বলুন বা নিচে লিখে জিজ্ঞাসা করুন।'
    },
    {
      num: '3',
      title: 'ধাপে ধাপে শুনুন ও পড়ুন',
      desc: 'বোলসাথী আপনাকে প্রয়োজনীয় কাগজ ও আবেদনের ধাপ সহজভাবে বুঝিয়ে দেবে — আবার শুনতে প্লে বোতাম চাপুন।'
    }
  ],
  en: [
    {
      num: '1',
      title: 'Pick Your Language',
      desc: 'Choose Hindi, Bengali, or English at the top — every greeting, card, and voice answer adapts for you.'
    },
    {
      num: '2',
      title: 'Tap the Big Microphone & Speak',
      desc: 'Tap the prominent blue microphone button and ask naturally, or type your question below.'
    },
    {
      num: '3',
      title: 'Read or Replay Step-by-Step',
      desc: 'Get clear eligibility, documents, and numbered steps — with an audio replay button on every answer.'
    }
  ]
};

// DOM References
const els = {};

function cacheElements() {
  els.html = document.documentElement;
  els.metaTheme = document.getElementById('meta-theme-color');
  els.offlineBanner = document.getElementById('offline-banner');
  els.langSelect = document.getElementById('header-lang-select');
  els.themeToggleBtn = document.getElementById('theme-toggle-btn');
  els.menuToggleBtn = document.getElementById('menu-toggle-btn');
  els.mobileMenu = document.getElementById('mobile-menu');
  els.micWrapper = document.getElementById('mic-wrapper');
  els.micBtn = document.getElementById('mic-btn');
  els.voiceStatusText = document.getElementById('voice-status-text');
  els.voiceActionRow = document.getElementById('voice-action-row');
  els.stopVoiceBtn = document.getElementById('stop-voice-btn');
  els.finishVoiceBtn = document.getElementById('finish-voice-btn');
  els.recognizedBox = document.getElementById('recognized-box');
  els.recognizedText = document.getElementById('recognized-text');
  els.micNotice = document.getElementById('mic-notice');
  els.micNoticeText = document.getElementById('mic-notice-text');
  els.demoVoiceBtn = document.getElementById('demo-voice-btn');
  els.quickChipList = document.getElementById('quick-chip-list');
  els.chatMessages = document.getElementById('chat-messages');
  els.clearChatBtn = document.getElementById('clear-chat-btn');
  els.questionForm = document.getElementById('question-form');
  els.questionInput = document.getElementById('question-input');
  els.inputError = document.getElementById('input-error');
  els.schemeSearch = document.getElementById('scheme-search');
  els.categoryFilters = document.getElementById('category-filters');
  els.schemesGrid = document.getElementById('schemes-grid');
  els.howStepsGrid = document.getElementById('how-steps-grid');
  els.installAppBtn = document.getElementById('install-app-btn');
  els.installHint = document.getElementById('install-hint');
  els.feedbackForm = document.getElementById('feedback-form');
  els.fbName = document.getElementById('fb-name');
  els.fbTopic = document.getElementById('fb-topic');
  els.fbStatus = document.getElementById('fb-status');
}

function getCopy() {
  return UI_COPY[state.lang] || UI_COPY.hi;
}

function clearPendingTimers() {
  while (state.timers.length) {
    clearTimeout(state.timers.pop());
  }
}

function scheduleTimeout(fn, ms) {
  const id = setTimeout(fn, ms);
  state.timers.push(id);
  return id;
}

/* ---------- Theme System (Light & Dark, No White Flash) ---------- */
function applyTheme(theme, persist = true) {
  state.theme = theme === 'dark' ? 'dark' : 'light';
  els.html.setAttribute('data-theme', state.theme);
  els.html.style.backgroundColor = state.theme === 'dark' ? '#0B1528' : '#F4F8FE';

  if (els.metaTheme) {
    els.metaTheme.setAttribute('content', state.theme === 'dark' ? '#0B1528' : '#1D4ED8');
  }

  if (els.themeToggleBtn) {
    const isDark = state.theme === 'dark';
    els.themeToggleBtn.setAttribute('aria-pressed', String(isDark));
    els.themeToggleBtn.setAttribute('aria-label', isDark ? 'Switch to light mode' : 'Switch to dark mode');
  }

  if (persist) {
    try {
      localStorage.setItem(STORAGE_KEYS.theme, state.theme);
    } catch (_) {
      // Ignore storage errors in restricted browsing modes
    }
  }
}

function initTheme() {
  const current = els.html.getAttribute('data-theme') || 'light';
  applyTheme(current, false);

  els.themeToggleBtn.addEventListener('click', () => {
    applyTheme(state.theme === 'dark' ? 'light' : 'dark', true);
  });

  if (window.matchMedia) {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const handleSystemChange = (e) => {
      try {
        if (!localStorage.getItem(STORAGE_KEYS.theme)) {
          applyTheme(e.matches ? 'dark' : 'light', false);
        }
      } catch (_) {}
    };
    if (mq.addEventListener) {
      mq.addEventListener('change', handleSystemChange);
    }
  }
}

/* ---------- Text Size & Voice Speed ---------- */
function applyTextSize(size, persist = true) {
  const valid = ['normal', 'large', 'xlarge'].includes(size) ? size : 'normal';
  state.textSize = valid;
  els.html.setAttribute('data-text-size', valid);

  document.querySelectorAll('[data-size-btn]').forEach((btn) => {
    const active = btn.getAttribute('data-size-btn') === valid;
    btn.classList.toggle('is-active', active);
    btn.setAttribute('aria-pressed', String(active));
  });

  if (persist) {
    try {
      localStorage.setItem(STORAGE_KEYS.textSize, valid);
    } catch (_) {}
  }
}

function applyVoiceSpeed(speed, persist = true) {
  const numeric = Number(speed) === 0.85 ? 0.85 : 1;
  state.voiceSpeed = numeric;

  document.querySelectorAll('[data-speed-btn]').forEach((btn) => {
    const active = Number(btn.getAttribute('data-speed-btn')) === numeric;
    btn.classList.toggle('is-active', active);
    btn.setAttribute('aria-pressed', String(active));
  });

  if (persist) {
    try {
      localStorage.setItem(STORAGE_KEYS.voiceSpeed, String(numeric));
    } catch (_) {}
  }
}

/* ---------- Navigation & Mobile Hamburger ---------- */
function setMenuOpen(open) {
  els.menuToggleBtn.setAttribute('aria-expanded', String(open));
  els.menuToggleBtn.setAttribute('aria-label', open ? 'Close navigation menu' : 'Open navigation menu');
  els.mobileMenu.hidden = !open;
}

function setActiveNav(navId) {
  document.querySelectorAll('[data-nav]').forEach((link) => {
    link.classList.toggle('is-active', link.getAttribute('data-nav') === navId);
  });
}

function initNavigation() {
  els.menuToggleBtn.addEventListener('click', () => {
    const isOpen = els.menuToggleBtn.getAttribute('aria-expanded') === 'true';
    setMenuOpen(!isOpen);
  });

  document.querySelectorAll('[data-nav]').forEach((link) => {
    link.addEventListener('click', () => {
      const target = link.getAttribute('data-nav');
      if (target) setActiveNav(target);
      setMenuOpen(false);
    });
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !els.mobileMenu.hidden) {
      setMenuOpen(false);
      els.menuToggleBtn.focus();
    }
  });
}

/* ---------- Language & Localized Rendering ---------- */
function applyLanguage(lang, persist = true) {
  state.lang = UI_COPY[lang] ? lang : 'hi';
  const copy = getCopy();

  els.html.setAttribute('lang', state.lang === 'bn' ? 'bn' : state.lang === 'en' ? 'en' : 'hi');
  if (els.langSelect) {
    els.langSelect.value = state.lang;
  }

  document.querySelectorAll('[data-i18n]').forEach((node) => {
    const key = node.getAttribute('data-i18n');
    if (copy[key]) {
      node.textContent = copy[key];
    }
  });

  if (els.questionInput) {
    els.questionInput.placeholder = copy.typePlaceholder;
  }
  if (els.schemeSearch) {
    els.schemeSearch.placeholder = copy.searchPlaceholder;
  }

  if (state.voiceState === 'idle') {
    setVoiceState('idle', copy.statusTap);
  }

  renderQuickChips();
  renderCategoryFilters();
  renderSchemesGrid();
  renderHowSteps();

  if (persist) {
    try {
      localStorage.setItem(STORAGE_KEYS.lang, state.lang);
    } catch (_) {}
  }
}

function renderQuickChips() {
  const featured = SCHEMES.slice(0, 5);
  els.quickChipList.innerHTML = '';

  featured.forEach((scheme) => {
    const data = scheme[state.lang];
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'topic-chip';
    btn.textContent = `${scheme.icon} ${data.title.split('(')[0].trim()}`;
    btn.addEventListener('click', () => {
      handleUserQuestion(data.sampleQuestion, { showRecognized: true });
    });
    els.quickChipList.appendChild(btn);
  });
}

function renderCategoryFilters() {
  const copy = getCopy();
  els.categoryFilters.innerHTML = '';

  Object.entries(copy.categories).forEach(([catKey, label]) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'filter-btn' + (state.activeCategory === catKey ? ' is-active' : '');
    btn.textContent = label;
    btn.setAttribute('aria-pressed', String(state.activeCategory === catKey));
    btn.addEventListener('click', () => {
      state.activeCategory = catKey;
      renderCategoryFilters();
      renderSchemesGrid();
    });
    els.categoryFilters.appendChild(btn);
  });
}

function renderSchemesGrid() {
  const copy = getCopy();
  const q = state.searchQuery.trim().toLowerCase();

  const filtered = SCHEMES.filter((scheme) => {
    const catMatch = state.activeCategory === 'all' || scheme.category === state.activeCategory;
    if (!catMatch) return false;
    if (!q) return true;

    const localized = scheme[state.lang];
    const haystack = [
      localized.title,
      localized.shortDesc,
      localized.badge,
      ...scheme.keywords
    ].join(' ').toLowerCase();
    return haystack.includes(q);
  });

  els.schemesGrid.innerHTML = '';

  if (filtered.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'empty-schemes';
    const msg = state.lang === 'bn'
      ? 'কোনো প্রকল্প পাওয়া যায়নি। অন্য নাম লিখে খুঁজুন অথবা সব দেখুন।'
      : state.lang === 'en'
        ? 'No matching scheme found. Try another keyword or view all schemes.'
        : 'Is naam se koi yojana nahi mili. Doosra shabd likhein ya sabhi dekhein.';

    const p = document.createElement('p');
    p.textContent = msg;
    const resetBtn = document.createElement('button');
    resetBtn.type = 'button';
    resetBtn.className = 'btn btn-secondary';
    resetBtn.textContent = copy.categories.all;
    resetBtn.addEventListener('click', () => {
      state.activeCategory = 'all';
      state.searchQuery = '';
      els.schemeSearch.value = '';
      renderCategoryFilters();
      renderSchemesGrid();
    });

    empty.append(p, resetBtn);
    els.schemesGrid.appendChild(empty);
    return;
  }

  filtered.forEach((scheme) => {
    const data = scheme[state.lang];
    const card = document.createElement('article');
    card.className = 'scheme-card';

    const top = document.createElement('div');
    const headerRow = document.createElement('div');
    headerRow.className = 'scheme-card-top';

    const iconBox = document.createElement('span');
    iconBox.className = 'scheme-emoji';
    iconBox.setAttribute('aria-hidden', 'true');
    iconBox.textContent = scheme.icon;

    const badge = document.createElement('span');
    badge.className = 'scheme-badge';
    badge.textContent = data.badge;

    headerRow.append(iconBox, badge);

    const h3 = document.createElement('h3');
    h3.textContent = data.title;

    const desc = document.createElement('p');
    desc.textContent = data.shortDesc;

    top.append(headerRow, h3, desc);

    const askBtn = document.createElement('button');
    askBtn.type = 'button';
    askBtn.className = 'btn btn-primary btn-block';
    askBtn.textContent = copy.askSchemeBtn;
    askBtn.addEventListener('click', () => {
      document.getElementById('assistant').scrollIntoView({ behavior: 'smooth' });
      setActiveNav('assistant');
      handleUserQuestion(data.sampleQuestion, { forcedScheme: scheme });
    });

    card.append(top, askBtn);
    els.schemesGrid.appendChild(card);
  });
}

function renderHowSteps() {
  const steps = HOW_STEPS[state.lang] || HOW_STEPS.hi;
  els.howStepsGrid.innerHTML = '';

  steps.forEach((step) => {
    const card = document.createElement('article');
    card.className = 'step-card';

    const num = document.createElement('div');
    num.className = 'step-num';
    num.setAttribute('aria-hidden', 'true');
    num.textContent = step.num;

    const h3 = document.createElement('h3');
    h3.textContent = step.title;

    const p = document.createElement('p');
    p.textContent = step.desc;

    card.append(num, h3, p);
    els.howStepsGrid.appendChild(card);
  });
}

/* ---------- Speech Synthesis (Audio Replay) ---------- */
function stopSpeechOutput() {
  if ('speechSynthesis' in window) {
    window.speechSynthesis.cancel();
  }
  if (state.activeReplayBtn) {
    const copy = getCopy();
    state.activeReplayBtn.textContent = `🔊 ${copy.replayBtn}`;
    state.activeReplayBtn.setAttribute('aria-pressed', 'false');
    state.activeReplayBtn = null;
  }
  state.activeUtterance = null;
}

function speakText(text, triggerBtn = null) {
  if (!('speechSynthesis' in window)) {
    if (triggerBtn) {
      triggerBtn.textContent = 'Audio not supported on this browser';
      triggerBtn.disabled = true;
    }
    return;
  }

  const copy = getCopy();
  const isSameBtn = triggerBtn && state.activeReplayBtn === triggerBtn;
  stopSpeechOutput();
  if (isSameBtn) {
    return;
  }

  const voices = window.speechSynthesis.getVoices();
  const hiVoice = voices.find((v) => v.lang.toLowerCase().startsWith('hi'));
  const preferredVoice = state.lang === 'hi'
    ? (hiVoice || voices.find((v) => v.lang.toLowerCase().includes('in')))
    : (voices.find((v) => v.lang.toLowerCase().startsWith(state.lang))
      || voices.find((v) => v.lang.toLowerCase().includes('in')));

  const spokenPayload = (state.lang === 'hi' && hiVoice)
    ? romanHindiToSpeech(text)
    : text;

  const utterance = new SpeechSynthesisUtterance(spokenPayload);
  utterance.lang = (state.lang === 'hi' && !hiVoice) ? 'en-IN' : copy.speechLang;
  utterance.rate = state.voiceSpeed;
  utterance.pitch = 1;

  if (preferredVoice) {
    utterance.voice = preferredVoice;
  }

  if (triggerBtn) {
    state.activeReplayBtn = triggerBtn;
    triggerBtn.textContent = `⏹ ${copy.stopAudioBtn}`;
    triggerBtn.setAttribute('aria-pressed', 'true');
  }

  utterance.onend = () => {
    if (state.activeReplayBtn === triggerBtn && triggerBtn) {
      triggerBtn.textContent = `🔊 ${getCopy().replayBtn}`;
      triggerBtn.setAttribute('aria-pressed', 'false');
      state.activeReplayBtn = null;
    }
  };

  utterance.onerror = () => {
    if (state.activeReplayBtn === triggerBtn && triggerBtn) {
      triggerBtn.textContent = `🔊 ${getCopy().replayBtn}`;
      triggerBtn.setAttribute('aria-pressed', 'false');
      state.activeReplayBtn = null;
    }
  };

  state.activeUtterance = utterance;
  window.speechSynthesis.speak(utterance);
}

/* ---------- Chat Rendering ---------- */
function renderWelcomeMessage() {
  const copy = getCopy();
  els.chatMessages.innerHTML = '';

  const wrapper = document.createElement('div');
  wrapper.className = 'msg msg-bot';

  const sender = document.createElement('span');
  sender.className = 'msg-sender';
  sender.textContent = 'BolSaathi';

  const bubble = document.createElement('div');
  bubble.className = 'msg-bubble';

  const p1 = document.createElement('p');
  p1.className = 'scheme-answer-intro';
  p1.textContent = copy.heroGreeting;

  const p2 = document.createElement('p');
  p2.style.margin = '0 0 8px';
  p2.textContent = copy.heroSubGreeting;

  const p3 = document.createElement('p');
  p3.style.margin = '0';
  p3.textContent = copy.reassurance;

  const actions = document.createElement('div');
  actions.className = 'msg-actions';

  const listenBtn = document.createElement('button');
  listenBtn.type = 'button';
  listenBtn.className = 'btn btn-secondary btn-sm';
  listenBtn.setAttribute('aria-pressed', 'false');
  listenBtn.textContent = `🔊 ${copy.replayBtn}`;
  listenBtn.addEventListener('click', () => {
    speakText(`${copy.heroGreeting} ${copy.heroSubGreeting}`, listenBtn);
  });

  actions.appendChild(listenBtn);
  bubble.append(p1, p2, p3, actions);
  wrapper.append(sender, bubble);
  els.chatMessages.appendChild(wrapper);
}

function appendUserMessage(text) {
  const wrapper = document.createElement('div');
  wrapper.className = 'msg msg-user';

  const sender = document.createElement('span');
  sender.className = 'msg-sender';
  sender.textContent = state.lang === 'bn' ? 'আপনি' : state.lang === 'en' ? 'You' : 'Aap';

  const bubble = document.createElement('div');
  bubble.className = 'msg-bubble';
  bubble.textContent = text;

  wrapper.append(sender, bubble);
  els.chatMessages.appendChild(wrapper);
  els.chatMessages.scrollTop = els.chatMessages.scrollHeight;
}

function buildSpeechSummaryForScheme(data, copy) {
  return [
    data.intro,
    `${data.title}.`,
    `${copy.sectionLabels.benefit}: ${data.benefit}`,
    `${copy.sectionLabels.eligibility}: ${data.eligibility}`,
    `${copy.sectionLabels.steps}: ${data.steps.join(' ')}`,
    `${copy.sectionLabels.helpline}: ${data.helpline}`
  ].join(' ');
}

function appendBotSchemeMessage(scheme) {
  const copy = getCopy();
  const data = scheme[state.lang];

  const wrapper = document.createElement('div');
  wrapper.className = 'msg msg-bot';

  const sender = document.createElement('span');
  sender.className = 'msg-sender';
  sender.textContent = 'BolSaathi';

  const bubble = document.createElement('div');
  bubble.className = 'msg-bubble';

  const title = document.createElement('h3');
  title.className = 'scheme-answer-title';
  title.textContent = `${scheme.icon} ${data.title}`;

  const intro = document.createElement('p');
  intro.className = 'scheme-answer-intro';
  intro.textContent = data.intro;

  // Benefit
  const benefitBlock = document.createElement('div');
  benefitBlock.className = 'answer-block';
  const benefitH = document.createElement('h4');
  benefitH.textContent = copy.sectionLabels.benefit;
  const benefitP = document.createElement('p');
  benefitP.textContent = data.benefit;
  benefitBlock.append(benefitH, benefitP);

  // Eligibility
  const eligBlock = document.createElement('div');
  eligBlock.className = 'answer-block';
  const eligH = document.createElement('h4');
  eligH.textContent = copy.sectionLabels.eligibility;
  const eligP = document.createElement('p');
  eligP.textContent = data.eligibility;
  eligBlock.append(eligH, eligP);

  // Documents
  const docsBlock = document.createElement('div');
  docsBlock.className = 'answer-block';
  const docsH = document.createElement('h4');
  docsH.textContent = copy.sectionLabels.documents;
  const docsUl = document.createElement('ul');
  data.documents.forEach((doc) => {
    const li = document.createElement('li');
    li.textContent = doc;
    docsUl.appendChild(li);
  });
  docsBlock.append(docsH, docsUl);

  // Steps
  const stepsBlock = document.createElement('div');
  stepsBlock.className = 'answer-block';
  const stepsH = document.createElement('h4');
  stepsH.textContent = copy.sectionLabels.steps;
  const stepsOl = document.createElement('ol');
  data.steps.forEach((step) => {
    const li = document.createElement('li');
    li.textContent = step;
    stepsOl.appendChild(li);
  });
  stepsBlock.append(stepsH, stepsOl);

  // Helpline
  const helpBlock = document.createElement('div');
  helpBlock.className = 'answer-block';
  const helpH = document.createElement('h4');
  helpH.textContent = copy.sectionLabels.helpline;
  const helpP = document.createElement('p');
  helpP.textContent = data.helpline;
  helpBlock.append(helpH, helpP);

  // Replay & Copy actions
  const actions = document.createElement('div');
  actions.className = 'msg-actions';

  const speechScript = buildSpeechSummaryForScheme(data, copy);

  const replayBtn = document.createElement('button');
  replayBtn.type = 'button';
  replayBtn.className = 'btn btn-secondary btn-sm';
  replayBtn.setAttribute('aria-pressed', 'false');
  replayBtn.textContent = `🔊 ${copy.replayBtn}`;
  replayBtn.addEventListener('click', () => speakText(speechScript, replayBtn));

  const copyBtn = document.createElement('button');
  copyBtn.type = 'button';
  copyBtn.className = 'btn btn-ghost btn-sm';
  copyBtn.textContent = `📋 ${copy.copyBtn}`;
  copyBtn.addEventListener('click', async () => {
    const plain = `${data.title}\n\n${copy.sectionLabels.benefit}: ${data.benefit}\n${copy.sectionLabels.eligibility}: ${data.eligibility}\n\n${copy.sectionLabels.steps}:\n${data.steps.map((s, i) => `${i + 1}. ${s}`).join('\n')}\n\n${copy.sectionLabels.helpline}: ${data.helpline}`;
    try {
      await navigator.clipboard.writeText(plain);
      copyBtn.textContent = `✓ ${copy.copiedBtn}`;
      setTimeout(() => {
        copyBtn.textContent = `📋 ${getCopy().copyBtn}`;
      }, 2200);
    } catch (_) {
      copyBtn.textContent = 'Copy manually';
    }
  });

  actions.append(replayBtn, copyBtn);
  bubble.append(title, intro, benefitBlock, eligBlock, docsBlock, stepsBlock, helpBlock, actions);
  wrapper.append(sender, bubble);
  els.chatMessages.appendChild(wrapper);
  els.chatMessages.scrollTop = els.chatMessages.scrollHeight;
}

function appendBotPlainMessage(text) {
  const copy = getCopy();
  const wrapper = document.createElement('div');
  wrapper.className = 'msg msg-bot';

  const sender = document.createElement('span');
  sender.className = 'msg-sender';
  sender.textContent = 'BolSaathi';

  const bubble = document.createElement('div');
  bubble.className = 'msg-bubble';

  const p = document.createElement('p');
  p.style.margin = '0';
  p.textContent = text;

  const actions = document.createElement('div');
  actions.className = 'msg-actions';

  const replayBtn = document.createElement('button');
  replayBtn.type = 'button';
  replayBtn.className = 'btn btn-secondary btn-sm';
  replayBtn.setAttribute('aria-pressed', 'false');
  replayBtn.textContent = `🔊 ${copy.replayBtn}`;
  replayBtn.addEventListener('click', () => speakText(text, replayBtn));

  actions.appendChild(replayBtn);
  bubble.append(p, actions);
  wrapper.append(sender, bubble);
  els.chatMessages.appendChild(wrapper);
  els.chatMessages.scrollTop = els.chatMessages.scrollHeight;
}

/* ---------- Voice State Machine & Session Management ---------- */
function removeThinkingBubble() {
  if (state.thinkingNode && state.thinkingNode.parentNode) {
    state.thinkingNode.parentNode.removeChild(state.thinkingNode);
  }
  state.thinkingNode = null;
}

function showThinkingBubble() {
  removeThinkingBubble();
  const wrapper = document.createElement('div');
  wrapper.className = 'msg msg-bot msg-thinking';
  wrapper.setAttribute('aria-live', 'polite');

  const sender = document.createElement('span');
  sender.className = 'msg-sender';
  sender.textContent = 'BolSaathi';

  const bubble = document.createElement('div');
  bubble.className = 'msg-bubble';

  const dots = document.createElement('span');
  dots.className = 'thinking-dots';
  dots.setAttribute('aria-hidden', 'true');
  dots.innerHTML = '<span></span><span></span><span></span>';

  const label = document.createElement('span');
  label.textContent = getCopy().statusPreparing;

  bubble.append(dots, label);
  wrapper.append(sender, bubble);
  els.chatMessages.appendChild(wrapper);
  els.chatMessages.scrollTop = els.chatMessages.scrollHeight;
  state.thinkingNode = wrapper;
}

function setVoiceState(nextState, statusLabel) {
  state.voiceState = nextState;
  els.micWrapper.setAttribute('data-state', nextState);
  els.voiceStatusText.textContent = statusLabel;

  const isListening = nextState === 'listening';
  els.micBtn.setAttribute('aria-pressed', String(isListening));
  els.micBtn.setAttribute('aria-label', isListening ? 'Finish speaking and send' : 'Tap to speak');
  els.voiceActionRow.hidden = !(nextState === 'listening' || nextState === 'processing');

  if (els.finishVoiceBtn) {
    const hasSpoken = Boolean((els.recognizedText.textContent || '').replace(/^\.\.\.$/, '').trim());
    els.finishVoiceBtn.hidden = !(isListening && hasSpoken);
  }
}

function normalizeDisplayTranscript(rawText) {
  const cleaned = (rawText || '').replace(/\s+/g, ' ').trim();
  if (!cleaned) return '';
  if (state.lang === 'hi' && /[\u0900-\u097F]/.test(cleaned)) {
    return devanagariToRoman(cleaned);
  }
  return cleaned;
}

function getSessionTranscript(session) {
  if (!session) return '';
  const combined = [...session.finalSegments, session.interimText]
    .filter(Boolean)
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim();
  return normalizeDisplayTranscript(combined);
}

function clearSessionTimers(session) {
  if (!session) return;
  if (session.silenceTimer) {
    clearTimeout(session.silenceTimer);
    session.silenceTimer = null;
  }
  if (session.maxTimer) {
    clearTimeout(session.maxTimer);
    session.maxTimer = null;
  }
  if (session.restartTimer) {
    clearTimeout(session.restartTimer);
    session.restartTimer = null;
  }
}

function teardownRecognizer(session) {
  if (state.recognition) {
    const rec = state.recognition;
    state.recognition = null;
    rec.onstart = null;
    rec.onresult = null;
    rec.onspeechstart = null;
    rec.onerror = null;
    rec.onend = null;
    try {
      rec.stop();
    } catch (_) {}
  }
  if (session) {
    clearSessionTimers(session);
  }
}

function finalizeVoiceSession(submitIfAvailable) {
  const session = state.voiceSession;
  if (!session) {
    setVoiceState('idle', getCopy().statusTap);
    return;
  }

  session.active = false;
  session.manualStop = !submitIfAvailable;
  teardownRecognizer(session);

  const spoken = getSessionTranscript(session);
  state.voiceSession = null;

  if (submitIfAvailable && spoken && !session.submitted) {
    session.submitted = true;
    els.recognizedText.textContent = spoken;
    handleUserQuestion(spoken);
    return;
  }

  setVoiceState('idle', getCopy().statusTap);
}

function resetSilenceTimer(session) {
  if (!session || !session.active || state.voiceSession !== session) return;
  if (session.silenceTimer) {
    clearTimeout(session.silenceTimer);
  }
  const hasSpeech = Boolean(getSessionTranscript(session));
  const waitMs = hasSpeech ? VOICE_CONFIG.silenceAfterSpeechMs : VOICE_CONFIG.initialNoSpeechMs;

  session.silenceTimer = setTimeout(() => {
    if (!session.active || state.voiceSession !== session || session.submitted) return;
    const transcript = getSessionTranscript(session);
    finalizeVoiceSession(Boolean(transcript));
  }, waitMs);
}

function handleUserQuestion(rawText, options = {}) {
  let text = normalizeDisplayTranscript(rawText);
  if (!text) return;

  const now = Date.now();
  if (
    !options.forcedScheme &&
    state.lastSubmission.text.toLowerCase() === text.toLowerCase() &&
    now - state.lastSubmission.time < VOICE_CONFIG.minDuplicateGapMs
  ) {
    return;
  }
  state.lastSubmission = { text, time: now };

  clearPendingTimers();
  removeThinkingBubble();
  const copy = getCopy();

  if (options.showRecognized) {
    els.recognizedBox.hidden = false;
    els.recognizedText.textContent = text;
  }

  appendUserMessage(text);
  setVoiceState('processing', copy.statusUnderstanding);
  showThinkingBubble();

  scheduleTimeout(() => {
    setVoiceState('processing', getCopy().statusPreparing);
  }, 160);

  scheduleTimeout(() => {
    removeThinkingBubble();
    const activeCopy = getCopy();
    setVoiceState('ready', activeCopy.statusReady);

    if (options.forcedScheme) {
      appendBotSchemeMessage(options.forcedScheme);
    } else {
      const match = matchUserQuery(text, state.lang);
      if (match && match.type === 'scheme') {
        appendBotSchemeMessage(match.scheme);
      } else if (match && match.type === 'greeting') {
        appendBotPlainMessage(`${activeCopy.heroGreeting} ${activeCopy.heroSubGreeting} ${activeCopy.reassurance}`);
      } else {
        const fallbackMsg = state.lang === 'bn'
          ? `${activeCopy.reassurance} "${text}" সম্পর্কে জানতে আপনি নিকটবর্তী বাংলা সহায়তা কেন্দ্র (BSK) বা গ্রাম পঞ্চায়েত অফিসে আধার ও রেশন কার্ড নিয়ে যোগাযোগ করতে পারেন। অথবা উপরের তালিকা থেকে পিএম-কিসান, স্বাস্থ্য কার্ড, রেশন বা পেনশন বেছে নিন।`
          : state.lang === 'en'
            ? `${activeCopy.reassurance} For "${text}", you can visit your nearest Common Service Centre (CSC) or Gram Panchayat with your Aadhaar and Ration Card for free guidance. You can also tap any popular scheme card below.`
            : `${activeCopy.reassurance} "${text}" ki poori jankari ke liye aap apna Aadhaar aur Ration Card lekar nazdeeki CSC (Jan Seva Kendra) ya Gram Panchayat ja sakte hain. Aap neeche diye yojana cards par tap karke bhi step-by-step jaan sakte hain.`;
        appendBotPlainMessage(fallbackMsg);
      }
    }

    scheduleTimeout(() => {
      if (state.voiceState === 'ready') {
        setVoiceState('idle', getCopy().statusTap);
      }
    }, 2400);
  }, 360);
}

function stopMicrophone(processCaptured = false) {
  clearPendingTimers();
  removeThinkingBubble();
  stopSpeechOutput();

  if (state.voiceSession) {
    finalizeVoiceSession(processCaptured);
    return;
  }

  const captured = (els.recognizedText.textContent || '').replace(/^\.\.\.$/, '').trim();
  if (processCaptured && captured) {
    handleUserQuestion(captured);
    return;
  }

  setVoiceState('idle', getCopy().statusTap);
}

function attachRecognitionInstance(SpeechRecognition, session) {
  if (!session.active || state.voiceSession !== session) return;

  const copy = getCopy();
  const recognition = new SpeechRecognition();
  recognition.lang = copy.speechLang;
  recognition.interimResults = true;
  recognition.continuous = true;
  recognition.maxAlternatives = 1;

  let lastFinalIndex = -1;

  recognition.onstart = () => {
    if (!session.active || state.voiceSession !== session) return;
    els.recognizedBox.hidden = false;
    const existing = getSessionTranscript(session);
    els.recognizedText.textContent = existing || '...';
    setVoiceState('listening', getCopy().statusListening);
  };

  recognition.onspeechstart = () => {
    if (!session.active || state.voiceSession !== session) return;
    session.lastSpeechAt = Date.now();
    resetSilenceTimer(session);
  };

  recognition.onresult = (event) => {
    if (!session.active || state.voiceSession !== session) return;

    let currentInterim = '';
    let addedNewText = false;

    for (let i = event.resultIndex; i < event.results.length; i++) {
      const result = event.results[i];
      const piece = (result[0]?.transcript || '').trim();
      if (!piece) continue;

      if (result.isFinal) {
        if (i > lastFinalIndex) {
          lastFinalIndex = i;
          const prev = session.finalSegments[session.finalSegments.length - 1];
          if (!prev || prev.toLowerCase() !== piece.toLowerCase()) {
            session.finalSegments.push(piece);
            addedNewText = true;
          }
        }
      } else {
        currentInterim = currentInterim ? `${currentInterim} ${piece}` : piece;
        addedNewText = true;
      }
    }

    session.interimText = currentInterim;
    const display = getSessionTranscript(session);
    if (display) {
      els.recognizedText.textContent = display;
      if (els.finishVoiceBtn) {
        els.finishVoiceBtn.hidden = false;
      }
    }

    if (addedNewText) {
      session.lastSpeechAt = Date.now();
      resetSilenceTimer(session);
    }
  };

  recognition.onerror = (event) => {
    if (state.voiceSession !== session) return;

    const errCode = event?.error || 'unknown';
    const fatalErrors = ['not-allowed', 'service-not-allowed', 'audio-capture'];

    if (fatalErrors.includes(errCode)) {
      session.active = false;
      teardownRecognizer(session);
      state.voiceSession = null;
      els.micNoticeText.textContent = getCopy().micErrorMsg;
      els.micNotice.hidden = false;
      setVoiceState('idle', getCopy().statusTap);
      return;
    }

    // Commit any interim words before attempting a safe recovery
    if (session.interimText) {
      session.finalSegments.push(session.interimText);
      session.interimText = '';
    }

    // Recover gracefully from transient no-speech / network / aborted events
    const elapsed = Date.now() - session.startedAt;
    if (errCode === 'no-speech' && elapsed < VOICE_CONFIG.maxListenMs && session.active && !session.manualStop) {
      return; // onend will safely restart if needed
    }

    if (errCode === 'network' && session.networkRetries < 1 && session.active && !session.manualStop) {
      session.networkRetries += 1;
      return;
    }

    const transcript = getSessionTranscript(session);
    finalizeVoiceSession(Boolean(transcript));
  };

  recognition.onend = () => {
    if (state.voiceSession !== session) return;
    state.recognition = null;

    // Commit any remaining interim phrase so multi-sentence pauses don't lose words
    if (session.interimText) {
      const prev = session.finalSegments[session.finalSegments.length - 1];
      if (!prev || prev.toLowerCase() !== session.interimText.toLowerCase()) {
        session.finalSegments.push(session.interimText);
      }
      session.interimText = '';
    }

    if (!session.active || session.manualStop || session.submitted) {
      return;
    }

    const elapsed = Date.now() - session.startedAt;
    const silenceElapsed = session.lastSpeechAt ? Date.now() - session.lastSpeechAt : 0;
    const hasSpeech = Boolean(getSessionTranscript(session));

    if (hasSpeech && silenceElapsed >= VOICE_CONFIG.silenceAfterSpeechMs) {
      finalizeVoiceSession(true);
      return;
    }

    if (elapsed < VOICE_CONFIG.maxListenMs && session.restartCount < VOICE_CONFIG.maxSafeRestarts) {
      session.restartCount += 1;
      session.restartTimer = setTimeout(() => {
        if (session.active && state.voiceSession === session) {
          try {
            attachRecognitionInstance(SpeechRecognition, session);
          } catch (_) {
            finalizeVoiceSession(Boolean(getSessionTranscript(session)));
          }
        }
      }, VOICE_CONFIG.restartDelayMs);
      return;
    }

    finalizeVoiceSession(Boolean(getSessionTranscript(session)));
  };

  state.recognition = recognition;
  recognition.start();
}

function startMicrophone() {
  const copy = getCopy();
  els.micNotice.hidden = true;
  stopSpeechOutput();
  clearPendingTimers();
  removeThinkingBubble();

  // If already listening, tapping the mic submits captured speech or stops cleanly
  if (state.voiceState === 'listening') {
    const hasSpoken = Boolean((els.recognizedText.textContent || '').replace(/^\.\.\.$/, '').trim());
    stopMicrophone(hasSpoken);
    return;
  }

  const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SpeechRecognition) {
    els.micNoticeText.textContent = copy.micErrorMsg;
    els.micNotice.hidden = false;
    setVoiceState('idle', copy.statusTap);
    return;
  }

  // Clean up any leftover session cleanly so restarts never require a page refresh
  if (state.voiceSession) {
    state.voiceSession.active = false;
    teardownRecognizer(state.voiceSession);
    state.voiceSession = null;
  }

  const session = {
    id: ++state.voiceSessionCounter,
    active: true,
    manualStop: false,
    submitted: false,
    startedAt: Date.now(),
    lastSpeechAt: 0,
    restartCount: 0,
    networkRetries: 0,
    finalSegments: [],
    interimText: '',
    silenceTimer: null,
    maxTimer: null,
    restartTimer: null
  };

  state.voiceSession = session;

  // Hard ceiling (~18s) for continuous multi-sentence speaking
  session.maxTimer = setTimeout(() => {
    if (!session.active || state.voiceSession !== session || session.submitted) return;
    const transcript = getSessionTranscript(session);
    finalizeVoiceSession(Boolean(transcript));
  }, VOICE_CONFIG.maxListenMs);

  resetSilenceTimer(session);

  try {
    attachRecognitionInstance(SpeechRecognition, session);
  } catch (_) {
    session.active = false;
    teardownRecognizer(session);
    state.voiceSession = null;
    els.micNoticeText.textContent = copy.micErrorMsg;
    els.micNotice.hidden = false;
    setVoiceState('idle', copy.statusTap);
  }
}

function runDemoVoice() {
  const copy = getCopy();
  const sampleScheme = SCHEMES[0];
  const sampleText = sampleScheme[state.lang].sampleQuestion;

  clearPendingTimers();
  if (state.voiceSession) {
    state.voiceSession.active = false;
    teardownRecognizer(state.voiceSession);
    state.voiceSession = null;
  }

  els.micNotice.hidden = true;
  els.recognizedBox.hidden = false;
  els.recognizedText.textContent = '...';
  setVoiceState('listening', copy.statusListening);

  const words = sampleText.split(' ');
  let idx = 0;

  const stepWords = () => {
    if (state.voiceState !== 'listening') return;
    idx += 1;
    els.recognizedText.textContent = words.slice(0, idx).join(' ');
    if (els.finishVoiceBtn) {
      els.finishVoiceBtn.hidden = false;
    }
    if (idx < words.length) {
      scheduleTimeout(stepWords, 95);
    } else {
      scheduleTimeout(() => {
        if (state.voiceState === 'listening') {
          handleUserQuestion(sampleText, { forcedScheme: sampleScheme });
        }
      }, 220);
    }
  };

  scheduleTimeout(stepWords, 180);
}

/* ---------- PWA & Offline ---------- */
function initPWA() {
  const updateOfflineState = () => {
    if (els.offlineBanner) {
      els.offlineBanner.hidden = navigator.onLine;
    }
  };
  window.addEventListener('online', updateOfflineState);
  window.addEventListener('offline', updateOfflineState);
  updateOfflineState();

  if ('serviceWorker' in navigator && (window.location.protocol === 'http:' || window.location.protocol === 'https:')) {
    navigator.serviceWorker
      .register('./sw.js', { updateViaCache: 'none' })
      .then((reg) => reg.update().catch(() => {}))
      .catch(() => {});
  }

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    state.deferredInstallPrompt = e;
  });

  els.installAppBtn.addEventListener('click', async () => {
    if (state.deferredInstallPrompt) {
      state.deferredInstallPrompt.prompt();
      await state.deferredInstallPrompt.userChoice;
      state.deferredInstallPrompt = null;
      els.installHint.textContent = 'BolSaathi is ready on your device!';
      return;
    }

    els.installHint.textContent = state.lang === 'bn'
      ? 'ব্রাউজার মেনু (⋮ বা Share) খুলে "Add to Home screen" চাপুন।'
      : state.lang === 'en'
        ? 'Open your browser menu (⋮ or Share) and tap "Add to Home screen".'
        : 'Apne browser ka menu (⋮ ya Share) kholkar "Add to Home screen" par tap karein.';
  });
}

/* ---------- Event Listeners & Initialization ---------- */
function bindEvents() {
  els.langSelect.addEventListener('change', (e) => {
    stopMicrophone(false);
    applyLanguage(e.target.value, true);
    renderWelcomeMessage();
  });

  document.querySelectorAll('[data-size-btn]').forEach((btn) => {
    btn.addEventListener('click', () => {
      applyTextSize(btn.getAttribute('data-size-btn'), true);
    });
  });

  document.querySelectorAll('[data-speed-btn]').forEach((btn) => {
    btn.addEventListener('click', () => {
      applyVoiceSpeed(btn.getAttribute('data-speed-btn'), true);
    });
  });

  els.micBtn.addEventListener('click', startMicrophone);
  els.stopVoiceBtn.addEventListener('click', () => stopMicrophone(false));
  if (els.finishVoiceBtn) {
    els.finishVoiceBtn.addEventListener('click', () => stopMicrophone(true));
  }
  els.demoVoiceBtn.addEventListener('click', runDemoVoice);

  els.clearChatBtn.addEventListener('click', () => {
    stopMicrophone(false);
    els.recognizedBox.hidden = true;
    els.recognizedText.textContent = '';
    setVoiceState('idle', getCopy().statusTap);
    renderWelcomeMessage();
  });

  els.questionForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const val = els.questionInput.value.trim();
    if (!val) {
      els.inputError.textContent = state.lang === 'bn'
        ? 'অনুগ্রহ করে আপনার প্রশ্ন লিখুন অথবা মাইক বোতামে ট্যাপ করুন।'
        : state.lang === 'en'
          ? 'Please type a question first, or tap the microphone button to speak.'
          : 'Kripya pehle apna sawaal likhein, ya mic button par tap karke bolein.';
      els.inputError.hidden = false;
      els.questionInput.focus();
      return;
    }
    els.inputError.hidden = true;
    els.questionInput.value = '';
    handleUserQuestion(val);
  });

  els.questionInput.addEventListener('input', () => {
    if (!els.inputError.hidden) {
      els.inputError.hidden = true;
    }
  });

  els.schemeSearch.addEventListener('input', (e) => {
    state.searchQuery = e.target.value;
    renderSchemesGrid();
  });

  els.feedbackForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const topic = els.fbTopic.value.trim();
    if (!topic) {
      els.fbStatus.textContent = state.lang === 'bn'
        ? 'অনুগ্রহ করে প্রকল্পের নাম লিখুন।'
        : state.lang === 'en'
          ? 'Please enter the scheme or topic you need help with.'
          : 'Kripya yojana ya madad ka naam likhein.';
      els.fbStatus.hidden = false;
      els.fbTopic.focus();
      return;
    }
    els.fbStatus.textContent = getCopy().feedbackSuccess;
    els.fbStatus.hidden = false;
    els.fbName.value = '';
    els.fbTopic.value = '';
  });
}

function init() {
  cacheElements();
  initTheme();
  initNavigation();

  let savedLang = 'hi';
  let savedSize = 'normal';
  let savedSpeed = '0.95';
  try {
    savedLang = localStorage.getItem(STORAGE_KEYS.lang) || 'hi';
    savedSize = localStorage.getItem(STORAGE_KEYS.textSize) || 'normal';
    savedSpeed = localStorage.getItem(STORAGE_KEYS.voiceSpeed) || '0.95';
  } catch (_) {}

  applyTextSize(savedSize, false);
  applyVoiceSpeed(savedSpeed === '0.85' ? 0.85 : 1, false);
  applyLanguage(savedLang, false);
  renderWelcomeMessage();
  bindEvents();
  initPWA();
}

document.addEventListener('DOMContentLoaded', init);
