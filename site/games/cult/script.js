'use strict';

// ============================================================
// КОНФИГ
// ============================================================
const CONFIG = {
  GAME_APP_ID: '603470',
  LEADERBOARD_NAME: 'totalXP',
  SAVE_KEY: 'neon_save_v20',
  SAVE_INTERVAL: 30000,
  FULLSCREEN_AD_COOLDOWN: 3 * 60 * 1000,
  REBIRTH_REQUIREMENT: 1e9,
  REBIRTH_BONUS_PER: 0.25,
  MIN_LOAD_TIME: 1500,
  WHEEL_COOLDOWN: 24 * 60 * 60 * 1000,
  GAME_COOLDOWNS: {
    memory: 5 * 60 * 1000,
    tap: 5 * 60 * 1000,
    colors: 5 * 60 * 1000,
    pairs: 5 * 60 * 1000,
    changes: 5 * 60 * 1000,
    sum: 5 * 60 * 1000,
    mines: 5 * 60 * 1000
  },
  GIFT_COUNT: 10,
  GIFT_AD_COOLDOWN: 60 * 1000
};

const {
  LEADERBOARD_NAME, SAVE_KEY, SAVE_INTERVAL, FULLSCREEN_AD_COOLDOWN,
  REBIRTH_REQUIREMENT, REBIRTH_BONUS_PER, MIN_LOAD_TIME, WHEEL_COOLDOWN,
  GAME_COOLDOWNS, GIFT_COUNT, GIFT_AD_COOLDOWN
} = CONFIG;

function giftIntervalMinutes(index) { return index + 1; }

function giftUnit() {
  const passive = Math.max(1, getCPS()) * 30;
  const active = Math.max(1, getClickPowerBase()) * 20;
  const mid = Math.sqrt(passive * active);
  return Math.max(100, Math.floor(mid * 1.0));
}

const GIFT_DEFS = [
  { icon: '🩸', key: 'gift1',  type: 'energy',    mult: 0.5 },
  { icon: '🩸', key: 'gift2',  type: 'energy',    mult: 0.8 },
  { icon: '🕯️', key: 'gift3',  type: 'clickBoost', clickMult: 1.5, dur: 30 },
  { icon: '🩸', key: 'gift4',  type: 'energy',    mult: 1.2 },
  { icon: '☠️', key: 'gift5',  type: 'wheelCut',  cut: 0.25 },
  { icon: '🩸', key: 'gift6',  type: 'energy',    mult: 1.5 },
  { icon: '👁️', key: 'gift7',  type: 'clickBoost', clickMult: 2.0, dur: 45 },
  { icon: '🩸', key: 'gift8',  type: 'energy',    mult: 2.0 },
  { icon: '☠️', key: 'gift9',  type: 'wheelCombo',cut: 0.5, mult: 1.0 },
  { icon: '👹', key: 'gift10', type: 'mega',      mult: 3.0, clickMult: 2.0, dur: 60 }
];

// ============================================================
// УСТРОЙСТВО
// ============================================================
const DeviceInfo = (() => {
  const ua = navigator.userAgent || '';
  const isTouch = ('ontouchstart' in window) || navigator.maxTouchPoints > 0;
  const isIOS = /iPad|iPhone|iPod/.test(ua) && !window.MSStream;
  const isAndroid = /Android/i.test(ua);
  const isMobile = isIOS || isAndroid || /webOS|BlackBerry|IEMobile|Opera Mini/i.test(ua);
  const isTablet = isMobile && Math.min(window.innerWidth, window.innerHeight) >= 600;
  const cores = navigator.hardwareConcurrency || 2;
  const memory = navigator.deviceMemory || 2;
  const isLowEnd = cores <= 2 || memory <= 2;
  const prefersReducedMotion = window.matchMedia &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const type = isTablet ? 'tablet' : (isMobile ? 'mobile' : 'desktop');
  return { isTouch, isIOS, isAndroid, isMobile, isTablet, isDesktop: !isMobile, cores, memory, isLowEnd, prefersReducedMotion, type };
})();

const UI_UPDATE_INTERVAL = DeviceInfo.isLowEnd ? 250 : DeviceInfo.isMobile ? 180 : 80;
const TOAST_DURATION = DeviceInfo.isMobile ? 2400 : 3000;

// ============================================================
// РЕСУРСЫ
// ============================================================
const ResourceLoader = {
  buildBackupPath(p) {
    const m = p.match(/^(.*\/)?([^\/]+?)(\.[a-zA-Z0-9]+)$/);
    if (!m) return null;
    return './backup/' + m[2] + '_backup' + m[3];
  },
  async exists(url) {
    try {
      const r = await fetch(url, { method: 'HEAD', cache: 'no-store' });
      return r.ok;
    } catch (e) {
      try {
        const r = await fetch(url, { method: 'GET', cache: 'no-store' });
        return r.ok;
      } catch (e2) { return false; }
    }
  },
  async resolve(path, label) {
    if (await this.exists(path)) return path;
    const b = this.buildBackupPath(path);
    if (b && await this.exists(b)) return b;
    return null;
  }
};

// ============================================================
// ЯЗЫКИ
// ============================================================
const LANGUAGES = {
  ru: { flag: '🇷🇺', native: 'Русский' },
  en: { flag: '🇬🇧', native: 'English' },
  be: { flag: '🇧🇾', native: 'Беларуская' },
  de: { flag: '🇩🇪', native: 'Deutsch' },
  tr: { flag: '🇹🇷', native: 'Türkçe' },
  es: { flag: '🇪🇸', native: 'Español' }
};
function getLangFlag(code) { return LANGUAGES[code]?.flag || '🌐'; }

// ============================================================
// ИГРОВОЕ ВРЕМЯ
// ============================================================
let gameTime = 0;
let lastRealTime = performance.now();
let isPausedByVisibility = false;
let isPausedByUser = false;
let isPausedByPlatform = false;

function isGamePaused() {
  return isPausedByPlatform || isPausedByVisibility || isPausedByUser;
}

function updateGameTime() {
  const now = performance.now();
  if (!isGamePaused()) gameTime += (now - lastRealTime);
  lastRealTime = now;
}

// ============================================================
// SDK
// ============================================================
let ysdk = null;
let player = null;
let safeStorage = null;
let isPlayerAuthorized = false;
let saveInProgress = false;
let lastSaveTime = 0;
const SAVE_THROTTLE = DeviceInfo.isMobile ? 10000 : 5000;
let lastStatsSent = 0;
const STATS_THROTTLE = 60000;
let detectedLangFromSDK = null;
let loadingApiReadyCalled = false;

let sdkReadyResolve;
const sdkReadyPromise = new Promise(resolve => { sdkReadyResolve = resolve; });

// ============================================================
// ЗВУК — с авто-разблокировкой
// ============================================================
const AudioEngine = {
  ctx: null, masterGain: null, sfxGain: null, musicGain: null,
  musicPlaying: false, sfxVolume: 0.6, musicVolume: 0.4,
  enabled: true, paused: false, musicTimeout: null,
  currentTrack: null, currentTrackId: null,
  customSounds: { notification: null, success: null, error: null, tick: null },
  resolvedUrls: { notification: null, success: null, error: null, tick: null },
  _unlockBound: false,
  _pendingMusic: null,

  init() {
    if (this.ctx) return;
    try {
      this.ctx = new (window.AudioContext || window.webkitAudioContext)();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.enabled ? 1 : 0;
      this.masterGain.connect(this.ctx.destination);
      this.sfxGain = this.ctx.createGain();
      this.sfxGain.gain.value = this.sfxVolume;
      this.sfxGain.connect(this.masterGain);
      this.musicGain = this.ctx.createGain();
      this.musicGain.gain.value = this.musicVolume;
      this.musicGain.connect(this.masterGain);
    } catch (e) {}
    this.installUnlock();
  },

  // Разблокировка аудио на первое любое действие пользователя
  installUnlock() {
    if (this._unlockBound) return;
    this._unlockBound = true;
    const unlock = () => {
      try { if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume(); } catch (e) {}
      if (this._pendingMusic) {
        const t = this._pendingMusic;
        this._pendingMusic = null;
        this.playMusic(t);
      }
      // Пробуем доиграть музыку, если она застряла
      if (this.currentTrack && this.currentTrack.paused && this.enabled && !this.paused) {
        this.currentTrack.play().catch(() => {});
      }
      document.removeEventListener('pointerdown', unlock, true);
      document.removeEventListener('touchstart', unlock, true);
      document.removeEventListener('click', unlock, true);
      document.removeEventListener('keydown', unlock, true);
    };
    document.addEventListener('pointerdown', unlock, true);
    document.addEventListener('touchstart', unlock, true);
    document.addEventListener('click', unlock, true);
    document.addEventListener('keydown', unlock, true);
  },

  async preloadCustomSounds() {
    const sounds = [
      { key: 'notification', path: './sounds/notification.mp3' },
      { key: 'success',      path: './sounds/success.mp3' },
      { key: 'error',        path: './sounds/error.mp3' },
      { key: 'tick',         path: './sounds/tick.mp3' }
    ];
    for (const s of sounds) {
      const resolved = await ResourceLoader.resolve(s.path, 'sound ' + s.key);
      if (resolved) {
        const a = new Audio();
        a.preload = 'auto';
        a.src = resolved;
        a.volume = this.sfxVolume;
        this.customSounds[s.key] = a;
        this.resolvedUrls[s.key] = resolved;
      }
    }
  },

  playCustom(key) {
    const snd = this.customSounds[key];
    if (!snd || !this.enabled || this.paused) return false;
    try {
      const c = snd.cloneNode();
      c.volume = this.sfxVolume;
      c.play().catch(() => {});
      return true;
    } catch (e) { return false; }
  },

  resume() { if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume(); },

  playTone(freq, duration, type = 'sine', volume = 0.3, detune = 0) {
    if (!this.enabled || !this.ctx || this.paused) return;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = type;
    osc.frequency.value = freq;
    if (detune) osc.detune.value = detune;
    g.gain.setValueAtTime(0, this.ctx.currentTime);
    g.gain.linearRampToValueAtTime(volume, this.ctx.currentTime + 0.01);
    g.gain.exponentialRampToValueAtTime(0.001, this.ctx.currentTime + duration);
    osc.connect(g);
    g.connect(this.sfxGain);
    osc.start();
    osc.stop(this.ctx.currentTime + duration);
  },

  click() {
    this.playTone(70, 0.14, 'sawtooth', 0.16);
    this.playTone(40, 0.2, 'square', 0.1);
  },
  buy() {
    if (!this.playCustom('success')) {
      this.playTone(300, 0.14, 'sine', 0.18);
      setTimeout(() => this.playTone(200, 0.2, 'sine', 0.16), 80);
      setTimeout(() => this.playTone(140, 0.4, 'triangle', 0.12), 180);
    }
  },
  error() {
    if (!this.playCustom('error')) {
      this.playTone(90, 0.2, 'sawtooth', 0.22);
      setTimeout(() => this.playTone(70, 0.3, 'square', 0.18), 100);
    }
  },
  notification() {
    if (!this.playCustom('notification')) {
      this.playTone(420, 0.1, 'triangle', 0.14);
      setTimeout(() => this.playTone(380, 0.12, 'triangle', 0.12), 90);
    }
  },
  levelUp() {
    if (!this.playCustom('success')) {
      [180, 240, 300, 380].forEach((f, i) =>
        setTimeout(() => this.playTone(f, 0.3, 'triangle', 0.22), i * 100));
    }
  },
  gift() {
    if (!this.playCustom('notification')) {
      [600, 500, 400].forEach((f, i) =>
        setTimeout(() => this.playTone(f, 0.2, 'triangle', 0.15), i * 90));
    }
  },
  correct() { if (!this.playCustom('notification')) this.playTone(700, 0.1, 'sine', 0.18); },
  wrong() { if (!this.playCustom('error')) this.playTone(160, 0.2, 'sawtooth', 0.22); },
  success() {
    if (!this.playCustom('success')) {
      [440, 550, 660].forEach((f, i) =>
        setTimeout(() => this.playTone(f, 0.18, 'triangle', 0.2), i * 70));
    }
  },
  fail() { if (!this.playCustom('error')) this.playTone(200, 0.4, 'sawtooth', 0.2); },
  gameOver() { if (!this.playCustom('error')) this.playTone(300, 0.2, 'square', 0.2); },
  unlock() {
    if (!this.playCustom('success')) {
      [300, 400, 500, 700].forEach((f, i) =>
        setTimeout(() => this.playTone(f, 0.22, 'triangle', 0.22), i * 80));
    }
  },
  warn() { if (!this.playCustom('notification')) this.playTone(340, 0.18, 'square', 0.28); },
  reset() { if (!this.playCustom('error')) this.playTone(200, 0.2, 'sawtooth', 0.25); },
  achievement() {
    if (!this.playCustom('success')) {
      [400, 500, 620, 800, 1000].forEach((f, i) =>
        setTimeout(() => this.playTone(f, 0.2, 'triangle', 0.25), i * 80));
    }
  },
  rebirth() {
    if (!this.playCustom('success')) {
      [180, 220, 280, 380, 480, 620].forEach((f, i) =>
        setTimeout(() => this.playTone(f, 0.35, 'sine', 0.28), i * 110));
    }
  },
  jackpot() {
    if (!this.playCustom('success')) {
      [400, 520, 660, 800, 1000, 1200, 1500].forEach((f, i) =>
        setTimeout(() => this.playTone(f, 0.28, 'triangle', 0.3), i * 95));
    }
  },

  _lastTickTime: 0,
  wheelTick(intensity = 1) {
    if (!this.enabled || this.paused) return;
    const now = performance.now();
    if (now - this._lastTickTime < 60) return;
    this._lastTickTime = now;
    if (!this.ctx) return;
    this.playTone(160 + Math.random() * 60, 0.05, 'triangle', 0.12 * intensity);
  },
  wheelFinish() {
    if (!this.enabled || !this.ctx || this.paused) return;
    [400, 520, 700].forEach((f, i) =>
      setTimeout(() => this.playTone(f, 0.6, 'sine', 0.2), i * 100));
    setTimeout(() => this.playTone(1000, 0.8, 'sine', 0.15), 340);
  },
  wheelSpin(durationMs = 4200, totalTurnDeg = 0, startRotationDeg = 0, sectorsCount = 8) {
    if (!this.enabled || !this.ctx || this.paused) return;
    if (!totalTurnDeg || !sectorsCount) return;
    const token = Symbol('wheelSpin');
    this._wheelSpinToken = token;
    const startTime = performance.now();
    const total = durationMs;
    const anglePerSector = 360 / sectorsCount;
    const startAngle = startRotationDeg;
    const endAngle = startRotationDeg + totalTurnDeg;
    let lastSector = Math.floor(startAngle / anglePerSector);
    const step = () => {
      if (this._wheelSpinToken !== token) return;
      if (!this.enabled || this.paused) return;
      const elapsed = performance.now() - startTime;
      const t = Math.min(elapsed / total, 1);
      const progress = 1 - Math.pow(1 - t, 3);
      const currentAngle = startAngle + (endAngle - startAngle) * progress;
      const sector = Math.floor(currentAngle / anglePerSector);
      if (sector !== lastSector) { lastSector = sector; this.wheelTick(1 - t * 0.5); }
      if (elapsed < total) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  },
  stopWheelSpin() { this._wheelSpinToken = null; },

  playMusic(track) {
    this.stopMusic();
    this.currentTrackId = track ? track.id : null;
    if (!this.enabled || this.paused) return;
    if (track && track.url) {
      try {
        const a = new Audio();
        a.src = track.url;
        a.loop = true;
        a.volume = this.musicVolume;
        a.preload = 'auto';
        this.currentTrack = a;
        const p = a.play();
        if (p && typeof p.catch === 'function') {
          p.catch(() => {
            this._pendingMusic = track;
            this.installUnlock();
          });
        }
        return;
      } catch (e) { this.startSynthMusic(); return; }
    }
    this.startSynthMusic();
  },

  startSynthMusic() {
    if (this.ctx && this.ctx.state === 'suspended') { try { this.ctx.resume(); } catch (e) {} }
    if (!this.enabled || !this.ctx || this.musicPlaying || this.paused) return;
    this.musicPlaying = true;
    const notes = [55, 58.27, 61.74, 65.41, 61.74, 58.27, 55, 51.91];
    let idx = 0;
    const next = () => {
      if (!this.musicPlaying || !this.enabled || this.paused) return;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.value = notes[idx % notes.length];
      g.gain.setValueAtTime(0, this.ctx.currentTime);
      g.gain.linearRampToValueAtTime(0.05, this.ctx.currentTime + 1.2);
      g.gain.linearRampToValueAtTime(0, this.ctx.currentTime + 3.5);
      osc.connect(g);
      g.connect(this.musicGain);
      osc.start();
      osc.stop(this.ctx.currentTime + 3.7);
      idx++;
      this.musicTimeout = setTimeout(next, 1800);
    };
    next();
  },

  stopMusic() {
    this.musicPlaying = false;
    if (this.musicTimeout) { clearTimeout(this.musicTimeout); this.musicTimeout = null; }
    if (this.currentTrack) { try { this.currentTrack.pause(); this.currentTrack.currentTime = 0; } catch (e) {} this.currentTrack = null; }
  },
  pauseMusic() {
    this.musicPlaying = false;
    if (this.musicTimeout) { clearTimeout(this.musicTimeout); this.musicTimeout = null; }
    if (this.currentTrack) { try { this.currentTrack.pause(); } catch (e) {} }
  },
  resumeMusic() {
    if (!this.enabled || this.paused) return;
    if (this.currentTrack) {
      try {
        const p = this.currentTrack.play();
        if (p && typeof p.catch === 'function') p.catch(() => {
          const t = getMusicTrack(this.currentTrackId);
          if (t) { this._pendingMusic = { id: t.id, url: t.resolvedUrl || null }; this.installUnlock(); }
        });
        return;
      } catch (e) {}
    }
    if (this.currentTrackId) { const t = getMusicTrack(this.currentTrackId); if (t) this.playMusic(t); }
  },

  setSfxVolume(v) {
    this.sfxVolume = v;
    if (this.sfxGain) this.sfxGain.gain.value = v;
    Object.values(this.customSounds).forEach(s => { if (s) s.volume = v; });
  },
  setMusicVolume(v) {
    this.musicVolume = v;
    if (this.musicGain) this.musicGain.gain.value = v;
    if (this.currentTrack) this.currentTrack.volume = v;
  },
  setEnabled(on) {
    this.enabled = on;
    if (this.masterGain) this.masterGain.gain.value = on ? 1 : 0;
    if (!on) { this.stopMusic(); }
    else if (gameStarted) {
      const t = getMusicTrack(state.settings.currentTrack || 'track1');
      if (t) this.playMusic(t);
    }
  },
  pause() {
    this.paused = true;
    this.pauseMusic();
    this.stopWheelSpin();
    if (this.musicGain) this.musicGain.gain.value = 0;
    if (this.sfxGain) this.sfxGain.gain.value = 0;
    Object.values(this.customSounds).forEach(s => { if (s) s.volume = 0; });
  },
  unpause() {
    this.paused = false;
    if (this.musicGain) this.musicGain.gain.value = this.musicVolume;
    if (this.sfxGain) this.sfxGain.gain.value = this.sfxVolume;
    Object.values(this.customSounds).forEach(s => { if (s) s.volume = this.sfxVolume; });
    this.resumeMusic();
  }
};

// ============================================================
// МУЗЫКА
// ============================================================
const MUSIC_TRACKS = [
  { id: 'track1', icon: '🕯️', name_ru: 'Шёпот в темноте',  name_en: 'Whisper in the Dark',  name_be: 'Шэпт у цемры',  name_de: 'Flüstern im Dunkeln', name_tr: 'Karanlıkta Fısıltı', name_es: 'Susurro en la Oscuridad', requiredLevel: 1,  url: './sounds/music/track1.mp3', resolvedUrl: null },
  { id: 'track2', icon: '🩸', name_ru: 'Кровавый ритуал',   name_en: 'Blood Ritual',          name_be: 'Крывавы рытуал', name_de: 'Blutritual',          name_tr: 'Kan Ritüeli',        name_es: 'Ritual de Sangre',       requiredLevel: 5,  url: './sounds/music/track2.mp3', resolvedUrl: null },
  { id: 'track3', icon: '💀', name_ru: 'Костяной хор',     name_en: 'Bone Choir',            name_be: 'Касцяны хор',   name_de: 'Knochenchor',         name_tr: 'Kemik Korosu',       name_es: 'Coro de Huesos',         requiredLevel: 10, url: './sounds/music/track3.mp3', resolvedUrl: null },
  { id: 'track4', icon: '👁️', name_ru: 'Взор бездны',     name_en: 'Gaze of the Abyss',     name_be: 'Позірк бездані', name_de: 'Blick des Abgrunds',  name_tr: 'Uçurumun Bakışı',    name_es: 'Mirada del Abismo',      requiredLevel: 20, url: './sounds/music/track4.mp3', resolvedUrl: null },
  { id: 'track5', icon: '👹', name_ru: 'Пробуждение',      name_en: 'Awakening',             name_be: 'Абуджэнне',     name_de: 'Erwachen',            name_tr: 'Uyanış',             name_es: 'Despertar',              requiredLevel: 35, url: './sounds/music/track5.mp3', resolvedUrl: null }
];

function getMusicTrack(id) { return MUSIC_TRACKS.find(t => t.id === id) || MUSIC_TRACKS[0]; }
function getMusicTrackName(tr) { const l = currentLang || 'ru'; return tr[`name_${l}`] || tr.name_ru; }
function isMusicUnlocked(id) { const tr = getMusicTrack(id); if (!tr) return false; return state.level >= tr.requiredLevel; }
function selectMusic(id) {
  if (!isMusicUnlocked(id)) return false;
  state.settings.currentTrack = id;
  const tr = getMusicTrack(id);
  if (tr) AudioEngine.playMusic({ id: tr.id, url: tr.resolvedUrl || null });
  return true;
}
async function initMusic() {
  for (const tr of MUSIC_TRACKS) {
    tr.resolvedUrl = await ResourceLoader.resolve(tr.url, 'music ' + tr.id);
  }
}

// ============================================================
// ТЕМЫ
// ============================================================
const THEMES = [
  { id: 'hell-red',     icon: '🩸', name_ru: 'Ад',         name_en: 'Hell',        name_be: 'Пекла',        name_de: 'Hölle',       name_tr: 'Cehennem',     name_es: 'Infierno',      requiredLevel: 1  },
  { id: 'rot-green',    icon: '🧪', name_ru: 'Гниль',      name_en: 'Rot',         name_be: 'Гніль',        name_de: 'Fäulnis',     name_tr: 'Çürük',        name_es: 'Podredumbre',   requiredLevel: 1  },
  { id: 'void-purple',  icon: '👁️', name_ru: 'Бездна',     name_en: 'Void',        name_be: 'Бездань',      name_de: 'Leere',       name_tr: 'Boşluk',       name_es: 'Vacío',         requiredLevel: 1  },
  { id: 'bone-white',   icon: '💀', name_ru: 'Кости',      name_en: 'Bone',        name_be: 'Косці',        name_de: 'Knochen',     name_tr: 'Kemik',        name_es: 'Hueso',         requiredLevel: 3  },
  { id: 'rust-copper',  icon: '⛓️', name_ru: 'Ржавчина',  name_en: 'Rust',        name_be: 'Іржа',         name_de: 'Rost',        name_tr: 'Pas',          name_es: 'Óxido',         requiredLevel: 6  },
  { id: 'plague-yellow',icon: '☣️', name_ru: 'Чума',       name_en: 'Plague',      name_be: 'Чума',         name_de: 'Pest',        name_tr: 'Veba',         name_es: 'Plaga',         requiredLevel: 10 },
  { id: 'blood-iron',   icon: '⚔️', name_ru: 'Железо',     name_en: 'Iron',        name_be: 'Жалеза',       name_de: 'Eisen',       name_tr: 'Demir',        name_es: 'Hierro',        requiredLevel: 15 },
  { id: 'occult-gold',  icon: '🕯️', name_ru: 'Оккульт',    name_en: 'Occult',      name_be: 'Акульт',       name_de: 'Okkult',      name_tr: 'Okült',        name_es: 'Oculto',        requiredLevel: 22 },
  { id: 'cursed-moss',  icon: '🌿', name_ru: 'Проклятье',  name_en: 'Curse',       name_be: 'Праклён',      name_de: 'Fluch',       name_tr: 'Lanet',        name_es: 'Maldición',     requiredLevel: 30 },
  { id: 'final-black',  icon: '⬛', name_ru: 'Ничто',      name_en: 'Nothing',     name_be: 'Нішто',        name_de: 'Nichts',      name_tr: 'Hiçlik',       name_es: 'Nada',          requiredLevel: 40 }
];

function getTheme(id) { return THEMES.find(t => t.id === id) || THEMES[0]; }
function getThemeName(th) { const l = currentLang || 'ru'; return th[`name_${l}`] || th.name_ru; }
function isThemeUnlocked(id) { const th = getTheme(id); if (!th) return false; return state.level >= th.requiredLevel; }
function applyTheme(id) {
  if (!isThemeUnlocked(id)) return false;
  state.settings.currentTheme = id;
  document.body.dataset.theme = id;
  return true;
}

// ============================================================
// ДАННЫЕ
// ============================================================
const UPGRADES = [
  { id: 'u1',  icon: '🩸', max: 50, base: 30,        mult: 1.10, val: 1,        req: 1  },
  { id: 'u2',  icon: '🦴', max: 50, base: 75,        mult: 1.10, val: 3,        req: 3  },
  { id: 'u3',  icon: '🔪', max: 50, base: 190,       mult: 1.10, val: 6,        req: 6  },
  { id: 'u4',  icon: '⛓️', max: 50, base: 470,       mult: 1.10, val: 16,       req: 10 },
  { id: 'u5',  icon: '🕯️', max: 50, base: 1200,      mult: 1.10, val: 39,       req: 15 },
  { id: 'u6',  icon: '💀', max: 50, base: 3000,      mult: 1.10, val: 98,       req: 21 },
  { id: 'u7',  icon: '☠️', max: 50, base: 7400,      mult: 1.10, val: 245,      req: 28 },
  { id: 'u8',  icon: '👁️', max: 50, base: 18000,     mult: 1.10, val: 613,      req: 36 },
  { id: 'u9',  icon: '🐍', max: 50, base: 46000,     mult: 1.10, val: 1533,     req: 45 },
  { id: 'u10', icon: '🦇', max: 50, base: 115000,    mult: 1.10, val: 3832,     req: 55 },
  { id: 'u11', icon: '🕷️', max: 50, base: 290000,    mult: 1.10, val: 9581,     req: 66 },
  { id: 'u12', icon: '👹', max: 50, base: 720000,    mult: 1.10, val: 23954,    req: 78 },
  { id: 'u13', icon: '🧟', max: 50, base: 1800000,   mult: 1.10, val: 59885,    req: 91 },
  { id: 'u14', icon: '👻', max: 50, base: 4500000,   mult: 1.10, val: 149713,   req: 105 },
  { id: 'u15', icon: '😈', max: 50, base: 11200000,  mult: 1.10, val: 374282,   req: 120 }
];

const GENERATORS = [
  { id: 'g1',  icon: '🕯️', max: 50, base: 100,       mult: 1.10, cps: 1,        req: 1  },
  { id: 'g2',  icon: '🗿', max: 50, base: 250,       mult: 1.10, cps: 3,        req: 3  },
  { id: 'g3',  icon: '⚰️', max: 50, base: 625,       mult: 1.10, cps: 6,        req: 6  },
  { id: 'g4',  icon: '🏚️', max: 50, base: 1560,      mult: 1.10, cps: 16,       req: 10 },
  { id: 'g5',  icon: '⛪', max: 50, base: 3900,      mult: 1.10, cps: 39,       req: 15 },
  { id: 'g6',  icon: '🕍', max: 50, base: 9800,      mult: 1.10, cps: 98,       req: 21 },
  { id: 'g7',  icon: '🏛️', max: 50, base: 24500,     mult: 1.10, cps: 245,      req: 28 },
  { id: 'g8',  icon: '🔮', max: 50, base: 61000,     mult: 1.10, cps: 613,      req: 36 },
  { id: 'g9',  icon: '📿', max: 50, base: 153000,    mult: 1.10, cps: 1533,     req: 45 },
  { id: 'g10', icon: '🧿', max: 50, base: 383000,    mult: 1.10, cps: 3832,     req: 55 },
  { id: 'g11', icon: '☦️', max: 50, base: 958000,    mult: 1.10, cps: 9581,     req: 66 },
  { id: 'g12', icon: '🔯', max: 50, base: 2400000,   mult: 1.10, cps: 23954,    req: 78 },
  { id: 'g13', icon: '🕉️', max: 50, base: 6000000,   mult: 1.10, cps: 59885,    req: 91 },
  { id: 'g14', icon: '☯️', max: 50, base: 15000000,  mult: 1.10, cps: 149713,   req: 105 },
  { id: 'g15', icon: '🛕', max: 50, base: 37000000,  mult: 1.10, cps: 374282,   req: 120 }
];

// ============================================================
// СОСТОЯНИЕ
// ============================================================
let state = createDefaultState();
let currentTab = 'upgrades';
let activeGame = null;
let gameTimers = [];
let gameTimeLeft = 0;
let gameTimeMax = 0;
let gameTimerInterval = null;
let cooldownInterval = null;
let lastFullscreenAdTime = 0;
let isGameplayActive = false;
let gameStarted = false;
let introScreenVisible = false;
let profileRefreshInterval = null;
let giftTickInterval = null;
let mainLoopInterval = null;
let achievementsCheckInterval = null;
let fullscreenAdTimeout = null;
let saveInterval = null;
let giftPanelTimer = null;

function createDefaultState() {
  return {
    energy: 0, level: 1, xp: 0, xpNeeded: 100,
    ups: {}, gens: {},
    stats: { clicks: 0, games: 0 },
    settings: {
      sfxVolume: 0.6, musicVolume: 0.4, soundEnabled: true,
      currentTrack: 'track1', currentTheme: 'hell-red',
      lastWheelSpin: 0, giftIndex: 0, giftTimer: 0,
      giftAdUsed: false, giftAdCooldownUntil: 0
    },
    gameCooldowns: {
      memory: null, tap: null, colors: null, pairs: null,
      changes: null, sum: null, mines: null
    },
    clickBoost: { multiplier: 1, endsAt: 0 },
    meta: {
      totalClicks: 0, totalUpgrades: 0, totalXP: 0, totalEnergyEarned: 0,
      totalPlaytime: 0, rebirths: 0, rebirthBonus: 0, bestLevel: 1,
      totalGames: 0, totalGifts: 0,
      unlockedAchievements: [], unlockedMusic: [], unlockedThemes: []
    }
  };
}

// ============================================================
// УТИЛИТЫ
// ============================================================
const _numCache = new Map();
function formatNum(n) {
  if (!isFinite(n) || isNaN(n)) return '0';
  const key = n < 1e6 ? Math.floor(n) : n;
  if (_numCache.has(key)) return _numCache.get(key);
  let r;
  if (n >= 1e15) r = (n / 1e15).toFixed(2) + 'Кв';
  else if (n >= 1e12) r = (n / 1e12).toFixed(2) + 'Т';
  else if (n >= 1e9) r = (n / 1e9).toFixed(2) + 'Млрд';
  else if (n >= 1e6) r = (n / 1e6).toFixed(2) + 'Млн';
  else if (n >= 1e3) r = (n / 1e3).toFixed(1) + 'тыс';
  else r = Math.floor(n).toString();
  if (_numCache.size > 2000) _numCache.clear();
  _numCache.set(key, r);
  return r;
}
function formatTime(ms) {
  const totalSec = Math.max(0, Math.ceil(ms / 1000));
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${m}:${s.toString().padStart(2, '0')}`;
}
function formatLongTime(ms) {
  const totalSec = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  if (h > 0) return `${h}ч ${m}м`;
  if (m > 0) return `${m}:${s.toString().padStart(2, '0')}`;
  return `${s}с`;
}
function formatPlaytime(ms) {
  const totalSec = Math.floor(ms / 1000);
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  if (h > 0) return `${h}ч ${m}м`;
  return `${m}м`;
}
function getPrice(base, mult, count) {
  const p = base * Math.pow(mult, count);
  return isFinite(p) ? Math.floor(p) : Infinity;
}
function getClickPowerBase() {
  let p = 1;
  for (const u of UPGRADES) {
    const lvl = state.ups[u.id] || 0;
    p += lvl * u.val * (1 + lvl * 0.02);
  }
  return p * (1 + (state.meta.rebirthBonus || 0));
}
function getClickPower() {
  const base = getClickPowerBase();
  if (state.clickBoost && gameTime < state.clickBoost.endsAt) {
    return base * (state.clickBoost.multiplier || 1);
  }
  return base;
}
function getCPS() {
  let c = 0;
  for (const g of GENERATORS) {
    const lvl = state.gens[g.id] || 0;
    c += lvl * g.cps * (1 + lvl * 0.02);
  }
  return c * (1 + (state.meta.rebirthBonus || 0));
}
function addEnergy(amount) {
  state.energy += amount;
  if (amount > 0) state.meta.totalEnergyEarned = (state.meta.totalEnergyEarned || 0) + amount;
}
function addXP(amount) {
  state.xp += amount;
  state.meta.totalXP = (state.meta.totalXP || 0) + amount;
  let leveled = false;
  while (state.xp >= state.xpNeeded) {
    state.xp -= state.xpNeeded;
    state.level++;
    state.xpNeeded = Math.floor(state.xpNeeded * 1.22);
    leveled = true;
  }
  if (state.level > state.meta.bestLevel) state.meta.bestLevel = state.level;
  if (leveled) {
    AudioEngine.levelUp();
    showToast(`🩸 ${t('levelUp')}: ${state.level}`, 'success');
    if (currentTab !== 'games') renderContent();
  }
}

// ============================================================
// КУЛДАУНЫ
// ============================================================
function getGameCooldownRemaining(id) {
  const startGameTime = state.gameCooldowns[id];
  if (startGameTime == null) return 0;
  const cd = GAME_COOLDOWNS[id] || 300000;
  return Math.max(0, cd - (gameTime - startGameTime));
}
function isGameAvailable(id) { return getGameCooldownRemaining(id) === 0; }
function setGameCooldown(id) { state.gameCooldowns[id] = gameTime; }

// ============================================================
// НАГРАДЫ
// ============================================================
function getMiniGameReward(gameId, perf) {
  const cps = getCPS();
  const clickPower = getClickPower();
  const passiveReward = cps * 60;
  const activeReward = clickPower * 40;
  let base;
  if (cps > 0 && clickPower > 1) base = Math.sqrt(passiveReward * activeReward);
  else if (cps > 0) base = passiveReward;
  else base = activeReward;
  const minReward = {
    memory: 500, tap: 200, colors: 400,
    pairs: 300, changes: 350, sum: 400,
    mines: 500
  }[gameId] || 200;
  let mult = 1;
  if (gameId === 'memory') mult = Math.min(Math.max(perf * 0.4, 1), 4);
  else if (gameId === 'tap') mult = Math.min(Math.max(perf / 40, 1), 4);
  else if (gameId === 'colors') mult = Math.min(Math.max(perf * 0.5, 1), 5);
  else if (gameId === 'pairs') mult = Math.min(Math.max(perf * 0.3, 1), 4);
  else if (gameId === 'changes') mult = Math.min(Math.max(perf * 0.4, 1), 5);
  else if (gameId === 'sum') mult = Math.min(Math.max(perf * 0.5, 1), 4);
  else if (gameId === 'mines') mult = Math.min(Math.max(perf * 0.3, 1), 5);
  const result = Math.max(minReward, base) * mult;
  return isFinite(result) ? Math.floor(result) : minReward;
}

// ============================================================
// АНТИЧИТ
// ============================================================
const AutoClickerGuard = {
  history: [], MAX_CPS: DeviceInfo.isMobile ? 24 : 18, SUSPICIOUS_CPS: DeviceInfo.isMobile ? 16 : 12, warnings: 0, blockedUntil: 0,
  check() {
    const now = performance.now();
    if (now < this.blockedUntil) return false;
    this.history.push(now);
    while (this.history.length > 0 && now - this.history[0] > 1000) this.history.shift();
    if (this.history.length > this.MAX_CPS) { this.warn(); return false; }
    if (this.history.length > this.SUSPICIOUS_CPS) {
      const intervals = [];
      for (let i = 1; i < this.history.length; i++) intervals.push(this.history[i] - this.history[i - 1]);
      const avg = intervals.reduce((a, b) => a + b, 0) / intervals.length;
      const variance = intervals.reduce((a, b) => a + (b - avg) ** 2, 0) / intervals.length;
      if (variance < 9) { this.warn(); return false; }
    }
    return true;
  },
  warn() {
    this.warnings++;
    if (this.warnings >= 5) {
      this.blockedUntil = performance.now() + 3000;
      this.warnings = 0;
      AudioEngine.warn();
      showToast(t('autoClickerWarn'), 'warn');
    } else if (this.warnings === 3) {
      AudioEngine.warn();
      showToast(t('autoClickerWarn'), 'warn');
    }
  },
  reset() { this.history = []; this.warnings = 0; this.blockedUntil = 0; }
};

// ============================================================
// ТОСТЫ
// ============================================================
const TOAST_PRIORITY = { error: 4, achievement: 4, warn: 3, gift: 2, success: 2, normal: 1 };

const ToastManager = {
  MAX_TOASTS: DeviceInfo.isMobile ? 3 : 4,
  DURATION: TOAST_DURATION,
  activeToasts: [],
  _lastByKey: {},
  _key(type, msg) { return type + '::' + msg; },
  show(msg, type = 'normal') {
    try {
      const container = document.getElementById('toasts');
      if (!container) return null;
      const key = this._key(type, msg);
      const existing = this._lastByKey[key];
      if (existing && existing.el && existing.el.isConnected && !existing.el.classList.contains('leaving')) {
        existing.count = (existing.count || 1) + 1;
        this._updateBadge(existing);
        this._restartTimer(existing);
        return existing.el;
      }
      if (this.activeToasts.length >= this.MAX_TOASTS) {
        const myPrio = TOAST_PRIORITY[type] || 1;
        let victimIdx = -1, victimPrio = Infinity;
        for (let i = 0; i < this.activeToasts.length; i++) {
          const t = this.activeToasts[i];
          if (!t.el || !t.el.isConnected) continue;
          if (t.el.classList.contains('leaving')) continue;
          const p = TOAST_PRIORITY[t.type] || 1;
          if (p < victimPrio) { victimPrio = p; victimIdx = i; }
        }
        if (victimIdx < 0 || myPrio < victimPrio) return null;
        this.remove(this.activeToasts[victimIdx].el);
      }
      const icons = { normal: '📜', success: '🩸', error: '💀', gift: '🕯️', warn: '⚠️', achievement: '🏺' };
      const toast = document.createElement('div');
      toast.className = `toast ${type === 'normal' ? '' : type}`;
      toast.innerHTML = `
        <span class="toast-icon">${icons[type] || icons.normal}</span>
        <span class="toast-text">${this.escapeHtml(msg)}</span>
        <span class="toast-badge" style="display:none"></span>
        <div class="toast-progress" style="animation-duration: ${this.DURATION}ms"></div>
      `;
      container.appendChild(toast);
      const entry = { el: toast, type, msg, key, count: 1, timeout: null };
      toast._entry = entry;
      this.activeToasts.push(entry);
      this._lastByKey[key] = entry;
      try {
        if (type === 'error' || type === 'warn') AudioEngine.error();
        else if (type === 'success' || type === 'achievement' || type === 'gift') AudioEngine.success();
        else AudioEngine.notification();
      } catch (e) {}
      this._restartTimer(entry);
      toast.onclick = () => this.remove(toast);
      return toast;
    } catch (e) { return null; }
  },
  _restartTimer(entry) {
    if (!entry || !entry.el) return;
    if (entry.timeout) { clearTimeout(entry.timeout); entry.timeout = null; }
    const bar = entry.el.querySelector('.toast-progress');
    if (bar) {
      const parent = bar.parentNode;
      bar.remove();
      const fresh = document.createElement('div');
      fresh.className = 'toast-progress';
      fresh.style.animationDuration = this.DURATION + 'ms';
      parent.appendChild(fresh);
    }
    entry.timeout = setTimeout(() => this.remove(entry.el), this.DURATION);
  },
  _updateBadge(entry) {
    if (!entry || !entry.el) return;
    let badge = entry.el.querySelector('.toast-badge');
    if (!badge) { badge = document.createElement('span'); badge.className = 'toast-badge'; entry.el.appendChild(badge); }
    if (entry.count > 1) {
      badge.textContent = '×' + entry.count;
      badge.style.display = 'inline-block';
      badge.style.transform = 'scale(1.25)';
      setTimeout(() => { badge.style.transform = 'scale(1)'; }, 120);
    } else badge.style.display = 'none';
  },
  remove(el) {
    try {
      if (!el || !el.parentNode) return;
      if (el._removing) return;
      el._removing = true;
      const entry = el._entry;
      if (entry) {
        if (entry.timeout) { clearTimeout(entry.timeout); entry.timeout = null; }
        const idx = this.activeToasts.indexOf(entry);
        if (idx >= 0) this.activeToasts.splice(idx, 1);
        if (this._lastByKey[entry.key] === entry) delete this._lastByKey[entry.key];
      }
      el.onclick = null;
      el.classList.add('leaving');
      setTimeout(() => { if (el.parentNode) el.parentNode.removeChild(el); }, 400);
    } catch (e) {}
  },
  escapeHtml(text) {
    const div = document.createElement('div');
    div.textContent = String(text);
    return div.innerHTML;
  }
};
function showToast(msg, type = 'normal') { ToastManager.show(msg, type); }
function escapeHtml(text) {
  const div = document.createElement('div');
  div.textContent = String(text);
  return div.innerHTML;
}

// ============================================================
// АРТЕФАКТЫ
// ============================================================
const ACHIEVEMENTS = [
  { id: 'first_click',    icon: '🩸', check: (s, m) => m.totalClicks >= 1,         goal: 1,      value: (s, m) => m.totalClicks },
  { id: 'click_100',      icon: '🩸', check: (s, m) => m.totalClicks >= 100,       goal: 100,    value: (s, m) => m.totalClicks },
  { id: 'click_1000',     icon: '🦴', check: (s, m) => m.totalClicks >= 1000,      goal: 1000,   value: (s, m) => m.totalClicks },
  { id: 'click_10000',    icon: '💀', check: (s, m) => m.totalClicks >= 10000,     goal: 10000,  value: (s, m) => m.totalClicks },
  { id: 'click_100000',   icon: '☠️', check: (s, m) => m.totalClicks >= 100000,    goal: 100000, value: (s, m) => m.totalClicks },
  { id: 'first_upgrade',  icon: '🔪', check: (s, m) => m.totalUpgrades >= 1,       goal: 1,      value: (s, m) => m.totalUpgrades },
  { id: 'upgrade_50',     icon: '⛓️', check: (s, m) => m.totalUpgrades >= 50,      goal: 50,     value: (s, m) => m.totalUpgrades },
  { id: 'upgrade_200',    icon: '👹', check: (s, m) => m.totalUpgrades >= 200,     goal: 200,    value: (s, m) => m.totalUpgrades },
  { id: 'level_5',        icon: '🕯️', check: (s) => s.level >= 5,                  goal: 5,      value: (s) => s.level },
  { id: 'level_10',       icon: '🕍', check: (s) => s.level >= 10,                 goal: 10,     value: (s) => s.level },
  { id: 'level_25',       icon: '🏚️', check: (s) => s.level >= 25,                 goal: 25,     value: (s) => s.level },
  { id: 'level_50',       icon: '😈', check: (s) => s.level >= 50,                 goal: 50,     value: (s) => s.level },
  { id: 'cps_100',        icon: '🧪', check: () => getCPS() >= 100,               goal: 100,    value: () => getCPS() },
  { id: 'cps_1000',       icon: '☣️', check: () => getCPS() >= 1000,              goal: 1000,   value: () => getCPS() },
  { id: 'cps_10000',      icon: '👁️', check: () => getCPS() >= 10000,             goal: 10000,  value: () => getCPS() },
  { id: 'first_game',     icon: '🎭', check: (s, m) => m.totalGames >= 1,          goal: 1,      value: (s, m) => m.totalGames },
  { id: 'games_10',       icon: '🎪', check: (s, m) => m.totalGames >= 10,         goal: 10,     value: (s, m) => m.totalGames },
  { id: 'games_50',       icon: '🏺', check: (s, m) => m.totalGames >= 50,         goal: 50,     value: (s, m) => m.totalGames },
  { id: 'energy_1m',      icon: '🔮', check: (s, m) => m.totalEnergyEarned >= 1e6,  goal: 1e6,    value: (s, m) => m.totalEnergyEarned },
  { id: 'energy_1b',      icon: '📿', check: (s, m) => m.totalEnergyEarned >= 1e9,  goal: 1e9,    value: (s, m) => m.totalEnergyEarned },
  { id: 'energy_1t',      icon: '⚰️', check: (s, m) => m.totalEnergyEarned >= 1e12, goal: 1e12,   value: (s, m) => m.totalEnergyEarned },
  { id: 'rebirth_1',      icon: '🔄', check: (s, m) => m.rebirths >= 1,            goal: 1,      value: (s, m) => m.rebirths },
  { id: 'rebirth_5',      icon: '♻️', check: (s, m) => m.rebirths >= 5,            goal: 5,      value: (s, m) => m.rebirths },
  { id: 'rebirth_10',     icon: '🧟', check: (s, m) => m.rebirths >= 10,           goal: 10,     value: (s, m) => m.rebirths },
  {
    id: 'max_generators', icon: '🏛️',
    check: (s) => {
      for (const g of GENERATORS) if ((s.gens[g.id] || 0) < g.max) return false;
      return true;
    },
    goal: 1,
    value: (s) => {
      let total = 0, mx = 0;
      for (const g of GENERATORS) { total += (s.gens[g.id] || 0); mx += g.max; }
      return mx > 0 ? total / mx : 0;
    }
  }
];

const ACHIEVEMENT_NAMES = {
  ru: ['Первый порез','100 порезов','1000 порезов','10К порезов','100К порезов','Первый ритуал','50 ритуалов','200 ритуалов','Стадия 5','Стадия 10','Стадия 25','Стадия 50','100 гнили/с','1К гнили/с','10К гнили/с','Первое испытание','10 испытаний','50 испытаний','1М плоти','1Млрд плоти','1Т плоти','Первая реинкарнация','5 реинкарнаций','10 реинкарнаций','Все культы на максимум'],
  en: ['First Cut','100 Cuts','1000 Cuts','10K Cuts','100K Cuts','First Ritual','50 Rituals','200 Rituals','Stage 5','Stage 10','Stage 25','Stage 50','100 Rot/s','1K Rot/s','10K Rot/s','First Trial','10 Trials','50 Trials','1M Flesh','1B Flesh','1T Flesh','First Rebirth','5 Rebirths','10 Rebirths','All Cults Maxed'],
  be: ['Першы парэз','100 парэзаў','1000 парэзаў','10К парэзаў','100К парэзаў','Першы рытуал','50 рытуалаў','200 рытуалаў','Стадыя 5','Стадыя 10','Стадыя 25','Стадыя 50','100 гнілі/с','1К гнілі/с','10К гнілі/с','Першае выпрабаванне','10 выпрабаванняў','50 выпрабаванняў','1М плоці','1Млрд плоці','1Т плоці','Першае пераўвасабленне','5 пераўвасабленняў','10 пераўвасабленняў','Усе культы на максімум'],
  de: ['Erster Schnitt','100 Schnitte','1000 Schnitte','10K Schnitte','100K Schnitte','Erstes Ritual','50 Rituale','200 Rituale','Stufe 5','Stufe 10','Stufe 25','Stufe 50','100 Fäulnis/s','1K Fäulnis/s','10K Fäulnis/s','Erste Prüfung','10 Prüfungen','50 Prüfungen','1M Fleisch','1Mrd Fleisch','1Bio Fleisch','Erste Wiedergeburt','5 Wiedergeburten','10 Wiedergeburten','Alle Kulte maximiert'],
  tr: ['İlk Kesik','100 Kesik','1000 Kesik','10B Kesik','100B Kesik','İlk Ritüel','50 Ritüel','200 Ritüel','Aşama 5','Aşama 10','Aşama 25','Aşama 50','100 Çürük/sn','1B Çürük/sn','10B Çürük/sn','İlk Sınav','10 Sınav','50 Sınav','1M Et','1Mlr Et','1T Et','İlk Reenkarnasyon','5 Reenkarnasyon','10 Reenkarnasyon','Tüm Kültler Maksimumda'],
  es: ['Primer Corte','100 Cortes','1000 Cortes','10K Cortes','100K Cortes','Primer Ritual','50 Rituales','200 Rituales','Etapa 5','Etapa 10','Etapa 25','Etapa 50','100 Podredumbre/s','1K Podredumbre/s','10K Podredumbre/s','Primera Prueba','10 Pruebas','50 Pruebas','1M Carne','1MM Carne','1T Carne','Primer Renacimiento','5 Renacimientos','10 Renacimientos','Todos los Cultos al Máximo']
};

function getAchievementName(idx) {
  const arr = ACHIEVEMENT_NAMES[currentLang || 'ru'] || ACHIEVEMENT_NAMES.ru;
  return arr[idx] || ACHIEVEMENTS[idx].id;
}

function checkAchievements() {
  if (!state.meta.unlockedAchievements) state.meta.unlockedAchievements = [];
  let newUnlocked = false;
  for (const ach of ACHIEVEMENTS) {
    if (state.meta.unlockedAchievements.includes(ach.id)) continue;
    try {
      if (ach.check(state, state.meta)) {
        state.meta.unlockedAchievements.push(ach.id);
        newUnlocked = true;
        const idx = ACHIEVEMENTS.indexOf(ach);
        const name = getAchievementName(idx);
        AudioEngine.achievement();
        showToast(`🏺 ${t('achUnlocked')}: ${name}`, 'achievement');
      }
    } catch (e) {}
  }
  if (newUnlocked && currentTab === 'achievements') renderContent();
}

// ============================================================
// ПЕРЕВОДЫ
// ============================================================
const TRANSLATIONS = {
  ru: {
    pageTitle: 'ПРОБУЖДЕНИЕ — КУЛЬТ ПЛОТИ', lbTitle: 'ЖЕРТВЫ КУЛЬТА',
    loadingText: 'ПРОБУЖДЕНИЕ...', loadingDone: 'ОНО ЗДЕСЬ.',
    introTitle: 'ПРОБУЖДЕНИЕ', introSubtitle: 'КУЛЬТ ПЛОТИ', introPresents: 'ПРЕДСТАВЛЯЕТ',
    title: 'ПРОБУЖДЕНИЕ', subtitle: 'КУЛЬТ ПЛОТИ',
    energyLabel: 'ПЛОТЬ', cpsLabel: 'ГНИЛИ В СЕК', cpcLabel: 'ЗА КАСАНИЕ',
    levelLabel: 'СТАДИЯ', xpSuffix: 'ОП', giftLabel: 'ПОДНОШЕНИЕ',
    adBtn: '📺 ЗАПЛАТИ КРОВЬЮ',
    tabUpgrades: 'РИТУАЛЫ', tabGenerators: 'КУЛЬТЫ', tabGames: 'ИСПЫТАНИЯ',
    tabAchievements: 'АРТЕФАКТЫ', tabLeaderboard: 'ЖЕРТВЫ',
    tabRebirth: 'РЕИНКАРНАЦИЯ', tabProfile: 'ДОСЬЕ',
    settings: 'НАСТРОЙКИ', language: 'ЯЗЫК', soundOn: 'ЗВУК',
    sfxVolume: 'ГРОМКОСТЬ ЭФФЕКТОВ', musicVolume: 'ГРОМКОСТЬ ГУЛА',
    close: 'ЗАКРЫТЬ', bought: 'СОВЕРШЕНО', notEnough: 'НЕДОСТАТОЧНО ПЛОТИ',
    levelUp: 'СТАДИЯ ПОВЫШЕНА', giftReceived: 'ПОДНОШЕНИЕ', adBonus: 'ОТКУП',
    needLevel: 'НУЖНА СТ.', max: 'МАКС',
    gameMemoryName: 'ВОСПОМИНАНИЕ', gameMemoryDesc: 'Запомни вопль и повтори его',
    gameTapName: 'АГОНИЯ', gameTapDesc: 'Максимум касаний за 10 сек',
    gameColorsName: 'СИГНАЛЫ БЕЗДНЫ', gameColorsDesc: 'Повтори вспышки ритуала',
    gamePairsName: 'СБОРКА ТЕЛА', gamePairsDesc: 'Найди парные фрагменты плоти',
    gameChangesName: 'МЕТАМОРФОЗА', gameChangesDesc: 'Заметь, что изменилось в теле',
    gameSumName: 'ЧИСЛА СУДЬБЫ', gameSumDesc: 'Собери роковую комбинацию',
    gameMinesName: 'МИННОЕ ПОЛЕ', gameMinesDesc: 'Открывай клетки, не наступи на капкан',
    rewardPerSymbol: 'ЗА СИМВОЛ', rewardPerTap: 'ЗА КАСАНИЕ',
    rewardPerPair: 'ЗА ПАРУ', rewardPerTask: 'ЗА ЗАДАЧУ',
    rewardPerStep: 'ЗА ШАГ', rewardPerCell: 'ЗА КЛЕТКУ',
    time25: '25 СЕК', time10: '10 СЕК', time20: '20 СЕК',
    time30: '30 СЕК', time40: '40 СЕК', time45: '45 СЕК',
    exit: 'БЕЖАТЬ', start: 'НАЧАТЬ', tap: 'ЖМИ',
    gameOver: 'ВСЁ КОНЧЕНО', score: 'СЧЁТ', total: 'ИТОГ',
    timeOut: 'ВРЕМЯ ИСТЕКЛО', accessDenied: 'ДОСТУП ЗАКРЫТ',
    memorySuccess: 'ВОСПОМИНАНИЕ ЖИВО', tapResult: 'РЕЗУЛЬТАТ', clicks: 'КАСАНИЙ',
    available: 'ДОСТУПНО', cooldown: 'ПЕРЕЗАРЯДКА',
    resetAd: '📺 ОТКУПИТЬСЯ', play: 'ВОЙТИ', cancel: 'НАЗАД',
    reward: 'НАГРАДА', timeLimit: 'ВРЕМЯ',
    gameRulesMemory: 'Запомни последовательность воплей и повтори её. Ошибка — смерть.',
    gameRulesTap: 'Касайся плоти как можно быстрее! Каждое касание даёт гниль. Цель — максимум касаний.',
    gameRulesColors: 'Сигналы бездны вспыхивают по очереди. Повтори последовательность касанием тех же рун.',
    gameRulesPairs: 'Открой 4×4 клетки и найди 8 пар одинаковых фрагментов плоти. Каждая пара — очки.',
    gameRulesChanges: 'Запомни расположение фрагментов. Затем 1–3 из них изменятся. Коснись изменившихся.',
    gameRulesSum: 'Дано 4 числа и цель. Коснись двух чисел, дающих в сумме цель.',
    gameRulesMines: 'Открывай клетки. Каждая безопасная +1. В любой момент можно «ЗАБРАТЬ» очки. Капкан — очки раунда сгорают.',
    cooldownReady: 'ИСПЫТАНИЕ ДОСТУПНО', autoClickerWarn: 'ПОДОЗРИТЕЛЬНАЯ АКТИВНОСТЬ',
    resetProgress: 'СТЕРЕТЬ ПАМЯТЬ', resetConfirmTitle: 'СТЕРЕТЬ ПАМЯТЬ',
    resetConfirmText: 'Весь прогресс будет потерян. Это действие нельзя отменить.',
    resetConfirmYes: 'ДА, СТЕРЕТЬ', resetConfirmNo: 'ОТМЕНА',
    resetDone: 'ПАМЯТЬ СТЁРТА', achUnlocked: 'АРТЕФАКТ ПОЛУЧЕН',
    lbLoading: 'ЗАГРУЗКА ЖЕРТВ...', lbError: 'НЕ УДАЛОСЬ ЗАГРУЗИТЬ ЖЕРТВ',
    lbEmpty: 'ПОКА НИКОГО НЕТ. БУДЬ ПЕРВЫМ', lbRetry: 'ОБНОВИТЬ', lbYou: 'ЭТО ТЫ',
    rbTitle: 'РЕИНКАРНАЦИЯ',
    rbDesc: 'Сбросьте весь прогресс, чтобы получить постоянный бонус к скорости сбора плоти.',
    rbRequires: 'ТРЕБУЕТСЯ', rbReward: 'НАГРАДА', rbBonus: 'ТЕКУЩИЙ БОНУС',
    rbTimes: 'РЕИНКАРНАЦИЙ', rbButton: 'ПЕРЕРОДИТЬСЯ',
    rbNotEnough: 'НЕДОСТАТОЧНО ПЛОТИ ДЛЯ РЕИНКАРНАЦИИ',
    rbConfirmTitle: 'РЕИНКАРНАЦИЯ',
    rbConfirmText: 'Весь текущий прогресс будет сброшен (кроме реинкарнаций и артефактов). Вы получите бонус к гнили.',
    rbConfirmYes: 'ДА, ПЕРЕРОДИТЬСЯ', rbDone: 'РЕИНКАРНАЦИЯ ЗАВЕРШЕНА',
    rbNextBonus: 'СЛЕДУЮЩИЙ БОНУС',
    profileAuth: 'ПРИЗНАН КУЛЬТОМ', profileGuest: 'ЧУЖАК',
    profileTotalClicks: 'ВСЕГО КАСАНИЙ', profileTotalUpgrades: 'ВСЕГО РИТУАЛОВ',
    profileTotalXP: 'ОБЩИЙ ОПЫТ', profileTotalEnergy: 'ВСЕГО ПЛОТИ',
    profilePlaytime: 'ВРЕМЯ В КУЛЬТЕ', profileRebirths: 'РЕИНКАРНАЦИЙ',
    profileAchievements: 'АРТЕФАКТОВ', profileGamesPlayed: 'ИСПЫТАНИЙ ПРОЙДЕНО',
    profileBestLevel: 'ЛУЧШАЯ СТАДИЯ', profileCurrentLevel: 'ТЕКУЩАЯ СТАДИЯ',
    profileCurrentEnergy: 'ТЕКУЩАЯ ПЛОТЬ',
    musicTitle: 'ГУЛ', themesTitle: 'ПАЛИТРЫ', generalTitle: 'ОБЩЕЕ',
    buy: 'КУПИТЬ', selected: 'ВЫБРАНО', select: 'ВЫБРАТЬ',
    colorsWatch: 'СМОТРИ...', colorsRepeat: 'ПОВТОРИ', colorsSuccess: 'СИГНАЛ ПРИНЯТ',
    pairsFound: 'НАЙДЕНО ПАР', pairsAll: 'ВСЕ ПАРЫ НАЙДЕНЫ',
    changesLook: 'ЗАПОМНИ', changesFind: 'ЧТО ИЗМЕНИЛОСЬ',
    changesRound: 'РАУНД', changesGood: 'ВЕРНО', changesBad: 'ОШИБКА',
    sumTarget: 'ЦЕЛЬ', sumCurrent: 'ТЕКУЩАЯ СУММА', sumGood: 'КОМБИНАЦИЯ СОБРАНА', sumBad: 'НЕВЕРНО',
    sumSolved: 'РЕШЕНО', sumNewTask: 'НОВАЯ ЗАДАЧА',
    minesRound: 'РАУНД', minesTake: 'ЗАБРАТЬ', minesContinue: 'ПРОДОЛЖИТЬ',
    minesBoom: 'КАПКАН', minesSafe: 'БЕЗОПАСНО', minesTotal: 'ИТОГ',
    wheelTitle: 'КРУГ ПРИЗЫВА',
    wheelSpin: 'КРУТИТЬ', wheelReady: 'ГОТОВО',
    wheelCooldown: 'СЛЕДУЮЩИЙ ПРИЗЫВ ЧЕРЕЗ',
    wheelPrize: 'ВЫПАЛО', wheelResultEnergy: 'ПЛОТЬ',
    wheelResult30: '30 СЕК ПРИТОКА', wheelResult60: '60 СЕК ПРИТОКА',
    wheelResult120: '2 МИН ПРИТОКА', wheelResultJackpot: 'ДЖЕКПОТ 10 МИН ПРИТОКА',
    wheelResultNothing: 'ПУСТО', wheelClaimed: 'НАГРАДА ПОЛУЧЕНА',
    wheelLabel500: '500', wheelLabel1K: '1К', wheelLabel25K: '2.5К', wheelLabel5K: '5К',
    wheelLabel30: '×30', wheelLabel60: '×60', wheelLabel120: '×2М', wheelLabelJackpot: 'ДЖЕКПОТ',
    giftPanelTitle: 'ПОДНОШЕНИЯ ЗА ПРИСУТСТВИЕ',
    giftPanelSub: 'БЕРИ ПО ОДНОМУ, ЖДИ ТАЙМЕР',
    giftStatusLocked: 'ЗАКРЫТО', giftStatusReady: 'ЗАБРАТЬ',
    giftStatusClaimed: 'ПОЛУЧЕНО', giftStatusWaiting: 'ЖДЁМ',
    giftAdBtn: '📺 2× ВРЕМЯ ЗА КРОВЬ',
    giftAdCooldown: 'КРОВЬ ЧЕРЕЗ',
    giftClaimedToast: 'ПОДНОШЕНИЕ ПОЛУЧЕНО',
    giftNextToast: 'СЛЕДУЮЩЕЕ ПОДНОШЕНИЕ ЧЕРЕЗ',
    giftAllClaimed: 'ВСЕ ПОДНОШЕНИЯ ПОЛУЧЕНЫ',
    gift1: 'МАЛЫЙ КУСОК', gift2: 'СРЕДНИЙ КУСОК', gift3: '×1.5 КАСАНИЯ 30 СЕК',
    gift4: 'БОЛЬШОЙ КУСОК', gift5: '−25% КРУГ', gift6: 'КРУПНЫЙ КУСОК',
    gift7: '×2 КАСАНИЯ 45 СЕК', gift8: 'ОГРОМНЫЙ КУСОК', gift9: '−50% КРУГ + КУСОК',
    gift10: 'МЕГА-ПЛОТЬ',
    upgrades: [
      { name: 'ПЕРВЫЙ ПОРЕЗ', desc: '+1 К КАСАНИЮ' },
      { name: 'КРОВАВАЯ МЕТКА', desc: '+3 К КАСАНИЮ' },
      { name: 'ЗАОСТРЁННЫЙ КЛИНОК', desc: '+8 К КАСАНИЮ' },
      { name: 'ЦЕПИ МУЧЕНИКА', desc: '+20 К КАСАНИЮ' },
      { name: 'СВЕЧА ВО ТЬМЕ', desc: '+55 К КАСАНИЮ' },
      { name: 'ЧЕРЕПНАЯ ПЕЧАТЬ', desc: '+150 К КАСАНИЮ' },
      { name: 'ЗНАК СМЕРТИ', desc: '+400 К КАСАНИЮ' },
      { name: 'ОКО БЕЗДНЫ', desc: '+1200 К КАСАНИЮ' },
      { name: 'ЗМЕИНЫЙ УЗЕЛ', desc: '+3500 К КАСАНИЮ' },
      { name: 'СТАЯ ЛЕТУЧИХ', desc: '+10000 К КАСАНИЮ' },
      { name: 'ПАУЧЬЯ СЕТЬ', desc: '+30000 К КАСАНИЮ' },
      { name: 'ЛИК ДЕМОНА', desc: '+90000 К КАСАНИЮ' },
      { name: 'ВОССТАВШИЙ МЕРТВЕЦ', desc: '+260000 К КАСАНИЮ' },
      { name: 'ПРИЗРАЧНЫЙ ХОР', desc: '+800000 К КАСАНИЮ' },
      { name: 'КНЯЗЬ ТЬМЫ', desc: '+2500000 К КАСАНИЮ' }
    ],
    generators: [
      { name: 'ТЁМНАЯ СВЕЧА', desc: '+1 В СЕК' },
      { name: 'ИДОЛ ИЗ КАМНЯ', desc: '+4 В СЕК' },
      { name: 'ГРОБНИЦА', desc: '+20 В СЕК' },
      { name: 'ЗАБРОШЕННЫЙ ДОМ', desc: '+90 В СЕК' },
      { name: 'ЧЁРНАЯ ЦЕРКОВЬ', desc: '+450 В СЕК' },
      { name: 'СИНАГОГА ТЕНИ', desc: '+2200 В СЕК' },
      { name: 'ПАНТЕОН', desc: '+11000 В СЕК' },
      { name: 'ХРУСТАЛЬНЫЙ ШАР', desc: '+55000 В СЕК' },
      { name: 'ЧЁТКИ ЖЕРТВЫ', desc: '+280000 В СЕК' },
      { name: 'АМУЛЕТ', desc: '+1400000 В СЕК' },
      { name: 'КРЕСТ СТРАДАНИЙ', desc: '+7000000 В СЕК' },
      { name: 'ПЕЧАТЬ СОЛОМОНА', desc: '+35000000 В СЕК' },
      { name: 'МАНДАЛА', desc: '+175000000 В СЕК' },
      { name: 'ИНЬ-ЯН БЕЗДНЫ', desc: '+900000000 В СЕК' },
      { name: 'ПАГОДА', desc: '+4500000000 В СЕК' }
    ]
  },
  en: {
    pageTitle: 'AWAKENING — CULT OF FLESH', lbTitle: 'VICTIMS OF THE CULT',
    loadingText: 'AWAKENING...', loadingDone: 'IT IS HERE.',
    introTitle: 'AWAKENING', introSubtitle: 'CULT OF FLESH', introPresents: 'PRESENTS',
    title: 'AWAKENING', subtitle: 'CULT OF FLESH',
    energyLabel: 'FLESH', cpsLabel: 'ROT PER SEC', cpcLabel: 'PER TOUCH',
    levelLabel: 'STAGE', xpSuffix: 'XP', giftLabel: 'OFFERING',
    adBtn: '📺 PAY IN BLOOD',
    tabUpgrades: 'RITUALS', tabGenerators: 'CULTS', tabGames: 'TRIALS',
    tabAchievements: 'ARTIFACTS', tabLeaderboard: 'VICTIMS',
    tabRebirth: 'REBIRTH', tabProfile: 'DOSSIER',
    settings: 'SETTINGS', language: 'LANGUAGE', soundOn: 'SOUND',
    sfxVolume: 'SFX VOLUME', musicVolume: 'DRONE VOLUME',
    close: 'CLOSE', bought: 'DONE', notEnough: 'NOT ENOUGH FLESH',
    levelUp: 'STAGE UP', giftReceived: 'OFFERING', adBonus: 'BLOOD DEBT',
    needLevel: 'NEED ST.', max: 'MAX',
    gameMemoryName: 'MEMORY', gameMemoryDesc: 'Remember the scream and repeat it',
    gameTapName: 'AGONY', gameTapDesc: 'Max touches in 10 sec',
    gameColorsName: 'VOID SIGNALS', gameColorsDesc: 'Repeat the ritual flashes',
    gamePairsName: 'BODY ASSEMBLY', gamePairsDesc: 'Find paired flesh fragments',
    gameChangesName: 'METAMORPHOSIS', gameChangesDesc: 'Spot what changed in the body',
    gameSumName: 'FATE NUMBERS', gameSumDesc: 'Assemble the fatal combination',
    gameMinesName: 'MINEFIELD', gameMinesDesc: 'Open cells, avoid the trap',
    rewardPerSymbol: 'PER SYMBOL', rewardPerTap: 'PER TOUCH',
    rewardPerPair: 'PER PAIR', rewardPerTask: 'PER TASK',
    rewardPerStep: 'PER STEP', rewardPerCell: 'PER CELL',
    time25: '25 SEC', time10: '10 SEC', time20: '20 SEC',
    time30: '30 SEC', time40: '40 SEC', time45: '45 SEC',
    exit: 'FLEE', start: 'START', tap: 'TAP',
    gameOver: 'IT IS OVER', score: 'SCORE', total: 'TOTAL',
    timeOut: 'TIME OUT', accessDenied: 'ACCESS DENIED',
    memorySuccess: 'MEMORY LIVES', tapResult: 'RESULT', clicks: 'TOUCHES',
    available: 'AVAILABLE', cooldown: 'COOLDOWN',
    resetAd: '📺 PAY OFF', play: 'ENTER', cancel: 'BACK',
    reward: 'REWARD', timeLimit: 'TIME',
    gameRulesMemory: 'Remember the scream sequence and repeat it. Error — death.',
    gameRulesTap: 'Touch the flesh as fast as you can! Each touch gives rot. Goal — max touches.',
    gameRulesColors: 'Void signals flash in sequence. Repeat by touching the same runes.',
    gameRulesPairs: 'Open 4×4 cells and find 8 matching flesh fragments. Each pair gives points.',
    gameRulesChanges: 'Remember fragment positions. Then 1–3 change. Touch the changed ones.',
    gameRulesSum: 'Given 4 numbers and a target. Touch two that sum to target.',
    gameRulesMines: 'Open cells. Each safe one +1. You can TAKE points anytime. Trap — round points burn.',
    cooldownReady: 'TRIAL AVAILABLE', autoClickerWarn: 'SUSPICIOUS ACTIVITY',
    resetProgress: 'ERASE MEMORY', resetConfirmTitle: 'ERASE MEMORY',
    resetConfirmText: 'All progress will be lost. This cannot be undone.',
    resetConfirmYes: 'YES, ERASE', resetConfirmNo: 'CANCEL',
    resetDone: 'MEMORY ERASED', achUnlocked: 'ARTIFACT OBTAINED',
    lbLoading: 'LOADING VICTIMS...', lbError: 'FAILED TO LOAD VICTIMS',
    lbEmpty: 'NOBODY YET. BE THE FIRST', lbRetry: 'REFRESH', lbYou: 'YOU',
    rbTitle: 'REBIRTH',
    rbDesc: 'Reset all progress to get a permanent bonus to flesh-gathering speed.',
    rbRequires: 'REQUIRES', rbReward: 'REWARD', rbBonus: 'CURRENT BONUS',
    rbTimes: 'REBIRTHS', rbButton: 'REBIRTH',
    rbNotEnough: 'NOT ENOUGH FLESH TO REBIRTH',
    rbConfirmTitle: 'REBIRTH',
    rbConfirmText: 'Current progress will be reset (except rebirths and artifacts). You will get a rot bonus.',
    rbConfirmYes: 'YES, REBIRTH', rbDone: 'REBIRTH COMPLETE', rbNextBonus: 'NEXT BONUS',
    profileAuth: 'RECOGNIZED BY CULT', profileGuest: 'STRANGER',
    profileTotalClicks: 'TOTAL TOUCHES', profileTotalUpgrades: 'TOTAL RITUALS',
    profileTotalXP: 'TOTAL XP', profileTotalEnergy: 'TOTAL FLESH',
    profilePlaytime: 'TIME IN CULT', profileRebirths: 'REBIRTHS',
    profileAchievements: 'ARTIFACTS', profileGamesPlayed: 'TRIALS PASSED',
    profileBestLevel: 'BEST STAGE', profileCurrentLevel: 'CURRENT STAGE',
    profileCurrentEnergy: 'CURRENT FLESH',
    musicTitle: 'DRONE', themesTitle: 'PALETTES', generalTitle: 'GENERAL',
    buy: 'BUY', selected: 'SELECTED', select: 'SELECT',
    colorsWatch: 'WATCH...', colorsRepeat: 'REPEAT', colorsSuccess: 'SIGNAL RECEIVED',
    pairsFound: 'PAIRS FOUND', pairsAll: 'ALL PAIRS FOUND',
    changesLook: 'REMEMBER', changesFind: 'WHAT CHANGED',
    changesRound: 'ROUND', changesGood: 'CORRECT', changesBad: 'WRONG',
    sumTarget: 'TARGET', sumCurrent: 'CURRENT SUM', sumGood: 'COMBINATION ASSEMBLED', sumBad: 'WRONG',
    sumSolved: 'SOLVED', sumNewTask: 'NEW TASK',
    minesRound: 'ROUND', minesTake: 'TAKE', minesContinue: 'CONTINUE',
    minesBoom: 'TRAP', minesSafe: 'SAFE', minesTotal: 'TOTAL',
    wheelTitle: 'CIRCLE OF SUMMONING',
    wheelSpin: 'SPIN', wheelReady: 'READY',
    wheelCooldown: 'NEXT SUMMONING IN',
    wheelPrize: 'YOU GOT', wheelResultEnergy: 'FLESH',
    wheelResult30: '30 SEC INFLOW', wheelResult60: '60 SEC INFLOW',
    wheelResult120: '2 MIN INFLOW', wheelResultJackpot: 'JACKPOT 10 MIN INFLOW',
    wheelResultNothing: 'EMPTY', wheelClaimed: 'REWARD CLAIMED',
    wheelLabel500: '500', wheelLabel1K: '1K', wheelLabel25K: '2.5K', wheelLabel5K: '5K',
    wheelLabel30: '×30', wheelLabel60: '×60', wheelLabel120: '×2M', wheelLabelJackpot: 'JACKPOT',
    giftPanelTitle: 'OFFERINGS FOR PRESENCE',
    giftPanelSub: 'TAKE ONE BY ONE, WAIT THE TIMER',
    giftStatusLocked: 'LOCKED', giftStatusReady: 'TAKE',
    giftStatusClaimed: 'CLAIMED', giftStatusWaiting: 'WAIT',
    giftAdBtn: '📺 2× TIME FOR BLOOD',
    giftAdCooldown: 'BLOOD IN',
    giftClaimedToast: 'OFFERING RECEIVED',
    giftNextToast: 'NEXT OFFERING IN',
    giftAllClaimed: 'ALL OFFERINGS CLAIMED',
    gift1: 'SMALL PIECE', gift2: 'MEDIUM PIECE', gift3: '×1.5 TOUCHES 30 SEC',
    gift4: 'BIG PIECE', gift5: '−25% CIRCLE', gift6: 'LARGE PIECE',
    gift7: '×2 TOUCHES 45 SEC', gift8: 'HUGE PIECE', gift9: '−50% CIRCLE + PIECE',
    gift10: 'MEGA FLESH',
    upgrades: [
      { name: 'FIRST CUT', desc: '+1 PER TOUCH' },
      { name: 'BLOOD MARK', desc: '+3 PER TOUCH' },
      { name: 'SHARPENED BLADE', desc: '+8 PER TOUCH' },
      { name: 'CHAINS OF MARTYR', desc: '+20 PER TOUCH' },
      { name: 'CANDLE IN DARK', desc: '+55 PER TOUCH' },
      { name: 'SKULL SEAL', desc: '+150 PER TOUCH' },
      { name: 'DEATH MARK', desc: '+400 PER TOUCH' },
      { name: 'EYE OF VOID', desc: '+1200 PER TOUCH' },
      { name: 'SERPENT KNOT', desc: '+3500 PER TOUCH' },
      { name: 'BAT SWARM', desc: '+10000 PER TOUCH' },
      { name: 'SPIDER WEB', desc: '+30000 PER TOUCH' },
      { name: 'DEMON FACE', desc: '+90000 PER TOUCH' },
      { name: 'RISEN DEAD', desc: '+260000 PER TOUCH' },
      { name: 'GHOSTLY CHOIR', desc: '+800000 PER TOUCH' },
      { name: 'PRINCE OF DARKNESS', desc: '+2500000 PER TOUCH' }
    ],
    generators: [
      { name: 'DARK CANDLE', desc: '+1 PER SEC' },
      { name: 'STONE IDOL', desc: '+4 PER SEC' },
      { name: 'TOMB', desc: '+20 PER SEC' },
      { name: 'ABANDONED HOUSE', desc: '+90 PER SEC' },
      { name: 'BLACK CHURCH', desc: '+450 PER SEC' },
      { name: 'SYNAGOGUE OF SHADOW', desc: '+2200 PER SEC' },
      { name: 'PANTHEON', desc: '+11000 PER SEC' },
      { name: 'CRYSTAL BALL', desc: '+55000 PER SEC' },
      { name: 'VICTIM BEADS', desc: '+280000 PER SEC' },
      { name: 'AMULET', desc: '+1400000 PER SEC' },
      { name: 'CROSS OF SUFFERING', desc: '+7000000 PER SEC' },
      { name: 'SEAL OF SOLOMON', desc: '+35000000 PER SEC' },
      { name: 'MANDALA', desc: '+175000000 PER SEC' },
      { name: 'YIN-YANG OF VOID', desc: '+900000000 PER SEC' },
      { name: 'PAGODA', desc: '+4500000000 PER SEC' }
    ]
  },
  be: {
    pageTitle: 'АБУДЖЭННЕ — КУЛЬТ ПЛОЦІ', lbTitle: 'АХВЯРЫ КУЛЬТА',
    loadingText: 'АБУДЖЭННЕ...', loadingDone: 'ЯНО ТУТ.',
    introTitle: 'АБУДЖЭННЕ', introSubtitle: 'КУЛЬТ ПЛОЦІ', introPresents: 'ПРАДСТАЎЛЯЕ',
    title: 'АБУДЖЭННЕ', subtitle: 'КУЛЬТ ПЛОЦІ',
    energyLabel: 'ПЛОЦЬ', cpsLabel: 'ГНІЛІ Ў СЕК', cpcLabel: 'ЗА ДАТЫК',
    levelLabel: 'СТАДЫЯ', xpSuffix: 'ВО', giftLabel: 'АХВЯРА',
    adBtn: '📺 ЗАПЛАЦІ КРЫВІЙ',
    tabUpgrades: 'РЫТУАЛЫ', tabGenerators: 'КУЛЬТЫ', tabGames: 'ВЫПРАБАВАННІ',
    tabAchievements: 'АРТЭФАКТЫ', tabLeaderboard: 'АХВЯРЫ',
    tabRebirth: 'ПЕРАЎВАСАБЛЕННЕ', tabProfile: 'ДОСЬЕ',
    settings: 'НАЛАДЫ', language: 'МОВА', soundOn: 'ГУК',
    sfxVolume: 'ГУЧНАСЦЬ ЭФЕКТАЎ', musicVolume: 'ГУЧНАСЦЬ ГУЛУ',
    close: 'ЗАКРЫЦЬ', bought: 'ЗДЗЕЙСНЕНА', notEnough: 'НЕ ХАПАЕ ПЛОЦІ',
    levelUp: 'СТАДЫЯ ПАВЫШАНА', giftReceived: 'АХВЯРА', adBonus: 'АДКУП',
    needLevel: 'ПАТРЭБНА СТ.', max: 'МАКС',
    gameMemoryName: 'УСПАМІН', gameMemoryDesc: 'Запомні крык і паўтары яго',
    gameTapName: 'АГОНІЯ', gameTapDesc: 'Максімум датыкаў за 10 сек',
    gameColorsName: 'СІГНАЛЫ БЕЗДАНІ', gameColorsDesc: 'Паўтары ўспышкі рытуалу',
    gamePairsName: 'ЗБОРКА ЦЕЛА', gamePairsDesc: 'Знайдзі парныя фрагменты плоці',
    gameChangesName: 'МЕТАМАРФОЗА', gameChangesDesc: 'Заўваж, што змянілася ў целе',
    gameSumName: 'ЛІКІ ЛЁСУ', gameSumDesc: 'Збяры фатальную камбінацыю',
    gameMinesName: 'МІННАЕ ПОЛЕ', gameMinesDesc: 'Адкрывай клеткі, не наступі на пастку',
    rewardPerSymbol: 'ЗА СІМВАЛ', rewardPerTap: 'ЗА ДАТЫК',
    rewardPerPair: 'ЗА ПАРУ', rewardPerTask: 'ЗА ЗАДАЧУ',
    rewardPerStep: 'ЗА КРОК', rewardPerCell: 'ЗА КЛЕТКУ',
    time25: '25 СЕК', time10: '10 СЕК', time20: '20 СЕК',
    time30: '30 СЕК', time40: '40 СЕК', time45: '45 СЕК',
    exit: 'УЦЯЧЫ', start: 'ПАЧАЦЬ', tap: 'ЦІСНІ',
    gameOver: 'УСЁ СКОНЧАНА', score: 'ЛІК', total: 'ВЫНІК',
    timeOut: 'ЧАС ВЫЙШАЎ', accessDenied: 'ДОСТУП ЗАКРЫТЫ',
    memorySuccess: 'УСПАМІН ЖЫВЫ', tapResult: 'ВЫНІК', clicks: 'ДАТЫКАЎ',
    available: 'ДАСТУПНА', cooldown: 'ПЕРАЗАРАДКА',
    resetAd: '📺 АДКУПІЦЦА', play: 'УВАЙСЦІ', cancel: 'НАЗАД',
    reward: 'УЗНАГАРОДА', timeLimit: 'ЧАС',
    gameRulesMemory: 'Запомні паслядоўнасць крыкаў і паўтары яе. Памылка — смерць.',
    gameRulesTap: 'Дакранайся да плоці як мага хутчэй! Кожны датык дае гніль. Мэта — максімум датыкаў.',
    gameRulesColors: 'Сігналы бездані ўспыхваюць па чарзе. Паўтары паслядоўнасць датыкам тых жа рун.',
    gameRulesPairs: 'Адкрый 4×4 клеткі і знайдзі 8 пар аднолькавых фрагментаў плоці. Кожная пара — ачкі.',
    gameRulesChanges: 'Запомні размяшчэнне фрагментаў. Затым 1–3 з іх зменяцца. Дакраніся да змененых.',
    gameRulesSum: 'Дадзена 4 лікі і мэта. Дакраніся да двух лікаў, што даюць у суме мэту.',
    gameRulesMines: 'Адкрывай клеткі. Кожная бяспечная +1. У любы момант можна «ЗАБРАЦЬ» ачкі. Пастка — ачкі раўнда згараюць.',
    cooldownReady: 'ВЫПРАБАВАННЕ ДАСТУПНА', autoClickerWarn: 'ПАДАЗРОНАЯ АКТЫЎНАСЦЬ',
    resetProgress: 'СЦЕРЦІ ПАМЯЦЬ', resetConfirmTitle: 'СЦЕРЦІ ПАМЯЦЬ',
    resetConfirmText: 'Увесь прагрэс будзе страчаны. Гэта дзеянне нельга адмяніць.',
    resetConfirmYes: 'ТАК, СЦЕРЦІ', resetConfirmNo: 'АДМЕНА',
    resetDone: 'ПАМЯЦЬ СЦЁРТА', achUnlocked: 'АРТЭФАКТ АТРЫМАНЫ',
    lbLoading: 'ЗАГРУЗКА АХВЯР...', lbError: 'НЕ ЎДАЛОСЯ ЗАГРУЗІЦЬ АХВЯР',
    lbEmpty: 'ПАКУЛЬ НІКОГА НЯМА. БУДЗЬ ПЕРШЫМ', lbRetry: 'АБНАВІЦЬ', lbYou: 'ГЭТА ТЫ',
    rbTitle: 'ПЕРАЎВАСАБЛЕННЕ',
    rbDesc: 'Скіньце ўвесь прагрэс, каб атрымаць пастаянны бонус да хуткасці збору плоці.',
    rbRequires: 'ПАТРАБУЕЦЦА', rbReward: 'УЗНАГАРОДА', rbBonus: 'БЯГУЧЫ БОНУС',
    rbTimes: 'ПЕРАЎВАСАБЛЕННЯЎ', rbButton: 'ПЕРАРАДЗІЦЦА',
    rbNotEnough: 'НЕ ХАПАЕ ПЛОЦІ ДЛЯ ПЕРАЎВАСАБЛЕННЯ',
    rbConfirmTitle: 'ПЕРАЎВАСАБЛЕННЕ',
    rbConfirmText: 'Бягучы прагрэс будзе скінуты (акрамя пераўвасабленняў і артэфактаў). Вы атрымаеце бонус да гнілі.',
    rbConfirmYes: 'ТАК, ПЕРАРАДЗІЦЦА', rbDone: 'ПЕРАЎВАСАБЛЕННЕ ЗАВЕРШАНА',
    rbNextBonus: 'НАСТУПНЫ БОНУС',
    profileAuth: 'ПРЫЗНАНЫ КУЛЬТАМ', profileGuest: 'ЧУЖЫ',
    profileTotalClicks: 'УСЯГО ДАТЫКАЎ', profileTotalUpgrades: 'УСЯГО РЫТУАЛАЎ',
    profileTotalXP: 'АГУЛЬНЫ ВОПЫТ', profileTotalEnergy: 'УСЯГО ПЛОЦІ',
    profilePlaytime: 'ЧАС У КУЛЬЦЕ', profileRebirths: 'ПЕРАЎВАСАБЛЕННЯЎ',
    profileAchievements: 'АРТЭФАКТАЎ', profileGamesPlayed: 'ВЫПРАБАВАННЯЎ ПРОЙДЗЕНА',
    profileBestLevel: 'ЛЕПШАЯ СТАДЫЯ', profileCurrentLevel: 'БЯГУЧАЯ СТАДЫЯ',
    profileCurrentEnergy: 'БЯГУЧАЯ ПЛОЦЬ',
    musicTitle: 'ГУЛ', themesTitle: 'ПАЛІТРЫ', generalTitle: 'АГУЛЬНАЕ',
    buy: 'КУПІЦЬ', selected: 'АБРАНА', select: 'АБРАЦЬ',
    colorsWatch: 'ГЛЯДЗІ...', colorsRepeat: 'ПАЎТАРЫ', colorsSuccess: 'СІГНАЛ ПРЫНЯТЫ',
    pairsFound: 'ЗНОЙДЗЕНА ПАР', pairsAll: 'УСЕ ПАРЫ ЗНОЙДЗЕНЫ',
    changesLook: 'ЗАПОМНІ', changesFind: 'ШТО ЗМЯНІЛАСЯ',
    changesRound: 'РАЎНД', changesGood: 'ВЕРНА', changesBad: 'ПАМЫЛКА',
    sumTarget: 'МЭТА', sumCurrent: 'БЯГУЧАЯ СУМА', sumGood: 'КАМБІНАЦЫЯ САБРАНА', sumBad: 'НЯВЕРНА',
    sumSolved: 'ВЫРАШАНА', sumNewTask: 'НОВАЯ ЗАДАЧА',
    minesRound: 'РАЎНД', minesTake: 'ЗАБРАЦЬ', minesContinue: 'ПРАЦЯГНУЦЬ',
    minesBoom: 'ПАСТКА', minesSafe: 'БЯСПЕЧНА', minesTotal: 'ВЫНІК',
    wheelTitle: 'КРУГ ПРЫЗЫВУ',
    wheelSpin: 'КРУЦІЦЬ', wheelReady: 'ГАТОВА',
    wheelCooldown: 'НАСТУПНЫ ПРЫЗЫЎ ПРАЗ',
    wheelPrize: 'ВЫПАЛА', wheelResultEnergy: 'ПЛОЦЬ',
    wheelResult30: '30 СЕК ПРЫТОКУ', wheelResult60: '60 СЕК ПРЫТОКУ',
    wheelResult120: '2 ХВ ПРЫТОКУ', wheelResultJackpot: 'ДЖЭКПОТ 10 ХВ ПРЫТОКУ',
    wheelResultNothing: 'ПУСТА', wheelClaimed: 'УЗНАГАРОДА АТРЫМАНА',
    wheelLabel500: '500', wheelLabel1K: '1К', wheelLabel25K: '2.5К', wheelLabel5K: '5К',
    wheelLabel30: '×30', wheelLabel60: '×60', wheelLabel120: '×2Хв', wheelLabelJackpot: 'ДЖЭКПОТ',
    giftPanelTitle: 'АХВЯРЫ ЗА ПРЫСУТНАСЦЬ',
    giftPanelSub: 'БЯРЫ ПА АДНАМУ, ЧАКАЙ ТАЙМЕР',
    giftStatusLocked: 'ЗАКРЫТА', giftStatusReady: 'ЗАБРАЦЬ',
    giftStatusClaimed: 'АТРЫМАНА', giftStatusWaiting: 'ЧАКАЕМ',
    giftAdBtn: '📺 2× ЧАС ЗА КРЫЎ',
    giftAdCooldown: 'КРЫЎ ПРАЗ',
    giftClaimedToast: 'АХВЯРА АТРЫМАНА',
    giftNextToast: 'НАСТУПНАЯ АХВЯРА ПРАЗ',
    giftAllClaimed: 'УСЕ АХВЯРЫ АТРЫМАНЫ',
    gift1: 'МАЛЫ КУСОК', gift2: 'СЯРЭДНІ КУСОК', gift3: '×1.5 ДАТЫКІ 30 СЕК',
    gift4: 'ВЯЛІКІ КУСОК', gift5: '−25% КРУГ', gift6: 'БУЙНЫ КУСОК',
    gift7: '×2 ДАТЫКІ 45 СЕК', gift8: 'ВЯЛІЗНЫ КУСОК', gift9: '−50% КРУГ + КУСОК',
    gift10: 'МЕГА-ПЛОЦЬ',
    upgrades: [
      { name: 'ПЕРШЫ ПАРЭЗ', desc: '+1 ДА ДАТЫКУ' },
      { name: 'КРЫВАВАЯ МЕТКА', desc: '+3 ДА ДАТЫКУ' },
      { name: 'ЗАВОСТРАНЫ КЛІНОК', desc: '+8 ДА ДАТЫКУ' },
      { name: 'ЛАНЦУГІ МУЧАНІКА', desc: '+20 ДА ДАТЫКУ' },
      { name: 'СВЕЧКА Ў ЦЕМРЫ', desc: '+55 ДА ДАТЫКУ' },
      { name: 'ЧАРАПНАЯ ПЯЧАТКА', desc: '+150 ДА ДАТЫКУ' },
      { name: 'ЗНАК СМЕРЦІ', desc: '+400 ДА ДАТЫКУ' },
      { name: 'ВОКА БЕЗДАНІ', desc: '+1200 ДА ДАТЫКУ' },
      { name: 'ЗМЯІНЫ ВУЗЕЛ', desc: '+3500 ДА ДАТЫКУ' },
      { name: 'СТАЯ ЛЯТУЧЫХ', desc: '+10000 ДА ДАТЫКУ' },
      { name: 'ПАВУЧЫНАЯ СЕТКА', desc: '+30000 ДА ДАТЫКУ' },
      { name: 'ЛІК ДЭМАНА', desc: '+90000 ДА ДАТЫКУ' },
      { name: 'ПАЎСТАЛЫ МЯРЦВЕЦ', desc: '+260000 ДА ДАТЫКУ' },
      { name: 'ПРЫВІДНЫ ХОР', desc: '+800000 ДА ДАТЫКУ' },
      { name: 'КНЯЗЬ ЦЕМРЫ', desc: '+2500000 ДА ДАТЫКУ' }
    ],
    generators: [
      { name: 'ЦЁМНАЯ СВЕЧКА', desc: '+1 У СЕК' },
      { name: 'ІДАЛ З КАМЕНЮ', desc: '+4 У СЕК' },
      { name: 'ГРАБНІЦА', desc: '+20 У СЕК' },
      { name: 'ЗАКІНУТЫ ДОМ', desc: '+90 У СЕК' },
      { name: 'ЧОРНАЯ ЦАРКВА', desc: '+450 У СЕК' },
      { name: 'СІНАГОГА ЦЕНЮ', desc: '+2200 У СЕК' },
      { name: 'ПАНТЭОН', desc: '+11000 У СЕК' },
      { name: 'КРЫШТАЛЬНЫ ШАР', desc: '+55000 У СЕК' },
      { name: 'ЧОТКІ АХВЯРЫ', desc: '+280000 У СЕК' },
      { name: 'АМУЛЕТ', desc: '+1400000 У СЕК' },
      { name: 'КРЫЖ ПАКУТЫ', desc: '+7000000 У СЕК' },
      { name: 'ПЯЧАТКА САЛАМОНА', desc: '+35000000 У СЕК' },
      { name: 'МАНДАЛА', desc: '+175000000 У СЕК' },
      { name: 'ІНЬ-ЯН БЕЗДАНІ', desc: '+900000000 У СЕК' },
      { name: 'ПАГОДА', desc: '+4500000000 У СЕК' }
    ]
  },
  de: {
    pageTitle: 'ERWACHEN — KULT DES FLEISCHES', lbTitle: 'OPFER DES KULTS',
    loadingText: 'ERWACHEN...', loadingDone: 'ES IST HIER.',
    introTitle: 'ERWACHEN', introSubtitle: 'KULT DES FLEISCHES', introPresents: 'PRÄSENTIERT',
    title: 'ERWACHEN', subtitle: 'KULT DES FLEISCHES',
    energyLabel: 'FLEISCH', cpsLabel: 'FÄULNIS PRO SEK', cpcLabel: 'PRO BERÜHRUNG',
    levelLabel: 'STUFE', xpSuffix: 'EP', giftLabel: 'OPFER',
    adBtn: '📺 ZAHLE IN BLUT',
    tabUpgrades: 'RITUALE', tabGenerators: 'KULTE', tabGames: 'PRÜFUNGEN',
    tabAchievements: 'ARTEFAKTE', tabLeaderboard: 'OPFER',
    tabRebirth: 'WIEDERGEBURT', tabProfile: 'DOSSIER',
    settings: 'EINSTELLUNGEN', language: 'SPRACHE', soundOn: 'TON',
    sfxVolume: 'EFFEKTLAUTSTÄRKE', musicVolume: 'DRÖHN-LAUTSTÄRKE',
    close: 'SCHLIESSEN', bought: 'GETAN', notEnough: 'NICHT GENUG FLEISCH',
    levelUp: 'STUFE ERHÖHT', giftReceived: 'OPFER', adBonus: 'BLUTSCHULD',
    needLevel: 'BRAUCHE ST.', max: 'MAX',
    gameMemoryName: 'ERINNERUNG', gameMemoryDesc: 'Merke den Schrei und wiederhole ihn',
    gameTapName: 'AGONIE', gameTapDesc: 'Max. Berührungen in 10 Sek',
    gameColorsName: 'LEERE-SIGNALE', gameColorsDesc: 'Wiederhole die Ritualblitze',
    gamePairsName: 'KÖRPERZUSAMMENBAU', gamePairsDesc: 'Finde gepaarte Fleischfragmente',
    gameChangesName: 'METAMORPHOSE', gameChangesDesc: 'Erkenne, was sich im Körper geändert hat',
    gameSumName: 'SCHICKSALSZAHLEN', gameSumDesc: 'Stelle die fatale Kombination zusammen',
    gameMinesName: 'MINENFELD', gameMinesDesc: 'Öffne Zellen, vermeide die Falle',
    rewardPerSymbol: 'PRO SYMBOL', rewardPerTap: 'PRO BERÜHRUNG',
    rewardPerPair: 'PRO PAAR', rewardPerTask: 'PRO AUFGABE',
    rewardPerStep: 'PRO SCHRITT', rewardPerCell: 'PRO ZELLE',
    time25: '25 SEK', time10: '10 SEK', time20: '20 SEK',
    time30: '30 SEK', time40: '40 SEK', time45: '45 SEK',
    exit: 'FLIEHEN', start: 'START', tap: 'KLICK',
    gameOver: 'ES IST VORBEI', score: 'PUNKTE', total: 'GESAMT',
    timeOut: 'ZEIT ABGELAUFEN', accessDenied: 'ZUGRIFF VERWEIGERT',
    memorySuccess: 'ERINNERUNG LEBT', tapResult: 'ERGEBNIS', clicks: 'BERÜHRUNGEN',
    available: 'VERFÜGBAR', cooldown: 'ABKLINGZEIT',
    resetAd: '📺 ABZAHLEN', play: 'EINTRETEN', cancel: 'ZURÜCK',
    reward: 'BELOHNUNG', timeLimit: 'ZEIT',
    gameRulesMemory: 'Merke dir die Schreisequenz und wiederhole sie. Fehler — Tod.',
    gameRulesTap: 'Berühre das Fleisch so schnell wie möglich! Jede Berührung gibt Fäulnis. Ziel — max. Berührungen.',
    gameRulesColors: 'Leere-Signale blinken nacheinander. Wiederhole durch Berühren derselben Runen.',
    gameRulesPairs: 'Öffne 4×4 Zellen und finde 8 Paare. Jedes Paar gibt Punkte.',
    gameRulesChanges: 'Merke dir Fragmentpositionen. Dann ändern sich 1–3. Berühre die geänderten.',
    gameRulesSum: '4 Zahlen und ein Ziel. Berühre zwei, die das Ziel ergeben.',
    gameRulesMines: 'Öffne Zellen. Jede sichere +1. Du kannst jederzeit NEHMEN. Falle — Rundenpunkte verbrennen.',
    cooldownReady: 'PRÜFUNG VERFÜGBAR', autoClickerWarn: 'VERDÄCHTIGE AKTIVITÄT',
    resetProgress: 'ERINNERUNG LÖSCHEN', resetConfirmTitle: 'ERINNERUNG LÖSCHEN',
    resetConfirmText: 'Der gesamte Fortschritt geht verloren. Diese Aktion kann nicht rückgängig gemacht werden.',
    resetConfirmYes: 'JA, LÖSCHEN', resetConfirmNo: 'ABBRECHEN',
    resetDone: 'ERINNERUNG GELÖSCHT', achUnlocked: 'ARTEFAKT ERHALTEN',
    lbLoading: 'OPFER WERDEN GELADEN...', lbError: 'OPFER KONNTEN NICHT GELADEN WERDEN',
    lbEmpty: 'NOCH NIEMAND DA. SEI DER ERSTE', lbRetry: 'AKTUALISIEREN', lbYou: 'DU',
    rbTitle: 'WIEDERGEBURT',
    rbDesc: 'Setze den gesamten Fortschritt zurück, um einen permanenten Bonus auf die Fleischsammelgeschwindigkeit zu erhalten.',
    rbRequires: 'ERFORDERT', rbReward: 'BELOHNUNG', rbBonus: 'AKTUELLER BONUS',
    rbTimes: 'WIEDERGEBURTEN', rbButton: 'WIEDERGEBOREN WERDEN',
    rbNotEnough: 'NICHT GENUG FLEISCH FÜR DIE WIEDERGEBURT',
    rbConfirmTitle: 'WIEDERGEBOREN WERDEN',
    rbConfirmText: 'Der aktuelle Fortschritt wird zurückgesetzt (außer Wiedergeburten und Artefakten). Du erhältst einen Fäulnis-Bonus.',
    rbConfirmYes: 'JA, WIEDERGEBOREN', rbDone: 'WIEDERGEBURT ABGESCHLOSSEN',
    rbNextBonus: 'NÄCHSTER BONUS',
    profileAuth: 'VOM KULT ANERKANNT', profileGuest: 'FREMDER',
    profileTotalClicks: 'BERÜHRUNGEN INSGESAMT', profileTotalUpgrades: 'RITUALE INSGESAMT',
    profileTotalXP: 'GESAMT-EP', profileTotalEnergy: 'GESAMTFLEISCH',
    profilePlaytime: 'ZEIT IM KULT', profileRebirths: 'WIEDERGEBURTEN',
    profileAchievements: 'ARTEFAKTE', profileGamesPlayed: 'PRÜFUNGEN BESTANDEN',
    profileBestLevel: 'BESTE STUFE', profileCurrentLevel: 'AKTUELLE STUFE',
    profileCurrentEnergy: 'AKTUELLES FLEISCH',
    musicTitle: 'DRÖHNEN', themesTitle: 'PALETTEN', generalTitle: 'ALLGEMEIN',
    buy: 'KAUFEN', selected: 'AUSGEWÄHLT', select: 'AUSWÄHLEN',
    colorsWatch: 'BEOBACHTE...', colorsRepeat: 'WIEDERHOLE', colorsSuccess: 'SIGNAL EMPFANGEN',
    pairsFound: 'PAARE GEFUNDEN', pairsAll: 'ALLE PAARE GEFUNDEN',
    changesLook: 'MERKE', changesFind: 'WAS HAT SICH GEÄNDERT',
    changesRound: 'RUNDE', changesGood: 'RICHTIG', changesBad: 'FALSCH',
    sumTarget: 'ZIEL', sumCurrent: 'AKTUELLE SUMME', sumGood: 'KOMBINATION ZUSAMMENGESTELLT', sumBad: 'FALSCH',
    sumSolved: 'GELÖST', sumNewTask: 'NEUE AUFGABE',
    minesRound: 'RUNDE', minesTake: 'NEHMEN', minesContinue: 'WEITER',
    minesBoom: 'FALLE', minesSafe: 'SICHER', minesTotal: 'GESAMT',
    wheelTitle: 'BESCHWÖRUNGSKREIS',
    wheelSpin: 'DREHEN', wheelReady: 'BEREIT',
    wheelCooldown: 'NÄCHSTE BESCHWÖRUNG IN',
    wheelPrize: 'DU BEKOMMST', wheelResultEnergy: 'FLEISCH',
    wheelResult30: '30 SEK ZUFLUSS', wheelResult60: '60 SEK ZUFLUSS',
    wheelResult120: '2 MIN ZUFLUSS', wheelResultJackpot: 'JACKPOT 10 MIN ZUFLUSS',
    wheelResultNothing: 'LEER', wheelClaimed: 'BELOHNUNG ERHALTEN',
    wheelLabel500: '500', wheelLabel1K: '1K', wheelLabel25K: '2,5K', wheelLabel5K: '5K',
    wheelLabel30: '×30', wheelLabel60: '×60', wheelLabel120: '×2M', wheelLabelJackpot: 'JACKPOT',
    giftPanelTitle: 'OPFER FÜR ANWESENHEIT',
    giftPanelSub: 'NIMM EINS NACH DEM ANDEREN, WARTE AUF DEN TIMER',
    giftStatusLocked: 'GESPERRT', giftStatusReady: 'NEHMEN',
    giftStatusClaimed: 'ERHALTEN', giftStatusWaiting: 'WARTEN',
    giftAdBtn: '📺 2× ZEIT FÜR BLUT',
    giftAdCooldown: 'BLUT IN',
    giftClaimedToast: 'OPFER ERHALTEN',
    giftNextToast: 'NÄCHSTES OPFER IN',
    giftAllClaimed: 'ALLE OPFER ERHALTEN',
    gift1: 'KLEINES STÜCK', gift2: 'MITTLERES STÜCK', gift3: '×1,5 BERÜHRUNGEN 30 SEK',
    gift4: 'GROSSES STÜCK', gift5: '−25% KREIS', gift6: 'RIESIGES STÜCK',
    gift7: '×2 BERÜHRUNGEN 45 SEK', gift8: 'RIESENSTÜCK', gift9: '−50% KREIS + STÜCK',
    gift10: 'MEGA-FLEISCH',
    upgrades: [
      { name: 'ERSTER SCHNITT', desc: '+1 PRO BERÜHRUNG' },
      { name: 'BLUTMARKE', desc: '+3 PRO BERÜHRUNG' },
      { name: 'GESCHÄRFTE KLINGE', desc: '+8 PRO BERÜHRUNG' },
      { name: 'KETTEN DES MÄRTYRERS', desc: '+20 PRO BERÜHRUNG' },
      { name: 'KERZE IM DUNKELN', desc: '+55 PRO BERÜHRUNG' },
      { name: 'SCHÄDELSIEGEL', desc: '+150 PRO BERÜHRUNG' },
      { name: 'TODESMAL', desc: '+400 PRO BERÜHRUNG' },
      { name: 'AUGE DER LEERE', desc: '+1200 PRO BERÜHRUNG' },
      { name: 'SCHLANGENKNOTEN', desc: '+3500 PRO BERÜHRUNG' },
      { name: 'FLEDERMAUSSCHWARM', desc: '+10000 PRO BERÜHRUNG' },
      { name: 'SPINNENNETZ', desc: '+30000 PRO BERÜHRUNG' },
      { name: 'DÄMONENGESICHT', desc: '+90000 PRO BERÜHRUNG' },
      { name: 'AUFERSTANDENER TOTER', desc: '+260000 PRO BERÜHRUNG' },
      { name: 'GEISTERCHOR', desc: '+800000 PRO BERÜHRUNG' },
      { name: 'FÜRST DER FINSTERNIS', desc: '+2500000 PRO BERÜHRUNG' }
    ],
    generators: [
      { name: 'DUNKLE KERZE', desc: '+1 PRO SEK' },
      { name: 'STEINIDOL', desc: '+4 PRO SEK' },
      { name: 'GRAB', desc: '+20 PRO SEK' },
      { name: 'VERLASSENES HAUS', desc: '+90 PRO SEK' },
      { name: 'SCHWARZE KIRCHE', desc: '+450 PRO SEK' },
      { name: 'SCHATTENSYNAGOGE', desc: '+2200 PRO SEK' },
      { name: 'PANTHEON', desc: '+11000 PRO SEK' },
      { name: 'KRISTALLKUGEL', desc: '+55000 PRO SEK' },
      { name: 'OPFERPERLEN', desc: '+280000 PRO SEK' },
      { name: 'AMULETT', desc: '+1400000 PRO SEK' },
      { name: 'KREUZ DES LEIDENS', desc: '+7000000 PRO SEK' },
      { name: 'SIEGEL SALOMOS', desc: '+35000000 PRO SEK' },
      { name: 'MANDALA', desc: '+175000000 PRO SEK' },
      { name: 'YIN-YANG DER LEERE', desc: '+900000000 PRO SEK' },
      { name: 'PAGODE', desc: '+4500000000 PRO SEK' }
    ]
  },
  tr: {
    pageTitle: 'UYANIŞ — ET KÜLTÜ', lbTitle: 'KÜLTÜN KURBANLARI',
    loadingText: 'UYANIYOR...', loadingDone: 'O BURADA.',
    introTitle: 'UYANIŞ', introSubtitle: 'ET KÜLTÜ', introPresents: 'SUNAR',
    title: 'UYANIŞ', subtitle: 'ET KÜLTÜ',
    energyLabel: 'ET', cpsLabel: 'ÇÜRÜK/SANIYE', cpcLabel: 'TEMAS BAŞINA',
    levelLabel: 'AŞAMA', xpSuffix: 'TP', giftLabel: 'ADAK',
    adBtn: '📺 KANLA ÖDE',
    tabUpgrades: 'RİTÜELLER', tabGenerators: 'KÜLTLER', tabGames: 'SINAVLAR',
    tabAchievements: 'ESERLER', tabLeaderboard: 'KURBANLAR',
    tabRebirth: 'REENKARNASYON', tabProfile: 'DOSYA',
    settings: 'AYARLAR', language: 'DİL', soundOn: 'SES',
    sfxVolume: 'SES EFEKTİ', musicVolume: 'DRONE SESİ',
    close: 'KAPAT', bought: 'YAPILDI', notEnough: 'YETERLİ ET YOK',
    levelUp: 'AŞAMA YÜKSELDİ', giftReceived: 'ADAK', adBonus: 'KAN BORCU',
    needLevel: 'AŞAMA GEREKLİ', max: 'MAKS',
    gameMemoryName: 'HATIRA', gameMemoryDesc: 'Çığlığı hatırla ve tekrarla',
    gameTapName: 'IŞKENCE', gameTapDesc: '10 saniyede maksimum temas',
    gameColorsName: 'BOŞLUK SİNYALLERİ', gameColorsDesc: 'Ritüel flaşlarını tekrarla',
    gamePairsName: 'BEDEN BİRLEŞTİRME', gamePairsDesc: 'Eşleşen et parçalarını bul',
    gameChangesName: 'BAŞKALAŞIM', gameChangesDesc: 'Bedende neyin değiştiğini fark et',
    gameSumName: 'KADER SAYILARI', gameSumDesc: 'Ölümcül kombinasyonu kur',
    gameMinesName: 'MAYIN TARLASI', gameMinesDesc: 'Hücreleri aç, tuzağa basma',
    rewardPerSymbol: 'SEMBOL BAŞINA', rewardPerTap: 'TEMAS BAŞINA',
    rewardPerPair: 'ÇİFT BAŞINA', rewardPerTask: 'GÖREV BAŞINA',
    rewardPerStep: 'ADIM BAŞINA', rewardPerCell: 'HÜCRE BAŞINA',
    time25: '25 SN', time10: '10 SN', time20: '20 SN',
    time30: '30 SN', time40: '40 SN', time45: '45 SN',
    exit: 'KAÇ', start: 'BAŞLA', tap: 'DOKUN',
    gameOver: 'HER ŞEY BİTTİ', score: 'SKOR', total: 'TOPLAM',
    timeOut: 'SÜRE DOLDU', accessDenied: 'ERİŞİM YASAK',
    memorySuccess: 'HATIRA CANLI', tapResult: 'SONUÇ', clicks: 'TEMAS',
    available: 'MEVCUT', cooldown: 'BEKLEME',
    resetAd: '📺 ÖDE', play: 'GİR', cancel: 'GERİ',
    reward: 'ÖDÜL', timeLimit: 'SÜRE',
    gameRulesMemory: 'Çığlık sırasını hatırla ve tekrarla. Hata — ölüm.',
    gameRulesTap: 'Ete olabildiğince hızlı dokun! Her temas çürük verir. Hedef — maksimum temas.',
    gameRulesColors: 'Boşluk sinyalleri sırayla yanıp söner. Aynı rünlere dokunarak tekrarla.',
    gameRulesPairs: '4×4 hücre aç ve 8 çift bul. Her çift puan verir.',
    gameRulesChanges: 'Parça konumlarını hatırla. Sonra 1–3 tanesi değişir. Değişenlere dokun.',
    gameRulesSum: '4 sayı ve bir hedef. Hedefe ulaşan iki sayıya dokun.',
    gameRulesMines: 'Hücreleri aç. Her güvenli +1. İstediğin an ALabilirsin. Tuzak — tur puanları yanar.',
    cooldownReady: 'SINAV HAZIR', autoClickerWarn: 'ŞÜPHELİ ETKİNLİK',
    resetProgress: 'HAFIZAYI SİL', resetConfirmTitle: 'HAFIZAYI SİL',
    resetConfirmText: 'Tüm ilerleme kaybolacak. Bu işlem geri alınamaz.',
    resetConfirmYes: 'EVET, SİL', resetConfirmNo: 'İPTAL',
    resetDone: 'HAFIZA SİLİNDİ', achUnlocked: 'ESER ALINDI',
    lbLoading: 'KURBANLAR YÜKLENİYOR...', lbError: 'KURBANLAR YÜKLENEMEDİ',
    lbEmpty: 'HENÜZ KİMSE YOK. İLK SEN OL', lbRetry: 'YENİLE', lbYou: 'SEN',
    rbTitle: 'REENKARNASYON',
    rbDesc: 'Et toplama hızına kalıcı bonus almak için tüm ilerlemeyi sıfırla.',
    rbRequires: 'GEREKLİ', rbReward: 'ÖDÜL', rbBonus: 'MEVCUT BONUS',
    rbTimes: 'REENKARNASYON', rbButton: 'YENİDEN DOĞ',
    rbNotEnough: 'YENİDEN DOĞMAK İÇİN YETERLİ ET YOK',
    rbConfirmTitle: 'YENİDEN DOĞ',
    rbConfirmText: 'Mevcut ilerleme sıfırlanacak (reenkarnasyon ve eserler hariç). Çürük bonusu alacaksın.',
    rbConfirmYes: 'EVET, YENİDEN DOĞ', rbDone: 'REENKARNASYON TAMAMLANDI',
    rbNextBonus: 'SONRAKİ BONUS',
    profileAuth: 'KÜLT TARAFINDAN TANINDI', profileGuest: 'YABANCI',
    profileTotalClicks: 'TOPLAM TEMAS', profileTotalUpgrades: 'TOPLAM RİTÜEL',
    profileTotalXP: 'TOPLAM TP', profileTotalEnergy: 'TOPLAM ET',
    profilePlaytime: 'KÜLTTEKİ SÜRE', profileRebirths: 'REENKARNASYON',
    profileAchievements: 'ESERLER', profileGamesPlayed: 'GEÇİLEN SINAVLAR',
    profileBestLevel: 'EN İYİ AŞAMA', profileCurrentLevel: 'MEVCUT AŞAMA',
    profileCurrentEnergy: 'MEVCUT ET',
    musicTitle: 'DRONE', themesTitle: 'PALETLER', generalTitle: 'GENEL',
    buy: 'SATIN AL', selected: 'SEÇİLDİ', select: 'SEÇ',
    colorsWatch: 'BAK...', colorsRepeat: 'TEKRARLA', colorsSuccess: 'SİNYAL ALINDI',
    pairsFound: 'ÇİFT BULUNDU', pairsAll: 'TÜM ÇİFTLER BULUNDU',
    changesLook: 'HATIRLA', changesFind: 'NE DEĞİŞTİ',
    changesRound: 'TUR', changesGood: 'DOĞRU', changesBad: 'YANLIŞ',
    sumTarget: 'HEDEF', sumCurrent: 'MEVCUT TOPLAM', sumGood: 'KOMBİNASYON KURULDU', sumBad: 'YANLIŞ',
    sumSolved: 'ÇÖZÜLDÜ', sumNewTask: 'YENİ GÖREV',
    minesRound: 'TUR', minesTake: 'AL', minesContinue: 'DEVAM',
    minesBoom: 'TUZAK', minesSafe: 'GÜVENLİ', minesTotal: 'TOPLAM',
    wheelTitle: 'ÇAĞIRMA ÇEMBERİ',
    wheelSpin: 'ÇEVİR', wheelReady: 'HAZIR',
    wheelCooldown: 'SONRAKİ ÇAĞIRMA',
    wheelPrize: 'KAZANDIN', wheelResultEnergy: 'ET',
    wheelResult30: '30 SN AKIŞ', wheelResult60: '60 SN AKIŞ',
    wheelResult120: '2 DK AKIŞ', wheelResultJackpot: 'JACKPOT 10 DK AKIŞ',
    wheelResultNothing: 'BOŞ', wheelClaimed: 'ÖDÜL ALINDI',
    wheelLabel500: '500', wheelLabel1K: '1B', wheelLabel25K: '2,5B', wheelLabel5K: '5B',
    wheelLabel30: '×30', wheelLabel60: '×60', wheelLabel120: '×2M', wheelLabelJackpot: 'JACKPOT',
    giftPanelTitle: 'VARLIK İÇİN ADAKLAR',
    giftPanelSub: 'BİRER BİRER AL, TİMERİ BEKLE',
    giftStatusLocked: 'KİLİTLİ', giftStatusReady: 'AL',
    giftStatusClaimed: 'ALINDI', giftStatusWaiting: 'BEKLE',
    giftAdBtn: '📺 KANLA 2× SÜRE',
    giftAdCooldown: 'KAN',
    giftClaimedToast: 'ADAK ALINDI',
    giftNextToast: 'SONRAKİ ADAK',
    giftAllClaimed: 'TÜM ADAKLAR ALINDI',
    gift1: 'KÜÇÜK PARÇA', gift2: 'ORTA PARÇA', gift3: '×1.5 TEMAS 30 SN',
    gift4: 'BÜYÜK PARÇA', gift5: '−25% ÇEMBER', gift6: 'DEV PARÇA',
    gift7: '×2 TEMAS 45 SN', gift8: 'KOCAMAN PARÇA', gift9: '−50% ÇEMBER + PARÇA',
    gift10: 'MEGA ET',
    upgrades: [
      { name: 'İLK KESİK', desc: 'TEMAS BAŞINA +1' },
      { name: 'KAN İZİ', desc: 'TEMAS BAŞINA +3' },
      { name: 'BİLENMİŞ BIÇAK', desc: 'TEMAS BAŞINA +8' },
      { name: 'ŞEHİT ZİNCİRLERİ', desc: 'TEMAS BAŞINA +20' },
      { name: 'KARANLIKTA MUM', desc: 'TEMAS BAŞINA +55' },
      { name: 'KURUKAFA MÜHRÜ', desc: 'TEMAS BAŞINA +150' },
      { name: 'ÖLÜM İŞARETİ', desc: 'TEMAS BAŞINA +400' },
      { name: 'BOŞLUK GÖZÜ', desc: 'TEMAS BAŞINA +1200' },
      { name: 'YILAN DÜĞÜMÜ', desc: 'TEMAS BAŞINA +3500' },
      { name: 'YARASA SÜRÜSÜ', desc: 'TEMAS BAŞINA +10000' },
      { name: 'ÖRÜMCEK AĞI', desc: 'TEMAS BAŞINA +30000' },
      { name: 'ŞEYTAN YÜZÜ', desc: 'TEMAS BAŞINA +90000' },
      { name: 'DİRİLEN ÖLÜ', desc: 'TEMAS BAŞINA +260000' },
      { name: 'HAYALET KORO', desc: 'TEMAS BAŞINA +800000' },
      { name: 'KARANLIK PRENSİ', desc: 'TEMAS BAŞINA +2500000' }
    ],
    generators: [
      { name: 'KARANLIK MUM', desc: 'SANİYEDE +1' },
      { name: 'TAŞ İDOL', desc: 'SANİYEDE +4' },
      { name: 'MEZAR', desc: 'SANİYEDE +20' },
      { name: 'TERK EDİLMİŞ EV', desc: 'SANİYEDE +90' },
      { name: 'KARA KİLİSE', desc: 'SANİYEDE +450' },
      { name: 'GÖLGE SİNAGOGU', desc: 'SANİYEDE +2200' },
      { name: 'PANTEON', desc: 'SANİYEDE +11000' },
      { name: 'KRİSTAL KÜRE', desc: 'SANİYEDE +55000' },
      { name: 'KURBAN TESBİHİ', desc: 'SANİYEDE +280000' },
      { name: 'MUSKA', desc: 'SANİYEDE +1400000' },
      { name: 'ACI HAÇI', desc: 'SANİYEDE +7000000' },
      { name: 'SÜLEYMAN MÜHRÜ', desc: 'SANİYEDE +35000000' },
      { name: 'MANDALA', desc: 'SANİYEDE +175000000' },
      { name: 'BOŞLUK YİN-YANG', desc: 'SANİYEDE +900000000' },
      { name: 'PAGODA', desc: 'SANİYEDE +4500000000' }
    ]
  },
  es: {
    pageTitle: 'DESPERTAR — CULTO DE LA CARNE', lbTitle: 'VÍCTIMAS DEL CULTO',
    loadingText: 'DESPERTANDO...', loadingDone: 'ESTÁ AQUÍ.',
    introTitle: 'DESPERTAR', introSubtitle: 'CULTO DE LA CARNE', introPresents: 'PRESENTA',
    title: 'DESPERTAR', subtitle: 'CULTO DE LA CARNE',
    energyLabel: 'CARNE', cpsLabel: 'PODREDUMBRE POR SEG', cpcLabel: 'POR TOQUE',
    levelLabel: 'ETAPA', xpSuffix: 'XP', giftLabel: 'OFRENDA',
    adBtn: '📺 PAGA EN SANGRE',
    tabUpgrades: 'RITUALES', tabGenerators: 'CULTOS', tabGames: 'PRUEBAS',
    tabAchievements: 'ARTEFACTOS', tabLeaderboard: 'VÍCTIMAS',
    tabRebirth: 'RENACIMIENTO', tabProfile: 'EXPEDIENTE',
    settings: 'AJUSTES', language: 'IDIOMA', soundOn: 'SONIDO',
    sfxVolume: 'VOLUMEN EFECTOS', musicVolume: 'VOLUMEN ZUMBIDO',
    close: 'CERRAR', bought: 'HECHO', notEnough: 'CARNE INSUFICIENTE',
    levelUp: 'ETAPA SUBIDA', giftReceived: 'OFRENDA', adBonus: 'DEUDA DE SANGRE',
    needLevel: 'NECESITA ET.', max: 'MÁX',
    gameMemoryName: 'RECUERDO', gameMemoryDesc: 'Recuerda el grito y repítelo',
    gameTapName: 'AGONÍA', gameTapDesc: 'Máx toques en 10 seg',
    gameColorsName: 'SEÑALES DEL VACÍO', gameColorsDesc: 'Repite los destellos del ritual',
    gamePairsName: 'ENSAMBLAJE CORPORAL', gamePairsDesc: 'Encuentra fragmentos pareados de carne',
    gameChangesName: 'METAMORFOSIS', gameChangesDesc: 'Detecta qué cambió en el cuerpo',
    gameSumName: 'NÚMEROS DEL DESTINO', gameSumDesc: 'Ensambla la combinación fatal',
    gameMinesName: 'CAMPO MINADO', gameMinesDesc: 'Abre celdas, evita la trampa',
    rewardPerSymbol: 'POR SÍMBOLO', rewardPerTap: 'POR TOQUE',
    rewardPerPair: 'POR PAR', rewardPerTask: 'POR TAREA',
    rewardPerStep: 'POR PASO', rewardPerCell: 'POR CELDA',
    time25: '25 SEG', time10: '10 SEG', time20: '20 SEG',
    time30: '30 SEG', time40: '40 SEG', time45: '45 SEG',
    exit: 'HUIR', start: 'INICIAR', tap: 'TOCA',
    gameOver: 'TODO TERMINÓ', score: 'PUNTOS', total: 'TOTAL',
    timeOut: 'TIEMPO AGOTADO', accessDenied: 'ACCESO DENEGADO',
    memorySuccess: 'RECUERDO VIVO', tapResult: 'RESULTADO', clicks: 'TOQUES',
    available: 'DISPONIBLE', cooldown: 'ENFRIAMIENTO',
    resetAd: '📺 PAGAR', play: 'ENTRAR', cancel: 'ATRÁS',
    reward: 'RECOMPENSA', timeLimit: 'TIEMPO',
    gameRulesMemory: 'Recuerda la secuencia de gritos y repítela. Error — muerte.',
    gameRulesTap: '¡Toca la carne lo más rápido posible! Cada toque da podredumbre. Meta — máx toques.',
    gameRulesColors: 'Las señales del vacío parpadean en secuencia. Repite tocando las mismas runas.',
    gameRulesPairs: 'Abre celdas 4×4 y encuentra 8 pares. Cada par da puntos.',
    gameRulesChanges: 'Recuerda posiciones de fragmentos. Luego 1–3 cambian. Toca las cambiadas.',
    gameRulesSum: '4 números y un objetivo. Toca dos que sumen el objetivo.',
    gameRulesMines: 'Abre celdas. Cada segura +1. Puedes TOMAR en cualquier momento. Trampa — puntos de ronda se queman.',
    cooldownReady: 'PRUEBA DISPONIBLE', autoClickerWarn: 'ACTIVIDAD SOSPECHOSA',
    resetProgress: 'BORRAR MEMORIA', resetConfirmTitle: 'BORRAR MEMORIA',
    resetConfirmText: 'Todo el progreso se perderá. Esta acción no se puede deshacer.',
    resetConfirmYes: 'SÍ, BORRAR', resetConfirmNo: 'CANCELAR',
    resetDone: 'MEMORIA BORRADA', achUnlocked: 'ARTEFACTO OBTENIDO',
    lbLoading: 'CARGANDO VÍCTIMAS...', lbError: 'NO SE PUDIERON CARGAR LAS VÍCTIMAS',
    lbEmpty: 'NADIE TODAVÍA. SÉ EL PRIMERO', lbRetry: 'ACTUALIZAR', lbYou: 'TÚ',
    rbTitle: 'RENACIMIENTO',
    rbDesc: 'Reinicia todo el progreso para obtener un bonus permanente a la velocidad de recolección de carne.',
    rbRequires: 'REQUIERE', rbReward: 'RECOMPENSA', rbBonus: 'BONUS ACTUAL',
    rbTimes: 'RENACIMIENTOS', rbButton: 'RENACER',
    rbNotEnough: 'CARNE INSUFICIENTE PARA RENACER',
    rbConfirmTitle: 'RENACER',
    rbConfirmText: 'El progreso actual se reiniciará (excepto renacimientos y artefactos). Obtendrás un bonus de podredumbre.',
    rbConfirmYes: 'SÍ, RENACER', rbDone: 'RENACIMIENTO COMPLETADO',
    rbNextBonus: 'SIGUIENTE BONUS',
    profileAuth: 'RECONOCIDO POR EL CULTO', profileGuest: 'EXTRAÑO',
    profileTotalClicks: 'TOQUES TOTALES', profileTotalUpgrades: 'RITUALES TOTALES',
    profileTotalXP: 'XP TOTAL', profileTotalEnergy: 'CARNE TOTAL',
    profilePlaytime: 'TIEMPO EN EL CULTO', profileRebirths: 'RENACIMIENTOS',
    profileAchievements: 'ARTEFACTOS', profileGamesPlayed: 'PRUEBAS SUPERADAS',
    profileBestLevel: 'MEJOR ETAPA', profileCurrentLevel: 'ETAPA ACTUAL',
    profileCurrentEnergy: 'CARNE ACTUAL',
    musicTitle: 'ZUMBIDO', themesTitle: 'PALETAS', generalTitle: 'GENERAL',
    buy: 'COMPRAR', selected: 'SELECCIONADO', select: 'SELECCIONAR',
    colorsWatch: 'MIRA...', colorsRepeat: 'REPITE', colorsSuccess: 'SEÑAL RECIBIDA',
    pairsFound: 'PARES ENCONTRADOS', pairsAll: 'TODOS LOS PARES ENCONTRADOS',
    changesLook: 'RECUERDA', changesFind: 'QUÉ CAMBIÓ',
    changesRound: 'RONDA', changesGood: 'CORRECTO', changesBad: 'ERROR',
    sumTarget: 'OBJETIVO', sumCurrent: 'SUMA ACTUAL', sumGood: 'COMBINACIÓN ENSAMBLADA', sumBad: 'INCORRECTO',
    sumSolved: 'RESUELTO', sumNewTask: 'NUEVA TAREA',
    minesRound: 'RONDA', minesTake: 'TOMAR', minesContinue: 'CONTINUAR',
    minesBoom: 'TRAMPA', minesSafe: 'SEGURO', minesTotal: 'TOTAL',
    wheelTitle: 'CÍRCULO DE INVOCACIÓN',
    wheelSpin: 'GIRAR', wheelReady: 'LISTO',
    wheelCooldown: 'PRÓXIMA INVOCACIÓN EN',
    wheelPrize: 'OBTUVISTE', wheelResultEnergy: 'CARNE',
    wheelResult30: '30 SEG FLUJO', wheelResult60: '60 SEG FLUJO',
    wheelResult120: '2 MIN FLUJO', wheelResultJackpot: 'JACKPOT 10 MIN FLUJO',
    wheelResultNothing: 'VACÍO', wheelClaimed: 'RECOMPENSA RECLAMADA',
    wheelLabel500: '500', wheelLabel1K: '1K', wheelLabel25K: '2.5K', wheelLabel5K: '5K',
    wheelLabel30: '×30', wheelLabel60: '×60', wheelLabel120: '×2M', wheelLabelJackpot: 'JACKPOT',
    giftPanelTitle: 'OFRENDAS POR PRESENCIA',
    giftPanelSub: 'TOMA UNA A UNA, ESPERA EL TIMER',
    giftStatusLocked: 'BLOQUEADO', giftStatusReady: 'TOMAR',
    giftStatusClaimed: 'RECLAMADO', giftStatusWaiting: 'ESPERA',
    giftAdBtn: '📺 2× TIEMPO POR SANGRE',
    giftAdCooldown: 'SANGRE EN',
    giftClaimedToast: 'OFRENDA RECIBIDA',
    giftNextToast: 'SIGUIENTE OFRENDA EN',
    giftAllClaimed: 'TODAS LAS OFRENDAS RECLAMADAS',
    gift1: 'TROZO PEQUEÑO', gift2: 'TROZO MEDIO', gift3: '×1.5 TOQUES 30 SEG',
    gift4: 'TROZO GRANDE', gift5: '−25% CÍRCULO', gift6: 'TROZO ENORME',
    gift7: '×2 TOQUES 45 SEG', gift8: 'TROZO GIGANTE', gift9: '−50% CÍRCULO + TROZO',
    gift10: 'MEGA CARNE',
    upgrades: [
      { name: 'PRIMER CORTE', desc: '+1 POR TOQUE' },
      { name: 'MARCA DE SANGRE', desc: '+3 POR TOQUE' },
      { name: 'CUCHILLA AFILADA', desc: '+8 POR TOQUE' },
      { name: 'CADENAS DEL MÁRTIR', desc: '+20 POR TOQUE' },
      { name: 'VELA EN LA OSCURIDAD', desc: '+55 POR TOQUE' },
      { name: 'SELLO DE CALAVERA', desc: '+150 POR TOQUE' },
      { name: 'MARCA DE MUERTE', desc: '+400 POR TOQUE' },
      { name: 'OJO DEL VACÍO', desc: '+1200 POR TOQUE' },
      { name: 'NUDO DE SERPIENTE', desc: '+3500 POR TOQUE' },
      { name: 'ENJAMBRE DE MURCIÉLAGOS', desc: '+10000 POR TOQUE' },
      { name: 'TELARAÑA', desc: '+30000 POR TOQUE' },
      { name: 'ROSTRO DEMONÍACO', desc: '+90000 POR TOQUE' },
      { name: 'MUERTO RESUCITADO', desc: '+260000 POR TOQUE' },
      { name: 'CORO FANTASMAL', desc: '+800000 POR TOQUE' },
      { name: 'PRÍNCIPE DE LAS TINIEBLAS', desc: '+2500000 POR TOQUE' }
    ],
    generators: [
      { name: 'VELA OSCURA', desc: '+1 POR SEG' },
      { name: 'ÍDOLO DE PIEDRA', desc: '+4 POR SEG' },
      { name: 'TUMBA', desc: '+20 POR SEG' },
      { name: 'CASA ABANDONADA', desc: '+90 POR SEG' },
      { name: 'IGLESIA NEGRA', desc: '+450 POR SEG' },
      { name: 'SINAGOGA DE SOMBRA', desc: '+2200 POR SEG' },
      { name: 'PANTEÓN', desc: '+11000 POR SEG' },
      { name: 'BOLA DE CRISTAL', desc: '+55000 POR SEG' },
      { name: 'CUENTAS DE VÍCTIMA', desc: '+280000 POR SEG' },
      { name: 'AMULETO', desc: '+1400000 POR SEG' },
      { name: 'CRUZ DEL SUFRIMIENTO', desc: '+7000000 POR SEG' },
      { name: 'SELLO DE SALOMÓN', desc: '+35000000 POR SEG' },
      { name: 'MANDALA', desc: '+175000000 POR SEG' },
      { name: 'YIN-YANG DEL VACÍO', desc: '+900000000 POR SEG' },
      { name: 'PAGODA', desc: '+4500000000 POR SEG' }
    ]
  }
};

let currentLang = null;
try { currentLang = localStorage.getItem('neon_lang') || null; } catch (e) { currentLang = null; }
if (!currentLang || !LANGUAGES[currentLang]) {
  const navLang = (navigator.language || 'en').split('-')[0].toLowerCase();
  currentLang = LANGUAGES[navLang] ? navLang : 'ru';
}
function t(key) {
  const lang = currentLang || 'ru';
  const tr = TRANSLATIONS[lang];
  if (tr && tr[key] !== undefined) return tr[key];
  return TRANSLATIONS.ru[key] !== undefined ? TRANSLATIONS.ru[key] : key;
}
function updatePageTitle() {
  const lang = currentLang || 'ru';
  const tr = TRANSLATIONS[lang] || TRANSLATIONS.ru;
  const fullTitle = `${tr.title || 'ПРОБУЖДЕНИЕ'} ${tr.subtitle || 'КУЛЬТ ПЛОТИ'}`;
  if (document.title !== fullTitle) document.title = fullTitle;
}
updatePageTitle();

// ============================================================
// СКРИМЕР-МЕНЕДЖЕР
// ============================================================
const ScreamerManager = {
  imageUrls: [],
  soundUrls: [],
  overlayEl: null,
  imageEl: null,
  timer: null,
  active: false,
  ready: false,
  paused: false,
  hidden: false,
  currentSound: null,

  // Тайминги
  MIN_DELAY_MS: 25000,
  MAX_DELAY_MS: 70000,
  MIN_DURATION_MS: 800,
  MAX_DURATION_MS: 1400,
  MIN_FIRST_DELAY_MS: 15000,
  MAX_FIRST_DELAY_MS: 35000,
  VOLUME: 0.85,

  buildImageCandidates(i) {
    const pad = String(i).padStart(2, '0');
    const exts = ['jpg', 'jpeg', 'png', 'JPG', 'JPEG', 'PNG'];
    const dirs = ['./horror/', './Horror/', './HORROR/', 'horror/', 'Horror/'];
    const bases = ['horror' + i, 'horror' + pad, 'Horror' + i, 'Horror' + pad];
    const out = [];
    for (const dir of dirs)
      for (const base of bases)
        for (const ext of exts)
          out.push(dir + base + '.' + ext);
    return out;
  },

  buildSoundCandidates(i) {
    const pad = String(i).padStart(2, '0');
    const exts = ['mp3', 'wav', 'ogg', 'm4a', 'MP3', 'WAV', 'OGG', 'M4A'];
    const dirs = ['./horror/', './Horror/', './HORROR/', 'horror/', 'Horror/'];
    const bases = ['horror' + i, 'horror' + pad, 'Horror' + i, 'Horror' + pad];
    const out = [];
    for (const dir of dirs)
      for (const base of bases)
        for (const ext of exts)
          out.push(dir + base + '.' + ext);
    return out;
  },

  probe(url) {
    return new Promise((resolve) => {
      const isAudio = /\.(mp3|wav|ogg|m4a)$/i.test(url);
      if (isAudio) {
        const a = new Audio();
        let done = false;
        const finish = (ok) => { if (done) return; done = true; a.src = ''; resolve(ok); };
        a.oncanplaythrough = () => finish(true);
        a.onloadeddata = () => finish(true);
        a.onerror = () => finish(false);
        setTimeout(() => finish(false), 2500);
        a.preload = 'auto';
        a.src = url;
      } else {
        const img = new Image();
        let done = false;
        const finish = (ok) => { if (done) return; done = true; img.src = ''; resolve(ok); };
        img.onload = () => finish(true);
        img.onerror = () => finish(false);
        setTimeout(() => finish(false), 2500);
        img.src = url;
      }
    });
  },

  async resolveOne(candidates, kind) {
    for (const url of candidates) {
      const ok = await this.probe(url);
      if (ok) {
        console.log('%c[СКРИМЕР] ✔ ' + kind + ':', 'color:#0aff60;font-weight:bold', url);
        return url;
      }
    }
    return null;
  },

  async preload() {
    console.log('%c[СКРИМЕР] ▶ Предзагрузка', 'color:#ff2a2a;font-weight:bold');
    this.overlayEl = document.getElementById('screamer-overlay');
    this.imageEl = document.getElementById('screamer-image');
    if (!this.overlayEl || !this.imageEl) {
      console.error('[СКРИМЕР] ✖ Нет DOM-элементов overlay/image');
      return;
    }
    for (let i = 1; i <= 10; i++) {
      const url = await this.resolveOne(this.buildImageCandidates(i), 'img#' + i);
      if (url) this.imageUrls.push(url);
      else console.warn('[СКРИМЕР] ✖ img#' + i + ' не найден');
    }
    for (let i = 1; i <= 5; i++) {
      const url = await this.resolveOne(this.buildSoundCandidates(i), 'snd#' + i);
      if (url) this.soundUrls.push(url);
      else console.warn('[СКРИМЕР] ✖ snd#' + i + ' не найден');
    }
    this.ready = this.imageUrls.length > 0 && this.soundUrls.length > 0;
    console.log('%c[СКРИМЕР] ✔ Итог: картинок=' + this.imageUrls.length +
                ', звуков=' + this.soundUrls.length +
                ', ready=' + this.ready,
                this.ready ? 'color:#0aff60;font-weight:bold;font-size:14px'
                           : 'color:#ff2a2a;font-weight:bold;font-size:14px');
  },

  scheduleFirst() {
    if (!this.ready) {
      console.warn('[СКРИМЕР] scheduleFirst: не готов, повторим через 5 сек');
      this.timer = setTimeout(() => this.scheduleFirst(), 5000);
      return;
    }
    const delay = this.MIN_FIRST_DELAY_MS +
      Math.random() * (this.MAX_FIRST_DELAY_MS - this.MIN_FIRST_DELAY_MS);
    console.log('%c[СКРИМЕР] ⏱ Первый через ' + Math.round(delay / 1000) + ' сек', 'color:#b8922a;font-weight:bold');
    this.timer = setTimeout(() => this.trigger(), delay);
  },

  scheduleNext() {
    if (!this.ready) return;
    const delay = this.MIN_DELAY_MS +
      Math.random() * (this.MAX_DELAY_MS - this.MIN_DELAY_MS);
    console.log('%c[СКРИМЕР] ⏱ Следующий через ' + Math.round(delay / 1000) + ' сек', 'color:#b8922a');
    this.timer = setTimeout(() => this.trigger(), delay);
  },

  canTrigger() {
    if (!this.ready) return false;
    if (this.paused || this.hidden || this.active) return false;
    if (typeof isGamePaused === 'function' && isGamePaused()) return false;
    if (typeof introScreenVisible !== 'undefined' && introScreenVisible) return false;
    // НЕ блокируем по activeGame — скример может сработать и во время миниигры
    const modalRoot = document.getElementById('modal-root');
    if (modalRoot && modalRoot.children.length > 0) return false;
    return true;
  },

  trigger(force = false) {
    if (!this.ready) {
      if (force) {
        console.warn('[СКРИМЕР] force без preload');
        this.overlayEl = this.overlayEl || document.getElementById('screamer-overlay');
        this.imageEl = this.imageEl || document.getElementById('screamer-image');
        if (this.overlayEl && this.imageEl) {
          this.imageEl.src = './horror/horror1.jpg';
          this.overlayEl.classList.add('active');
          setTimeout(() => this.overlayEl.classList.remove('active'), 1200);
        }
      } else {
        this.scheduleNext();
      }
      return;
    }
    if (!force && !this.canTrigger()) {
      // не сработало — попробуем через 3 сек
      this.timer = setTimeout(() => this.trigger(), 3000);
      return;
    }
    this.active = true;

    const imgIdx = Math.floor(Math.random() * this.imageUrls.length);
    const sndIdx = Math.floor(Math.random() * this.soundUrls.length);
    console.log('%c[СКРИМЕР] 🔥 ТРИГГЕР img#' + (imgIdx + 1) + ' snd#' + (sndIdx + 1),
                'color:#ff2a2a;font-weight:bold;font-size:16px');

    this.imageEl.src = this.imageUrls[imgIdx];
    this.imageEl.style.animation = 'none';
    void this.imageEl.offsetWidth;
    this.imageEl.style.animation = '';

    this.overlayEl.classList.remove('fading');
    this.overlayEl.classList.add('active');

    // Звук скримера играет ВСЕГДА (даже если обычный звук выключен)
    // — он часть геймплея, не настройка
    try {
      const snd = new Audio(this.soundUrls[sndIdx]);
      snd.volume = this.VOLUME;
      const p = snd.play();
      if (p && typeof p.catch === 'function') p.catch((e) => {
        console.warn('[СКРИМЕР] звук заблокирован:', e.message);
      });
      this.currentSound = snd;
    } catch (e) {
      console.warn('[СКРИМЕР] ошибка звука:', e);
    }

    const duration = this.MIN_DURATION_MS +
      Math.random() * (this.MAX_DURATION_MS - this.MIN_DURATION_MS);

    setTimeout(() => {
      this.overlayEl.classList.add('fading');
      setTimeout(() => {
        this.overlayEl.classList.remove('active', 'fading');
        this.imageEl.src = '';
        this.active = false;
        this.currentSound = null;
        this.scheduleNext();
      }, 420);
    }, duration);
  },

  pause() {
    this.paused = true;
    if (this.timer) { clearTimeout(this.timer); this.timer = null; }
    if (this.currentSound) { try { this.currentSound.pause(); } catch (e) {} }
  },
  resume() {
    if (!this.paused) return;
    this.paused = false;
    if (!this.timer && !this.active) this.scheduleNext();
  },
  onVisibilityHidden() {
    this.hidden = true;
    if (this.timer) { clearTimeout(this.timer); this.timer = null; }
  },
  onVisibilityVisible() {
    this.hidden = false;
    if (!this.timer && !this.active && !this.paused) this.scheduleNext();
  }
};

// ============================================================
// SDK-КОЛБЭКИ
// ============================================================
async function detectLanguageFromSDK() {
  let sdkLang = null;
  try { sdkLang = ysdk?.environment?.i18n?.lang || null; } catch (e) {}
  if (!sdkLang && ysdk?.getI18n) {
    try {
      const i18n = await ysdk.getI18n();
      sdkLang = i18n?.lang || null;
    } catch (e) {}
  }
  const navLang = (navigator.language || navigator.userLanguage || 'en').split('-')[0].toLowerCase();
  const langMap = {
    ru: 'ru', be: 'be',
    uk: 'ru', kk: 'ru', ky: 'ru', uz: 'ru', az: 'ru', hy: 'ru',
    en: 'en', de: 'de', tr: 'tr', es: 'es',
    fr: 'en', it: 'en', pt: 'en', pl: 'en', nl: 'en',
    cs: 'en', sv: 'en', fi: 'en', no: 'en', da: 'en',
    zh: 'en', ja: 'en', ko: 'en', ar: 'en', he: 'en', hi: 'en',
    vi: 'en', th: 'en', id: 'en', ms: 'en', fil: 'en'
  };
  if (sdkLang && langMap[sdkLang]) return langMap[sdkLang];
  if (LANGUAGES[navLang]) return navLang;
  return 'en';
}

function applyLanguageChoice(detectedLang) {
  let savedLang = null;
  let manualChoice = false;
  try {
    savedLang = safeStorage ? safeStorage.getItem('neon_lang') : null;
    manualChoice = (safeStorage ? safeStorage.getItem('neon_lang_manual') : null) === '1';
  } catch (e) {}
  if (manualChoice && savedLang && LANGUAGES[savedLang]) {
    currentLang = savedLang;
  } else {
    currentLang = detectedLang || 'en';
    try {
      if (safeStorage) {
        safeStorage.setItem('neon_lang', currentLang);
        safeStorage.removeItem('neon_lang_manual');
      }
    } catch (e) {}
  }
  updatePageTitle();
}

function saveManualLanguageChoice(langCode) {
  try {
    if (safeStorage) {
      safeStorage.setItem('neon_lang', langCode);
      safeStorage.setItem('neon_lang_manual', '1');
    }
    localStorage.setItem('neon_lang', langCode);
    localStorage.setItem('neon_lang_manual', '1');
  } catch (e) {}
}

function revealUI() { document.body.classList.remove('pre-lang'); }

function callLoadingApiReady() {
  if (loadingApiReadyCalled) return;
  loadingApiReadyCalled = true;
  try {
    if (ysdk?.features?.LoadingAPI) ysdk.features.LoadingAPI.ready();
  } catch (e) {}
}

window.onSDKReady = async function(sdk) {
  ysdk = sdk;
  try { safeStorage = await ysdk.getStorage(); }
  catch (e) { safeStorage = window.localStorage; }

  detectedLangFromSDK = await detectLanguageFromSDK();
  applyLanguageChoice(detectedLangFromSDK);
  updatePageTitle();
  applyLanguage();

  try {
    const savedState = (safeStorage || localStorage).getItem(SAVE_KEY);
    if (savedState) { mergeSaveData(JSON.parse(savedState)); migrateState(); }
  } catch (e) {}
  if (state.settings.currentTheme) document.body.dataset.theme = state.settings.currentTheme;

  requestAnimationFrame(() => { requestAnimationFrame(() => revealUI()); });

  try {
    ysdk.on('game_api_pause', () => { isPausedByPlatform = true; AudioEngine.pause(); ScreamerManager.pause(); });
    ysdk.on('game_api_resume', () => { isPausedByPlatform = false; AudioEngine.unpause(); ScreamerManager.resume(); });
  } catch (e) {}

  try {
    player = await ysdk.getPlayer({ scopes: false });
    isPlayerAuthorized = player.isAuthorized ? player.isAuthorized() : false;
    const data = await player.getData();
    if (data && Object.keys(data).length) { mergeSaveData(data); migrateState(); }
    if (isPlayerAuthorized && ysdk.getLeaderboards) {
      try {
        const lb = await ysdk.getLeaderboards();
        const totalXP = Math.floor(state.meta.totalXP || 0);
        if (isFinite(totalXP) && totalXP >= 0) {
          await lb.setLeaderboardScore(LEADERBOARD_NAME, totalXP).catch(() => {});
        }
      } catch (e) {}
    }
  } catch (e) {}

  sdkReadyResolve(ysdk);
};

window.onSDKUnavailable = function() {
  let savedLang = null, manualChoice = false;
  try {
    savedLang = localStorage.getItem('neon_lang');
    manualChoice = localStorage.getItem('neon_lang_manual') === '1';
  } catch (e) {}
  if (manualChoice && savedLang && LANGUAGES[savedLang]) currentLang = savedLang;
  else {
    const navLang = (navigator.language || 'en').split('-')[0].toLowerCase();
    currentLang = LANGUAGES[navLang] ? navLang : 'en';
  }
  updatePageTitle();
  applyLanguage();

  try {
    const savedState = (safeStorage || localStorage).getItem(SAVE_KEY);
    if (savedState) { mergeSaveData(JSON.parse(savedState)); migrateState(); }
  } catch (e) {}
  if (state.settings.currentTheme) document.body.dataset.theme = state.settings.currentTheme;

  requestAnimationFrame(() => { requestAnimationFrame(() => revealUI()); });
  sdkReadyResolve(null);
};

// ============================================================
// YANDEX SDK
// ============================================================
function gameplayStart() {
  if (isGameplayActive) return;
  isGameplayActive = true;
  try { if (ysdk?.features?.GameplayAPI) ysdk.features.GameplayAPI.start(); } catch (e) {}
}
function gameplayStop() {
  if (!isGameplayActive) return;
  isGameplayActive = false;
  try { if (ysdk?.features?.GameplayAPI) ysdk.features.GameplayAPI.stop(); } catch (e) {}
}

function showFullscreenAd() {
  if (!ysdk || !ysdk.adv) return;
  const now = gameTime;
  if (now - lastFullscreenAdTime < FULLSCREEN_AD_COOLDOWN) return;
  lastFullscreenAdTime = now;
  try {
    ysdk.adv.showFullscreenAdv({
      callbacks: {
        onOpen: () => { AudioEngine.pause(); ScreamerManager.pause(); },
        onClose: (wasShown) => {
          AudioEngine.unpause();
          ScreamerManager.resume();
          if (wasShown) {
            const bonus = Math.max(200, Math.floor(getCPS() * 15));
            addEnergy(bonus);
            showToast(`${t('adBonus')} +${formatNum(bonus)}`, 'gift');
            updateUI();
          }
        },
        onError: () => { ScreamerManager.resume(); }
      }
    });
  } catch (e) {}
}

function showRewardAd() {
  if (!ysdk || !ysdk.adv) return showToast('РЕКЛАМА НЕДОСТУПНА', 'error');
  const btn = document.getElementById('ad-btn');
  if (btn) btn.disabled = true;
  if (fullscreenAdTimeout) { clearTimeout(fullscreenAdTimeout); fullscreenAdTimeout = null; }
  gameplayStop();
  try {
    ysdk.adv.showRewardedVideo({
      callbacks: {
        onOpen: () => { AudioEngine.pause(); ScreamerManager.pause(); },
        onRewarded: () => {
          const bonus = Math.max(1000, Math.floor(getCPS() * 60 + getClickPower() * 20));
          addEnergy(bonus);
          AudioEngine.gift();
          showToast(`${t('adBonus')} +${formatNum(bonus)}`, 'gift');
          updateUI();
          saveCloud(true);
        },
        onClose: () => { AudioEngine.unpause(); ScreamerManager.resume(); gameplayStart(); },
        onError: () => { AudioEngine.unpause(); ScreamerManager.resume(); gameplayStart(); }
      }
    });
  } catch (e) { gameplayStart(); }
}

function saveCloud(force = false) {
  if (!force && saveInProgress) return;
  const now = Date.now();
  if (!force && now - lastSaveTime < SAVE_THROTTLE) return;
  lastSaveTime = now;
  saveInProgress = true;
  const data = {
    energy: state.energy, level: state.level, xp: state.xp, xpNeeded: state.xpNeeded,
    ups: state.ups, gens: state.gens, stats: state.stats,
    settings: {
      sfxVolume: state.settings.sfxVolume, musicVolume: state.settings.musicVolume,
      soundEnabled: state.settings.soundEnabled, currentTrack: state.settings.currentTrack,
      currentTheme: state.settings.currentTheme, lastWheelSpin: state.settings.lastWheelSpin || 0,
      giftIndex: state.settings.giftIndex || 0, giftTimer: state.settings.giftTimer || 0,
      giftAdUsed: state.settings.giftAdUsed || false,
      giftAdCooldownUntil: state.settings.giftAdCooldownUntil || 0
    },
    gameCooldowns: state.gameCooldowns, meta: state.meta, clickBoost: state.clickBoost
  };
  try {
    (safeStorage || localStorage).setItem(SAVE_KEY, JSON.stringify(data));
    localStorage.setItem('neon_lang', currentLang);
  } catch (e) {}
  const finish = () => { saveInProgress = false; };
  if (player) {
    player.setData(data, false).then(finish).catch(() => finish());
    if (typeof player.setStats === 'function') {
      const nowStats = Date.now();
      if (nowStats - lastStatsSent >= STATS_THROTTLE) {
        lastStatsSent = nowStats;
        const totalXP = Math.floor(state.meta.totalXP || 0);
        if (isFinite(totalXP) && totalXP >= 0) {
          player.setStats({ totalXP }).catch(() => {});
          try {
            ysdk.getLeaderboards().then(lb => {
              lb.setLeaderboardScore(LEADERBOARD_NAME, totalXP).catch(() => {});
            }).catch(() => {});
          } catch (e) {}
        }
      }
    }
  } else finish();
}

function mergeSaveData(data) {
  if (!data || typeof data !== 'object') return;
  for (const k of ['energy', 'level', 'xp', 'xpNeeded']) {
    if (data[k] !== undefined) state[k] = data[k];
  }
  if (data.ups) state.ups = Object.assign({}, state.ups, data.ups);
  if (data.gens) state.gens = Object.assign({}, state.gens, data.gens);
  if (data.settings) state.settings = Object.assign({}, state.settings, data.settings);
  if (data.meta) state.meta = Object.assign({}, state.meta, data.meta);
  if (data.stats) state.stats = Object.assign({}, state.stats, data.stats);
  if (data.gameCooldowns) state.gameCooldowns = Object.assign({}, state.gameCooldowns, data.gameCooldowns);
  if (data.clickBoost) state.clickBoost = Object.assign({}, state.clickBoost, data.clickBoost);
}

function migrateState() {
  delete state.lastOnline;
  delete state.lastGift;
  if (!state.settings) state.settings = {};
  if (state.settings.sfxVolume === undefined) state.settings.sfxVolume = 0.6;
  if (state.settings.musicVolume === undefined) state.settings.musicVolume = 0.4;
  if (state.settings.soundEnabled === undefined) state.settings.soundEnabled = true;
  if (!state.settings.currentTrack) state.settings.currentTrack = 'track1';
  if (!state.settings.currentTheme || !THEMES.find(t => t.id === state.settings.currentTheme)) {
    state.settings.currentTheme = 'hell-red';
  }
  if (state.settings.lastWheelSpin === undefined) state.settings.lastWheelSpin = 0;
  if (state.settings.giftIndex === undefined) state.settings.giftIndex = 0;
  if (state.settings.giftTimer === undefined) state.settings.giftTimer = 0;
  if (state.settings.giftAdUsed === undefined) state.settings.giftAdUsed = false;
  if (state.settings.giftAdCooldownUntil === undefined) state.settings.giftAdCooldownUntil = 0;
  delete state.settings.giftCount;
  delete state.settings.giftsAvailable;
  if (!state.clickBoost) state.clickBoost = { multiplier: 1, endsAt: 0 };
  const allGames = ['memory', 'tap', 'colors', 'pairs', 'changes', 'sum', 'mines'];
  if (!state.gameCooldowns) {
    state.gameCooldowns = {};
    allGames.forEach(k => state.gameCooldowns[k] = null);
  }
  allGames.forEach(k => {
    if (state.gameCooldowns[k] === 0 || state.gameCooldowns[k] === undefined) state.gameCooldowns[k] = null;
  });
  if (!state.meta) state.meta = createDefaultState().meta;
  if (!state.meta.unlockedAchievements) state.meta.unlockedAchievements = [];
  if (!state.meta.unlockedMusic) state.meta.unlockedMusic = [];
  if (!state.meta.unlockedThemes) state.meta.unlockedThemes = [];
  if (state.meta.rebirths === undefined) state.meta.rebirths = 0;
  if (state.meta.rebirthBonus === undefined) state.meta.rebirthBonus = 0;
  if (state.meta.bestLevel === undefined) state.meta.bestLevel = state.level || 1;
  if (state.meta.totalPlaytime === undefined) state.meta.totalPlaytime = 0;
  if (state.meta.totalXP === undefined) state.meta.totalXP = 0;
  if (state.meta.totalClicks === undefined) state.meta.totalClicks = 0;
  if (state.meta.totalUpgrades === undefined) state.meta.totalUpgrades = 0;
  if (state.meta.totalEnergyEarned === undefined) state.meta.totalEnergyEarned = 0;
  if (state.meta.totalGames === undefined) state.meta.totalGames = 0;
}

// ============================================================
// ЯЗЫК — ПРИМЕНЕНИЕ
// ============================================================
function applyLanguage() {
  document.querySelectorAll('[data-i18n]').forEach(el => {
    const key = el.dataset.i18n;
    if (key === 'title') {
      el.innerHTML = `${t('title')}<span data-i18n="subtitle">${t('subtitle')}</span>`;
    } else if (key === 'subtitle') {
    } else {
      el.textContent = t(key);
    }
  });
  const xpTextEl = document.getElementById('xp-text');
  if (xpTextEl) xpTextEl.textContent = `${Math.floor(state.xp)} / ${state.xpNeeded} ${t('xpSuffix')}`;
  document.querySelectorAll('.nav-item[data-i18n]').forEach(el => { el.textContent = t(el.dataset.i18n); });
  document.documentElement.lang = currentLang || 'ru';
  updatePageTitle();
  if (!gameStarted) return;
  if (typeof updateUI === 'function') updateUI();
  if (typeof updateGiftUI === 'function') updateGiftUI();
  if (activeGame) {
    const gameId = activeGame;
    stopGame();
    setTimeout(() => showGamePrep(gameId), 50);
    return;
  }
  renderContent();
  refreshSettingsModal();
  requestAnimationFrame(updateAllScrollHints);
}

function refreshSettingsModal() {
  const modal = document.querySelector('.modal');
  if (!modal) return;
  const h2 = modal.querySelector('h2');
  if (h2) h2.textContent = '⚙️ ' + t('settings');
  const tabs = modal.querySelectorAll('.modal-tab');
  if (tabs[0]) tabs[0].textContent = t('generalTitle');
  if (tabs[1]) tabs[1].textContent = '🕯️ ' + t('musicTitle');
  if (tabs[2]) tabs[2].textContent = '🎨 ' + t('themesTitle');
  const closeBtn = modal.querySelector('#close-modal');
  if (closeBtn) closeBtn.textContent = t('close');
  const content = modal.querySelector('#settings-content');
  if (!content) return;
  const activeTab = modal.querySelector('.modal-tab.active');
  if (!activeTab) return;
  const tabId = activeTab.dataset.stab;
  if (tabId === 'general') renderGeneralSettings(content);
  else if (tabId === 'music') renderMusicSettings(content);
  else if (tabId === 'themes') renderThemeSettings(content);
}

// ============================================================
// СКРОЛЛ-ХИНТЫ
// ============================================================
const _scrollHintBindings = [];
function bindScrollHints(scroller, hintTop, hintBottom) {
  if (!scroller || !hintTop || !hintBottom) return null;
  function updateHints() {
    if (!scroller.isConnected) return;
    const canUp = scroller.scrollTop > 4;
    const canDown = scroller.scrollTop + scroller.clientHeight < scroller.scrollHeight - 4;
    if (hintTop.classList.contains('visible') !== canUp) hintTop.classList.toggle('visible', canUp);
    if (hintBottom.classList.contains('visible') !== canDown) hintBottom.classList.toggle('visible', canDown);
  }
  scroller.addEventListener('scroll', updateHints, { passive: true });
  window.addEventListener('resize', updateHints);
  window.addEventListener('orientationchange', () => setTimeout(updateHints, 350));
  if (typeof ResizeObserver !== 'undefined' && !DeviceInfo.isLowEnd) {
    try { new ResizeObserver(updateHints).observe(scroller); } catch (e) {}
  }
  const binding = { scroller, hintTop, hintBottom, updateHints };
  _scrollHintBindings.push(binding);
  updateHints();
  return binding;
}
function updateAllScrollHints() { for (const b of _scrollHintBindings) b.updateHints(); }
function setupScrollHints() {
  bindScrollHints(
    document.getElementById('content-area'),
    document.getElementById('scroll-hint-top'),
    document.getElementById('scroll-hint-bottom')
  );
}
function setupHudScrollHints() {
  bindScrollHints(
    document.getElementById('hud-panel'),
    document.getElementById('hud-hint-top'),
    document.getElementById('hud-hint-bottom')
  );
}

// ============================================================
// ИНИЦИАЛИЗАЦИЯ
// ============================================================
function initGame() {
  try {
    document.body.classList.add('device-' + DeviceInfo.type);
    if (DeviceInfo.isLowEnd) document.body.classList.add('low-end');
    if (DeviceInfo.prefersReducedMotion) document.body.classList.add('reduced-motion');
    if (DeviceInfo.isTouch) document.body.classList.add('touch');
    if (state.settings) {
      AudioEngine.sfxVolume = state.settings.sfxVolume ?? 0.6;
      AudioEngine.musicVolume = state.settings.musicVolume ?? 0.4;
      AudioEngine.enabled = state.settings.soundEnabled ?? true;
      if (state.settings.currentTheme) document.body.dataset.theme = state.settings.currentTheme;
    }
    AudioEngine.init();
    renderContent();
    updateUI();
    applyLanguage();
    startTimers();
    gameplayStart();
    setupScrollHints();
    setupHudScrollHints();

    if (mainLoopInterval) clearInterval(mainLoopInterval);
    lastRealTime = performance.now();
    let lastTick = performance.now();
    mainLoopInterval = setInterval(() => {
      updateGameTime();
      if (isGamePaused()) { lastTick = performance.now(); return; }
      const now = performance.now();
      const deltaSec = (now - lastTick) / 1000;
      lastTick = now;
      const cps = getCPS();
      if (cps > 0) {
        addEnergy(cps * deltaSec);
        const passiveXP = Math.log10(Math.max(1, cps)) * 0.5 * deltaSec;
        if (passiveXP > 0) addXP(passiveXP);
      }
      state.meta.totalPlaytime = (state.meta.totalPlaytime || 0) + deltaSec * 1000;
      updateUI();
    }, UI_UPDATE_INTERVAL);

    if (cooldownInterval) clearInterval(cooldownInterval);
    cooldownInterval = setInterval(() => {
      if (currentTab === 'games' && !activeGame && !isGamePaused()) updateCooldownUI();
      updateWheelBtn();
    }, 1000);

    if (profileRefreshInterval) clearInterval(profileRefreshInterval);
    profileRefreshInterval = setInterval(() => {
      if (isGamePaused() || activeGame) return;
      if (currentTab === 'profile') {
        const c = document.getElementById('content-area');
        if (c) renderProfile(c);
      } else if (currentTab === 'rebirth') {
        const c = document.getElementById('content-area');
        if (c) renderRebirth(c);
      }
    }, 500);

    if (achievementsCheckInterval) clearInterval(achievementsCheckInterval);
    achievementsCheckInterval = setInterval(() => {
      if (!activeGame && !isGamePaused()) checkAchievements();
    }, 800);

    if (saveInterval) clearInterval(saveInterval);
    saveInterval = setInterval(() => { if (!isGamePaused()) saveCloud(); }, SAVE_INTERVAL);

    if (fullscreenAdTimeout) clearTimeout(fullscreenAdTimeout);
    fullscreenAdTimeout = setTimeout(() => {
      if (!activeGame && !isPausedByPlatform && !introScreenVisible) showFullscreenAd();
    }, 90000);

    setupVisibilityHandlers();
    updateWheelBtn();
  } catch (err) {
    const container = document.getElementById('content-area');
    if (container) {
      container.innerHTML = `<div style="text-align:center;padding:40px;color:#ff2a2a;font-family:var(--font-display);">ОШИБКА: ${escapeHtml(err.message)}</div>`;
    }
  }
}

// ============================================================
// ПАУЗА
// ============================================================
function handleVisibilityPause() {
  if (isPausedByVisibility) return;
  isPausedByVisibility = true;
  updateGameTime();
  AudioEngine.pause();
  ScreamerManager.pause();
  ScreamerManager.onVisibilityHidden();
  saveCloud(true);
}
function handleVisibilityResume() {
  if (!isPausedByVisibility) return;
  isPausedByVisibility = false;
  lastRealTime = performance.now();
  if (isPausedByPlatform) return;
  AudioEngine.unpause();
  ScreamerManager.onVisibilityVisible();
  ScreamerManager.resume();
  requestAnimationFrame(updateAllScrollHints);
}
function setupVisibilityHandlers() {
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') handleVisibilityPause();
    else handleVisibilityResume();
  });
  window.addEventListener('blur', () => {
    setTimeout(() => {
      if (document.visibilityState === 'hidden' || !document.hasFocus()) handleVisibilityPause();
    }, 200);
  });
  window.addEventListener('focus', () => {
    if (document.visibilityState === 'visible' && document.hasFocus()) handleVisibilityResume();
  });
  window.addEventListener('pagehide', () => saveCloud(true));
  window.addEventListener('beforeunload', () => saveCloud(true));
}

// ============================================================
// ТАЙМЕРЫ
// ============================================================
function startTimers() {
  if (giftTickInterval) clearInterval(giftTickInterval);
  let lastTick = performance.now();
  let lastGiftSave = performance.now();
  giftTickInterval = setInterval(() => {
    if (isGamePaused()) { lastTick = performance.now(); return; }
    const now = performance.now();
    const deltaSec = (now - lastTick) / 1000;
    lastTick = now;
    const s = state.settings;
    if (s.giftIndex < GIFT_COUNT) {
      s.giftTimer = (s.giftTimer || 0) + deltaSec;
      const need = giftIntervalMinutes(s.giftIndex) * 60;
      if (s.giftTimer >= need) {
        s.giftTimer = need;
        if (!s._giftNotifiedForIndex || s._giftNotifiedForIndex !== s.giftIndex) {
          s._giftNotifiedForIndex = s.giftIndex;
          AudioEngine.notification();
          showToast(`🕯️ ${t('giftStatusReady')}!`, 'gift');
        }
      }
    }
    updateGiftUI();
    if (giftPanelTimer && document.getElementById('gift-panel')) updateGiftPanelTimers();
    if (now - lastGiftSave > (DeviceInfo.isMobile ? 15000 : 10000)) {
      lastGiftSave = now;
      saveCloud();
    }
  }, DeviceInfo.isMobile ? 500 : 250);
}

function updateGiftUI() {
  const timerEl = document.getElementById('gift-timer');
  const box = document.querySelector('.gift-box');
  const btn = document.getElementById('ad-btn');
  if (!timerEl || !btn) return;
  const s = state.settings;
  const idx = s.giftIndex || 0;
  if (idx >= GIFT_COUNT) {
    timerEl.textContent = `${GIFT_COUNT} / ${GIFT_COUNT}`;
  } else {
    const need = giftIntervalMinutes(idx) * 60;
    const left = Math.max(0, need - (s.giftTimer || 0));
    timerEl.textContent = `${idx} / ${GIFT_COUNT} · ${formatTime(left * 1000)}`;
  }
  btn.textContent = t('adBtn');
  btn.disabled = false;
  btn.onclick = showRewardAd;
  if (box && !box._giftClickBound) {
    box._giftClickBound = true;
    box.style.cursor = 'pointer';
    box.addEventListener('click', openGiftPanel);
  }
}

// ============================================================
// ПОПАП ПОДНОШЕНИЙ
// ============================================================
function openGiftPanel() {
  const root = document.getElementById('modal-root');
  if (!root) return;
  if (document.getElementById('gift-panel')) return;
  const overlay = document.createElement('div');
  overlay.className = 'modal-overlay';
  overlay.id = 'gift-panel';
  overlay.onclick = (e) => { if (e.target === overlay) closeGiftPanel(); };
  overlay.innerHTML = `
    <div class="gift-modal">
      <h2>🕯️ ${t('giftPanelTitle')}</h2>
      <div class="gift-modal-sub">${t('giftPanelSub')}</div>
      <div class="gift-grid" id="gift-grid"></div>
      <button class="gift-ad-btn" id="gift-ad-btn">${t('giftAdBtn')}</button>
      <button class="close-modal-btn" id="gift-close">${t('close')}</button>
    </div>
  `;
  root.appendChild(overlay);
  renderGiftPanel();
  document.getElementById('gift-close').onclick = closeGiftPanel;
  const adBtn = document.getElementById('gift-ad-btn');
  adBtn.onclick = () => doGiftAdSpeedup();
  giftPanelTimer = setInterval(() => {
    if (!document.getElementById('gift-panel')) { clearInterval(giftPanelTimer); giftPanelTimer = null; return; }
    updateGiftPanelTimers();
  }, DeviceInfo.isMobile ? 700 : 500);
}
function closeGiftPanel() {
  const el = document.getElementById('gift-panel');
  if (el) el.remove();
  if (giftPanelTimer) { clearInterval(giftPanelTimer); giftPanelTimer = null; }
  gameplayStart();
}
function renderGiftPanel() {
  const grid = document.getElementById('gift-grid');
  if (!grid) return;
  grid.innerHTML = '';
  const s = state.settings;
  for (let i = 0; i < GIFT_COUNT; i++) {
    const def = GIFT_DEFS[i];
    const cell = document.createElement('div');
    cell.className = 'gift-cell';
    cell.dataset.giftIndex = i;
    if (i < s.giftIndex) cell.classList.add('claimed');
    else if (i === s.giftIndex) {
      const need = giftIntervalMinutes(i) * 60;
      if ((s.giftTimer || 0) >= need) cell.classList.add('ready');
      else cell.classList.add('active');
    } else cell.classList.add('locked');
    const label = t(def.key);
    cell.innerHTML = `
      <div class="gift-cell-icon">${def.icon}</div>
      <div class="gift-cell-label">${label}</div>
      <div class="gift-cell-timer" data-gift-timer="${i}"></div>
    `;
    if (i === s.giftIndex) cell.onclick = () => claimGiftAt(i);
    grid.appendChild(cell);
  }
  updateGiftPanelTimers();
  updateGiftAdBtn();
}
function updateGiftPanelTimers() {
  const s = state.settings;
  const grid = document.getElementById('gift-grid');
  if (!grid) return;
  const cells = grid.querySelectorAll('[data-gift-timer]');
  for (let k = 0; k < cells.length; k++) {
    const el = cells[k];
    const i = parseInt(el.dataset.giftTimer);
    if (i < s.giftIndex) { if (el.textContent !== '') el.textContent = ''; continue; }
    if (i === s.giftIndex) {
      const need = giftIntervalMinutes(i) * 60;
      const left = Math.max(0, need - (s.giftTimer || 0));
      if (left <= 0) {
        if (el.textContent !== t('giftStatusReady')) el.textContent = t('giftStatusReady');
        const cell = el.closest('.gift-cell');
        if (cell && !cell.classList.contains('ready')) { cell.classList.remove('active'); cell.classList.add('ready'); }
      } else {
        const txt = formatTime(left * 1000);
        if (el.textContent !== txt) el.textContent = txt;
      }
    } else { if (el.textContent !== '') el.textContent = ''; }
  }
  updateGiftAdBtn();
}
function updateGiftAdBtn() {
  const s = state.settings;
  const btn = document.getElementById('gift-ad-btn');
  if (!btn) return;
  const idx = s.giftIndex || 0;
  if (idx >= GIFT_COUNT) { btn.disabled = true; btn.textContent = t('giftAllClaimed'); return; }
  if (s.giftAdUsed) { btn.disabled = true; btn.textContent = `${t('giftAdCooldown')} — ${t('giftStatusClaimed')}`; return; }
  if (gameTime < (s.giftAdCooldownUntil || 0)) {
    const left = Math.max(0, (s.giftAdCooldownUntil || 0) - gameTime);
    btn.disabled = true;
    btn.textContent = `${t('giftAdCooldown')} ${formatLongTime(left)}`;
    return;
  }
  btn.disabled = false;
  btn.textContent = t('giftAdBtn');
}
function doGiftAdSpeedup() {
  const s = state.settings;
  if (s.giftIndex >= GIFT_COUNT) return;
  if (s.giftAdUsed) return;
  if (gameTime < (s.giftAdCooldownUntil || 0)) return;
  if (!ysdk || !ysdk.adv) { showToast('РЕКЛАМА НЕДОСТУПНА', 'error'); return; }
  gameplayStop();
  try {
    ysdk.adv.showRewardedVideo({
      callbacks: {
        onOpen: () => { AudioEngine.pause(); ScreamerManager.pause(); },
        onRewarded: () => {
          const need = giftIntervalMinutes(s.giftIndex) * 60;
          const left = Math.max(0, need - (s.giftTimer || 0));
          s.giftTimer = (s.giftTimer || 0) + left / 2;
          s.giftAdUsed = true;
          s.giftAdCooldownUntil = gameTime + GIFT_AD_COOLDOWN;
          AudioEngine.gift();
          showToast(`⏩ ${t('giftAdBtn')}`, 'gift');
          updateGiftPanelTimers();
          updateGiftUI();
          renderGiftPanel();
          saveCloud(true);
        },
        onClose: () => { AudioEngine.unpause(); ScreamerManager.resume(); gameplayStart(); },
        onError: () => { AudioEngine.unpause(); ScreamerManager.resume(); gameplayStart(); }
      }
    });
  } catch (e) { gameplayStart(); }
}
function claimGiftAt(i) {
  const s = state.settings;
  if (i !== s.giftIndex) return;
  if (i >= GIFT_COUNT) return;
  const need = giftIntervalMinutes(i) * 60;
  if ((s.giftTimer || 0) < need) return;
  const def = GIFT_DEFS[i];
  applyGift(def);
  s.giftIndex = i + 1;
  s.giftTimer = 0;
  s.giftAdUsed = false;
  delete s._giftNotifiedForIndex;
  state.meta.totalGifts = (state.meta.totalGifts || 0) + 1;
  AudioEngine.gift();
  checkAchievements();
  showToast(`🕯️ ${t('giftClaimedToast')}: ${t(def.key)}`, 'gift');
  renderGiftPanel();
  updateGiftUI();
  saveCloud(true);
}
function applyGift(def) {
  const unit = giftUnit();
  function applyWheelCut(cut) {
    const last = state.settings.lastWheelSpin || 0;
    const now = Date.now();
    const remain = Math.max(0, WHEEL_COOLDOWN - (now - last));
    const newRemain = remain * (1 - cut);
    state.settings.lastWheelSpin = now - (WHEEL_COOLDOWN - newRemain);
  }
  if (def.type === 'energy') {
    const amount = Math.floor(unit * def.mult);
    addEnergy(amount);
    showToast(`+${formatNum(amount)} 🩸`, 'success');
  } else if (def.type === 'clickBoost') {
    state.clickBoost.multiplier = def.clickMult;
    state.clickBoost.endsAt = gameTime + def.dur * 1000;
    showToast(`🕯️ ×${def.clickMult} ${def.dur} ${t('time25').slice(-3)}`, 'success');
  } else if (def.type === 'wheelCut') {
    applyWheelCut(def.cut);
    showToast(`☠️ −${Math.round(def.cut * 100)}%`, 'success');
    updateWheelBtn();
  } else if (def.type === 'wheelCombo') {
    applyWheelCut(def.cut);
    const amount = Math.floor(unit * def.mult);
    addEnergy(amount);
    showToast(`☠️ −${Math.round(def.cut * 100)}% + 🩸${formatNum(amount)}`, 'success');
    updateWheelBtn();
  } else if (def.type === 'mega') {
    const amount = Math.floor(unit * def.mult);
    addEnergy(amount);
    state.clickBoost.multiplier = def.clickMult;
    state.clickBoost.endsAt = gameTime + def.dur * 1000;
    showToast(`👹 +${formatNum(amount)} 🩸 ×${def.clickMult}`, 'success');
  }
  updateUI();
}

// ============================================================
// КНОПКА КРУГА
// ============================================================
function updateWheelBtn() {
  const btn = document.getElementById('wheel-btn');
  const txt = document.getElementById('wheel-btn-text');
  if (!btn || !txt) return;
  const last = state.settings.lastWheelSpin || 0;
  const now = Date.now();
  const remaining = Math.max(0, WHEEL_COOLDOWN - (now - last));
  if (remaining === 0) {
    btn.disabled = false;
    if (txt.textContent !== t('wheelSpin')) txt.textContent = t('wheelSpin');
  } else {
    btn.disabled = true;
    txt.textContent = formatLongTime(remaining);
  }
}

document.getElementById('wheel-btn').addEventListener('click', openWheel);

function openWheel() {
  gameplayStop();
  const root = document.getElementById('modal-root');
  const overlay = document.createElement('div');
  overlay.className = 'modal-overlay';
  let spinning = false;
  function closeOverlay() {
    AudioEngine.stopWheelSpin();
    overlay.remove();
    gameplayStart();
  }
  overlay.onclick = (e) => { if (e.target !== overlay) return; if (spinning) return; closeOverlay(); };
  const wheelModal = document.createElement('div');
  wheelModal.className = 'wheel-modal';
  wheelModal.innerHTML = `
    <h2>☠️ ${t('wheelTitle')}</h2>
    <div class="wheel-wrapper">
      <div class="wheel-pointer">▼</div>
      <div class="wheel-disc" id="wheelDisc">
        <div class="wheel-center"><div class="wheel-center-icon">👁️</div></div>
      </div>
    </div>
    <div class="wheel-result" id="wheelResult"></div>
    <button class="wheel-spin-btn" id="wheelSpinBtn">${t('wheelSpin')}</button>
    <div class="wheel-cooldown" id="wheelCooldown"></div>
  `;
  overlay.appendChild(wheelModal);
  root.appendChild(overlay);
  const disc = document.getElementById('wheelDisc');
  const spinBtn = document.getElementById('wheelSpinBtn');
  const resultEl = document.getElementById('wheelResult');
  const cooldownEl = document.getElementById('wheelCooldown');
  const sectors = [
    { label: t('wheelLabel500'),      color: '#8b0000', energy: 500,  weight: 22 },
    { label: t('wheelLabel1K'),       color: '#3a0066', energy: 1000, weight: 20 },
    { label: t('wheelLabel25K'),      color: '#0a4a0a', energy: 2500, weight: 17 },
    { label: t('wheelLabel5K'),       color: '#5a3a00', energy: 5000, weight: 15 },
    { label: t('wheelLabel30'),       color: '#660033', cpsSec: 30,   weight: 12 },
    { label: t('wheelLabel60'),       color: '#003366', cpsSec: 60,   weight: 8 },
    { label: t('wheelLabel120'),      color: '#4a0000', cpsSec: 120,  weight: 4 },
    { label: t('wheelLabelJackpot'),  color: '#660000', cpsSec: 600,  weight: 2, jackpot: true }
  ];
  const N = sectors.length;
  const angleStep = 360 / N;
  const stops = [];
  sectors.forEach((sec, i) => stops.push(`${sec.color} ${i * angleStep}deg ${(i + 1) * angleStep}deg`));
  disc.style.background = `conic-gradient(from 0deg, ${stops.join(', ')})`;
  const labelsEl = document.createElement('div');
  labelsEl.className = 'wheel-labels';
  disc.appendChild(labelsEl);
  const labelRadius = 32;
  sectors.forEach((sec, i) => {
    const angle = i * angleStep + angleStep / 2;
    const rad = (angle - 90) * Math.PI / 180;
    const x = 50 + labelRadius * Math.cos(rad);
    const y = 50 + labelRadius * Math.sin(rad);
    const label = document.createElement('div');
    label.className = 'wheel-label';
    if (sec.jackpot) label.classList.add('wheel-label-jackpot');
    label.textContent = sec.label;
    label.style.left = x + '%';
    label.style.top = y + '%';
    const flip = (angle > 90 && angle < 270) ? ' rotate(180deg)' : '';
    label.style.transform = `translate(-50%, -50%)${flip}`;
    labelsEl.appendChild(label);
  });
  let currentRotation = 0;
  function updateCooldownUI() {
    const last = state.settings.lastWheelSpin || 0;
    const now = Date.now();
    const remaining = Math.max(0, WHEEL_COOLDOWN - (now - last));
    if (remaining === 0) { spinBtn.disabled = false; cooldownEl.textContent = ''; }
    else { spinBtn.disabled = true; cooldownEl.textContent = `${t('wheelCooldown')} ${formatLongTime(remaining)}`; }
  }
  updateCooldownUI();
  spinBtn.onclick = () => {
    if (spinning) return;
    const last = state.settings.lastWheelSpin || 0;
    if (Date.now() - last < WHEEL_COOLDOWN) return;
    spinning = true;
    spinBtn.disabled = true;
    resultEl.textContent = '';
    cooldownEl.textContent = '';
    const totalWeight = sectors.reduce((s, x) => s + (x.weight || 1), 0);
    let r = Math.random() * totalWeight;
    let sectorIndex = 0;
    for (let i = 0; i < sectors.length; i++) {
      r -= (sectors[i].weight || 1);
      if (r <= 0) { sectorIndex = i; break; }
    }
    const sectorCenterAngle = sectorIndex * angleStep + angleStep / 2;
    const fullSpins = 5 + Math.floor(Math.random() * 3);
    const targetRotation = fullSpins * 360 + (360 - sectorCenterAngle);
    const startRotation = currentRotation;
    currentRotation += targetRotation;
    disc.style.transform = `rotate(${currentRotation}deg)`;
    AudioEngine.wheelSpin(4200, targetRotation, startRotation, N);
    setTimeout(() => {
      AudioEngine.stopWheelSpin();
      AudioEngine.wheelFinish();
      spinning = false;
      const sector = sectors[sectorIndex];
      let rewardText = '';
      let rewardAmount = 0;
      if (sector.jackpot) {
        AudioEngine.jackpot();
        rewardAmount = Math.max(10000, Math.floor(getCPS() * 600));
        addEnergy(rewardAmount);
        rewardText = `${t('wheelResultJackpot')} +${formatNum(rewardAmount)}`;
      } else if (sector.cpsSec) {
        AudioEngine.success();
        rewardAmount = Math.max(500, Math.floor(getCPS() * sector.cpsSec));
        addEnergy(rewardAmount);
        rewardText = `${sector.label} +${formatNum(rewardAmount)}`;
      } else {
        AudioEngine.success();
        rewardAmount = sector.energy;
        addEnergy(rewardAmount);
        rewardText = `${t('wheelResultEnergy')} +${formatNum(rewardAmount)}`;
      }
      resultEl.textContent = rewardText;
      state.settings.lastWheelSpin = Date.now();
      saveCloud(true);
      updateUI();
      updateWheelBtn();
      updateCooldownUI();
    }, 4200);
  };
}

// ============================================================
// КЛИК ПО ЯДРУ
// ============================================================
const _clickThrottle = { last: 0, minInterval: DeviceInfo.isMobile ? 33 : 16 };
const _floaterThrottle = { last: 0, minInterval: DeviceInfo.isMobile ? 25 : 0 };

document.addEventListener('pointerdown', (e) => {
  if (!gameStarted) return;
  if (introScreenVisible) return;
  if (isGamePaused()) return;
  if (activeGame) return;
  const modalRoot = document.getElementById('modal-root');
  if (modalRoot && modalRoot.children.length > 0) return;
  const loadingScreen = document.getElementById('loading-screen');
  if (loadingScreen && !loadingScreen.classList.contains('hide')) return;
  const introScreen = document.getElementById('intro-screen');
  if (introScreen && introScreen.style.display !== 'none' && !introScreen.classList.contains('hide')) return;
  const container = document.getElementById('coreContainer');
  if (!container) return;
  const rect = container.getBoundingClientRect();
  if (e.clientX < rect.left || e.clientX > rect.right || e.clientY < rect.top || e.clientY > rect.bottom) return;
  const now = performance.now();
  if (now - _clickThrottle.last < _clickThrottle.minInterval) return;
  _clickThrottle.last = now;
  if (!AutoClickerGuard.check()) return;
  const pow = getClickPower();
  addEnergy(pow);
  const clickXP = 1 + Math.floor(Math.log10(Math.max(1, pow)) * 2);
  addXP(clickXP);
  state.stats.clicks++;
  state.meta.totalClicks = (state.meta.totalClicks || 0) + 1;
  AudioEngine.click();
  checkAchievements();
  const btn = document.getElementById('clickBtn');
  if (btn) { btn.classList.add('pressed'); setTimeout(() => btn.classList.remove('pressed'), 120); }
  {
    const nowF = performance.now();
    if (nowF - _floaterThrottle.last >= _floaterThrottle.minInterval) {
      _floaterThrottle.last = nowF;
      const el = document.createElement('div');
      el.className = 'floater';
      el.textContent = '+' + formatNum(pow);
      el.style.left = e.clientX + 'px';
      el.style.top = e.clientY + 'px';
      document.body.appendChild(el);
      setTimeout(() => el.remove(), 900);
    }
  }
  updateUI();
}, { passive: true });

document.getElementById('settingsBtn').addEventListener('click', openSettings);

document.querySelectorAll('.nav-item').forEach(btn => {
  btn.addEventListener('click', () => {
    if (activeGame) stopGame();
    currentTab = btn.dataset.tab;
    document.querySelectorAll('.nav-item').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    renderContent();
  });
});

// ============================================================
// РЕНДЕР
// ============================================================
let _shopCardCache = [];
let _lastShopCardUpdate = 0;
function renderContent() {
  const container = document.getElementById('content-area');
  if (!container) return;
  _shopCardCache = [];
  container.innerHTML = '';
  try {
    if (currentTab === 'games') return renderGamesMenu(container);
    if (currentTab === 'achievements') return renderAchievements(container);
    if (currentTab === 'leaderboard') return renderLeaderboard(container);
    if (currentTab === 'rebirth') return renderRebirth(container);
    if (currentTab === 'profile') return renderProfile(container);
    renderShop(container);
  } catch (e) {
    container.innerHTML = `<div style="text-align:center;padding:40px;color:#888;">ОШИБКА ОТОБРАЖЕНИЯ</div>`;
  }
  requestAnimationFrame(updateAllScrollHints);
}

function renderShop(container) {
  const isUpgrades = currentTab === 'upgrades';
  const list = isUpgrades ? UPGRADES : GENERATORS;
  const store = isUpgrades ? state.ups : state.gens;
  const transArr = TRANSLATIONS[currentLang || 'ru'][isUpgrades ? 'upgrades' : 'generators'];
  const grid = document.createElement('div');
  grid.className = 'shop-grid';
  list.forEach((item, idx) => {
    const count = store[item.id] || 0;
    const isMax = count >= item.max;
    const price = isMax ? 0 : getPrice(item.base, item.mult, count);
    const locked = state.level < item.req;
    const canBuy = state.energy >= price;
    const name = transArr[idx]?.name || item.id;
    const desc = transArr[idx]?.desc || '';
    const card = document.createElement('div');
    card.className = `shop-card ${locked ? 'locked' : ''} ${isMax ? 'maxed' : (canBuy ? 'can-buy' : 'expensive')}`;
    card.dataset.itemId = item.id;
    card.dataset.itemType = isUpgrades ? 'up' : 'gen';
    if (!locked && !isMax) card.onclick = () => buyItem(isUpgrades ? 'up' : 'gen', item.id);
    card.innerHTML = `
      <div class="card-icon">${item.icon}</div>
      <div class="card-body">
        <div class="card-title">${name} <span class="lvl-tag">${count}/${item.max}</span></div>
        <div class="card-desc">${desc}</div>
        ${locked ? `<div class="card-lock">${t('needLevel')} ${item.req}</div>` : ''}
      </div>
      <div class="card-price">
        ${isMax ? `<span class="max-tag">${t('max')}</span>` : `<div class="price-val">${formatNum(price)}</div>`}
      </div>
    `;
    grid.appendChild(card);
  });
  container.appendChild(grid);
  _shopCardCache = Array.from(grid.querySelectorAll('.shop-card'));
}

function updateShopCardStates() {
  if (currentTab !== 'upgrades' && currentTab !== 'generators') return;
  if (_shopCardCache.length === 0) return;
  const isUpgrades = currentTab === 'upgrades';
  const list = isUpgrades ? UPGRADES : GENERATORS;
  const store = isUpgrades ? state.ups : state.gens;
  for (const card of _shopCardCache) {
    if (!card.isConnected) continue;
    const itemId = card.dataset.itemId;
    const item = list.find(x => x.id === itemId);
    if (!item) continue;
    const count = store[item.id] || 0;
    if (count >= item.max || state.level < item.req) continue;
    const price = getPrice(item.base, item.mult, count);
    const canBuy = state.energy >= price;
    const hasCanBuy = card.classList.contains('can-buy');
    const hasExpensive = card.classList.contains('expensive');
    if (canBuy && !hasCanBuy) { card.classList.remove('expensive'); card.classList.add('can-buy'); }
    else if (!canBuy && !hasExpensive) { card.classList.remove('can-buy'); card.classList.add('expensive'); }
  }
}

function buyItem(type, id) {
  try {
    const list = type === 'up' ? UPGRADES : GENERATORS;
    const item = list.find(x => x.id === id);
    if (!item) return;
    const store = type === 'up' ? state.ups : state.gens;
    const count = store[id] || 0;
    if (count >= item.max) return;
    const price = getPrice(item.base, item.mult, count);
    if (state.energy >= price) {
      state.energy -= price;
      store[id] = count + 1;
      state.meta.totalUpgrades = (state.meta.totalUpgrades || 0) + 1;
      AudioEngine.buy();
      showToast(`${t('bought')} ${getItemName(type, id)}`, 'success');
      renderContent();
      saveCloud();
      checkAchievements();
    } else {
      AudioEngine.error();
      showToast(t('notEnough'), 'error');
    }
  } catch (e) {}
}

function getItemName(type, id) {
  const arr = TRANSLATIONS[currentLang || 'ru'][type === 'up' ? 'upgrades' : 'generators'];
  const ids = type === 'up'
    ? ['u1','u2','u3','u4','u5','u6','u7','u8','u9','u10','u11','u12','u13','u14','u15']
    : ['g1','g2','g3','g4','g5','g6','g7','g8','g9','g10','g11','g12','g13','g14','g15'];
  return arr[ids.indexOf(id)]?.name || id;
}

// ============================================================
// МЕНЮ ИСПЫТАНИЙ
// ============================================================
const GAMES_LIST = [
  { id: 'memory',  icon: '🧠', nameKey: 'gameMemoryName',  descKey: 'gameMemoryDesc',  rewardKey: 'rewardPerSymbol', timeKey: 'time25' },
  { id: 'tap',     icon: '🩸', nameKey: 'gameTapName',     descKey: 'gameTapDesc',     rewardKey: 'rewardPerTap',    timeKey: 'time10' },
  { id: 'colors',  icon: '👁️', nameKey: 'gameColorsName',  descKey: 'gameColorsDesc',  rewardKey: 'rewardPerStep',   timeKey: 'time20' },
  { id: 'pairs',   icon: '🦴', nameKey: 'gamePairsName',   descKey: 'gamePairsDesc',   rewardKey: 'rewardPerPair',   timeKey: 'time40' },
  { id: 'changes', icon: '🔍', nameKey: 'gameChangesName', descKey: 'gameChangesDesc', rewardKey: 'rewardPerStep',   timeKey: 'time30' },
  { id: 'sum',     icon: '🔢', nameKey: 'gameSumName',     descKey: 'gameSumDesc',     rewardKey: 'rewardPerTask',   timeKey: 'time25' },
  { id: 'mines',   icon: '💀', nameKey: 'gameMinesName',   descKey: 'gameMinesDesc',   rewardKey: 'rewardPerCell',   timeKey: 'time30' }
];

function renderGamesMenu(container) {
  const menu = document.createElement('div');
  menu.className = 'games-menu';
  GAMES_LIST.forEach(g => {
    const available = isGameAvailable(g.id);
    const card = document.createElement('div');
    card.className = `game-card ${available ? '' : 'cooldown'}`;
    card.innerHTML = `
      <div class="game-icon">${g.icon}</div>
      <div class="game-info">
        <h3>${t(g.nameKey)}</h3>
        <p>${t(g.descKey)}</p>
        <p class="game-reward">🩸 ${t(g.rewardKey)}</p>
        <p class="game-reward">⏱ ${t(g.timeKey)}</p>
      </div>
    `;
    if (available) card.onclick = () => showGamePrep(g.id);
    else {
      const overlay = document.createElement('div');
      overlay.className = 'cooldown-overlay';
      overlay.innerHTML = `
        <div class="cooldown-label">${t('cooldown')}</div>
        <div class="cooldown-timer" data-cooldown-timer="${g.id}">${formatTime(getGameCooldownRemaining(g.id))}</div>
        <button class="cooldown-ad-btn" data-reset-ad="${g.id}">${t('resetAd')}</button>
      `;
      card.appendChild(overlay);
      overlay.querySelector('[data-reset-ad]').onclick = (e) => { e.stopPropagation(); resetCooldownWithAd(g.id); };
    }
    menu.appendChild(card);
  });
  container.appendChild(menu);
}

function updateCooldownUI() {
  const els = document.querySelectorAll('[data-cooldown-timer]');
  let needRerender = false;
  els.forEach(el => {
    const id = el.dataset.cooldownTimer;
    const remaining = getGameCooldownRemaining(id);
    if (remaining === 0) { needRerender = true; return; }
    const txt = formatTime(remaining);
    if (el.textContent !== txt) el.textContent = txt;
  });
  if (needRerender && currentTab === 'games') renderContent();
}

function resetCooldownWithAd(id) {
  if (!ysdk || !ysdk.adv) return showToast('РЕКЛАМА НЕДОСТУПНА', 'error');
  gameplayStop();
  try {
    ysdk.adv.showRewardedVideo({
      callbacks: {
        onOpen: () => { AudioEngine.pause(); ScreamerManager.pause(); },
        onRewarded: () => {
          state.gameCooldowns[id] = null;
          AudioEngine.gift();
          showToast(t('cooldownReady'), 'success');
          renderContent();
          saveCloud(true);
        },
        onClose: () => { AudioEngine.unpause(); ScreamerManager.resume(); gameplayStart(); },
        onError: () => { AudioEngine.unpause(); ScreamerManager.resume(); gameplayStart(); }
      }
    });
  } catch (e) { gameplayStart(); }
}

function showGamePrep(gameId) {
  if (!isGameAvailable(gameId)) { showToast(t('cooldown'), 'error'); return; }
  const g = GAMES_LIST.find(x => x.id === gameId);
  if (!g) return;
  const container = document.getElementById('content-area');
  container.innerHTML = '';
  const prep = document.createElement('div');
  prep.className = 'game-prep';
  prep.innerHTML = `
    <div class="game-prep-icon">${g.icon}</div>
    <h2>${t(g.nameKey)}</h2>
    <p class="game-prep-desc">${t('gameRules' + g.id.charAt(0).toUpperCase() + g.id.slice(1))}</p>
    <div class="game-prep-info">
      <div class="game-prep-info-item"><div class="game-prep-info-label">${t('reward')}</div><div class="game-prep-info-val">${t(g.rewardKey)}</div></div>
      <div class="game-prep-info-item"><div class="game-prep-info-label">${t('timeLimit')}</div><div class="game-prep-info-val">${t(g.timeKey)}</div></div>
    </div>
    <div class="game-prep-buttons">
      <button class="prep-btn" id="prep-play">▶ ${t('play')}</button>
      <button class="prep-btn cancel" id="prep-cancel">✖ ${t('cancel')}</button>
    </div>
  `;
  container.appendChild(prep);
  document.getElementById('prep-play').onclick = () => { AudioEngine.click(); launchGame(gameId); };
  document.getElementById('prep-cancel').onclick = () => { AudioEngine.click(); currentTab = 'games'; renderContent(); };
}

// ============================================================
// АРТЕФАКТЫ
// ============================================================
function renderAchievements(container) {
  const wrap = document.createElement('div');
  wrap.className = 'achievements-grid';
  ACHIEVEMENTS.forEach((ach, idx) => {
    const unlocked = state.meta.unlockedAchievements?.includes(ach.id);
    const name = getAchievementName(idx);
    let progressText = '', progressPct = 0;
    try {
      const cur = ach.value(state, state.meta);
      progressPct = Math.min(100, (cur / ach.goal) * 100);
      progressText = unlocked ? '✓' : `${formatNum(Math.floor(cur))} / ${formatNum(ach.goal)}`;
    } catch (e) {}
    const card = document.createElement('div');
    card.className = `achievement-card ${unlocked ? 'unlocked' : 'locked'}`;
    card.innerHTML = `
      <div class="achievement-icon">${unlocked ? ach.icon : '🔒'}</div>
      <div class="achievement-body">
        <div class="achievement-title">${name}</div>
        <div class="achievement-desc">${progressText}</div>
        ${!unlocked ? `<div class="achievement-progress"><div class="achievement-progress-fill" style="width:${progressPct}%"></div></div>` : ''}
      </div>
    `;
    wrap.appendChild(card);
  });
  container.appendChild(wrap);
}

// ============================================================
// ЛИДЕРБОРД
// ============================================================
async function renderLeaderboard(container) {
  container.innerHTML = '';
  const wrap = document.createElement('div');
  wrap.className = 'leaderboard-container';
  const titleEl = document.createElement('h2');
  titleEl.textContent = t('lbTitle');
  titleEl.style.cssText = 'font-family:var(--font-display);color:var(--neon-blue);text-align:center;margin:0 0 15px 0;font-size:1.1em;text-transform:uppercase;letter-spacing:2px;';
  wrap.appendChild(titleEl);
  const loading = document.createElement('div');
  loading.className = 'lb-loading';
  loading.innerHTML = `<div class="lb-loading-icon">💀</div><div>${t('lbLoading')}</div>`;
  wrap.appendChild(loading);
  container.appendChild(wrap);
  if (!ysdk || !ysdk.getLeaderboards) {
    loading.innerHTML = `<div style="font-size:2em;margin-bottom:10px;">🌐</div><div>${t('lbError')}</div>`;
    return;
  }
  try {
    const lb = await ysdk.getLeaderboards();
    const totalXP = Math.floor(state.meta.totalXP || 0);
    if (player && typeof player.setStats === 'function' && isFinite(totalXP) && totalXP >= 0) {
      await player.setStats({ totalXP }).catch(() => {});
    }
    if (isFinite(totalXP) && totalXP >= 0) {
      try {
        await lb.setLeaderboardScore(LEADERBOARD_NAME, totalXP).catch(() => {});
      } catch (e) {}
    }
    await new Promise(r => setTimeout(r, 800));
    let result;
    try {
      result = await lb.getLeaderboardEntries(LEADERBOARD_NAME, { quantityTop: 20, includeUser: true, quantityAround: 3 });
    } catch (e) {
      result = await lb.getLeaderboardEntries(LEADERBOARD_NAME, { quantityTop: 20 });
    }
    if (loading.parentNode) loading.remove();
    const list = document.createElement('div');
    list.className = 'leaderboard-list';
    const entries = (result && result.entries) || [];
    if (entries.length === 0) {
      list.innerHTML = `<div style="padding:40px;text-align:center;color:#888;">${t('lbEmpty')}</div>`;
    } else {
      entries.forEach((entry, idx) => {
        const rank = entry.rank || (idx + 1);
        const isMe = entry.isPlayer || false;
        const row = document.createElement('div');
        row.className = `leaderboard-row ${isMe ? 'me' : ''}`;
        let rankClass = '';
        if (rank === 1) rankClass = 'top1';
        else if (rank === 2) rankClass = 'top2';
        else if (rank === 3) rankClass = 'top3';
        const avatarHtml = entry.player?.avatar?.small ? `<img src="${entry.player.avatar.small}" alt="">` : '👤';
        const name = entry.player?.publicName || `#${rank}`;
        row.innerHTML = `
          <div class="lb-rank ${rankClass}">${rank}</div>
          <div class="lb-avatar">${avatarHtml}</div>
          <div class="lb-name">${escapeHtml(name)}${isMe ? ` <span style="color:var(--neon-blue);font-size:0.8em;">(${t('lbYou')})</span>` : ''}</div>
          <div class="lb-score">${formatNum(entry.score || 0)}</div>
        `;
        list.appendChild(row);
      });
    }
    const refreshBtn = document.createElement('button');
    refreshBtn.className = 'action-btn';
    refreshBtn.style.marginTop = '15px';
    refreshBtn.textContent = t('lbRetry');
    refreshBtn.onclick = () => renderLeaderboard(container);
    wrap.appendChild(list);
    wrap.appendChild(refreshBtn);
  } catch (err) {
    loading.innerHTML = `<div style="font-size:2em;margin-bottom:10px;">⚠️</div><div>${t('lbError')}</div>`;
  }
}

// ============================================================
// РЕИНКАРНАЦИЯ
// ============================================================
function canRebirth() { return state.meta.totalEnergyEarned >= REBIRTH_REQUIREMENT; }

function renderRebirth(container) {
  let wrap = container.querySelector('.rebirth-container');
  if (!wrap) {
    container.innerHTML = '';
    wrap = document.createElement('div');
    wrap.className = 'rebirth-container';
    wrap.innerHTML = `
      <div class="rebirth-icon">🔄</div>
      <div class="rebirth-title" id="rb-title"></div>
      <div class="rebirth-desc" id="rb-desc"></div>
      <div class="rebirth-info-box">
        <div class="rebirth-info-row"><div class="rebirth-info-label" id="rb-lbl-times"></div><div class="rebirth-info-val big" id="rb-val-times"></div></div>
        <div class="rebirth-info-row"><div class="rebirth-info-label" id="rb-lbl-bonus"></div><div class="rebirth-info-val big" id="rb-val-bonus"></div></div>
        <div class="rebirth-info-row"><div class="rebirth-info-label" id="rb-lbl-req"></div><div class="rebirth-info-val" id="rb-val-req"></div></div>
        <div class="rebirth-info-row"><div class="rebirth-info-label" id="rb-lbl-reward"></div><div class="rebirth-info-val" id="rb-val-reward"></div></div>
        <div class="rebirth-info-row"><div class="rebirth-info-label" id="rb-lbl-next"></div><div class="rebirth-info-val" id="rb-val-next"></div></div>
      </div>
      <div id="rb-progress-text"></div>
      <div style="height:8px;background:#111;border-radius:4px;overflow:hidden;margin-bottom:20px;border:1px solid #333;">
        <div id="rb-progress-fill" style="height:100%;width:0%;background:linear-gradient(90deg,var(--neon-blue),var(--neon-pink));transition:width 0.3s;"></div>
      </div>
      <button class="rebirth-btn" id="rebirth-do-btn"></button>
    `;
    container.appendChild(wrap);
    wrap.querySelector('#rebirth-do-btn').onclick = openRebirthConfirm;
  }
  const bonus = Math.round((state.meta.rebirthBonus || 0) * 100);
  const nextBonus = Math.round(((state.meta.rebirthBonus || 0) + REBIRTH_BONUS_PER) * 100);
  const total = state.meta.totalEnergyEarned || 0;
  const pct = Math.min(100, (total / REBIRTH_REQUIREMENT) * 100);
  const canDo = canRebirth();
  wrap.querySelector('#rb-title').textContent = t('rbTitle');
  wrap.querySelector('#rb-desc').textContent = t('rbDesc');
  wrap.querySelector('#rb-lbl-times').textContent = t('rbTimes');
  wrap.querySelector('#rb-val-times').textContent = state.meta.rebirths || 0;
  wrap.querySelector('#rb-lbl-bonus').textContent = t('rbBonus');
  wrap.querySelector('#rb-val-bonus').textContent = '+' + bonus + '%';
  wrap.querySelector('#rb-lbl-req').textContent = t('rbRequires');
  wrap.querySelector('#rb-val-req').textContent = formatNum(REBIRTH_REQUIREMENT);
  wrap.querySelector('#rb-lbl-reward').textContent = t('rbReward');
  wrap.querySelector('#rb-val-reward').textContent = '+' + (REBIRTH_BONUS_PER * 100) + '%';
  wrap.querySelector('#rb-lbl-next').textContent = t('rbNextBonus');
  wrap.querySelector('#rb-val-next').textContent = '+' + nextBonus + '%';
  wrap.querySelector('#rb-progress-text').textContent = `${formatNum(total)} / ${formatNum(REBIRTH_REQUIREMENT)}`;
  wrap.querySelector('#rb-progress-fill').style.width = pct + '%';
  const btn = wrap.querySelector('#rebirth-do-btn');
  btn.textContent = t('rbButton');
  btn.disabled = !canDo;
}

function openRebirthConfirm() {
  const root = document.getElementById('modal-root');
  const overlay = document.createElement('div');
  overlay.className = 'modal-overlay';
  overlay.style.zIndex = '2100';
  overlay.onclick = (e) => { if (e.target === overlay) overlay.remove(); };
  overlay.innerHTML = `
    <div class="confirm-modal">
      <div class="confirm-icon" style="color:var(--neon-blue);">🔄</div>
      <h2 style="color:var(--neon-blue);">${t('rbConfirmTitle')}</h2>
      <p>${t('rbConfirmText')}</p>
      <div class="confirm-buttons">
        <button class="confirm-btn danger" id="rb-yes">${t('rbConfirmYes')}</button>
        <button class="confirm-btn safe" id="rb-no">${t('resetConfirmNo')}</button>
      </div>
    </div>
  `;
  root.appendChild(overlay);
  document.getElementById('rb-yes').onclick = () => { overlay.remove(); doRebirth(); };
  document.getElementById('rb-no').onclick = () => { AudioEngine.click(); overlay.remove(); };
}

function doRebirth() {
  if (!canRebirth()) { showToast(t('rbNotEnough'), 'error'); return; }
  const savedSettings = { ...state.settings };
  savedSettings.lastWheelSpin = 0;
  savedSettings.giftIndex = 0;
  savedSettings.giftTimer = 0;
  savedSettings.giftAdUsed = false;
  savedSettings.giftAdCooldownUntil = 0;
  const savedMeta = {
    ...state.meta,
    rebirths: (state.meta.rebirths || 0) + 1,
    rebirthBonus: (state.meta.rebirthBonus || 0) + REBIRTH_BONUS_PER,
    totalGifts: 0
  };
  state = createDefaultState();
  state.settings = savedSettings;
  state.meta = savedMeta;
  AutoClickerGuard.reset();
  if (activeGame) stopGame();
  const data = {
    energy: state.energy, level: state.level, xp: state.xp, xpNeeded: state.xpNeeded,
    ups: state.ups, gens: state.gens, stats: state.stats, settings: state.settings,
    gameCooldowns: state.gameCooldowns, meta: state.meta, clickBoost: state.clickBoost
  };
  if (player) {
    player.setData(data, true).catch(() => {});
    if (typeof player.setStats === 'function') {
      const statsValue = Math.floor(state.meta.totalXP || 0);
      if (isFinite(statsValue) && statsValue >= 0) player.setStats({ totalXP: statsValue }).catch(() => {});
    }
  }
  try { (safeStorage || localStorage).setItem(SAVE_KEY, JSON.stringify(data)); } catch (e) {}
  updateUI();
  renderContent();
  updateGiftUI();
  AudioEngine.rebirth();
  showToast(`🔄 ${t('rbDone')} (${state.meta.rebirths})`, 'success');
  checkAchievements();
  setTimeout(() => { if (!activeGame && !isPausedByPlatform) showFullscreenAd(); }, 1000);
}

// ============================================================
// ПРОФИЛЬ
// ============================================================
function renderProfile(container) {
  let profileEl = container.querySelector('.profile-container');
  if (!profileEl) {
    container.innerHTML = '';
    profileEl = document.createElement('div');
    profileEl.className = 'profile-container';
    profileEl.innerHTML = `
      <div class="profile-header">
        <div class="profile-avatar" id="prof-avatar"></div>
        <div class="profile-name" id="prof-name"></div>
        <div class="profile-status" id="prof-status"></div>
      </div>
      <div class="profile-stats">
        <div class="profile-stat-card"><div class="profile-stat-icon">🩸</div><div class="profile-stat-label" id="pl-clicks"></div><div class="profile-stat-val" id="pv-clicks"></div></div>
        <div class="profile-stat-card"><div class="profile-stat-icon">🔪</div><div class="profile-stat-label" id="pl-ups"></div><div class="profile-stat-val" id="pv-ups"></div></div>
        <div class="profile-stat-card"><div class="profile-stat-icon">🕯️</div><div class="profile-stat-label" id="pl-xp"></div><div class="profile-stat-val" id="pv-xp"></div></div>
        <div class="profile-stat-card"><div class="profile-stat-icon">🧟</div><div class="profile-stat-label" id="pl-energy"></div><div class="profile-stat-val" id="pv-energy"></div></div>
        <div class="profile-stat-card"><div class="profile-stat-icon">⏱️</div><div class="profile-stat-label" id="pl-playtime"></div><div class="profile-stat-val" id="pv-playtime"></div></div>
        <div class="profile-stat-card"><div class="profile-stat-icon">🔄</div><div class="profile-stat-label" id="pl-rebirths"></div><div class="profile-stat-val" id="pv-rebirths"></div></div>
        <div class="profile-stat-card"><div class="profile-stat-icon">🏺</div><div class="profile-stat-label" id="pl-ach"></div><div class="profile-stat-val" id="pv-ach"></div></div>
        <div class="profile-stat-card"><div class="profile-stat-icon">🎭</div><div class="profile-stat-label" id="pl-games"></div><div class="profile-stat-val" id="pv-games"></div></div>
        <div class="profile-stat-card"><div class="profile-stat-icon">📈</div><div class="profile-stat-label" id="pl-bestlvl"></div><div class="profile-stat-val" id="pv-bestlvl"></div></div>
        <div class="profile-stat-card"><div class="profile-stat-icon">📊</div><div class="profile-stat-label" id="pl-curlvl"></div><div class="profile-stat-val" id="pv-curlvl"></div></div>
        <div class="profile-stat-card"><div class="profile-stat-icon">💀</div><div class="profile-stat-label" id="pl-curenergy"></div><div class="profile-stat-val" id="pv-curenergy"></div></div>
      </div>
    `;
    container.appendChild(profileEl);
  }
  let avatar = '👤';
  let name = t('profileGuest');
  let statusClass = '';
  if (player && isPlayerAuthorized) {
    try {
      name = player.getName() || 'Player';
      const photo = player.getPhoto ? player.getPhoto('medium') : null;
      if (photo) avatar = `<img src="${photo}" alt="">`;
      statusClass = 'auth';
    } catch (e) {}
  }
  const avatarEl = profileEl.querySelector('#prof-avatar');
  if (avatarEl.innerHTML !== avatar) avatarEl.innerHTML = avatar;
  profileEl.querySelector('#prof-name').textContent = name;
  const statusEl = profileEl.querySelector('#prof-status');
  statusEl.className = 'profile-status ' + statusClass;
  statusEl.textContent = isPlayerAuthorized ? t('profileAuth') : t('profileGuest');
  profileEl.querySelector('#pl-clicks').textContent = t('profileTotalClicks');
  profileEl.querySelector('#pv-clicks').textContent = formatNum(state.meta.totalClicks || 0);
  profileEl.querySelector('#pl-ups').textContent = t('profileTotalUpgrades');
  profileEl.querySelector('#pv-ups').textContent = formatNum(state.meta.totalUpgrades || 0);
  profileEl.querySelector('#pl-xp').textContent = t('profileTotalXP');
  profileEl.querySelector('#pv-xp').textContent = formatNum(state.meta.totalXP || 0);
  profileEl.querySelector('#pl-energy').textContent = t('profileTotalEnergy');
  profileEl.querySelector('#pv-energy').textContent = formatNum(state.meta.totalEnergyEarned || 0);
  profileEl.querySelector('#pl-playtime').textContent = t('profilePlaytime');
  profileEl.querySelector('#pv-playtime').textContent = formatPlaytime(state.meta.totalPlaytime || 0);
  profileEl.querySelector('#pl-rebirths').textContent = t('profileRebirths');
  profileEl.querySelector('#pv-rebirths').textContent = state.meta.rebirths || 0;
  profileEl.querySelector('#pl-ach').textContent = t('profileAchievements');
  profileEl.querySelector('#pv-ach').textContent = (state.meta.unlockedAchievements?.length || 0) + ' / ' + ACHIEVEMENTS.length;
  profileEl.querySelector('#pl-games').textContent = t('profileGamesPlayed');
  profileEl.querySelector('#pv-games').textContent = formatNum(state.stats?.games || 0);
  profileEl.querySelector('#pl-bestlvl').textContent = t('profileBestLevel');
  profileEl.querySelector('#pv-bestlvl').textContent = state.meta.bestLevel || state.level;
  profileEl.querySelector('#pl-curlvl').textContent = t('profileCurrentLevel');
  profileEl.querySelector('#pv-curlvl').textContent = state.level;
  profileEl.querySelector('#pl-curenergy').textContent = t('profileCurrentEnergy');
  profileEl.querySelector('#pv-curenergy').textContent = formatNum(Math.floor(state.energy));
}

// ============================================================
// БАФФЫ
// ============================================================
function updateBuffsUI() {
  const cpcCard = document.getElementById('cpc-card');
  const cpcNote = document.getElementById('cpc-boost-note');
  const buffsBar = document.getElementById('buffs-bar');
  if (!cpcCard || !cpcNote || !buffsBar) return;
  const base = getClickPowerBase();
  const active = state.clickBoost && gameTime < state.clickBoost.endsAt;
  const mult = active ? (state.clickBoost.multiplier || 1) : 1;
  const total = Math.floor(base * mult);
  const secLeft = active ? Math.max(0, Math.ceil((state.clickBoost.endsAt - gameTime) / 1000)) : 0;
  const cpcEl = document.getElementById('cpc');
  if (cpcEl) cpcEl.textContent = formatNum(total);
  if (active) {
    cpcCard.classList.add('boosted');
    cpcNote.style.display = 'block';
    cpcNote.innerHTML = `${formatNum(base)} <span class="boost-base">× ${mult}</span>`;
  } else {
    cpcCard.classList.remove('boosted');
    cpcNote.style.display = 'none';
    cpcNote.innerHTML = '';
  }
  let html = '';
  if (active) {
    html += `
      <div class="buff-chip">
        <span class="buff-icon">🕯️</span>
        <span>×${mult} касание</span>
        <span class="buff-timer">${formatTime(secLeft * 1000)}</span>
      </div>
    `;
  }
  buffsBar.innerHTML = html;
}

// ============================================================
// UI
// ============================================================
let uiUpdateScheduled = false;
let _lastShopUpdate = 0;
function updateUI() {
  if (document.hidden) return;
  if (uiUpdateScheduled) return;
  uiUpdateScheduled = true;
  requestAnimationFrame(() => {
    try {
      const scoreEl = document.getElementById('score');
      if (!scoreEl) { uiUpdateScheduled = false; return; }
      scoreEl.textContent = formatNum(Math.floor(state.energy));
      const cpsEl = document.getElementById('cps');
      const cpcEl = document.getElementById('cpc');
      const lvlEl = document.getElementById('level');
      const xpTextEl = document.getElementById('xp-text');
      const xpBarEl = document.getElementById('xp-bar');
      if (cpsEl) cpsEl.textContent = formatNum(getCPS());
      if (cpcEl) cpcEl.textContent = formatNum(getClickPower());
      if (lvlEl) lvlEl.textContent = state.level;
      if (xpTextEl) xpTextEl.textContent = `${Math.floor(state.xp)} / ${state.xpNeeded} ${t('xpSuffix')}`;
      if (xpBarEl) xpBarEl.style.width = Math.min(100, (state.xp / state.xpNeeded * 100)) + '%';
      updateBuffsUI();
      const now = performance.now();
      const shopInterval = DeviceInfo.isMobile ? 250 : 80;
      if (now - _lastShopUpdate > shopInterval) {
        _lastShopUpdate = now;
        updateShopCardStates();
      }
    } catch (e) {}
    uiUpdateScheduled = false;
  });
}

// ============================================================
// НАСТРОЙКИ
// ============================================================
function openSettings() {
  gameplayStop();
  const root = document.getElementById('modal-root');
  const overlay = document.createElement('div');
  overlay.className = 'modal-overlay';
  overlay.onclick = (e) => { if (e.target === overlay) closeSettings(); };
  overlay.innerHTML = `
    <div class="modal">
      <h2>⚙️ ${t('settings')}</h2>
      <div class="modal-tabs">
        <button class="modal-tab active" data-stab="general">${t('generalTitle')}</button>
        <button class="modal-tab" data-stab="music">🕯️ ${t('musicTitle')}</button>
        <button class="modal-tab" data-stab="themes">🎨 ${t('themesTitle')}</button>
      </div>
      <div id="settings-content"></div>
      <button class="close-modal-btn" id="close-modal">${t('close')}</button>
    </div>
  `;
  root.appendChild(overlay);
  let currentSubTab = 'general';
  const content = document.getElementById('settings-content');
  function renderSubTab() {
    if (currentSubTab === 'general') renderGeneralSettings(content);
    else if (currentSubTab === 'music') renderMusicSettings(content);
    else if (currentSubTab === 'themes') renderThemeSettings(content);
  }
  overlay.querySelectorAll('[data-stab]').forEach(btn => {
    btn.onclick = () => {
      currentSubTab = btn.dataset.stab;
      overlay.querySelectorAll('[data-stab]').forEach(b => b.classList.toggle('active', b.dataset.stab === currentSubTab));
      renderSubTab();
    };
  });
  renderSubTab();
  document.getElementById('close-modal').onclick = closeSettings;
}

function renderGeneralSettings(container) {
  let html = '';
  html += '<div class="setting-row"><div class="setting-label">🌐 ' + t('language') + '</div>';
  html += '<div class="lang-dropdown" id="lang-dropdown"><button class="lang-dropdown-btn" type="button">';
  html += '<span class="lang-flag">' + getLangFlag(currentLang) + '</span>';
  html += '<span class="lang-code">' + currentLang.toUpperCase() + '</span>';
  html += '<span class="lang-arrow">▼</span></button>';
  html += '<div class="lang-dropdown-menu">';
  Object.keys(LANGUAGES).forEach(code => {
    html += '<div class="lang-dropdown-item ' + (code === currentLang ? 'active' : '') + '" data-lang="' + code + '">';
    html += '<span class="lang-flag">' + LANGUAGES[code].flag + '</span>';
    html += '<span class="lang-name">' + LANGUAGES[code].native + '</span>';
    html += '<span class="lang-code-small">' + code.toUpperCase() + '</span></div>';
  });
  html += '</div></div></div>';
  html += '<div class="setting-row"><div class="setting-label">🔊 ' + t('soundOn') + '</div>';
  html += '<div class="lang-switch">';
  html += '<button class="lang-btn ' + (state.settings.soundEnabled ? 'active' : '') + '" data-sound="on">ON</button>';
  html += '<button class="lang-btn ' + (!state.settings.soundEnabled ? 'active' : '') + '" data-sound="off">OFF</button>';
  html += '</div></div>';
  html += '<div class="setting-row"><div class="setting-label">🩸 ' + t('sfxVolume') + '</div>';
  html += '<input type="range" class="volume-slider" id="sfx-slider" min="0" max="1" step="0.05" value="' + state.settings.sfxVolume + '">';
  html += '<span class="volume-val" id="sfx-val">' + Math.round(state.settings.sfxVolume * 100) + '%</span></div>';
  html += '<div class="setting-row"><div class="setting-label">🕯️ ' + t('musicVolume') + '</div>';
  html += '<input type="range" class="volume-slider" id="music-slider" min="0" max="1" step="0.05" value="' + state.settings.musicVolume + '">';
  html += '<span class="volume-val" id="music-val">' + Math.round(state.settings.musicVolume * 100) + '%</span></div>';
  html += '<div class="setting-row"><div class="setting-label">⚠️ ' + t('resetProgress') + '</div>';
  html += '<button class="reset-btn" id="reset-btn">' + t('resetProgress') + '</button></div>';
  container.innerHTML = html;
  const dropdown = container.querySelector('#lang-dropdown');
  if (dropdown) {
    const dropBtn = dropdown.querySelector('.lang-dropdown-btn');
    const dropMenu = dropdown.querySelector('.lang-dropdown-menu');
    dropBtn.onclick = (e) => { e.stopPropagation(); dropdown.classList.toggle('open'); };
    dropMenu.querySelectorAll('.lang-dropdown-item').forEach(item => {
      item.onclick = () => {
        currentLang = item.dataset.lang;
        saveManualLanguageChoice(currentLang);
        dropdown.classList.remove('open');
        updatePageTitle();
        applyLanguage();
      };
    });
    const closeHandler = (e) => {
      if (!dropdown.contains(e.target)) {
        dropdown.classList.remove('open');
        document.removeEventListener('click', closeHandler);
      }
    };
    document.addEventListener('click', closeHandler);
  }
  container.querySelectorAll('[data-sound]').forEach(btn => {
    btn.onclick = () => {
      const on = btn.dataset.sound === 'on';
      state.settings.soundEnabled = on;
      AudioEngine.setEnabled(on);
      container.querySelectorAll('[data-sound]').forEach(b => b.classList.toggle('active', (b.dataset.sound === 'on') === on));
      saveCloud(true);
    };
  });
  const sfx = document.getElementById('sfx-slider');
  const sfxVal = document.getElementById('sfx-val');
  if (sfx) {
    sfx.oninput = () => {
      const v = parseFloat(sfx.value);
      sfxVal.textContent = Math.round(v * 100) + '%';
      AudioEngine.setSfxVolume(v);
      state.settings.sfxVolume = v;
    };
    sfx.onchange = () => { AudioEngine.click(); saveCloud(true); };
  }
  const mus = document.getElementById('music-slider');
  const musVal = document.getElementById('music-val');
  if (mus) {
    mus.oninput = () => {
      const v = parseFloat(mus.value);
      musVal.textContent = Math.round(v * 100) + '%';
      AudioEngine.setMusicVolume(v);
      state.settings.musicVolume = v;
    };
    mus.onchange = () => saveCloud(true);
  }
  const resetBtn = document.getElementById('reset-btn');
  if (resetBtn) resetBtn.onclick = () => { AudioEngine.click(); openResetConfirm(); };
}

function renderMusicSettings(container) {
  const html = MUSIC_TRACKS.map(tr => {
    const unlocked = isMusicUnlocked(tr.id);
    const isActive = state.settings.currentTrack === tr.id;
    let action = '';
    if (isActive) action = `<button class="track-action active" disabled>✓ ${t('selected')}</button>`;
    else if (unlocked) action = `<button class="track-action select" data-select="${tr.id}">${t('select')}</button>`;
    else action = `<button class="track-action buy" disabled>🔒 ${t('needLevel')} ${tr.requiredLevel}</button>`;
    return `<div class="track-card ${isActive ? 'active' : ''} ${!unlocked ? 'locked' : ''}">
      <div class="track-icon">${tr.icon}</div>
      <div class="track-body"><div class="track-name">${getMusicTrackName(tr)}</div></div>
      ${action}</div>`;
  }).join('');
  container.innerHTML = html;
  container.querySelectorAll('[data-select]').forEach(btn => {
    btn.onclick = () => { AudioEngine.click(); selectMusic(btn.dataset.select); saveCloud(true); renderMusicSettings(container); };
  });
}

function renderThemeSettings(container) {
  const html = THEMES.map(th => {
    const unlocked = isThemeUnlocked(th.id);
    const isActive = state.settings.currentTheme === th.id;
    let action = '';
    if (isActive) action = `<button class="track-action active" disabled>✓ ${t('selected')}</button>`;
    else if (unlocked) action = `<button class="track-action select" data-select="${th.id}">${t('select')}</button>`;
    else action = `<button class="track-action buy" disabled>🔒 ${t('needLevel')} ${th.requiredLevel}</button>`;
    return `<div class="track-card ${isActive ? 'active' : ''} ${!unlocked ? 'locked' : ''}">
      <div class="track-icon">${th.icon}</div>
      <div class="track-body"><div class="track-name">${getThemeName(th)}</div></div>
      ${action}</div>`;
  }).join('');
  container.innerHTML = html;
  container.querySelectorAll('[data-select]').forEach(btn => {
    btn.onclick = () => { AudioEngine.click(); applyTheme(btn.dataset.select); saveCloud(true); renderThemeSettings(container); };
  });
}

function openResetConfirm() {
  const root = document.getElementById('modal-root');
  const overlay = document.createElement('div');
  overlay.className = 'modal-overlay';
  overlay.style.zIndex = '2100';
  overlay.onclick = (e) => { if (e.target === overlay) overlay.remove(); };
  overlay.innerHTML = `
    <div class="confirm-modal">
      <div class="confirm-icon">⚠️</div>
      <h2>${t('resetConfirmTitle')}</h2>
      <p>${t('resetConfirmText')}</p>
      <div class="confirm-buttons">
        <button class="confirm-btn danger" id="reset-yes">${t('resetConfirmYes')}</button>
        <button class="confirm-btn safe" id="reset-no">${t('resetConfirmNo')}</button>
      </div>
    </div>
  `;
  root.appendChild(overlay);
  document.getElementById('reset-yes').onclick = () => { overlay.remove(); resetProgress(); closeSettings(); };
  document.getElementById('reset-no').onclick = () => { AudioEngine.click(); overlay.remove(); };
}

function resetProgress() {
  if (activeGame) stopGame();
  const savedSettings = { ...state.settings };
  savedSettings.lastWheelSpin = 0;
  savedSettings.giftIndex = 0;
  savedSettings.giftTimer = 0;
  savedSettings.giftAdUsed = false;
  savedSettings.giftAdCooldownUntil = 0;
  state = createDefaultState();
  state.settings = savedSettings;
  AutoClickerGuard.reset();
  const data = {
    energy: state.energy, level: state.level, xp: state.xp, xpNeeded: state.xpNeeded,
    ups: state.ups, gens: state.gens, stats: state.stats, settings: state.settings,
    gameCooldowns: state.gameCooldowns, meta: state.meta, clickBoost: state.clickBoost
  };
  if (player) {
    player.setData(data, true).catch(() => {});
    if (typeof player.setStats === 'function') player.setStats({ totalXP: 0 }).catch(() => {});
  }
  try { (safeStorage || localStorage).setItem(SAVE_KEY, JSON.stringify(data)); } catch (e) {}
  updateUI();
  renderContent();
  updateGiftUI();
  updateWheelBtn();
  AudioEngine.reset();
  showToast(t('resetDone'), 'success');
}

function closeSettings() {
  document.getElementById('modal-root').innerHTML = '';
  saveCloud(true);
  gameplayStart();
}

// ============================================================
// МИНИ-ИГРЫ
// ============================================================
function startGameTimer(seconds, onTimeOut) {
  gameTimeLeft = seconds;
  gameTimeMax = seconds;
  updateGameTimerUI();
  if (gameTimerInterval) clearInterval(gameTimerInterval);
  let lastT = performance.now();
  gameTimerInterval = setInterval(() => {
    if (isGamePaused()) { lastT = performance.now(); return; }
    const now = performance.now();
    const dt = (now - lastT) / 1000;
    lastT = now;
    gameTimeLeft -= dt;
    if (gameTimeLeft <= 0) {
      gameTimeLeft = 0;
      updateGameTimerUI();
      clearInterval(gameTimerInterval);
      gameTimerInterval = null;
      if (onTimeOut) onTimeOut();
      return;
    }
    updateGameTimerUI();
  }, DeviceInfo.isMobile ? 80 : 50);
}
function updateGameTimerUI() {
  const fill = document.getElementById('game-timer-fill');
  const text = document.getElementById('game-timer-text');
  if (!fill || !text) return;
  fill.style.width = (gameTimeLeft / gameTimeMax) * 100 + '%';
  text.textContent = gameTimeLeft.toFixed(1) + 'С';
}
function stopGameTimer() { if (gameTimerInterval) { clearInterval(gameTimerInterval); gameTimerInterval = null; } }
function clearGameTimers() {
  gameTimers.forEach(id => clearTimeout(id));
  gameTimers = [];
  stopGameTimer();
}
function launchGame(id) {
  clearGameTimers();
  activeGame = id;
  state.stats.games++;
  state.meta.totalGames = (state.meta.totalGames || 0) + 1;
  saveCloud(true);
  const container = document.getElementById('content-area');
  container.innerHTML = `<div class="minigame-area" id="game-stage"></div>`;
  const stage = document.getElementById('game-stage');
  const timerDiv = document.createElement('div');
  timerDiv.className = 'game-timer-bar';
  timerDiv.innerHTML = `
    <div class="game-timer-track"><div class="game-timer-fill" id="game-timer-fill"></div></div>
    <div class="game-timer-text" id="game-timer-text">0.0С</div>
  `;
  stage.appendChild(timerDiv);
  const exitBtn = document.createElement('button');
  exitBtn.className = 'action-btn red';
  exitBtn.textContent = t('exit');
  exitBtn.style.marginTop = '15px';
  exitBtn.onclick = stopGame;
  stage.appendChild(exitBtn);
  if (id === 'memory') startMemory(stage);
  else if (id === 'tap') startTap(stage);
  else if (id === 'colors') startColors(stage);
  else if (id === 'pairs') startPairs(stage);
  else if (id === 'changes') startChanges(stage);
  else if (id === 'sum') startSum(stage);
  else if (id === 'mines') startMines(stage);
}
function stopGame() {
  const gameId = activeGame;
  clearGameTimers();
  if (gameId) setGameCooldown(gameId);
  activeGame = null;
  currentTab = 'games';
  renderContent();
  checkAchievements();
  setTimeout(() => { if (!activeGame && !isPausedByPlatform) showFullscreenAd(); }, 600);
}

function startMemory(stage) {
  const symbols = ['🩸', '🔥', '💎', '⚛️', '🚀', '💫', '🌟', '🪐'];
  const len = Math.min(4 + Math.floor(state.level / 8), 7);
  const seq = Array.from({ length: len }, () => symbols[Math.floor(Math.random() * symbols.length)]);
  const wrap = document.createElement('div');
  wrap.style.cssText = 'display:flex;flex-direction:column;align-items:center;';
  wrap.innerHTML = `
    <h2 style="color:var(--neon-blue); font-family:var(--font-display); font-size:1.1em; margin:5px;">${t('gameMemoryName')}</h2>
    <div id="mem-seq" style="font-size:1.8em; margin:12px; color:var(--neon-blue); letter-spacing:6px;">${seq.join(' ')}</div>
    <div class="memory-grid" id="mem-grid"></div>
  `;
  stage.insertBefore(wrap, stage.children[1]);
  const grid = document.getElementById('mem-grid');
  const seqEl = document.getElementById('mem-seq');
  let input = [], ready = false, finished = false;
  startGameTimer(25, () => {
    if (!finished) { finished = true; ready = false; AudioEngine.fail(); showToast(t('timeOut'), 'error'); gameTimers.push(setTimeout(stopGame, 1500)); }
  });
  gameTimers.push(setTimeout(() => {
    seqEl.textContent = '? '.repeat(len);
    ready = true;
    symbols.forEach(s => {
      const cell = document.createElement('div');
      cell.className = 'mem-cell';
      cell.textContent = s;
      cell.onclick = () => {
        if (!ready || finished || isGamePaused()) return;
        input.push(s);
        const idx = input.length - 1;
        if (input[idx] === seq[idx]) {
          cell.classList.add('correct');
          AudioEngine.correct();
          gameTimers.push(setTimeout(() => cell.classList.remove('correct'), 200));
          seqEl.textContent = input.join(' ') + ' ?'.repeat(len - input.length);
          if (input.length === len) {
            ready = false; finished = true; stopGameTimer();
            const r = getMiniGameReward('memory', len);
            addEnergy(r); addXP(Math.min(len, 10));
            AudioEngine.success();
            showToast(`${t('memorySuccess')} +${formatNum(r)}`, 'success');
            saveCloud(true);
            gameTimers.push(setTimeout(stopGame, 1500));
          }
        } else {
          cell.classList.add('wrong');
          ready = false; finished = true; stopGameTimer();
          AudioEngine.wrong(); showToast(t('accessDenied'), 'error');
          gameTimers.push(setTimeout(stopGame, 1500));
        }
      };
      grid.appendChild(cell);
    });
  }, 2500));
}

function startTap(stage) {
  const wrap = document.createElement('div');
  wrap.style.cssText = 'display:flex;flex-direction:column;align-items:center;';
  wrap.innerHTML = `
    <h2 style="color:var(--neon-blue); font-family:var(--font-display); font-size:1.1em; margin:5px;">${t('gameTapName')}</h2>
    <div style="font-size:3em; color:var(--neon-blue); font-family:var(--font-display)" id="tap-res">0</div>
    <button class="action-btn green" id="tap-btn" style="font-size:clamp(1.2rem, 3.5vmin, 2rem); padding:clamp(15px, 3vmin, 30px) clamp(30px, 6vmin, 60px); min-width: clamp(140px, 30vmin, 240px);">${t('start')}</button>
  `;
  stage.insertBefore(wrap, stage.children[1]);
  let taps = 0, active = false;
  const btn = document.getElementById('tap-btn');
  const resEl = document.getElementById('tap-res');
  function handleTap(e) {
    e.preventDefault();
    if (isGamePaused()) return;
    if (!active) {
      active = true;
      btn.textContent = t('tap');
      taps = 0; resEl.textContent = '0';
      startGameTimer(10, () => {
        active = false; btn.disabled = true;
        const r = getMiniGameReward('tap', taps);
        addEnergy(r); addXP(Math.min(Math.floor(taps / 20), 10));
        AudioEngine.success();
        showToast(`${t('tapResult')} ${taps} ${t('clicks')} +${formatNum(r)}`, 'success');
        saveCloud(true);
        gameTimers.push(setTimeout(stopGame, 2000));
      });
    } else { taps++; resEl.textContent = taps; AudioEngine.click(); }
  }
  btn.addEventListener('pointerdown', handleTap, { passive: false });
  btn.addEventListener('touchstart', handleTap, { passive: false });
}

function startColors(stage) {
  const colors = ['#8b0000', '#0a4a0a', '#00005a', '#5a5a00'];
  const wrap = document.createElement('div');
  wrap.style.cssText = 'display:flex;flex-direction:column;align-items:center;width:100%;';
  wrap.innerHTML = `
    <h2 style="color:var(--neon-blue); font-family:var(--font-display); font-size:1.1em; margin:5px;">${t('gameColorsName')}</h2>
    <div class="colors-status" id="colors-status">${t('colorsWatch')}</div>
    <div class="colors-grid" id="colors-grid"></div>
  `;
  stage.insertBefore(wrap, stage.children[1]);
  const grid = document.getElementById('colors-grid');
  const statusEl = document.getElementById('colors-status');
  colors.forEach((c, i) => {
    const cell = document.createElement('div');
    cell.className = 'colors-cell';
    cell.style.background = c; cell.style.color = c; cell.dataset.index = i;
    grid.appendChild(cell);
  });
  const cells = grid.querySelectorAll('.colors-cell');
  let sequence = [], input = [], showing = false, finished = false, currentRound = 0, length = 3;
  function newRound() {
    currentRound++;
    length = Math.min(3 + currentRound, 8);
    sequence = Array.from({ length }, () => Math.floor(Math.random() * 4));
    input = []; showing = true;
    statusEl.textContent = t('colorsWatch');
    let i = 0;
    const showNext = () => {
      if (finished || activeGame !== 'colors') return;
      if (i >= sequence.length) { showing = false; statusEl.textContent = t('colorsRepeat'); return; }
      const idx = sequence[i];
      cells[idx].classList.add('flash');
      AudioEngine.playTone(180 + idx * 60, 0.2, 'sawtooth', 0.2);
      setTimeout(() => { cells[idx].classList.remove('flash'); i++; setTimeout(showNext, 250); }, 450);
    };
    setTimeout(showNext, 500);
  }
  startGameTimer(20, () => {
    if (!finished) { finished = true; AudioEngine.fail(); showToast(t('timeOut'), 'error'); gameTimers.push(setTimeout(stopGame, 1500)); }
  });
  cells.forEach(cell => {
    cell.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      if (showing || finished || isGamePaused()) return;
      const idx = parseInt(cell.dataset.index);
      input.push(idx);
      cell.classList.add('flash');
      AudioEngine.playTone(180 + idx * 60, 0.15, 'sawtooth', 0.2);
      setTimeout(() => cell.classList.remove('flash'), 200);
      const pos = input.length - 1;
      if (input[pos] !== sequence[pos]) {
        cell.classList.add('wrong');
        finished = true; stopGameTimer();
        AudioEngine.wrong(); showToast(t('accessDenied'), 'error');
        gameTimers.push(setTimeout(stopGame, 1500));
        return;
      }
      if (input.length === sequence.length) {
        const r = getMiniGameReward('colors', currentRound * 3);
        addEnergy(r); addXP(Math.min(currentRound * 2, 10));
        AudioEngine.success();
        showToast(`${t('colorsSuccess')} +${formatNum(r)}`, 'success');
        saveCloud(true);
        showing = true;
        gameTimers.push(setTimeout(newRound, 900));
      }
    }, { passive: false });
  });
  newRound();
}

function startPairs(stage) {
  const symbols = ['🩸', '🔥', '💎', '⚛️', '🚀', '💫', '🌟', '🪐'];
  const deck = [...symbols, ...symbols].sort(() => Math.random() - 0.5);
  const wrap = document.createElement('div');
  wrap.style.cssText = 'display:flex;flex-direction:column;align-items:center;width:100%;';
  wrap.innerHTML = `
    <h2 style="color:var(--neon-blue); font-family:var(--font-display); font-size:1.1em; margin:5px;">${t('gamePairsName')}</h2>
    <div class="pairs-status" id="pairs-status">${t('pairsFound')} 0 / 8</div>
    <div class="pairs-grid" id="pairs-grid"></div>
  `;
  stage.insertBefore(wrap, stage.children[1]);
  const grid = document.getElementById('pairs-grid');
  const statusEl = document.getElementById('pairs-status');
  let flipped = [], found = 0, locked = false, finished = false;
  deck.forEach((sym, i) => {
    const card = document.createElement('div');
    card.className = 'pair-card';
    card.dataset.sym = sym; card.dataset.index = i;
    grid.appendChild(card);
  });
  const cards = grid.querySelectorAll('.pair-card');
  startGameTimer(40, () => {
    if (!finished) { finished = true; AudioEngine.fail(); showToast(t('timeOut'), 'error'); gameTimers.push(setTimeout(stopGame, 1500)); }
  });
  cards.forEach(card => {
    card.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      if (locked || finished || isGamePaused()) return;
      if (card.classList.contains('flipped') || card.classList.contains('matched')) return;
      card.classList.add('flipped');
      card.textContent = card.dataset.sym;
      AudioEngine.click();
      flipped.push(card);
      if (flipped.length === 2) {
        locked = true;
        const [a, b] = flipped;
        if (a.dataset.sym === b.dataset.sym) {
          a.classList.add('matched'); b.classList.add('matched');
          found++;
          statusEl.textContent = `${t('pairsFound')} ${found} / 8`;
          AudioEngine.correct();
          flipped = []; locked = false;
          if (found === 8) {
            finished = true; stopGameTimer();
            const r = getMiniGameReward('pairs', 16);
            addEnergy(r); addXP(10);
            AudioEngine.success();
            showToast(`${t('pairsAll')} +${formatNum(r)}`, 'success');
            saveCloud(true);
            gameTimers.push(setTimeout(stopGame, 2000));
          }
        } else {
          AudioEngine.wrong();
          gameTimers.push(setTimeout(() => {
            a.classList.remove('flipped'); b.classList.remove('flipped');
            a.textContent = ''; b.textContent = '';
            flipped = []; locked = false;
          }, 800));
        }
      }
    }, { passive: false });
  });
}

function startChanges(stage) {
  const allSymbols = ['🩸', '🔥', '💎', '⚛️', '🚀', '💫', '🌟', '🪐', '🌐', '🎯'];
  const wrap = document.createElement('div');
  wrap.style.cssText = 'display:flex;flex-direction:column;align-items:center;width:100%;';
  wrap.innerHTML = `
    <h2 style="color:var(--neon-blue); font-family:var(--font-display); font-size:1.1em; margin:5px;">${t('gameChangesName')}</h2>
    <div class="changes-status" id="changes-status">${t('changesLook')}</div>
    <div class="changes-grid" id="changes-grid"></div>
  `;
  stage.insertBefore(wrap, stage.children[1]);
  const grid = document.getElementById('changes-grid');
  const statusEl = document.getElementById('changes-status');
  const cells = [];
  for (let i = 0; i < 9; i++) {
    const cell = document.createElement('div');
    cell.className = 'changes-cell';
    cell.dataset.index = i;
    grid.appendChild(cell);
    cells.push(cell);
  }
  let currentRound = 0, correctTotal = 0, changedIdx = [], foundIdx = [], phase = 'look', finished = false;
  const MAX_ROUNDS = 5;
  startGameTimer(30, () => {
    if (!finished) { finished = true; AudioEngine.fail(); showToast(t('timeOut'), 'error'); gameTimers.push(setTimeout(stopGame, 1500)); }
  });
  function hideAll() {
    cells.forEach(c => { c.textContent = '?'; c.classList.add('hidden-symbol'); c.classList.remove('correct', 'wrong'); });
  }
  function revealAll() {
    cells.forEach(c => { c.textContent = c.dataset.symbol || ''; c.classList.remove('hidden-symbol'); });
  }
  function startRound() {
    if (finished || activeGame !== 'changes') return;
    if (currentRound >= MAX_ROUNDS) {
      finished = true; stopGameTimer();
      const r = getMiniGameReward('changes', correctTotal);
      addEnergy(r); addXP(Math.min(correctTotal, 10));
      AudioEngine.success();
      showToast(`${t('changesGood')} +${formatNum(r)}`, 'success');
      saveCloud(true);
      gameTimers.push(setTimeout(stopGame, 2000));
      return;
    }
    currentRound++;
    statusEl.textContent = `${t('changesRound')} ${currentRound} / ${MAX_ROUNDS} ${t('changesLook')}`;
    const baseSymbols = Array.from({ length: 9 }, () => allSymbols[Math.floor(Math.random() * allSymbols.length)]);
    cells.forEach((c, i) => {
      c.dataset.symbol = baseSymbols[i];
      c.textContent = baseSymbols[i];
      c.classList.remove('correct', 'wrong', 'hidden-symbol');
    });
    changedIdx = [];
    const numChanges = 1 + Math.floor(Math.random() * 3);
    const indices = [0, 1, 2, 3, 4, 5, 6, 7, 8].sort(() => Math.random() - 0.5);
    for (let i = 0; i < numChanges; i++) changedIdx.push(indices[i]);
    gameTimers.push(setTimeout(() => {
      changedIdx.forEach(i => { cells[i].dataset.symbol = allSymbols[Math.floor(Math.random() * allSymbols.length)]; });
      hideAll();
      phase = 'find'; foundIdx = [];
      statusEl.textContent = `${t('changesRound')} ${currentRound} / ${MAX_ROUNDS} ${t('changesFind')}`;
      gameTimers.push(setTimeout(() => { revealAll(); }, 400));
    }, 2000));
  }
  cells.forEach(cell => {
    cell.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      if (phase !== 'find' || finished || isGamePaused()) return;
      const idx = parseInt(cell.dataset.index);
      if (foundIdx.includes(idx)) return;
      foundIdx.push(idx);
      if (changedIdx.includes(idx)) { cell.classList.add('correct'); AudioEngine.correct(); correctTotal++; }
      else { cell.classList.add('wrong'); AudioEngine.wrong(); }
      if (foundIdx.length === changedIdx.length || foundIdx.filter(i => !changedIdx.includes(i)).length > 0) {
        phase = 'wait';
        gameTimers.push(setTimeout(startRound, 900));
      }
    }, { passive: false });
  });
  startRound();
}

function startSum(stage) {
  const wrap = document.createElement('div');
  wrap.style.cssText = 'display:flex;flex-direction:column;align-items:center;width:100%;';
  wrap.innerHTML = `
    <h2 style="color:var(--neon-blue); font-family:var(--font-display); font-size:1.1em; margin:5px;">${t('gameSumName')}</h2>
    <div class="sum-status" id="sum-status">${t('sumSolved')} 0 / 5</div>
    <div class="sum-target" id="sum-target">${t('sumTarget')} -</div>
    <div class="sum-current" id="sum-current">${t('sumCurrent')} 0</div>
    <div class="sum-numbers" id="sum-numbers"></div>
  `;
  stage.insertBefore(wrap, stage.children[1]);
  const targetEl = document.getElementById('sum-target');
  const currentEl = document.getElementById('sum-current');
  const numsEl = document.getElementById('sum-numbers');
  const statusEl = document.getElementById('sum-status');
  let solved = 0, currentTask = null, picked = [], locked = false, finished = false;
  startGameTimer(25, () => {
    if (!finished) { finished = true; AudioEngine.fail(); showToast(t('timeOut'), 'error'); gameTimers.push(setTimeout(stopGame, 1500)); }
  });
  function newTask() {
    if (finished || activeGame !== 'sum') return;
    if (solved >= 5) {
      finished = true; stopGameTimer();
      const r = getMiniGameReward('sum', solved * 3);
      addEnergy(r); addXP(10);
      AudioEngine.success();
      showToast(`${t('sumGood')} +${formatNum(r)}`, 'success');
      saveCloud(true);
      gameTimers.push(setTimeout(stopGame, 2000));
      return;
    }
    statusEl.textContent = `${t('sumSolved')} ${solved} / 5`;
    picked = []; locked = false; numsEl.innerHTML = '';
    const a = 2 + Math.floor(Math.random() * 8);
    const b = 2 + Math.floor(Math.random() * 8);
    const target = a + b;
    const extra1 = 1 + Math.floor(Math.random() * 12);
    const extra2 = 1 + Math.floor(Math.random() * 12);
    const nums = [a, b, extra1, extra2].sort(() => Math.random() - 0.5);
    currentTask = { target, correct: [a, b] };
    targetEl.textContent = `${t('sumTarget')} ${target}`;
    currentEl.textContent = `${t('sumCurrent')} 0`;
    nums.forEach(n => {
      const el = document.createElement('div');
      el.className = 'sum-number';
      el.textContent = n;
      el.dataset.num = n;
      el.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        if (locked || finished || isGamePaused()) return;
        if (el.classList.contains('picked')) return;
        el.classList.add('picked');
        picked.push({ el, num: n });
        const sum = picked.reduce((s, p) => s + p.num, 0);
        currentEl.textContent = `${t('sumCurrent')} ${sum}`;
        if (picked.length === 2) {
          locked = true;
          const isCorrect = picked[0].num + picked[1].num === currentTask.target;
          if (isCorrect) {
            picked.forEach(p => p.el.classList.add('correct'));
            AudioEngine.correct();
            solved++;
            gameTimers.push(setTimeout(newTask, 800));
          } else {
            picked.forEach(p => p.el.classList.add('wrong'));
            AudioEngine.wrong();
            gameTimers.push(setTimeout(() => {
              picked.forEach(p => p.el.classList.remove('picked', 'wrong'));
              picked = []; locked = false;
              currentEl.textContent = `${t('sumCurrent')} 0`;
            }, 700));
          }
        }
      }, { passive: false });
      numsEl.appendChild(el);
    });
  }
  newTask();
}

function startMines(stage) {
  const GRID = 5, TOTAL = GRID * GRID, MINES = 5, MAX_ROUNDS = 3;
  const wrap = document.createElement('div');
  wrap.style.cssText = 'display:flex;flex-direction:column;align-items:center;width:100%;';
  wrap.innerHTML = `
    <h2 style="color:var(--neon-blue); font-family:var(--font-display); font-size:1.1em; margin:5px;">${t('gameMinesName')}</h2>
    <div class="mines-round-info" id="mines-round-info"></div>
    <div class="mines-status" id="mines-status"></div>
    <div class="mines-grid" id="mines-grid"></div>
    <div class="mines-buttons">
      <button class="action-btn green" id="mines-take">${t('minesTake')}</button>
      <button class="action-btn" id="mines-continue">${t('minesContinue')}</button>
    </div>
  `;
  stage.insertBefore(wrap, stage.children[1]);
  const gridEl = document.getElementById('mines-grid');
  const statusEl = document.getElementById('mines-status');
  const roundInfoEl = document.getElementById('mines-round-info');
  const takeBtn = document.getElementById('mines-take');
  const contBtn = document.getElementById('mines-continue');
  let currentRound = 0, totalSafe = 0, roundSafe = 0, minePositions = [], openedCells = [], roundActive = false, finished = false;
  startGameTimer(30, () => {
    if (!finished) {
      finished = true;
      if (roundSafe > 0) totalSafe += roundSafe;
      AudioEngine.fail(); showToast(t('timeOut'), 'error');
      finalizeRound();
    }
  });
  function startRound() {
    if (finished || activeGame !== 'mines') return;
    if (currentRound >= MAX_ROUNDS) { endGame(); return; }
    currentRound++;
    roundSafe = 0; minePositions = []; openedCells = []; roundActive = true;
    roundInfoEl.textContent = `${t('minesRound')} ${currentRound} / ${MAX_ROUNDS} ${t('minesTotal')} ${totalSafe}`;
    statusEl.textContent = `${t('minesSafe')} 0`;
    takeBtn.disabled = true; contBtn.disabled = false;
    const all = Array.from({ length: TOTAL }, (_, i) => i);
    for (let i = all.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [all[i], all[j]] = [all[j], all[i]];
    }
    minePositions = all.slice(0, MINES);
    gridEl.innerHTML = '';
    for (let i = 0; i < TOTAL; i++) {
      const cell = document.createElement('div');
      cell.className = 'mine-cell';
      cell.dataset.index = i;
      cell.addEventListener('pointerdown', (e) => { e.preventDefault(); handleCellClick(i, cell); }, { passive: false });
      gridEl.appendChild(cell);
    }
  }
  function handleCellClick(i, cell) {
    if (!roundActive || finished || isGamePaused()) return;
    if (openedCells.includes(i)) return;
    openedCells.push(i);
    if (minePositions.includes(i)) {
      cell.classList.add('opened', 'mine');
      cell.textContent = '💀';
      AudioEngine.wrong();
      statusEl.textContent = t('minesBoom');
      roundSafe = 0; roundActive = false;
      gameTimers.push(setTimeout(() => { finalizeRound(); }, 1200));
    } else {
      cell.classList.add('opened', 'safe');
      cell.textContent = '✓';
      AudioEngine.correct();
      roundSafe++;
      statusEl.textContent = `${t('minesSafe')} ${roundSafe}`;
      takeBtn.disabled = false;
    }
  }
  function finalizeRound() {
    totalSafe += roundSafe;
    roundInfoEl.textContent = `${t('minesRound')} ${currentRound} / ${MAX_ROUNDS} ${t('minesTotal')} ${totalSafe}`;
    roundActive = false;
    if (currentRound >= MAX_ROUNDS) endGame();
    else gameTimers.push(setTimeout(startRound, 1000));
  }
  function endGame() {
    if (finished) return;
    finished = true;
    stopGameTimer();
    if (totalSafe > 0) {
      const r = getMiniGameReward('mines', totalSafe);
      addEnergy(r); addXP(Math.min(totalSafe, 10));
      AudioEngine.success();
      showToast(`${t('minesTotal')} +${formatNum(r)}`, 'success');
      saveCloud(true);
    } else AudioEngine.gameOver();
    gameTimers.push(setTimeout(stopGame, 2000));
  }
  takeBtn.addEventListener('click', () => { if (!roundActive || finished) return; roundActive = false; finalizeRound(); });
  contBtn.addEventListener('click', () => { if (!roundActive || finished) return; });
  startRound();
}

// ============================================================
// ЗАГРУЗКА РЕСУРСОВ
// ============================================================
const LOAD_ASSETS = [
  './sounds/notification.mp3',
  './sounds/success.mp3',
  './sounds/error.mp3',
  './sounds/tick.mp3',
  './sounds/music/track1.mp3',
  './sounds/music/track2.mp3',
  './sounds/music/track3.mp3',
  './sounds/music/track4.mp3',
  './sounds/music/track5.mp3',
  './images/logo.png'
];

async function loadAssetsWithProgress(onProgress) {
  const total = LOAD_ASSETS.length;
  let completed = 0;
  for (const url of LOAD_ASSETS) {
    try { await fetch(url, { method: 'GET', cache: 'force-cache' }); } catch (e) {}
    completed++;
    onProgress(completed, total);
  }
}

function setLoadingProgress(pct) {
  const fill = document.getElementById('loading-bar-fill');
  if (fill) fill.style.width = pct.toFixed(1) + '%';
  const pctEl = document.getElementById('loading-percent');
  if (pctEl) pctEl.textContent = Math.floor(pct) + '%';
}


// ============================================================
// ИНТРО
// ============================================================
function showIntro() {
  const intro = document.getElementById('intro-screen');
  const loading = document.getElementById('loading-screen');
  const introTitleEl = document.getElementById('intro-text');
  const introSubEl = document.getElementById('intro-subtext');
  const introPresentsEl = document.getElementById('intro-presents');
  if (introTitleEl) introTitleEl.textContent = t('introTitle');
  if (introSubEl) introSubEl.textContent = t('introSubtitle');
  if (introPresentsEl) introPresentsEl.textContent = t('introPresents');
  if (loading) loading.classList.add('hide');
  setTimeout(() => { if (loading) loading.style.display = 'none'; }, 600);
  if (intro) intro.style.display = 'flex';
  introScreenVisible = true;

  let dismissed = false;
  function dismiss() {
    if (dismissed) return;
    dismissed = true;
    introScreenVisible = false;
    if (intro) intro.classList.add('hide');
    setTimeout(() => {
      if (intro) intro.style.display = 'none';
      startGame();
      AudioEngine.init();
      AudioEngine.resume();
      // Пробуем запустить музыку сразу — если браузер разрешит
      const track = getMusicTrack(state.settings.currentTrack || 'track1');
      if (track && AudioEngine.enabled) {
        AudioEngine.playMusic({ id: track.id, url: track.resolvedUrl || null });
      }
      AudioEngine.preloadCustomSounds();
      callLoadingApiReady();
    }, 800);
  }
  setTimeout(dismiss, 3500);
}

// ============================================================
// СТАРТ
// ============================================================
function startGame() {
  if (gameStarted) return;
  gameStarted = true;
  const sdkTimeout = setTimeout(() => {
    if (typeof onSDKUnavailable === 'function') onSDKUnavailable();
  }, 3000);
  sdkReadyPromise.then(() => {
    clearTimeout(sdkTimeout);
    if (!ysdk) {
      try {
        const s = (safeStorage || localStorage).getItem(SAVE_KEY);
        if (s) { mergeSaveData(JSON.parse(s)); migrateState(); }
      } catch (e) {}
    }
    initGame();
    gameplayStart();

    // Скример-менеджер: preload и запуск таймера
    ScreamerManager.preload().then(() => {
      ScreamerManager.scheduleFirst();
    });
  });
}

// ============================================================
// ЗАПУСК
// ============================================================
window.addEventListener('load', async () => {
  const startTime = performance.now();
  setLoadingProgress(0);
  await loadAssetsWithProgress((done, total) => {
    const pct = (done / total) * 100;
    setLoadingProgress(pct);
  });
  setLoadingProgress(100);
  const elapsed = performance.now() - startTime;
  const wait = Math.max(0, MIN_LOAD_TIME - elapsed);
  await initMusic();
  setTimeout(showIntro, wait);
});

window.addEventListener('orientationchange', () => {
  setTimeout(() => {
    if (typeof renderContent === 'function') renderContent();
    updateAllScrollHints();
  }, 300);
});

// ============================================================
// ХОТКЕИ
// ============================================================
window.addEventListener('keydown', (e) => {
  if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA')) return;

  // Ctrl+Shift+B — тест буста
  if (e.ctrlKey && e.shiftKey && !e.altKey && !e.metaKey && e.code === 'KeyB') {
    e.preventDefault();
    if (state.clickBoost && gameTime < state.clickBoost.endsAt) {
      state.clickBoost.endsAt = 0;
      state.clickBoost.multiplier = 1;
    } else {
      state.clickBoost.multiplier = 1.5;
      state.clickBoost.endsAt = gameTime + 60000;
    }
    updateBuffsUI();
    if (typeof updateUI === 'function') updateUI();
    return;
  }

  // Ctrl+Shift+S — принудительный скример
  if (e.ctrlKey && e.shiftKey && !e.altKey && !e.metaKey && e.code === 'KeyS') {
    e.preventDefault();
    ScreamerManager.active = false;
    ScreamerManager.paused = false;
    ScreamerManager.hidden = false;
    ScreamerManager.trigger(true);
    return;
  }
});