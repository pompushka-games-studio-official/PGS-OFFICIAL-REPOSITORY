'use strict';

// ============================================================
// КОНФИГ
// ============================================================
const CONFIG = {
  SAVE_KEY: 'neon_save_v20',
  SAVE_INTERVAL: 30000,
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
  GIFT_COUNT: 10
};

const {
  SAVE_KEY, SAVE_INTERVAL,
  REBIRTH_REQUIREMENT, REBIRTH_BONUS_PER, MIN_LOAD_TIME, WHEEL_COOLDOWN,
  GAME_COOLDOWNS, GIFT_COUNT
} = CONFIG;

function giftIntervalMinutes(index) { return index + 1; }

function giftUnit() {
  const passive = Math.max(1, getCPS()) * 30;
  const active = Math.max(1, getClickPowerBase()) * 20;
  const mid = Math.sqrt(passive * active);
  return Math.max(100, Math.floor(mid * 1.0));  // было 0.5
}

const GIFT_DEFS = [
  { icon: '💰', key: 'gift1',  type: 'energy',    mult: 0.5 },
  { icon: '💰', key: 'gift2',  type: 'energy',    mult: 0.8 },
  { icon: '⚡', key: 'gift3',  type: 'clickBoost', clickMult: 1.5, dur: 30 },
  { icon: '💰', key: 'gift4',  type: 'energy',    mult: 1.2 },
  { icon: '🎡', key: 'gift5',  type: 'wheelCut',  cut: 0.25 },
  { icon: '💰', key: 'gift6',  type: 'energy',    mult: 1.5 },
  { icon: '⚡', key: 'gift7',  type: 'clickBoost', clickMult: 2.0, dur: 45 },
  { icon: '💰', key: 'gift8',  type: 'energy',    mult: 2.0 },
  { icon: '🎡', key: 'gift9',  type: 'wheelCombo',cut: 0.5, mult: 1.0 },
  { icon: '👑', key: 'gift10', type: 'mega',      mult: 3.0, clickMult: 2.0, dur: 60 }
];

// ============================================================
// ОПРЕДЕЛЕНИЕ УСТРОЙСТВА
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
  console.log('%c[УСТРОЙСТВО] Определение параметров', 'color:#00f3ff;font-weight:bold');
  console.log('  Тип:', type, '| сенсорный:', isTouch, '| ядер:', cores, '| память:', memory + 'ГБ', '| слабое:', isLowEnd);
  return { isTouch, isIOS, isAndroid, isMobile, isTablet, isDesktop: !isMobile, cores, memory, isLowEnd, prefersReducedMotion, type };
})();

const UI_UPDATE_INTERVAL = DeviceInfo.isLowEnd ? 250 : DeviceInfo.isMobile ? 180 : 80;
const TOAST_DURATION = DeviceInfo.isMobile ? 2200 : 2800;

// ============================================================
// РЕСУРСЫ И BACKUP-ЛОГИКА
// ============================================================
// Универсальный резолвер: сначала основной путь, потом ./backup/<имя>_backup.<ext>.
const ResourceLoader = {
  // Строит путь к бэкапу: ./sounds/music/track1.mp3 -> ./backup/track1_backup.mp3
  buildBackupPath(originalPath) {
    const m = originalPath.match(/^(.*\/)?([^\/]+?)(\.[a-zA-Z0-9]+)$/);
    if (!m) return null;
    const name = m[2];
    const ext = m[3];
    return './backup/' + name + '_backup' + ext;
  },

  // Проверка доступности URL через fetch HEAD (с fallback на GET)
  async exists(url) {
    try {
      const res = await fetch(url, { method: 'HEAD', cache: 'no-store' });
      return res.ok;
    } catch (e) {
      try {
        const res = await fetch(url, { method: 'GET', cache: 'no-store' });
        return res.ok;
      } catch (e2) { return false; }
    }
  },

  // Возвращает рабочий URL: основной, backup или null (значит — заглушка)
  async resolve(originalPath, label) {
    if (await this.exists(originalPath)) {
      console.log('%c[РЕСУРС] ✔ Основной путь доступен:', 'color:#0aff60', label, '→', originalPath);
      return originalPath;
    }
    console.warn('%c[РЕСУРС] ✖ Основной путь недоступен:', 'color:#ff8800', label, '→', originalPath);
    const backupPath = this.buildBackupPath(originalPath);
    if (backupPath && await this.exists(backupPath)) {
      console.log('%c[РЕСУРС] ✔ Использую backup:', 'color:#0aff60', label, '→', backupPath);
      return backupPath;
    }
    console.warn('%c[РЕСУРС] ✖ Backup тоже недоступен:', 'color:#ff2a2a', label, '→', backupPath || '(не удалось построить)');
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
// ВИРТУАЛЬНОЕ ИГРОВОЕ ВРЕМЯ
// ============================================================
let gameTime = 0;
let lastRealTime = performance.now();
let isPausedByVisibility = false;
let isPausedByUser = false;

function isGamePaused() {
  return isPausedByVisibility || isPausedByUser;
}

function updateGameTime() {
  const now = performance.now();
  if (!isGamePaused()) gameTime += (now - lastRealTime);
  lastRealTime = now;
}

// ============================================================
// ЗВУК
// ============================================================
const AudioEngine = {
  ctx: null, masterGain: null, sfxGain: null, musicGain: null,
  musicPlaying: false, sfxVolume: 0.6, musicVolume: 0.4,
  enabled: true, paused: false, musicTimeout: null,
  currentTrack: null, currentTrackId: null,
  customSounds: { notification: null, success: null, error: null, tick: null },
  // Загруженные (резолвленные) URL — с учётом backup
  resolvedUrls: { notification: null, success: null, error: null, tick: null },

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
      console.log('%c[ЗВУК] ✔ AudioContext инициализирован', 'color:#0aff60');
    } catch (e) {
      console.warn('[ЗВУК] ✖ Ошибка инициализации:', e);
    }
  },

  // Загрузка кастомных звуков с учётом backup
  async preloadCustomSounds() {
    const sounds = [
      { key: 'notification', path: './sounds/notification.mp3' },
      { key: 'success',      path: './sounds/success.mp3' },
      { key: 'error',        path: './sounds/error.mp3' },
      { key: 'tick',         path: './sounds/tick.mp3' }
    ];
    for (const s of sounds) {
      const resolved = await ResourceLoader.resolve(s.path, 'звук ' + s.key);
      if (resolved) {
        const a = new Audio();
        a.preload = 'auto';
        a.src = resolved;
        a.volume = this.sfxVolume;
        this.customSounds[s.key] = a;
        this.resolvedUrls[s.key] = resolved;
      } else {
        console.warn('[ЗВУК] Заглушка для', s.key, '(используем синтез)');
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

  click() { this.playTone(880, 0.08, 'square', 0.15); this.playTone(1320, 0.06, 'sine', 0.1); },
  buy() { if (!this.playCustom('success')) { this.playTone(523, 0.1, 'sine', 0.2); setTimeout(() => this.playTone(659, 0.1, 'sine', 0.2), 60); setTimeout(() => this.playTone(784, 0.15, 'sine', 0.2), 120); } },
  error() { if (!this.playCustom('error')) { this.playTone(180, 0.2, 'sawtooth', 0.2); setTimeout(() => this.playTone(140, 0.25, 'sawtooth', 0.2), 100); } },
  notification() { if (!this.playCustom('notification')) this.playTone(660, 0.1, 'sine', 0.2); },
  levelUp() { if (!this.playCustom('success')) { [523, 659, 784, 1047].forEach((f, i) => setTimeout(() => this.playTone(f, 0.2, 'sine', 0.25), i * 80)); } },
  gift() { if (!this.playCustom('notification')) { [784, 988, 1175, 1568].forEach((f, i) => setTimeout(() => this.playTone(f, 0.15, 'triangle', 0.2), i * 70)); } },
  correct() { if (!this.playCustom('notification')) this.playTone(880, 0.08, 'sine', 0.2); },
  wrong() { if (!this.playCustom('error')) this.playTone(220, 0.15, 'sawtooth', 0.25); },
  success() { if (!this.playCustom('success')) { [659, 784, 988, 1319].forEach((f, i) => setTimeout(() => this.playTone(f, 0.15, 'triangle', 0.2), i * 60)); } },
  fail() { if (!this.playCustom('error')) this.playTone(300, 0.3, 'sawtooth', 0.2); },
  gameOver() { if (!this.playCustom('error')) this.playTone(400, 0.15, 'square', 0.2); },
  unlock() { if (!this.playCustom('success')) { [523, 659, 784, 1047].forEach((f, i) => setTimeout(() => this.playTone(f, 0.2, 'triangle', 0.25), i * 70)); } },
  warn() { if (!this.playCustom('notification')) this.playTone(440, 0.15, 'square', 0.3); },
  reset() { if (!this.playCustom('error')) this.playTone(300, 0.15, 'sawtooth', 0.25); },
  achievement() { if (!this.playCustom('success')) { [523, 659, 784, 1047, 1319, 1568].forEach((f, i) => setTimeout(() => this.playTone(f, 0.18, 'triangle', 0.25), i * 80)); } },
  rebirth() { if (!this.playCustom('success')) { [261, 329, 392, 523, 659, 784, 1047].forEach((f, i) => setTimeout(() => this.playTone(f, 0.3, 'sine', 0.3), i * 100)); } },
  jackpot() { if (!this.playCustom('success')) { [523, 659, 784, 1047, 1319, 1568, 2093].forEach((f, i) => setTimeout(() => this.playTone(f, 0.25, 'triangle', 0.3), i * 90)); } },

  _lastTickTime: 0,

  wheelTick(intensity = 1) {
    if (!this.enabled || this.paused) return;
    const now = performance.now();
    if (now - this._lastTickTime < 55) return;
    this._lastTickTime = now;
    const snd = this.customSounds.tick;
    if (snd) {
      try { const c = snd.cloneNode(); c.volume = Math.max(0.1, Math.min(1, this.sfxVolume * intensity)); c.play().catch(() => {}); return; } catch (e) {}
    }
    if (!this.ctx) return;
    const base = 200 + Math.random() * 40;
    const vol = 0.11 * intensity;
    this.playTone(base, 0.04, 'triangle', vol);
    setTimeout(() => this.playTone(base * 1.55, 0.025, 'square', vol * 0.5), 14);
  },

  wheelFinish() {
    if (!this.enabled || !this.ctx || this.paused) return;
    [784, 988, 1319].forEach((f, i) => {
      setTimeout(() => { this.playTone(f, 0.6, 'sine', 0.22); this.playTone(f * 2, 0.4, 'triangle', 0.08); }, i * 90);
    });
    setTimeout(() => this.playTone(2093, 0.8, 'sine', 0.15), 320);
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
        this.currentTrack = new Audio();
        this.currentTrack.src = track.url;
        this.currentTrack.loop = true;
        this.currentTrack.volume = this.musicVolume;
        this.currentTrack.play().catch(() => this.startSynthMusic());
        return;
      } catch (e) { this.startSynthMusic(); return; }
    }
    this.startSynthMusic();
  },

  startSynthMusic() {
    if (!this.enabled || !this.ctx || this.musicPlaying || this.paused) return;
    this.musicPlaying = true;
    const notes = [130.81, 155.56, 174.61, 196.00, 174.61, 155.56, 130.81, 116.54];
    let idx = 0;
    const next = () => {
      if (!this.musicPlaying || !this.enabled || this.paused) return;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.value = notes[idx % notes.length];
      g.gain.setValueAtTime(0, this.ctx.currentTime);
      g.gain.linearRampToValueAtTime(0.07, this.ctx.currentTime + 0.5);
      g.gain.linearRampToValueAtTime(0, this.ctx.currentTime + 1.8);
      osc.connect(g);
      g.connect(this.musicGain);
      osc.start();
      osc.stop(this.ctx.currentTime + 2);
      idx++;
      this.musicTimeout = setTimeout(next, 900);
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
    if (this.currentTrack) { try { this.currentTrack.play().catch(() => {}); return; } catch (e) {} }
    if (this.currentTrackId) { const track = getMusicTrack(this.currentTrackId); if (track) this.playMusic(track); }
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
      const track = getMusicTrack(state.settings.currentTrack || 'track1');
      if (track) this.playMusic(track);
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
// Музыкальные треки, их url резолвятся позже (в initMusic) — с учётом backup
const MUSIC_TRACKS = [
  { id: 'track1', icon: '🎵', name_ru: 'Трек 1', name_en: 'Track 1', name_be: 'Трэк 1', name_de: 'Titel 1', name_tr: 'Parça 1', name_es: 'Pista 1', requiredLevel: 1,  url: './sounds/music/track1.mp3', resolvedUrl: null },
  { id: 'track2', icon: '🎶', name_ru: 'Трек 2', name_en: 'Track 2', name_be: 'Трэк 2', name_de: 'Titel 2', name_tr: 'Parça 2', name_es: 'Pista 2', requiredLevel: 5,  url: './sounds/music/track2.mp3', resolvedUrl: null },
  { id: 'track3', icon: '🎼', name_ru: 'Трек 3', name_en: 'Track 3', name_be: 'Трэк 3', name_de: 'Titel 3', name_tr: 'Parça 3', name_es: 'Pista 3', requiredLevel: 10, url: './sounds/music/track3.mp3', resolvedUrl: null },
  { id: 'track4', icon: '🎧', name_ru: 'Трек 4', name_en: 'Track 4', name_be: 'Трэк 4', name_de: 'Titel 4', name_tr: 'Parça 4', name_es: 'Pista 4', requiredLevel: 20, url: './sounds/music/track4.mp3', resolvedUrl: null },
  { id: 'track5', icon: '🎤', name_ru: 'Трек 5', name_en: 'Track 5', name_be: 'Трэк 5', name_de: 'Titel 5', name_tr: 'Parça 5', name_es: 'Pista 5', requiredLevel: 35, url: './sounds/music/track5.mp3', resolvedUrl: null }
];

function getMusicTrack(id) { return MUSIC_TRACKS.find(t => t.id === id) || MUSIC_TRACKS[0]; }
function getMusicTrackName(tr) { const l = currentLang || 'ru'; return tr[`name_${l}`] || tr.name_ru; }
function isMusicUnlocked(id) { const tr = getMusicTrack(id); if (!tr) return false; return state.level >= tr.requiredLevel; }
function selectMusic(id) {
  if (!isMusicUnlocked(id)) return false;
  state.settings.currentTrack = id;
  const tr = getMusicTrack(id);
  if (tr && tr.resolvedUrl) {
    AudioEngine.playMusic({ id: tr.id, url: tr.resolvedUrl });
  } else if (tr) {
    AudioEngine.playMusic({ id: tr.id, url: null });
  }
  return true;
}

// Резолв URL всех треков с учётом backup
async function initMusic() {
  console.log('%c[МУЗЫКА] Резолвинг треков', 'color:#00f3ff;font-weight:bold');
  for (const tr of MUSIC_TRACKS) {
    const resolved = await ResourceLoader.resolve(tr.url, 'музыка ' + tr.id);
    tr.resolvedUrl = resolved;
  }
}

// ============================================================
// ТЕМЫ
// ============================================================
const THEMES = [
  { id: 'neon-blue',       icon: '🔵', name_ru: 'Неон',     name_en: 'Neon',     name_be: 'Неон',     name_de: 'Neon',      name_tr: 'Neon',       name_es: 'Neón',      requiredLevel: 1  },
  { id: 'neon-pink',       icon: '💗', name_ru: 'Розовый',  name_en: 'Pink',     name_be: 'Ружовы',   name_de: 'Pink',      name_tr: 'Pembe',      name_es: 'Rosa',      requiredLevel: 1  },
  { id: 'neon-green',      icon: '💚', name_ru: 'Матрица',  name_en: 'Matrix',   name_be: 'Матрица',  name_de: 'Matrix',    name_tr: 'Matrix',     name_es: 'Matrix',    requiredLevel: 1  },
  { id: 'neon-orange',     icon: '🧡', name_ru: 'Закат',    name_en: 'Sunset',   name_be: 'Закат',    name_de: 'Sonnenuntergang', name_tr: 'Gün batımı', name_es: 'Atardecer', requiredLevel: 3  },
  { id: 'neon-purple',     icon: '💜', name_ru: 'Аметист',  name_en: 'Amethyst', name_be: 'Аметыст',  name_de: 'Amethyst',  name_tr: 'Ametist',    name_es: 'Amatista',  requiredLevel: 6  },
  { id: 'neon-red',        icon: '❤️', name_ru: 'Красный',  name_en: 'Red',      name_be: 'Чырвоны',  name_de: 'Rot',       name_tr: 'Kırmızı',    name_es: 'Rojo',      requiredLevel: 10 },
  { id: 'neon-cyan',       icon: '🩵', name_ru: 'Лёд',      name_en: 'Ice',      name_be: 'Лёд',      name_de: 'Eis',       name_tr: 'Buz',        name_es: 'Hielo',     requiredLevel: 15 },
  { id: 'neon-gold',       icon: '💛', name_ru: 'Золото',   name_en: 'Gold',     name_be: 'Золата',   name_de: 'Gold',      name_tr: 'Altın',      name_es: 'Oro',       requiredLevel: 22 },
  { id: 'neon-matrix',     icon: '🟢', name_ru: 'Хакер',    name_en: 'Hacker',   name_be: 'Хакер',    name_de: 'Hacker',    name_tr: 'Hacker',     name_es: 'Hacker',    requiredLevel: 30 },
  { id: 'neon-monochrome', icon: '⚪', name_ru: 'Моно',     name_en: 'Mono',     name_be: 'Мона',     name_de: 'Mono',      name_tr: 'Mono',       name_es: 'Mono',      requiredLevel: 40 }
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
// ИГРОВЫЕ ДАННЫЕ
// ============================================================
const UPGRADES = [
  { id: 'u1',  icon: '🖱️', max: 50, base: 30,        mult: 1.10, val: 1,        req: 1  },
  { id: 'u2',  icon: '👆', max: 50, base: 75,        mult: 1.10, val: 3,        req: 3  },
  { id: 'u3',  icon: '🧠', max: 50, base: 190,       mult: 1.10, val: 6,        req: 6  },
  { id: 'u4',  icon: '✋', max: 50, base: 470,       mult: 1.10, val: 16,       req: 10 },
  { id: 'u5',  icon: '⚡', max: 50, base: 1200,      mult: 1.10, val: 39,       req: 15 },
  { id: 'u6',  icon: '💥', max: 50, base: 3000,      mult: 1.10, val: 98,       req: 21 },
  { id: 'u7',  icon: '🌟', max: 50, base: 7400,      mult: 1.10, val: 245,      req: 28 },
  { id: 'u8',  icon: '☄️', max: 50, base: 18000,     mult: 1.10, val: 613,      req: 36 },
  { id: 'u9',  icon: '🔥', max: 50, base: 46000,     mult: 1.10, val: 1533,     req: 45 },
  { id: 'u10', icon: '💫', max: 50, base: 115000,    mult: 1.10, val: 3832,     req: 55 },
  { id: 'u11', icon: '🌠', max: 50, base: 290000,    mult: 1.10, val: 9581,     req: 66 },
  { id: 'u12', icon: '⚛️', max: 50, base: 720000,    mult: 1.10, val: 23954,    req: 78 },
  { id: 'u13', icon: '🌀', max: 50, base: 1800000,   mult: 1.10, val: 59885,    req: 91 },
  { id: 'u14', icon: '👁️', max: 50, base: 4500000,   mult: 1.10, val: 149713,   req: 105 },
  { id: 'u15', icon: '👑', max: 50, base: 11200000,  mult: 1.10, val: 374282,   req: 120 }
];

const GENERATORS = [
  { id: 'g1',  icon: '💻', max: 50, base: 100,       mult: 1.10, cps: 1,        req: 1  },
  { id: 'g2',  icon: '📱', max: 50, base: 250,       mult: 1.10, cps: 3,        req: 3  },
  { id: 'g3',  icon: '🌐', max: 50, base: 625,       mult: 1.10, cps: 6,        req: 6  },
  { id: 'g4',  icon: '🖥️', max: 50, base: 1560,      mult: 1.10, cps: 16,       req: 10 },
  { id: 'g5',  icon: '🖲️', max: 50, base: 3900,      mult: 1.10, cps: 39,       req: 15 },
  { id: 'g6',  icon: '🏢', max: 50, base: 9800,      mult: 1.10, cps: 98,       req: 21 },
  { id: 'g7',  icon: '🏭', max: 50, base: 24500,     mult: 1.10, cps: 245,      req: 28 },
  { id: 'g8',  icon: '🛰️', max: 50, base: 61000,     mult: 1.10, cps: 613,      req: 36 },
  { id: 'g9',  icon: '🚀', max: 50, base: 153000,    mult: 1.10, cps: 1533,     req: 45 },
  { id: 'g10', icon: '🌌', max: 50, base: 383000,    mult: 1.10, cps: 3832,     req: 55 },
  { id: 'g11', icon: '🤖', max: 50, base: 958000,    mult: 1.10, cps: 9581,     req: 66 },
  { id: 'g12', icon: '⚙️', max: 50, base: 2400000,   mult: 1.10, cps: 23954,    req: 78 },
  { id: 'g13', icon: '🔮', max: 50, base: 6000000,   mult: 1.10, cps: 59885,    req: 91 },
  { id: 'g14', icon: '☀️', max: 50, base: 15000000,  mult: 1.10, cps: 149713,   req: 105 },
  { id: 'g15', icon: '🌞', max: 50, base: 37000000,  mult: 1.10, cps: 374282,   req: 120 }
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
let gameStarted = false;
let introScreenVisible = false;
let profileRefreshInterval = null;
let giftTickInterval = null;
let mainLoopInterval = null;
let achievementsCheckInterval = null;
let saveInterval = null;
let giftPanelTimer = null;

function createDefaultState() {
  return {
    energy: 0, level: 1, xp: 0, xpNeeded: 100,
    ups: {}, gens: {},
    stats: { clicks: 0, games: 0 },
    settings: {
      sfxVolume: 0.6, musicVolume: 0.4, soundEnabled: true,
      currentTrack: 'track1', currentTheme: 'neon-blue',
      lastWheelSpin: 0, giftIndex: 0, giftTimer: 0,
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
    // Каждый уровень даёт +val, но с растущим множителем
    // lvl=0 → 0; lvl=1 → val; lvl=50 → val * 50 * (1 + 0.02*50) = val * 100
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
    showToast(`🌟 ${t('levelUp')}: ${state.level}`, 'success');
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
// НАГРАДЫ ЗА МИНИ-ИГРЫ
// ============================================================
function getMiniGameReward(gameId, perf) {
  const cps = getCPS();
  const clickPower = getClickPower();
  const passiveReward = cps * 60;    // было 30
  const activeReward = clickPower * 40;  // было 20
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
      const icons = { normal: 'ℹ️', success: '✅', error: '⚠️', gift: '🎁', warn: '⚡', achievement: '🏆' };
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
    entry.el._timeout = entry.timeout;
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
// ДОСТИЖЕНИЯ
// ============================================================
const ACHIEVEMENTS = [
  { id: 'first_click',    icon: '👆', check: (s, m) => m.totalClicks >= 1,         goal: 1,      value: (s, m) => m.totalClicks },
  { id: 'click_100',      icon: '🖱️', check: (s, m) => m.totalClicks >= 100,       goal: 100,    value: (s, m) => m.totalClicks },
  { id: 'click_1000',     icon: '💪', check: (s, m) => m.totalClicks >= 1000,      goal: 1000,   value: (s, m) => m.totalClicks },
  { id: 'click_10000',    icon: '🏋️', check: (s, m) => m.totalClicks >= 10000,     goal: 10000,  value: (s, m) => m.totalClicks },
  { id: 'click_100000',   icon: '🔥', check: (s, m) => m.totalClicks >= 100000,    goal: 100000, value: (s, m) => m.totalClicks },
  { id: 'first_upgrade',  icon: '⬆️', check: (s, m) => m.totalUpgrades >= 1,       goal: 1,      value: (s, m) => m.totalUpgrades },
  { id: 'upgrade_50',     icon: '📈', check: (s, m) => m.totalUpgrades >= 50,      goal: 50,     value: (s, m) => m.totalUpgrades },
  { id: 'upgrade_200',    icon: '🚀', check: (s, m) => m.totalUpgrades >= 200,     goal: 200,    value: (s, m) => m.totalUpgrades },
  { id: 'level_5',        icon: '⭐', check: (s) => s.level >= 5,                  goal: 5,      value: (s) => s.level },
  { id: 'level_10',       icon: '🌟', check: (s) => s.level >= 10,                 goal: 10,     value: (s) => s.level },
  { id: 'level_25',       icon: '✨', check: (s) => s.level >= 25,                 goal: 25,     value: (s) => s.level },
  { id: 'level_50',       icon: '💫', check: (s) => s.level >= 50,                 goal: 50,     value: (s) => s.level },
  { id: 'cps_100',        icon: '🌩️', check: () => getCPS() >= 100,               goal: 100,    value: () => getCPS() },
  { id: 'cps_1000',       icon: '🌪️', check: () => getCPS() >= 1000,              goal: 1000,   value: () => getCPS() },
  { id: 'cps_10000',      icon: '🌀', check: () => getCPS() >= 10000,             goal: 10000,  value: () => getCPS() },
  { id: 'first_game',     icon: '🎮', check: (s, m) => m.totalGames >= 1,          goal: 1,      value: (s, m) => m.totalGames },
  { id: 'games_10',       icon: '🕹️', check: (s, m) => m.totalGames >= 10,         goal: 10,     value: (s, m) => m.totalGames },
  { id: 'games_50',       icon: '🏆', check: (s, m) => m.totalGames >= 50,         goal: 50,     value: (s, m) => m.totalGames },
  { id: 'energy_1m',      icon: '💎', check: (s, m) => m.totalEnergyEarned >= 1e6,  goal: 1e6,    value: (s, m) => m.totalEnergyEarned },
  { id: 'energy_1b',      icon: '👑', check: (s, m) => m.totalEnergyEarned >= 1e9,  goal: 1e9,    value: (s, m) => m.totalEnergyEarned },
  { id: 'energy_1t',      icon: '🌌', check: (s, m) => m.totalEnergyEarned >= 1e12, goal: 1e12,   value: (s, m) => m.totalEnergyEarned },
  { id: 'rebirth_1',      icon: '🔄', check: (s, m) => m.rebirths >= 1,            goal: 1,      value: (s, m) => m.rebirths },
  { id: 'rebirth_5',      icon: '♻️', check: (s, m) => m.rebirths >= 5,            goal: 5,      value: (s, m) => m.rebirths },
  { id: 'rebirth_10',     icon: '💠', check: (s, m) => m.rebirths >= 10,           goal: 10,     value: (s, m) => m.rebirths },
  {
    id: 'max_generators', icon: '🏭',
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
  ru: ['Первый клик','100 кликов','1000 кликов','10К кликов','100К кликов','Первое улучшение','50 улучшений','200 улучшений','Уровень 5','Уровень 10','Уровень 25','Уровень 50','100 в секунду','1К в секунду','10К в секунду','Первая игра','10 игр','50 игр','1М энергии','1Млрд энергии','1Т энергии','Первое перерождение','5 перерождений','10 перерождений','Все генераторы на максимум'],
  en: ['First click','100 clicks','1000 clicks','10K clicks','100K clicks','First upgrade','50 upgrades','200 upgrades','Level 5','Level 10','Level 25','Level 50','100 per sec','1K per sec','10K per sec','First game','10 games','50 games','1M energy','1B energy','1T energy','First rebirth','5 rebirths','10 rebirths','All generators maxed'],
  be: ['Першы клік','100 клікаў','1000 клікаў','10К клікаў','100К клікаў','Першае паляпшэнне','50 паляпшэнняў','200 паляпшэнняў','Узровень 5','Узровень 10','Узровень 25','Узровень 50','100 у секунду','1К у секунду','10К у секунду','Першая гульня','10 гульняў','50 гульняў','1М энергіі','1Млрд энергіі','1Т энергіі','Першае перанараджэнне','5 перанараджэнняў','10 перанараджэнняў','Усе генератары на максімум'],
  de: ['Erster Klick','100 Klicks','1000 Klicks','10K Klicks','100K Klicks','Erstes Upgrade','50 Upgrades','200 Upgrades','Level 5','Level 10','Level 25','Level 50','100 pro Sek','1K pro Sek','10K pro Sek','Erstes Spiel','10 Spiele','50 Spiele','1M Energie','1Mrd Energie','1Bio Energie','Erste Wiedergeburt','5 Wiedergeburten','10 Wiedergeburten','Alle Generatoren maximiert'],
  tr: ['İlk tık','100 tık','1000 tık','10B tık','100B tık','İlk yükseltme','50 yükseltme','200 yükseltme','Seviye 5','Seviye 10','Seviye 25','Seviye 50','Saniyede 100','Saniyede 1B','Saniyede 10B','İlk oyun','10 oyun','50 oyun','1M enerji','1Mlr enerji','1T enerji','İlk yeniden doğuş','5 yeniden doğuş','10 yeniden doğuş','Tüm jeneratörler maksimumda'],
  es: ['Primer clic','100 clics','1000 clics','10K clics','100K clics','Primera mejora','50 mejoras','200 mejoras','Nivel 5','Nivel 10','Nivel 25','Nivel 50','100 por seg','1K por seg','10K por seg','Primer juego','10 juegos','50 juegos','1M energía','1MM energía','1T energía','Primer renacimiento','5 renacimientos','10 renacimientos','Todos los generadores al máximo']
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
        showToast(`🏆 ${t('achUnlocked')}: ${name}`, 'achievement');
      }
    } catch (e) {}
  }
  if (newUnlocked && currentTab === 'achievements') renderContent();
}

// ============================================================
// ПЕРЕВОДЫ (полные)
// ============================================================
const TRANSLATIONS = {
  ru: {
    pageTitle: 'НЕОН НЕКСУС ПЕРЕГРУЗКА ЯДРА',
    loadingText: 'ЗАГРУЗКА...', loadingDone: 'ГОТОВО!',
    introTitle: 'НЕОН НЕКСУС', introSubtitle: 'ПЕРЕГРУЗКА ЯДРА', introPresents: 'ПРЕДСТАВЛЯЕТ',
    title: 'НЕОН НЕКСУС', subtitle: 'ПЕРЕГРУЗКА ЯДРА',
    energyLabel: 'ЭНЕРГИЯ ЯДРА', cpsLabel: 'ЭНЕРГИИ В СЕК', cpcLabel: 'ЗА КЛИК',
    levelLabel: 'УРОВЕНЬ', xpSuffix: 'ОП', giftLabel: 'ПОДАРКИ',
    tabUpgrades: 'МОДУЛИ', tabGenerators: 'СЕРВЕРА', tabGames: 'МИНИ-ИГРЫ',
    tabAchievements: 'ДОСТИЖЕНИЯ',
    tabRebirth: 'ПЕРЕРОЖДЕНИЕ', tabProfile: 'ПРОФИЛЬ',
    settings: 'НАСТРОЙКИ', language: 'ЯЗЫК', soundOn: 'ЗВУК',
    sfxVolume: 'ГРОМКОСТЬ ЭФФЕКТОВ', musicVolume: 'ГРОМКОСТЬ МУЗЫКИ',
    close: 'ЗАКРЫТЬ', bought: 'КУПЛЕНО', notEnough: 'НЕДОСТАТОЧНО ЭНЕРГИИ',
    levelUp: 'УРОВЕНЬ ПОВЫШЕН', giftReceived: 'ПОДАРОК',
    needLevel: 'НУЖЕН УР.', max: 'МАКС',
    gameMemoryName: 'ВЗЛОМ ПАМЯТИ', gameMemoryDesc: 'Запомни и повтори код',
    gameTapName: 'ПЕРЕГРУЗКА ЦП', gameTapDesc: 'Максимум кликов за 10 сек',
    gameColorsName: 'СИГНАЛЫ ПОРТА', gameColorsDesc: 'Повтори сигналы портов',
    gamePairsName: 'ДЕФРАГМЕНТАЦИЯ', gamePairsDesc: 'Найди парные блоки данных',
    gameChangesName: 'ВТОРЖЕНИЕ В СЕТЬ', gameChangesDesc: 'Заметь изменения в узле',
    gameSumName: 'ДЕШИФРОВКА КОДА', gameSumDesc: 'Собери ключ из частей',
    gameMinesName: 'МИННОЕ ПОЛЕ', gameMinesDesc: 'Открывай ячейки, не подорвись',
    rewardPerSymbol: 'ЗА СИМВОЛ', rewardPerTap: 'ЗА КЛИК',
    rewardPerPair: 'ЗА ПАРУ', rewardPerTask: 'ЗА ЗАДАЧУ',
    rewardPerStep: 'ЗА ШАГ', rewardPerCell: 'ЗА ЯЧЕЙКУ',
    time25: '25 СЕК', time10: '10 СЕК', time20: '20 СЕК',
    time30: '30 СЕК', time40: '40 СЕК', time45: '45 СЕК',
    exit: 'ВЫХОД', start: 'СТАРТ', tap: 'ЖМИ',
    gameOver: 'ИГРА ОКОНЧЕНА', score: 'СЧЁТ', total: 'ИТОГ',
    timeOut: 'ВРЕМЯ ВЫШЛО', accessDenied: 'ОШИБКА ДОСТУПА',
    memorySuccess: 'ВЗЛОМ УСПЕШЕН', tapResult: 'РЕЗУЛЬТАТ', clicks: 'КЛИКОВ',
    available: 'ДОСТУПНО', cooldown: 'ПЕРЕЗАРЯДКА', play: 'ИГРАТЬ', cancel: 'НАЗАД',
    reward: 'НАГРАДА', timeLimit: 'ВРЕМЯ',
    gameRulesMemory: 'Запомни последовательность символов и повтори её. Ошибка — конец игры.',
    gameRulesTap: 'Кликай как можно быстрее! Каждый клик даёт энергию. Цель — максимум кликов.',
    gameRulesColors: 'Сигналы портов вспыхивают по очереди. Повтори последовательность тапом по тем же портам.',
    gameRulesPairs: 'Открой 4×4 ячейки и найди 8 пар одинаковых символов. Каждая пара — очки.',
    gameRulesChanges: 'Запомни расположение символов. Затем 1–3 из них изменятся. Тапни по изменившимся.',
    gameRulesSum: 'Дано 4 числа и цель. Тапни по двум числам, дающим в сумме цель.',
    gameRulesMines: 'Открывай ячейки. Каждая безопасная +1. В любой момент можно «ЗАБРАТЬ» очки. Мина — очки раунда сгорают.',
    cooldownReady: 'ИГРА ДОСТУПНА', autoClickerWarn: 'ПОДОЗРИТЕЛЬНАЯ АКТИВНОСТЬ',
    resetProgress: 'СБРОСИТЬ ПРОГРЕСС', resetConfirmTitle: 'СБРОСИТЬ ПРОГРЕСС',
    resetConfirmText: 'Весь прогресс будет потерян. Это действие нельзя отменить.',
    resetConfirmYes: 'ДА, СБРОСИТЬ', resetConfirmNo: 'ОТМЕНА',
    resetDone: 'ПРОГРЕСС СБРОШЕН', achUnlocked: 'ДОСТИЖЕНИЕ ПОЛУЧЕНО',
    rbTitle: 'ПЕРЕРОЖДЕНИЕ',
    rbDesc: 'Сбросьте весь прогресс, чтобы получить постоянный бонус к скорости заработка энергии.',
    rbRequires: 'ТРЕБУЕТСЯ', rbReward: 'НАГРАДА', rbBonus: 'ТЕКУЩИЙ БОНУС',
    rbTimes: 'ПЕРЕРОЖДЕНИЙ', rbButton: 'ПЕРЕРОДИТЬСЯ',
    rbNotEnough: 'НЕДОСТАТОЧНО ЭНЕРГИИ ДЛЯ ПЕРЕРОЖДЕНИЯ',
    rbConfirmTitle: 'ПЕРЕРОДИТЬСЯ',
    rbConfirmText: 'Весь текущий прогресс будет сброшен (кроме перерождений и достижений). Вы получите бонус к CPS.',
    rbConfirmYes: 'ДА, ПЕРЕРОДИТЬСЯ', rbDone: 'ПЕРЕРОЖДЕНИЕ ЗАВЕРШЕНО',
    rbNextBonus: 'СЛЕДУЮЩИЙ БОНУС',
    profileTotalClicks: 'ВСЕГО КЛИКОВ', profileTotalUpgrades: 'ВСЕГО ПРОКАЧЕК',
    profileTotalXP: 'ОБЩИЙ ОПЫТ', profileTotalEnergy: 'ВСЕГО ЭНЕРГИИ',
    profilePlaytime: 'ВРЕМЯ В ИГРЕ', profileRebirths: 'ПЕРЕРОЖДЕНИЙ',
    profileAchievements: 'ДОСТИЖЕНИЙ', profileGamesPlayed: 'ИГР СЫГРАНО',
    profileBestLevel: 'ЛУЧШИЙ УРОВЕНЬ', profileCurrentLevel: 'ТЕКУЩИЙ УРОВЕНЬ',
    profileCurrentEnergy: 'ТЕКУЩАЯ ЭНЕРГИЯ',
    musicTitle: 'МУЗЫКА', themesTitle: 'ТЕМЫ', generalTitle: 'ОБЩЕЕ',
    buy: 'КУПИТЬ', selected: 'ВЫБРАНО', select: 'ВЫБРАТЬ',
    colorsWatch: 'СМОТРИ...', colorsRepeat: 'ПОВТОРИ', colorsSuccess: 'СИГНАЛ ПРИНЯТ',
    pairsFound: 'НАЙДЕНО ПАР', pairsAll: 'ВСЕ ПАРЫ НАЙДЕНЫ',
    changesLook: 'ЗАПОМНИ', changesFind: 'ЧТО ИЗМЕНИЛОСЬ',
    changesRound: 'РАУНД', changesGood: 'ВЕРНО', changesBad: 'ОШИБКА',
    sumTarget: 'ЦЕЛЬ', sumCurrent: 'ТЕКУЩАЯ СУММА', sumGood: 'КЛЮЧ СОБРАН', sumBad: 'НЕВЕРНО',
    sumSolved: 'РЕШЕНО', sumNewTask: 'НОВОЕ ЗАДАНИЕ',
    minesRound: 'РАУНД', minesTake: 'ЗАБРАТЬ', minesContinue: 'ПРОДОЛЖИТЬ',
    minesBoom: 'МИНА', minesSafe: 'БЕЗОПАСНО', minesTotal: 'ИТОГ',
    wheelTitle: 'ГЕНЕРАТОР ДАННЫХ',
    wheelSpin: 'КРУТИТЬ', wheelReady: 'ГОТОВО',
    wheelCooldown: 'СЛЕДУЮЩАЯ ГЕНЕРАЦИЯ ЧЕРЕЗ',
    wheelPrize: 'ВЫПАЛО', wheelResultEnergy: 'ЭНЕРГИЯ',
    wheelResult30: '30 СЕК ДОХОДА', wheelResult60: '60 СЕК ДОХОДА',
    wheelResult120: '2 МИН ДОХОДА', wheelResultJackpot: 'ДЖЕКПОТ 10 МИН ДОХОДА',
    wheelResultNothing: 'ПУСТО', wheelClaimed: 'НАГРАДА ПОЛУЧЕНА',
    wheelLabel500: '500', wheelLabel1K: '1К', wheelLabel25K: '2.5К', wheelLabel5K: '5К',
    wheelLabel30: '×30', wheelLabel60: '×60', wheelLabel120: '×2М', wheelLabelJackpot: 'ДЖЕКПОТ',
    giftPanelTitle: 'ПОДАРКИ ЗА ВРЕМЯ В ИГРЕ',
    giftPanelSub: 'ЗАБИРАЙ ПО ОДНОМУ, ЖДИ ТАЙМЕР',
    giftStatusLocked: 'ЗАКРЫТО', giftStatusReady: 'ЗАБРАТЬ',
    giftStatusClaimed: 'ПОЛУЧЕНО', giftStatusWaiting: 'ЖДЁМ',
    giftClaimedToast: 'ПОДАРОК ПОЛУЧЕН',
    giftNextToast: 'СЛЕДУЮЩИЙ ПОДАРОК ЧЕРЕЗ',
    giftAllClaimed: 'ВСЕ ПОДАРКИ ПОЛУЧЕНЫ',
    gift1: 'МАЛЫЙ КЭШ', gift2: 'СРЕДНИЙ КЭШ', gift3: '×1.5 КЛИКИ 30 СЕК',
    gift4: 'БОЛЬШОЙ КЭШ', gift5: '−25% КОЛЕСО', gift6: 'КРУПНЫЙ КЭШ',
    gift7: '×2 КЛИКИ 45 СЕК', gift8: 'БОЛЬШОЙ КЭШ+', gift9: '−50% КОЛЕСО + КЭШ',
    gift10: 'МЕГА-ПРИЗ',
    upgrades: [
  { name: 'РАЗГОН V1', desc: '+1 К КЛИКУ' },
  { name: 'ТОЧНЫЙ ТАП', desc: '+3 К КЛИКУ' },
  { name: 'НЕЙРОСВЯЗЬ', desc: '+8 К КЛИКУ' },
  { name: 'ПЛАЗМЕННЫЙ ПАЛЕЦ', desc: '+20 К КЛИКУ' },
  { name: 'ИМПУЛЬС', desc: '+55 К КЛИКУ' },
  { name: 'УДАРНАЯ ВОЛНА', desc: '+150 К КЛИКУ' },
  { name: 'ЗВЕЗДА', desc: '+400 К КЛИКУ' },
  { name: 'КОМЕТА', desc: '+1200 К КЛИКУ' },
  { name: 'ОГНЕННЫЙ ВИХРЬ', desc: '+3500 К КЛИКУ' },
  { name: 'СИЯНИЕ', desc: '+10000 К КЛИКУ' },
  { name: 'МЕТЕОР', desc: '+30000 К КЛИКУ' },
  { name: 'КВАНТОВЫЙ ТАП', desc: '+90000 К КЛИКУ' },
  { name: 'ВИХРЬ', desc: '+260000 К КЛИКУ' },
  { name: 'ВСЕВИДЯЩЕЕ ОКО', desc: '+800000 К КЛИКУ' },
  { name: 'РЕЖИМ БОГА', desc: '+2500000 К КЛИКУ' }
],
generators: [
  { name: 'ШКОЛЬНИК-ХАКЕР', desc: '+1 В СЕК' },
  { name: 'СТАРЫЙ ТЕЛЕФОН', desc: '+4 В СЕК' },
  { name: 'УЗЕЛ БОТНЕТА', desc: '+20 В СЕК' },
  { name: 'ДОМАШНИЙ ПК', desc: '+90 В СЕК' },
  { name: 'ИГРОВАЯ СТАНЦИЯ', desc: '+450 В СЕК' },
  { name: 'СЕРВЕРНАЯ ФЕРМА', desc: '+2200 В СЕК' },
  { name: 'ЗАВОД ДАННЫХ', desc: '+11000 В СЕК' },
  { name: 'СПУТНИК', desc: '+55000 В СЕК' },
  { name: 'КОСМИЧЕСКАЯ СТАНЦИЯ', desc: '+280000 В СЕК' },
  { name: 'ТУМАННОСТЬ', desc: '+1400000 В СЕК' },
  { name: 'ИИ-ЯДРО', desc: '+7000000 В СЕК' },
  { name: 'РЕАКТОР', desc: '+35000000 В СЕК' },
  { name: 'МАГИЧЕСКИЙ КРИСТАЛЛ', desc: '+175000000 В СЕК' },
  { name: 'СФЕРА ДАЙСОНА', desc: '+900000000 В СЕК' },
  { name: 'ДВОЙНАЯ ЗВЕЗДА', desc: '+4500000000 В СЕК' }
]
  },
  en: {
    pageTitle: 'NEON NEXUS CORE OVERLOAD',
    loadingText: 'LOADING...', loadingDone: 'READY!',
    introTitle: 'NEON NEXUS', introSubtitle: 'CORE OVERLOAD', introPresents: 'PRESENTS',
    title: 'NEON NEXUS', subtitle: 'CORE OVERLOAD',
    energyLabel: 'CORE ENERGY', cpsLabel: 'ENERGY PER SEC', cpcLabel: 'PER CLICK',
    levelLabel: 'LEVEL', xpSuffix: 'XP', giftLabel: 'GIFTS',
    tabUpgrades: 'MODULES', tabGenerators: 'SERVERS', tabGames: 'MINI-GAMES',
    tabAchievements: 'ACHIEVEMENTS',
    tabRebirth: 'REBIRTH', tabProfile: 'PROFILE',
    settings: 'SETTINGS', language: 'LANGUAGE', soundOn: 'SOUND',
    sfxVolume: 'SFX VOLUME', musicVolume: 'MUSIC VOLUME',
    close: 'CLOSE', bought: 'PURCHASED', notEnough: 'NOT ENOUGH ENERGY',
    levelUp: 'LEVEL UP', giftReceived: 'GIFT',
    needLevel: 'NEED LVL', max: 'MAX',
    gameMemoryName: 'MEMORY HACK', gameMemoryDesc: 'Remember and repeat the code',
    gameTapName: 'CPU OVERLOAD', gameTapDesc: 'Max clicks in 10 sec',
    gameColorsName: 'PORT SIGNALS', gameColorsDesc: 'Repeat the port signals',
    gamePairsName: 'DEFRAGMENTATION', gamePairsDesc: 'Find paired data blocks',
    gameChangesName: 'NETWORK BREACH', gameChangesDesc: 'Spot node changes',
    gameSumName: 'CODE DECRYPTION', gameSumDesc: 'Assemble the key from parts',
    gameMinesName: 'MINEFIELD', gameMinesDesc: 'Open cells, avoid mines',
    rewardPerSymbol: 'PER SYMBOL', rewardPerTap: 'PER CLICK',
    rewardPerPair: 'PER PAIR', rewardPerTask: 'PER TASK',
    rewardPerStep: 'PER STEP', rewardPerCell: 'PER CELL',
    time25: '25 SEC', time10: '10 SEC', time20: '20 SEC',
    time30: '30 SEC', time40: '40 SEC', time45: '45 SEC',
    exit: 'EXIT', start: 'START', tap: 'TAP',
    gameOver: 'GAME OVER', score: 'SCORE', total: 'TOTAL',
    timeOut: 'TIME OUT', accessDenied: 'ACCESS DENIED',
    memorySuccess: 'HACK SUCCESSFUL', tapResult: 'RESULT', clicks: 'CLICKS',
    available: 'AVAILABLE', cooldown: 'COOLDOWN', play: 'PLAY', cancel: 'BACK',
    reward: 'REWARD', timeLimit: 'TIME',
    gameRulesMemory: 'Remember the sequence of symbols and repeat it. Mistake — game over.',
    gameRulesTap: 'Tap as fast as you can! Each tap gives energy. Goal — max taps.',
    gameRulesColors: 'Port signals flash in sequence. Repeat by tapping the same ports.',
    gameRulesPairs: 'Open 4×4 cells and find 8 matching pairs. Each pair gives points.',
    gameRulesChanges: 'Remember symbol positions. Then 1–3 change. Tap the changed ones.',
    gameRulesSum: 'Given 4 numbers and a target. Tap two that sum to target.',
    gameRulesMines: 'Open cells. Each safe one +1. You can TAKE points anytime. Mine — round points burn.',
    cooldownReady: 'GAME AVAILABLE', autoClickerWarn: 'SUSPICIOUS ACTIVITY',
    resetProgress: 'RESET PROGRESS', resetConfirmTitle: 'RESET PROGRESS',
    resetConfirmText: 'All progress will be lost. This cannot be undone.',
    resetConfirmYes: 'YES, RESET', resetConfirmNo: 'CANCEL',
    resetDone: 'PROGRESS RESET', achUnlocked: 'ACHIEVEMENT UNLOCKED',
    rbTitle: 'REBIRTH',
    rbDesc: 'Reset all progress to get a permanent bonus to energy earning speed.',
    rbRequires: 'REQUIRES', rbReward: 'REWARD', rbBonus: 'CURRENT BONUS',
    rbTimes: 'REBIRTHS', rbButton: 'REBIRTH',
    rbNotEnough: 'NOT ENOUGH ENERGY TO REBIRTH',
    rbConfirmTitle: 'REBIRTH',
    rbConfirmText: 'Current progress will be reset (except rebirths and achievements). You will get a CPS bonus.',
    rbConfirmYes: 'YES, REBIRTH', rbDone: 'REBIRTH COMPLETE', rbNextBonus: 'NEXT BONUS',
    profileTotalClicks: 'TOTAL CLICKS', profileTotalUpgrades: 'TOTAL UPGRADES',
    profileTotalXP: 'TOTAL XP', profileTotalEnergy: 'TOTAL ENERGY',
    profilePlaytime: 'PLAYTIME', profileRebirths: 'REBIRTHS',
    profileAchievements: 'ACHIEVEMENTS', profileGamesPlayed: 'GAMES PLAYED',
    profileBestLevel: 'BEST LEVEL', profileCurrentLevel: 'CURRENT LEVEL',
    profileCurrentEnergy: 'CURRENT ENERGY',
    musicTitle: 'MUSIC', themesTitle: 'THEMES', generalTitle: 'GENERAL',
    buy: 'BUY', selected: 'SELECTED', select: 'SELECT',
    colorsWatch: 'WATCH...', colorsRepeat: 'REPEAT', colorsSuccess: 'SIGNAL RECEIVED',
    pairsFound: 'PAIRS FOUND', pairsAll: 'ALL PAIRS FOUND',
    changesLook: 'REMEMBER', changesFind: 'WHAT CHANGED',
    changesRound: 'ROUND', changesGood: 'CORRECT', changesBad: 'WRONG',
    sumTarget: 'TARGET', sumCurrent: 'CURRENT SUM', sumGood: 'KEY ASSEMBLED', sumBad: 'WRONG',
    sumSolved: 'SOLVED', sumNewTask: 'NEW TASK',
    minesRound: 'ROUND', minesTake: 'TAKE', minesContinue: 'CONTINUE',
    minesBoom: 'MINE', minesSafe: 'SAFE', minesTotal: 'TOTAL',
    wheelTitle: 'DATA GENERATOR',
    wheelSpin: 'SPIN', wheelReady: 'READY',
    wheelCooldown: 'NEXT GENERATION IN',
    wheelPrize: 'YOU GOT', wheelResultEnergy: 'ENERGY',
    wheelResult30: '30 SEC INCOME', wheelResult60: '60 SEC INCOME',
    wheelResult120: '2 MIN INCOME', wheelResultJackpot: 'JACKPOT 10 MIN INCOME',
    wheelResultNothing: 'EMPTY', wheelClaimed: 'REWARD CLAIMED',
    wheelLabel500: '500', wheelLabel1K: '1K', wheelLabel25K: '2.5K', wheelLabel5K: '5K',
    wheelLabel30: '×30', wheelLabel60: '×60', wheelLabel120: '×2M', wheelLabelJackpot: 'JACKPOT',
    giftPanelTitle: 'PLAYTIME GIFTS',
    giftPanelSub: 'CLAIM ONE BY ONE, WAIT THE TIMER',
    giftStatusLocked: 'LOCKED', giftStatusReady: 'CLAIM',
    giftStatusClaimed: 'CLAIMED', giftStatusWaiting: 'WAIT',
    giftClaimedToast: 'GIFT RECEIVED',
    giftNextToast: 'NEXT GIFT IN',
    giftAllClaimed: 'ALL GIFTS CLAIMED',
    gift1: 'SMALL CASH', gift2: 'MEDIUM CASH', gift3: '×1.5 CLICKS 30 SEC',
    gift4: 'BIG CASH', gift5: '−25% WHEEL', gift6: 'LARGE CASH',
    gift7: '×2 CLICKS 45 SEC', gift8: 'LARGE CASH+', gift9: '−50% WHEEL + CASH',
    gift10: 'MEGA PRIZE',
upgrades: [
  { name: 'OVERCLOCK V1', desc: '+1 PER CLICK' },
  { name: 'PRECISE TAP', desc: '+3 PER CLICK' },
  { name: 'NEURAL LINK', desc: '+8 PER CLICK' },
  { name: 'PLASMA FINGER', desc: '+20 PER CLICK' },
  { name: 'PULSE', desc: '+55 PER CLICK' },
  { name: 'SHOCKWAVE', desc: '+150 PER CLICK' },
  { name: 'STAR', desc: '+400 PER CLICK' },
  { name: 'COMET', desc: '+1200 PER CLICK' },
  { name: 'FIRE WHIRL', desc: '+3500 PER CLICK' },
  { name: 'GLOW', desc: '+10000 PER CLICK' },
  { name: 'METEOR', desc: '+30000 PER CLICK' },
  { name: 'QUANTUM TAP', desc: '+90000 PER CLICK' },
  { name: 'VORTEX', desc: '+260000 PER CLICK' },
  { name: 'ALL-SEEING EYE', desc: '+800000 PER CLICK' },
  { name: 'GOD MODE', desc: '+2500000 PER CLICK' }
],
generators: [
  { name: 'SCRIPT KIDDIE', desc: '+1 PER SEC' },
  { name: 'OLD PHONE', desc: '+4 PER SEC' },
  { name: 'BOTNET NODE', desc: '+20 PER SEC' },
  { name: 'HOME PC', desc: '+90 PER SEC' },
  { name: 'GAME STATION', desc: '+450 PER SEC' },
  { name: 'SERVER FARM', desc: '+2200 PER SEC' },
  { name: 'DATA FACTORY', desc: '+11000 PER SEC' },
  { name: 'SATELLITE', desc: '+55000 PER SEC' },
  { name: 'SPACE STATION', desc: '+280000 PER SEC' },
  { name: 'NEBULA', desc: '+1400000 PER SEC' },
  { name: 'AI CORE', desc: '+7000000 PER SEC' },
  { name: 'REACTOR', desc: '+35000000 PER SEC' },
  { name: 'MAGIC CRYSTAL', desc: '+175000000 PER SEC' },
  { name: 'DYSON SPHERE', desc: '+900000000 PER SEC' },
  { name: 'BINARY STAR', desc: '+4500000000 PER SEC' }
]
  },
  be: {
    pageTitle: 'НЕОН НЕКСУС ПЕРАГРУЗКА ЯДРА',
    loadingText: 'ЗАГРУЗКА...', loadingDone: 'ГАТОВА!',
    introTitle: 'НЕОН НЕКСУС', introSubtitle: 'ПЕРАГРУЗКА ЯДРА', introPresents: 'ПРАДСТАЎЛЯЕ',
    title: 'НЕОН НЕКСУС', subtitle: 'ПЕРАГРУЗКА ЯДРА',
    energyLabel: 'ЭНЕРГІЯ ЯДРА', cpsLabel: 'ЭНЕРГІІ Ў СЕК', cpcLabel: 'ЗА КЛІК',
    levelLabel: 'УЗРОВЕНЬ', xpSuffix: 'ВО', giftLabel: 'ПАДАРУНКІ',
    tabUpgrades: 'МОДУЛІ', tabGenerators: 'СЕРВЕРЫ', tabGames: 'МІНІ-ГУЛЬНІ',
    tabAchievements: 'ДАСЯГНЕННІ',
    tabRebirth: 'ПЕРАНАРАДЖЭННЕ', tabProfile: 'ПРОФІЛЬ',
    settings: 'НАЛАДЫ', language: 'МОВА', soundOn: 'ГУК',
    sfxVolume: 'ГУЧНАСЦЬ ЭФЕКТАЎ', musicVolume: 'ГУЧНАСЦЬ МУЗЫКІ',
    close: 'ЗАКРЫЦЬ', bought: 'КУПЛЕНА', notEnough: 'НЕ ХАПАЕ ЭНЕРГІІ',
    levelUp: 'УЗРОВЕНЬ ПАВЫШАНЫ', giftReceived: 'ПАДАРУНАК',
    needLevel: 'ПАТРЭБНЫ ЎЗР', max: 'МАКС',
    gameMemoryName: 'УЗЛОМ ПАМЯЦІ', gameMemoryDesc: 'Запомні і паўтары код',
    gameTapName: 'ПЕРАГРУЗКА ЦП', gameTapDesc: 'Максімум клікаў за 10 сек',
    gameColorsName: 'СІГНАЛЫ ПОРТАЎ', gameColorsDesc: 'Паўтары сігналы партоў',
    gamePairsName: 'ДЭФРАГМЕНТАЦЫЯ', gamePairsDesc: 'Знайдзі парныя блокі дадзеных',
    gameChangesName: 'УТОРГНЕННЕ Ў СЕТКУ', gameChangesDesc: 'Заўваж змены ў вузле',
    gameSumName: 'ДЭШЫФРОЎКА КОДА', gameSumDesc: 'Збяры ключ з частак',
    gameMinesName: 'МІННАЕ ПОЛЕ', gameMinesDesc: 'Адкрывай ячэйкі, не падарвіся',
    rewardPerSymbol: 'ЗА СІМВАЛ', rewardPerTap: 'ЗА КЛІК',
    rewardPerPair: 'ЗА ПАРУ', rewardPerTask: 'ЗА ЗАДАЧУ',
    rewardPerStep: 'ЗА КРОК', rewardPerCell: 'ЗА ЯЧЭЙКУ',
    time25: '25 СЕК', time10: '10 СЕК', time20: '20 СЕК',
    time30: '30 СЕК', time40: '40 СЕК', time45: '45 СЕК',
    exit: 'ВЫХАД', start: 'СТАРТ', tap: 'ЦІСНІ',
    gameOver: 'ГУЛЬНЯ СКОНЧАНА', score: 'ЛІК', total: 'ВЫНІК',
    timeOut: 'ЧАС ВЫЙШАЎ', accessDenied: 'ПАМЫЛКА ДОСТУПУ',
    memorySuccess: 'УЗЛОМ ПАСПЯХОВЫ', tapResult: 'ВЫНІК', clicks: 'КЛІКАЎ',
    available: 'ДАСТУПНА', cooldown: 'ПЕРАЗАРАДКА', play: 'ГУЛЯЦЬ', cancel: 'НАЗАД',
    reward: 'УЗНАГАРОДА', timeLimit: 'ЧАС',
    gameRulesMemory: 'Запомні паслядоўнасць сімвалаў і паўтары яе. Памылка — канец гульні.',
    gameRulesTap: 'Клікай як мага хутчэй! Кожны клік дае энергію. Мэта — максімум клікаў.',
    gameRulesColors: 'Сігналы партоў успыхваюць па чарзе. Паўтары паслядоўнасць тапам па тых жа партах.',
    gameRulesPairs: 'Адкрый 4×4 ячэйкі і знайдзі 8 пар аднолькавых сімвалаў. Кожная пара — ачкі.',
    gameRulesChanges: 'Запомні размяшчэнне сімвалаў. Затым 1–3 з іх зменяцца. Тапні па змененых.',
    gameRulesSum: 'Дадзена 4 лікі і мэта. Тапні па двух ліках, што даюць у суме мэту.',
    gameRulesMines: 'Адкрывай ячэйкі. Кожная бяспечная +1. У любы момант можна «ЗАБРАЦЬ» ачкі. Міна — ачкі раўнда згараюць.',
    cooldownReady: 'ГУЛЬНЯ ДАСТУПНАЯ', autoClickerWarn: 'ПАДАЗРОНАЯ АКТЫЎНАСЦЬ',
    resetProgress: 'СКІНУЦЬ ПРАГРЭС', resetConfirmTitle: 'СКІНУЦЬ ПРАГРЭС',
    resetConfirmText: 'Увесь прагрэс будзе страчаны. Гэта дзеянне нельга адмяніць.',
    resetConfirmYes: 'ТАК, СКІНУЦЬ', resetConfirmNo: 'АДМЕНА',
    resetDone: 'ПРАГРЭС СКІНУТЫ', achUnlocked: 'ДАСЯГНЕННЕ АТРЫМАНА',
    rbTitle: 'ПЕРАНАРАДЖЭННЕ',
    rbDesc: 'Скіньце ўвесь прагрэс, каб атрымаць пастаянны бонус да хуткасці заробку энергіі.',
    rbRequires: 'ПАТРАБУЕЦЦА', rbReward: 'УЗНАГАРОДА', rbBonus: 'БЯГУЧЫ БОНУС',
    rbTimes: 'ПЕРАНАРАДЖЭННЯЎ', rbButton: 'ПЕРАНАРАДЗІЦЦА',
    rbNotEnough: 'НЕ ХАПАЕ ЭНЕРГІІ ДЛЯ ПЕРАНАРАДЖЭННЯ',
    rbConfirmTitle: 'ПЕРАНАРАДЗІЦЦА',
    rbConfirmText: 'Бягучы прагрэс будзе скінуты (акрамя перанараджэнняў і дасягненняў). Вы атрымаеце бонус да CPS.',
    rbConfirmYes: 'ТАК, ПЕРАНАРАДЗІЦЦА', rbDone: 'ПЕРАНАРАДЖЭННЕ ЗАВЕРШАНА',
    rbNextBonus: 'НАСТУПНЫ БОНУС',
    profileTotalClicks: 'УСЯГО КЛІКАЎ', profileTotalUpgrades: 'УСЯГО ПАЛЯПШЭННЯЎ',
    profileTotalXP: 'АГУЛЬНЫ ВОПЫТ', profileTotalEnergy: 'УСЯГО ЭНЕРГІІ',
    profilePlaytime: 'ЧАС У ГУЛЬНІ', profileRebirths: 'ПЕРАНАРАДЖЭННЯЎ',
    profileAchievements: 'ДАСЯГНЕННЯЎ', profileGamesPlayed: 'ГУЛЬНЯЎ ЗГУЛЯНА',
    profileBestLevel: 'ЛЕПШЫ ЎЗРОВЕНЬ', profileCurrentLevel: 'БЯГУЧЫ ЎЗРОВЕНЬ',
    profileCurrentEnergy: 'БЯГУЧАЯ ЭНЕРГІЯ',
    musicTitle: 'МУЗЫКА', themesTitle: 'ТЭМЫ', generalTitle: 'АГУЛЬНАЕ',
    buy: 'КУПІЦЬ', selected: 'АБРАНА', select: 'АБРАЦЬ',
    colorsWatch: 'ГЛЯДЗІ...', colorsRepeat: 'ПАЎТАРЫ', colorsSuccess: 'СІГНАЛ ПРЫНЯТЫ',
    pairsFound: 'ЗНОЙДЗЕНА ПАР', pairsAll: 'УСЕ ПАРЫ ЗНОЙДЗЕНЫ',
    changesLook: 'ЗАПОМНІ', changesFind: 'ШТО ЗМЯНІЛАСЯ',
    changesRound: 'РАЎНД', changesGood: 'ВЕРНА', changesBad: 'ПАМЫЛКА',
    sumTarget: 'МЭТА', sumCurrent: 'БЯГУЧАЯ СУМА', sumGood: 'КЛЮЧ САБРАНЫ', sumBad: 'НЯВЕРНА',
    sumSolved: 'ВЫРАШАНА', sumNewTask: 'НОВАЕ ЗАДАННЕ',
    minesRound: 'РАЎНД', minesTake: 'ЗАБРАЦЬ', minesContinue: 'ПРАЦЯГНУЦЬ',
    minesBoom: 'МІНА', minesSafe: 'БЯСПЕЧНА', minesTotal: 'ВЫНІК',
    wheelTitle: 'ГЕНЕРАТАР ДАДЗЕНЫХ',
    wheelSpin: 'КРУЦІЦЬ', wheelReady: 'ГАТОВА',
    wheelCooldown: 'НАСТУПНАЯ ГЕНЕРАЦЫЯ ПРАЗ',
    wheelPrize: 'ВЫПАЛА', wheelResultEnergy: 'ЭНЕРГІЯ',
    wheelResult30: '30 СЕК ДАХОДУ', wheelResult60: '60 СЕК ДАХОДУ',
    wheelResult120: '2 ХВ ДАХОДУ', wheelResultJackpot: 'ДЖЭКПОТ 10 ХВ ДАХОДУ',
    wheelResultNothing: 'ПУСТА', wheelClaimed: 'УЗНАГАРОДА АТРЫМАНА',
    wheelLabel500: '500', wheelLabel1K: '1К', wheelLabel25K: '2.5К', wheelLabel5K: '5К',
    wheelLabel30: '×30', wheelLabel60: '×60', wheelLabel120: '×2Хв', wheelLabelJackpot: 'ДЖЭКПОТ',
    giftPanelTitle: 'ПАДАРУНКІ ЗА АНЛАЙН',
    giftPanelSub: 'ЗАБІРАЙ ПА АДНАМУ, ЧАКАЙ ТАЙМЕР',
    giftStatusLocked: 'ЗАКРЫТА', giftStatusReady: 'ЗАБРАЦЬ',
    giftStatusClaimed: 'АТРЫМАНА', giftStatusWaiting: 'ЧАКАЕМ',
    giftClaimedToast: 'ПАДАРУНАК АТРЫМАНЫ',
    giftNextToast: 'НАСТУПНЫ ПАДАРУНАК ПРАЗ',
    giftAllClaimed: 'УСЕ ПАДАРУНКІ АТРЫМАНЫ',
    gift1: 'МАЛЫ КЭШ', gift2: 'СЯРЭДНІ КЭШ', gift3: '×1.5 КЛІКІ 30 СЕК',
    gift4: 'ВЯЛІКІ КЭШ', gift5: '−25% КОЛА', gift6: 'БУЙНЫ КЭШ',
    gift7: '×2 КЛІКІ 45 СЕК', gift8: 'ВЯЛІКІ КЭШ+', gift9: '−50% КОЛА + КЭШ',
    gift10: 'МЕГА-ПРЫЗ',
upgrades: [
  { name: 'РАЗГОН V1', desc: '+1 ДА КЛІКУ' },
  { name: 'ДАКЛАДНЫ ТАП', desc: '+3 ДА КЛІКУ' },
  { name: 'НЕЙРАСУВЯЗЬ', desc: '+8 ДА КЛІКУ' },
  { name: 'ПЛАЗМЕННЫ ПАЛЕЦ', desc: '+20 ДА КЛІКУ' },
  { name: 'ІМПУЛЬС', desc: '+55 ДА КЛІКУ' },
  { name: 'УДАРНАЯ ХВАЛЯ', desc: '+150 ДА КЛІКУ' },
  { name: 'ЗОРКА', desc: '+400 ДА КЛІКУ' },
  { name: 'КАМЕТА', desc: '+1200 ДА КЛІКУ' },
  { name: 'ВОГНЕННЫ ВІХОР', desc: '+3500 ДА КЛІКУ' },
  { name: 'ЗЗЯННЕ', desc: '+10000 ДА КЛІКУ' },
  { name: 'МЕТЭОР', desc: '+30000 ДА КЛІКУ' },
  { name: 'КВАНТАВЫ ТАП', desc: '+90000 ДА КЛІКУ' },
  { name: 'ВІХОР', desc: '+260000 ДА КЛІКУ' },
  { name: 'УСЯВІДНАЕ ВОКА', desc: '+800000 ДА КЛІКУ' },
  { name: 'РЭЖЫМ БОГА', desc: '+2500000 ДА КЛІКУ' }
],
generators: [
  { name: 'ШКОЛЬНІК-ХАКЕР', desc: '+1 У СЕК' },
  { name: 'СТАРЫ ТЭЛЕФОН', desc: '+4 У СЕК' },
  { name: 'ВУЗЕЛ БОТНЕТА', desc: '+20 У СЕК' },
  { name: 'ХАТНІ ПК', desc: '+90 У СЕК' },
  { name: 'ГУЛЬНЯВАЯ СТАНЦЫЯ', desc: '+450 У СЕК' },
  { name: 'СЕРВЕРНАЯ ФЕРМА', desc: '+2200 У СЕК' },
  { name: 'ЗАВОД ДАДЗЕНЫХ', desc: '+11000 У СЕК' },
  { name: 'СПАДАРОЖНІК', desc: '+55000 У СЕК' },
  { name: 'КАСМІЧНАЯ СТАНЦЫЯ', desc: '+280000 У СЕК' },
  { name: 'ТУМАННАСЦЬ', desc: '+1400000 У СЕК' },
  { name: 'ШІ-ЯДРО', desc: '+7000000 У СЕК' },
  { name: 'РЭАКТАР', desc: '+35000000 У СЕК' },
  { name: 'МАГІЧНЫ КРЫШТАЛЬ', desc: '+175000000 У СЕК' },
  { name: 'СФЕРА ДАЙСАНА', desc: '+900000000 У СЕК' },
  { name: 'ДВАЙНАЯ ЗОРКА', desc: '+4500000000 У СЕК' }
]
  },
  de: {
    pageTitle: 'NEON NEXUS KERNÜBERLASTUNG',
    loadingText: 'LÄDT...', loadingDone: 'BEREIT!',
    introTitle: 'NEON NEXUS', introSubtitle: 'KERNÜBERLASTUNG', introPresents: 'PRÄSENTIERT',
    title: 'NEON NEXUS', subtitle: 'KERNÜBERLASTUNG',
    energyLabel: 'KERNENERGIE', cpsLabel: 'ENERGIE PRO SEK', cpcLabel: 'PRO KLICK',
    levelLabel: 'LEVEL', xpSuffix: 'EP', giftLabel: 'GESCHENKE',
    tabUpgrades: 'MODULE', tabGenerators: 'SERVER', tabGames: 'MINISPIELE',
    tabAchievements: 'ERFOLGE',
    tabRebirth: 'WIEDERGEBURT', tabProfile: 'PROFIL',
    settings: 'EINSTELLUNGEN', language: 'SPRACHE', soundOn: 'TON',
    sfxVolume: 'EFFEKTLAUTSTÄRKE', musicVolume: 'MUSIKLAUTSTÄRKE',
    close: 'SCHLIESSEN', bought: 'GEKAUFT', notEnough: 'NICHT GENUG ENERGIE',
    levelUp: 'LEVEL AUFGESTIEGEN', giftReceived: 'GESCHENK',
    needLevel: 'BENÖTIGT LVL', max: 'MAX',
    gameMemoryName: 'SPEICHER-HACK', gameMemoryDesc: 'Merke und wiederhole den Code',
    gameTapName: 'CPU-ÜBERLASTUNG', gameTapDesc: 'Max. Klicks in 10 Sek',
    gameColorsName: 'PORTSIGNALE', gameColorsDesc: 'Wiederhole die Portsignale',
    gamePairsName: 'DEFRAGMENTIERUNG', gamePairsDesc: 'Finde gepaarte Datenblöcke',
    gameChangesName: 'NETZWERK-EINBRUCH', gameChangesDesc: 'Erkenne Knotenänderungen',
    gameSumName: 'CODE-ENTSCHLÜSSELUNG', gameSumDesc: 'Setze den Schlüssel zusammen',
    gameMinesName: 'MINENFELD', gameMinesDesc: 'Öffne Zellen, vermeide Minen',
    rewardPerSymbol: 'PRO SYMBOL', rewardPerTap: 'PRO KLICK',
    rewardPerPair: 'PRO PAAR', rewardPerTask: 'PRO AUFGABE',
    rewardPerStep: 'PRO SCHRITT', rewardPerCell: 'PRO ZELLE',
    time25: '25 SEK', time10: '10 SEK', time20: '20 SEK',
    time30: '30 SEK', time40: '40 SEK', time45: '45 SEK',
    exit: 'BEENDEN', start: 'START', tap: 'KLICK',
    gameOver: 'SPIEL VORBEI', score: 'PUNKTE', total: 'GESAMT',
    timeOut: 'ZEIT ABGELAUFEN', accessDenied: 'ZUGRIFF VERWEIGERT',
    memorySuccess: 'HACK ERFOLGREICH', tapResult: 'ERGEBNIS', clicks: 'KLICKS',
    available: 'VERFÜGBAR', cooldown: 'ABKLINGZEIT', play: 'SPIELEN', cancel: 'ZURÜCK',
    reward: 'BELOHNUNG', timeLimit: 'ZEIT',
    gameRulesMemory: 'Merke dir die Symbolfolge und wiederhole sie. Fehler — Spiel vorbei.',
    gameRulesTap: 'Klicke so schnell wie möglich! Jeder Klick gibt Energie. Ziel — maximale Klicks.',
    gameRulesColors: 'Portsignale blinken nacheinander. Wiederhole durch Tippen auf dieselben Ports.',
    gameRulesPairs: 'Öffne 4×4 Zellen und finde 8 Paare. Jedes Paar gibt Punkte.',
    gameRulesChanges: 'Merke dir Symbolpositionen. Dann ändern sich 1–3. Tippe die geänderten an.',
    gameRulesSum: '4 Zahlen und ein Ziel. Tippe zwei, die das Ziel ergeben.',
    gameRulesMines: 'Öffne Zellen. Jede sichere +1. Du kannst jederzeit NEHMEN. Mine — Rundenpunkte verbrennen.',
    cooldownReady: 'SPIEL VERFÜGBAR', autoClickerWarn: 'VERDÄCHTIGE AKTIVITÄT',
    resetProgress: 'FORTSCHRITT ZURÜCKSETZEN', resetConfirmTitle: 'FORTSCHRITT ZURÜCKSETZEN',
    resetConfirmText: 'Der gesamte Fortschritt geht verloren. Diese Aktion kann nicht rückgängig gemacht werden.',
    resetConfirmYes: 'JA, ZURÜCKSETZEN', resetConfirmNo: 'ABBRECHEN',
    resetDone: 'FORTSCHRITT ZURÜCKGESETZT', achUnlocked: 'ERFOLG FREIGESCHALTET',
    rbTitle: 'WIEDERGEBURT',
    rbDesc: 'Setze den gesamten Fortschritt zurück, um einen permanenten Bonus auf die Energieverdienstrate zu erhalten.',
    rbRequires: 'ERFORDERT', rbReward: 'BELOHNUNG', rbBonus: 'AKTUELLER BONUS',
    rbTimes: 'WIEDERGEBURTEN', rbButton: 'WIEDERGEBOREN WERDEN',
    rbNotEnough: 'NICHT GENUG ENERGIE FÜR DIE WIEDERGEBURT',
    rbConfirmTitle: 'WIEDERGEBOREN WERDEN',
    rbConfirmText: 'Der aktuelle Fortschritt wird zurückgesetzt (außer Wiedergeburten und Erfolge). Du erhältst einen CPS-Bonus.',
    rbConfirmYes: 'JA, WIEDERGEBOREN', rbDone: 'WIEDERGEBURT ABGESCHLOSSEN',
    rbNextBonus: 'NÄCHSTER BONUS',
    profileTotalClicks: 'KLICKS INSGESAMT', profileTotalUpgrades: 'UPGRADES INSGESAMT',
    profileTotalXP: 'GESAMT-EP', profileTotalEnergy: 'GESAMTENERGIE',
    profilePlaytime: 'SPIELZEIT', profileRebirths: 'WIEDERGEBURTEN',
    profileAchievements: 'ERFOLGE', profileGamesPlayed: 'GESPIELTE SPIELE',
    profileBestLevel: 'BESTES LEVEL', profileCurrentLevel: 'AKTUELLES LEVEL',
    profileCurrentEnergy: 'AKTUELLE ENERGIE',
    musicTitle: 'MUSIK', themesTitle: 'THEMEN', generalTitle: 'ALLGEMEIN',
    buy: 'KAUFEN', selected: 'AUSGEWÄHLT', select: 'AUSWÄHLEN',
    colorsWatch: 'BEOBACHTE...', colorsRepeat: 'WIEDERHOLE', colorsSuccess: 'SIGNAL EMPFANGEN',
    pairsFound: 'PAARE GEFUNDEN', pairsAll: 'ALLE PAARE GEFUNDEN',
    changesLook: 'MERKE', changesFind: 'WAS HAT SICH GEÄNDERT',
    changesRound: 'RUNDE', changesGood: 'RICHTIG', changesBad: 'FALSCH',
    sumTarget: 'ZIEL', sumCurrent: 'AKTUELLE SUMME', sumGood: 'SCHLÜSSEL', sumBad: 'FALSCH',
    sumSolved: 'GELÖST', sumNewTask: 'NEUE AUFGABE',
    minesRound: 'RUNDE', minesTake: 'NEHMEN', minesContinue: 'WEITER',
    minesBoom: 'MINE', minesSafe: 'SICHER', minesTotal: 'GESAMT',
    wheelTitle: 'DATENGENERATOR',
    wheelSpin: 'DREHEN', wheelReady: 'BEREIT',
    wheelCooldown: 'NÄCHSTE GENERATION IN',
    wheelPrize: 'DU BEKOMMST', wheelResultEnergy: 'ENERGIE',
    wheelResult30: '30 SEK EINKOMMEN', wheelResult60: '60 SEK EINKOMMEN',
    wheelResult120: '2 MIN EINKOMMEN', wheelResultJackpot: 'JACKPOT 10 MIN EINKOMMEN',
    wheelResultNothing: 'LEER', wheelClaimed: 'BELOHNUNG ERHALTEN',
    wheelLabel500: '500', wheelLabel1K: '1K', wheelLabel25K: '2,5K', wheelLabel5K: '5K',
    wheelLabel30: '×30', wheelLabel60: '×60', wheelLabel120: '×2M', wheelLabelJackpot: 'JACKPOT',
    giftPanelTitle: 'SPIELZEIT-GESCHENKE',
    giftPanelSub: 'EINS NACH DEM ANDER, WARTE AUF TIMER',
    giftStatusLocked: 'GESPERRT', giftStatusReady: 'NEHMEN',
    giftStatusClaimed: 'ERHALTEN', giftStatusWaiting: 'WARTEN',
    giftClaimedToast: 'GESCHENK ERHALTEN',
    giftNextToast: 'NÄCHSTES GESCHENK IN',
    giftAllClaimed: 'ALLE GESCHENKE ERHALTEN',
    gift1: 'KLEINES GELD', gift2: 'MITTLERES GELD', gift3: '×1,5 KLICKS 30 SEK',
    gift4: 'GROSSES GELD', gift5: '−25% RAD', gift6: 'RIESIGES GELD',
    gift7: '×2 KLICKS 45 SEK', gift8: 'GROSSES GELD+', gift9: '−50% RAD + GELD',
    gift10: 'MEGA-PREIS',
upgrades: [
  { name: 'ÜBERTAKTUNG V1', desc: '+1 PRO KLICK' },
  { name: 'PRÄZISER TIPP', desc: '+3 PRO KLICK' },
  { name: 'NEURALVERBINDUNG', desc: '+8 PRO KLICK' },
  { name: 'PLASMAFINGER', desc: '+20 PRO KLICK' },
  { name: 'IMPULS', desc: '+55 PRO KLICK' },
  { name: 'SCHOCKWELLE', desc: '+150 PRO KLICK' },
  { name: 'STERN', desc: '+400 PRO KLICK' },
  { name: 'KOMET', desc: '+1200 PRO KLICK' },
  { name: 'FEUERWIRBEL', desc: '+3500 PRO KLICK' },
  { name: 'GLÜHEN', desc: '+10000 PRO KLICK' },
  { name: 'METEOR', desc: '+30000 PRO KLICK' },
  { name: 'QUANTENTIPP', desc: '+90000 PRO KLICK' },
  { name: 'WIRBEL', desc: '+260000 PRO KLICK' },
  { name: 'ALLSEHENDES AUGE', desc: '+800000 PRO KLICK' },
  { name: 'GOTTMODUS', desc: '+2500000 PRO KLICK' }
],
generators: [
  { name: 'SKRIPT-KIDDIE', desc: '+1 PRO SEK' },
  { name: 'ALTES HANDY', desc: '+4 PRO SEK' },
  { name: 'BOTNETZ-KNOTEN', desc: '+20 PRO SEK' },
  { name: 'HEIM-PC', desc: '+90 PRO SEK' },
  { name: 'SPIELKONSOLE', desc: '+450 PRO SEK' },
  { name: 'SERVERFARM', desc: '+2200 PRO SEK' },
  { name: 'DATENFABRIK', desc: '+11000 PRO SEK' },
  { name: 'SATELLIT', desc: '+55000 PRO SEK' },
  { name: 'RAUMSTATION', desc: '+280000 PRO SEK' },
  { name: 'NEBEL', desc: '+1400000 PRO SEK' },
  { name: 'KI-KERN', desc: '+7000000 PRO SEK' },
  { name: 'REAKTOR', desc: '+35000000 PRO SEK' },
  { name: 'MAGISCHER KRISTALL', desc: '+175000000 PRO SEK' },
  { name: 'DYSON-SPHÄRE', desc: '+900000000 PRO SEK' },
  { name: 'DOPPELSTERN', desc: '+4500000000 PRO SEK' }
]
  },
  tr: {
    pageTitle: 'NEON NEXUS ÇEKİRDEK AŞIRI YÜK',
    loadingText: 'YÜKLENİYOR...', loadingDone: 'HAZIR!',
    introTitle: 'NEON NEXUS', introSubtitle: 'ÇEKİRDEK AŞIRI YÜK', introPresents: 'SUNUYOR',
    title: 'NEON NEXUS', subtitle: 'ÇEKİRDEK AŞIRI YÜK',
    energyLabel: 'ÇEKİRDEK ENERJİSİ', cpsLabel: 'SANİYEDE ENERJİ', cpcLabel: 'TIK BAŞINA',
    levelLabel: 'SEVİYE', xpSuffix: 'TP', giftLabel: 'HEDİYELER',
    tabUpgrades: 'MODÜLLER', tabGenerators: 'SUNUCULAR', tabGames: 'MİNİ OYUNLAR',
    tabAchievements: 'BAŞARILAR',
    tabRebirth: 'YENİDEN DOĞUŞ', tabProfile: 'PROFİL',
    settings: 'AYARLAR', language: 'DİL', soundOn: 'SES',
    sfxVolume: 'SES EFEKTİ', musicVolume: 'MÜZİK SESİ',
    close: 'KAPAT', bought: 'SATIN ALINDI', notEnough: 'YETERLİ ENERJİ YOK',
    levelUp: 'SEVİYE ATLADIN', giftReceived: 'HEDİYE',
    needLevel: 'SEVİYE GEREKLİ', max: 'MAKS',
    gameMemoryName: 'HAFIZA HACK', gameMemoryDesc: 'Kodu hatırla ve tekrarla',
    gameTapName: 'CPU AŞIRI YÜK', gameTapDesc: '10 saniyede maksimum tık',
    gameColorsName: 'PORT SİNYALLERİ', gameColorsDesc: 'Port sinyallerini tekrarla',
    gamePairsName: 'PARÇALARA AYIRMA', gamePairsDesc: 'Eşleşen veri bloklarını bul',
    gameChangesName: 'AĞ İHLALİ', gameChangesDesc: 'Düğüm değişikliklerini fark et',
    gameSumName: 'KOD ÇÖZME', gameSumDesc: 'Parçalardan anahtarı topla',
    gameMinesName: 'MAYIN TARLASI', gameMinesDesc: 'Hücreleri aç, mayına basma',
    rewardPerSymbol: 'SEMBOL BAŞINA', rewardPerTap: 'TIK BAŞINA',
    rewardPerPair: 'ÇİFT BAŞINA', rewardPerTask: 'GÖREV BAŞINA',
    rewardPerStep: 'ADIM BAŞINA', rewardPerCell: 'HÜCRE BAŞINA',
    time25: '25 SN', time10: '10 SN', time20: '20 SN',
    time30: '30 SN', time40: '40 SN', time45: '45 SN',
    exit: 'ÇIKIŞ', start: 'BAŞLAT', tap: 'TIKLA',
    gameOver: 'OYUN BİTTİ', score: 'SKOR', total: 'TOPLAM',
    timeOut: 'SÜRE BİTTİ', accessDenied: 'ERİŞİM REDDEDİLDİ',
    memorySuccess: 'HACK BAŞARILI', tapResult: 'SONUÇ', clicks: 'TIK',
    available: 'MEVCUT', cooldown: 'BEKLEME', play: 'OYNA', cancel: 'GERİ',
    reward: 'ÖDÜL', timeLimit: 'SÜRE',
    gameRulesMemory: 'Sembol sırasını hatırla ve tekrarla. Hata — oyun biter.',
    gameRulesTap: 'Olabildiğince hızlı tıkla! Her tık enerji verir. Hedef — maksimum tık.',
    gameRulesColors: 'Port sinyalleri sırayla yanıp söner. Aynı portlara dokunarak tekrarla.',
    gameRulesPairs: '4×4 hücre aç ve 8 çift bul. Her çift puan verir.',
    gameRulesChanges: 'Sembol konumlarını hatırla. Sonra 1–3 tanesi değişir. Değişenlere dokun.',
    gameRulesSum: '4 sayı ve bir hedef. Hedefe ulaşan iki sayıya dokun.',
    gameRulesMines: 'Hücreleri aç. Her güvenli +1. İstediğin an ALabilirsin. Mayın — tur puanları yanar.',
    cooldownReady: 'OYUN HAZIR', autoClickerWarn: 'ŞÜPHELİ ETKİNLİK',
    resetProgress: 'İLERLEMEYİ SIFIRLA', resetConfirmTitle: 'İLERLEMEYİ SIFIRLA',
    resetConfirmText: 'Tüm ilerleme kaybolacak. Bu işlem geri alınamaz.',
    resetConfirmYes: 'EVET, SIFIRLA', resetConfirmNo: 'İPTAL',
    resetDone: 'İLERLEME SIFIRLANDI', achUnlocked: 'BAŞARI AÇILDI',
    rbTitle: 'YENİDEN DOĞUŞ',
    rbDesc: 'Enerji kazanma hızına kalıcı bonus almak için tüm ilerlemeyi sıfırla.',
    rbRequires: 'GEREKLİ', rbReward: 'ÖDÜL', rbBonus: 'MEVCUT BONUS',
    rbTimes: 'YENİDEN DOĞUŞ', rbButton: 'YENİDEN DOĞ',
    rbNotEnough: 'YENİDEN DOĞMAK İÇİN YETERLİ ENERJİ YOK',
    rbConfirmTitle: 'YENİDEN DOĞ',
    rbConfirmText: 'Mevcut ilerleme sıfırlanacak (yeniden doğuş ve başarılar hariç). CPS bonusu alacaksın.',
    rbConfirmYes: 'EVET, YENİDEN DOĞ', rbDone: 'YENİDEN DOĞUŞ TAMAMLANDI',
    rbNextBonus: 'SONRAKİ BONUS',
    profileTotalClicks: 'TOPLAM TIK', profileTotalUpgrades: 'TOPLAM YÜKSELTME',
    profileTotalXP: 'TOPLAM TP', profileTotalEnergy: 'TOPLAM ENERJİ',
    profilePlaytime: 'OYUN SÜRESİ', profileRebirths: 'YENİDEN DOĞUŞ',
    profileAchievements: 'BAŞARILAR', profileGamesPlayed: 'OYNANAN OYUNLAR',
    profileBestLevel: 'EN İYİ SEVİYE', profileCurrentLevel: 'MEVCUT SEVİYE',
    profileCurrentEnergy: 'MEVCUT ENERJİ',
    musicTitle: 'MÜZİK', themesTitle: 'TEMALAR', generalTitle: 'GENEL',
    buy: 'SATIN AL', selected: 'SEÇİLDİ', select: 'SEÇ',
    colorsWatch: 'BAK...', colorsRepeat: 'TEKRARLA', colorsSuccess: 'SİNYAL ALINDI',
    pairsFound: 'ÇİFT BULUNDU', pairsAll: 'TÜM ÇİFTLER BULUNDU',
    changesLook: 'HATIRLA', changesFind: 'NE DEĞİŞTİ',
    changesRound: 'TUR', changesGood: 'DOĞRU', changesBad: 'YANLIŞ',
    sumTarget: 'HEDEF', sumCurrent: 'MEVCUT TOPLAM', sumGood: 'ANAHTAR BİRLEŞTİ', sumBad: 'YANLIŞ',
    sumSolved: 'ÇÖZÜLDÜ', sumNewTask: 'YENİ GÖREV',
    minesRound: 'TUR', minesTake: 'AL', minesContinue: 'DEVAM',
    minesBoom: 'MAYIN', minesSafe: 'GÜVENLİ', minesTotal: 'TOPLAM',
    wheelTitle: 'VERİ ÜRETİCİ',
    wheelSpin: 'ÇEVİR', wheelReady: 'HAZIR',
    wheelCooldown: 'SONRAKİ ÜRETİM',
    wheelPrize: 'KAZANDIN', wheelResultEnergy: 'ENERJİ',
    wheelResult30: '30 SN GELİR', wheelResult60: '60 SN GELİR',
    wheelResult120: '2 DK GELİR', wheelResultJackpot: 'JACKPOT 10 DK GELİR',
    wheelResultNothing: 'BOŞ', wheelClaimed: 'ÖDÜL ALINDI',
    wheelLabel500: '500', wheelLabel1K: '1B', wheelLabel25K: '2,5B', wheelLabel5K: '5B',
    wheelLabel30: '×30', wheelLabel60: '×60', wheelLabel120: '×2M', wheelLabelJackpot: 'JACKPOT',
    giftPanelTitle: 'ONLİNE HEDİYELER',
    giftPanelSub: 'BİRER BİRER AL, TİMERİ BEKLE',
    giftStatusLocked: 'KİLİTLİ', giftStatusReady: 'AL',
    giftStatusClaimed: 'ALINDI', giftStatusWaiting: 'BEKLE',
    giftClaimedToast: 'HEDİYE ALINDI',
    giftNextToast: 'SONRAKİ HEDİYE',
    giftAllClaimed: 'TÜM HEDİYELER ALINDI',
    gift1: 'KÜÇÜK NAKİT', gift2: 'ORTA NAKİT', gift3: '×1.5 TIK 30 SN',
    gift4: 'BÜYÜK NAKİT', gift5: '−25% ÇARK', gift6: 'DEV NAKİT',
    gift7: '×2 TIK 45 SN', gift8: 'BÜYÜK NAKİT+', gift9: '−50% ÇARK + NAKİT',
    gift10: 'MEGA ÖDÜL',
upgrades: [
  { name: 'HIZ AŞIMI V1', desc: 'TIK BAŞINA +1' },
  { name: 'HASSAS TIK', desc: 'TIK BAŞINA +3' },
  { name: 'SİNİR BAĞLANTISI', desc: 'TIK BAŞINA +8' },
  { name: 'PLAZMA PARMAK', desc: 'TIK BAŞINA +20' },
  { name: 'NABIZ', desc: 'TIK BAŞINA +55' },
  { name: 'ŞOK DALGASI', desc: 'TIK BAŞINA +150' },
  { name: 'YILDIZ', desc: 'TIK BAŞINA +400' },
  { name: 'KUYRUKLU YILDIZ', desc: 'TIK BAŞINA +1200' },
  { name: 'ATEŞ BURGACI', desc: 'TIK BAŞINA +3500' },
  { name: 'PARILTI', desc: 'TIK BAŞINA +10000' },
  { name: 'METEOR', desc: 'TIK BAŞINA +30000' },
  { name: 'KUANTUM TIK', desc: 'TIK BAŞINA +90000' },
  { name: 'BURGAÇ', desc: 'TIK BAŞINA +260000' },
  { name: 'HER ŞEYİ GÖREN GÖZ', desc: 'TIK BAŞINA +800000' },
  { name: 'TANRI MODU', desc: 'TIK BAŞINA +2500000' }
],
generators: [
  { name: 'SCRIPT KIDDIE', desc: 'SANİYEDE +1' },
  { name: 'ESKİ TELEFON', desc: 'SANİYEDE +4' },
  { name: 'BOTNET DÜĞÜMÜ', desc: 'SANİYEDE +20' },
  { name: 'EV BİLGİSAYARI', desc: 'SANİYEDE +90' },
  { name: 'OYUN İSTASYONU', desc: 'SANİYEDE +450' },
  { name: 'SUNUCU ÇİFTLİĞİ', desc: 'SANİYEDE +2200' },
  { name: 'VERİ FABRİKASI', desc: 'SANİYEDE +11000' },
  { name: 'UYDU', desc: 'SANİYEDE +55000' },
  { name: 'UZAY İSTASYONU', desc: 'SANİYEDE +280000' },
  { name: 'BULUTSU', desc: 'SANİYEDE +1400000' },
  { name: 'AI ÇEKİRDEK', desc: 'SANİYEDE +7000000' },
  { name: 'REAKTÖR', desc: 'SANİYEDE +35000000' },
  { name: 'SİHİRLİ KRİSTAL', desc: 'SANİYEDE +175000000' },
  { name: 'DYSON KÜRESİ', desc: 'SANİYEDE +900000000' },
  { name: 'ÇİFT YILDIZ', desc: 'SANİYEDE +4500000000' }
]
  },
  es: {
    pageTitle: 'NEON NEXUS SOBRECARGA DEL NÚCLEO',
    loadingText: 'CARGANDO...', loadingDone: '¡LISTO!',
    introTitle: 'NEON NEXUS', introSubtitle: 'SOBRECARGA DEL NÚCLEO', introPresents: 'PRESENTA',
    title: 'NEON NEXUS', subtitle: 'SOBRECARGA DEL NÚCLEO',
    energyLabel: 'ENERGÍA DEL NÚCLEO', cpsLabel: 'ENERGÍA POR SEG', cpcLabel: 'POR CLIC',
    levelLabel: 'NIVEL', xpSuffix: 'XP', giftLabel: 'REGALOS',
    tabUpgrades: 'MÓDULOS', tabGenerators: 'SERVIDORES', tabGames: 'MINIJUEGOS',
    tabAchievements: 'LOGROS',
    tabRebirth: 'RENACER', tabProfile: 'PERFIL',
    settings: 'AJUSTES', language: 'IDIOMA', soundOn: 'SONIDO',
    sfxVolume: 'VOLUMEN EFECTOS', musicVolume: 'VOLUMEN MÚSICA',
    close: 'CERRAR', bought: 'COMPRADO', notEnough: 'ENERGÍA INSUFICIENTE',
    levelUp: 'NIVEL SUBIDO', giftReceived: 'REGALO',
    needLevel: 'NIVEL REQUERIDO', max: 'MÁX',
    gameMemoryName: 'HACKEO DE MEMORIA', gameMemoryDesc: 'Recuerda y repite el código',
    gameTapName: 'SOBRECARGA CPU', gameTapDesc: 'Máx clics en 10 seg',
    gameColorsName: 'SEÑALES DE PUERTO', gameColorsDesc: 'Repite las señales',
    gamePairsName: 'DESFRAGMENTACIÓN', gamePairsDesc: 'Encuentra bloques pareados',
    gameChangesName: 'BRECHA DE RED', gameChangesDesc: 'Detecta cambios del nodo',
    gameSumName: 'DESCIFRADO DE CÓDIGO', gameSumDesc: 'Ensambla la clave',
    gameMinesName: 'CAMPO MINADO', gameMinesDesc: 'Abre celdas, evita minas',
    rewardPerSymbol: 'POR SÍMBOLO', rewardPerTap: 'POR CLIC',
    rewardPerPair: 'POR PAR', rewardPerTask: 'POR TAREA',
    rewardPerStep: 'POR PASO', rewardPerCell: 'POR CELDA',
    time25: '25 SEG', time10: '10 SEG', time20: '20 SEG',
    time30: '30 SEG', time40: '40 SEG', time45: '45 SEG',
    exit: 'SALIR', start: 'INICIAR', tap: 'TOCA',
    gameOver: 'JUEGO TERMINADO', score: 'PUNTOS', total: 'TOTAL',
    timeOut: 'TIEMPO AGOTADO', accessDenied: 'ACCESO DENEGADO',
    memorySuccess: 'HACKEO EXITOSO', tapResult: 'RESULTADO', clicks: 'TOQUES',
    available: 'DISPONIBLE', cooldown: 'ENFRIAMIENTO', play: 'JUGAR', cancel: 'ATRÁS',
    reward: 'RECOMPENSA', timeLimit: 'TIEMPO',
    gameRulesMemory: 'Recuerda la secuencia de símbolos y repítela. Error — fin del juego.',
    gameRulesTap: '¡Toca lo más rápido que puedas! Cada toque da energía. Meta — máximo de toques.',
    gameRulesColors: 'Las señales de puerto parpadean en secuencia. Repite tocando los mismos puertos.',
    gameRulesPairs: 'Abre celdas 4×4 y encuentra 8 pares. Cada par da puntos.',
    gameRulesChanges: 'Recuerda posiciones. Luego 1–3 cambian. Toca las cambiadas.',
    gameRulesSum: '4 números y un objetivo. Toca dos que sumen el objetivo.',
    gameRulesMines: 'Abre celdas. Cada segura +1. Puedes TOMAR en cualquier momento. Mina — puntos de ronda se queman.',
    cooldownReady: 'JUEGO DISPONIBLE', autoClickerWarn: 'ACTIVIDAD SOSPECHOSA',
    resetProgress: 'REINICIAR PROGRESO', resetConfirmTitle: 'REINICIAR PROGRESO',
    resetConfirmText: 'Todo el progreso se perderá. Esta acción no se puede deshacer.',
    resetConfirmYes: 'SÍ, REINICIAR', resetConfirmNo: 'CANCELAR',
    resetDone: 'PROGRESO REINICIADO', achUnlocked: 'LOGRO DESBLOQUEADO',
    rbTitle: 'RENACER',
    rbDesc: 'Reinicia todo el progreso para obtener un bonus permanente a la velocidad de ganancia de energía.',
    rbRequires: 'REQUIERE', rbReward: 'RECOMPENSA', rbBonus: 'BONUS ACTUAL',
    rbTimes: 'RENACIMIENTOS', rbButton: 'RENACER',
    rbNotEnough: 'ENERGÍA INSUFICIENTE PARA RENACER',
    rbConfirmTitle: 'RENACER',
    rbConfirmText: 'El progreso actual se reiniciará (excepto renacimientos y logros). Obtendrás un bonus de CPS.',
    rbConfirmYes: 'SÍ, RENACER', rbDone: 'RENACIMIENTO COMPLETADO',
    rbNextBonus: 'SIGUIENTE BONUS',
    profileTotalClicks: 'CLICS TOTALES', profileTotalUpgrades: 'MEJORAS TOTALES',
    profileTotalXP: 'XP TOTAL', profileTotalEnergy: 'ENERGÍA TOTAL',
    profilePlaytime: 'TIEMPO DE JUEGO', profileRebirths: 'RENACIMIENTOS',
    profileAchievements: 'LOGROS', profileGamesPlayed: 'JUEGOS JUGADOS',
    profileBestLevel: 'MEJOR NIVEL', profileCurrentLevel: 'NIVEL ACTUAL',
    profileCurrentEnergy: 'ENERGÍA ACTUAL',
    musicTitle: 'MÚSICA', themesTitle: 'TEMAS', generalTitle: 'GENERAL',
    buy: 'COMPRAR', selected: 'SELECCIONADO', select: 'SELECCIONAR',
    colorsWatch: 'MIRA...', colorsRepeat: 'REPITE', colorsSuccess: 'SEÑAL RECIBIDA',
    pairsFound: 'PARES ENCONTRADOS', pairsAll: 'TODOS LOS PARES ENCONTRADOS',
    changesLook: 'RECUERDA', changesFind: 'QUÉ CAMBIÓ',
    changesRound: 'RONDA', changesGood: 'CORRECTO', changesBad: 'ERROR',
    sumTarget: 'OBJETIVO', sumCurrent: 'SUMA ACTUAL', sumGood: 'CLAVE ENSAMBLADA', sumBad: 'INCORRECTO',
    sumSolved: 'RESUELTO', sumNewTask: 'NUEVA TAREA',
    minesRound: 'RONDA', minesTake: 'TOMAR', minesContinue: 'CONTINUAR',
    minesBoom: 'MINA', minesSafe: 'SEGURO', minesTotal: 'TOTAL',
    wheelTitle: 'GENERADOR DE DATOS',
    wheelSpin: 'GIRAR', wheelReady: 'LISTO',
    wheelCooldown: 'PRÓXIMA GENERACIÓN EN',
    wheelPrize: 'OBTUVISTE', wheelResultEnergy: 'ENERGÍA',
    wheelResult30: '30 SEG INGRESO', wheelResult60: '60 SEG INGRESO',
    wheelResult120: '2 MIN INGRESO', wheelResultJackpot: 'JACKPOT 10 MIN INGRESO',
    wheelResultNothing: 'VACÍO', wheelClaimed: 'RECOMPENSA RECLAMADA',
    wheelLabel500: '500', wheelLabel1K: '1K', wheelLabel25K: '2.5K', wheelLabel5K: '5K',
    wheelLabel30: '×30', wheelLabel60: '×60', wheelLabel120: '×2M', wheelLabelJackpot: 'JACKPOT',
    giftPanelTitle: 'REGALOS POR CONEXIÓN',
    giftPanelSub: 'RECLAMA UNO A UNO, ESPERA EL TIMER',
    giftStatusLocked: 'BLOQUEADO', giftStatusReady: 'RECLAMAR',
    giftStatusClaimed: 'RECLAMADO', giftStatusWaiting: 'ESPERA',
    giftClaimedToast: 'REGALO RECIBIDO',
    giftNextToast: 'SIGUIENTE REGALO EN',
    giftAllClaimed: 'TODOS LOS REGALOS RECLAMADOS',
    gift1: 'EFECTIVO PEQUEÑO', gift2: 'EFECTIVO MEDIO', gift3: '×1.5 CLICS 30 SEG',
    gift4: 'EFECTIVO GRANDE', gift5: '−25% RUEDA', gift6: 'EFECTIVO ENORME',
    gift7: '×2 CLICS 45 SEG', gift8: 'EFECTIVO GRANDE+', gift9: '−50% RUEDA + EFECTIVO',
    gift10: 'MEGA PREMIO',
upgrades: [
  { name: 'OVERCLOCK V1', desc: '+1 POR CLIC' },
  { name: 'TOQUE PRECISO', desc: '+3 POR CLIC' },
  { name: 'ENLACE NEURAL', desc: '+8 POR CLIC' },
  { name: 'DEDO DE PLASMA', desc: '+20 POR CLIC' },
  { name: 'PULSO', desc: '+55 POR CLIC' },
  { name: 'ONDA DE CHOQUE', desc: '+150 POR CLIC' },
  { name: 'ESTRELLA', desc: '+400 POR CLIC' },
  { name: 'COMETA', desc: '+1200 POR CLIC' },
  { name: 'REMOLINO DE FUEGO', desc: '+3500 POR CLIC' },
  { name: 'RESPLANDOR', desc: '+10000 POR CLIC' },
  { name: 'METEORO', desc: '+30000 POR CLIC' },
  { name: 'TOQUE CUÁNTICO', desc: '+90000 POR CLIC' },
  { name: 'VÓRTICE', desc: '+260000 POR CLIC' },
  { name: 'OJO QUE TODO LO VE', desc: '+800000 POR CLIC' },
  { name: 'MODO DIOS', desc: '+2500000 POR CLIC' }
],
generators: [
  { name: 'SCRIPT KIDDIE', desc: '+1 POR SEG' },
  { name: 'TELÉFONO VIEJO', desc: '+4 POR SEG' },
  { name: 'NODO BOTNET', desc: '+20 POR SEG' },
  { name: 'PC CASERO', desc: '+90 POR SEG' },
  { name: 'CONSOLA DE JUEGO', desc: '+450 POR SEG' },
  { name: 'GRANJA DE SERVIDORES', desc: '+2200 POR SEG' },
  { name: 'FÁBRICA DE DATOS', desc: '+11000 POR SEG' },
  { name: 'SATÉLITE', desc: '+55000 POR SEG' },
  { name: 'ESTACIÓN ESPACIAL', desc: '+280000 POR SEG' },
  { name: 'NEBULOSA', desc: '+1400000 POR SEG' },
  { name: 'NÚCLEO IA', desc: '+7000000 POR SEG' },
  { name: 'REACTOR', desc: '+35000000 POR SEG' },
  { name: 'CRISTAL MÁGICO', desc: '+175000000 POR SEG' },
  { name: 'ESFERA DE DYSON', desc: '+900000000 POR SEG' },
  { name: 'ESTRELLA BINARIA', desc: '+4500000000 POR SEG' }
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
  const titlePart = tr.title || TRANSLATIONS.ru.title || 'НЕОН НЕКСУС';
  const subtitlePart = tr.subtitle || TRANSLATIONS.ru.subtitle || 'ПЕРЕГРУЗКА ЯДРА';
  const fullTitle = `${titlePart} ${subtitlePart}`;
  if (document.title !== fullTitle) {
    document.title = fullTitle;
    console.log('%c[ЯЗЫК] Заголовок страницы →', 'color:#00f3ff', fullTitle);
  }
}
updatePageTitle();

function saveGame(force = false) {
  const data = {
    energy: state.energy, level: state.level, xp: state.xp, xpNeeded: state.xpNeeded,
    ups: state.ups, gens: state.gens, stats: state.stats,
    settings: {
      sfxVolume: state.settings.sfxVolume, musicVolume: state.settings.musicVolume,
      soundEnabled: state.settings.soundEnabled, currentTrack: state.settings.currentTrack,
      currentTheme: state.settings.currentTheme, lastWheelSpin: state.settings.lastWheelSpin || 0,
      giftIndex: state.settings.giftIndex || 0, giftTimer: state.settings.giftTimer || 0
    },
    gameCooldowns: state.gameCooldowns, meta: state.meta, clickBoost: state.clickBoost
  };
  try {
    localStorage.setItem(SAVE_KEY, JSON.stringify(data));
    localStorage.setItem('neon_lang', currentLang);
  } catch (e) {
    console.warn('[СОХРАНЕНИЕ] Не удалось сохранить прогресс локально:', e);
  }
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
  delete state.lastGift;
  if (!state.settings) state.settings = {};
  if (state.settings.sfxVolume === undefined) state.settings.sfxVolume = 0.6;
  if (state.settings.musicVolume === undefined) state.settings.musicVolume = 0.4;
  if (state.settings.soundEnabled === undefined) state.settings.soundEnabled = true;
  if (!state.settings.currentTrack) state.settings.currentTrack = 'track1';
  if (!state.settings.currentTheme) state.settings.currentTheme = 'neon-blue';
  if (state.settings.lastWheelSpin === undefined) state.settings.lastWheelSpin = 0;
  if (state.settings.giftIndex === undefined) state.settings.giftIndex = 0;
  if (state.settings.giftTimer === undefined) state.settings.giftTimer = 0;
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
  // Удаляем устаревший simon, если он был в сохранении
  if (state.gameCooldowns.simon !== undefined) delete state.gameCooldowns.simon;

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
// ПРИМЕНЕНИЕ ЯЗЫКА
// ============================================================
function applyLanguage() {
  document.querySelectorAll('[data-i18n]').forEach(el => {
    const key = el.dataset.i18n;
    if (key === 'title') {
      el.innerHTML = `${t('title')}<span data-i18n="subtitle">${t('subtitle')}</span>`;
    } else if (key === 'subtitle') {
      // пропускаем — уже внутри title
    } else {
      el.textContent = t(key);
    }
  });
  const xpTextEl = document.getElementById('xp-text');
  if (xpTextEl) xpTextEl.textContent = `${Math.floor(state.xp)} / ${state.xpNeeded} ${t('xpSuffix')}`;
  document.querySelectorAll('.nav-item[data-i18n]').forEach(el => { el.textContent = t(el.dataset.i18n); });
  document.documentElement.lang = currentLang || 'ru';

  updatePageTitle();

  // Не трогаем UI, пока игра не запущена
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
  if (tabs[1]) tabs[1].textContent = '🎵 ' + t('musicTitle');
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
// СТРЕЛКИ ПРОКРУТКИ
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
  if (!DeviceInfo.isLowEnd) {
    const mo = new MutationObserver(updateHints);
    mo.observe(scroller, { childList: true, subtree: true });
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
    console.log('%c[ИГРА] ▶ initGame()', 'color:#00f3ff;font-weight:bold');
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
    renderContent();
    updateUI();
    applyLanguage();
    startTimers();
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
      // === В mainLoopInterval (пассивка) ===
      const cps = getCPS();
      if (cps > 0) {
        addEnergy(cps * deltaSec);
        // Пассивный XP: тоже логарифмический, но очень слабый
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
    saveInterval = setInterval(() => { if (!isGamePaused()) saveGame(); }, SAVE_INTERVAL);

    setupVisibilityHandlers();
    updateWheelBtn();
    console.log('%c[ИГРА] ✔ initGame() завершён', 'color:#0aff60');
  } catch (err) {
    console.error('[ИГРА] ✖ Ошибка в initGame:', err);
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
  saveGame(true);
}
function handleVisibilityResume() {
  if (!isPausedByVisibility) return;
  isPausedByVisibility = false;
  lastRealTime = performance.now();
  AudioEngine.unpause();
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
  window.addEventListener('pagehide', () => saveGame(true));
  window.addEventListener('beforeunload', () => saveGame(true));
}

// ============================================================
// ТАЙМЕРЫ (в т.ч. подарки)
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
          showToast(`🎁 ${t('giftStatusReady')}!`, 'gift');
        }
      }
    }
    updateGiftUI();
    if (giftPanelTimer && document.getElementById('gift-panel')) updateGiftPanelTimers();

    if (now - lastGiftSave > (DeviceInfo.isMobile ? 15000 : 10000)) {
      lastGiftSave = now;
      saveGame();
    }
  }, DeviceInfo.isMobile ? 500 : 250);
}

function updateGiftUI() {
  const timerEl = document.getElementById('gift-timer');
  const box = document.querySelector('.gift-box');
  if (!timerEl) return;
  const s = state.settings;
  const idx = s.giftIndex || 0;
  if (idx >= GIFT_COUNT) {
    timerEl.textContent = `${GIFT_COUNT} / ${GIFT_COUNT}`;
  } else {
    const need = giftIntervalMinutes(idx) * 60;
    const left = Math.max(0, need - (s.giftTimer || 0));
    timerEl.textContent = `${idx} / ${GIFT_COUNT} · ${formatTime(left * 1000)}`;
  }
  if (box && !box._giftClickBound) {
    box._giftClickBound = true;
    box.style.cursor = 'pointer';
    box.addEventListener('click', openGiftPanel);
  }
}

// ============================================================
// ПОПАП ПОДАРКОВ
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
      <h2>🎁 ${t('giftPanelTitle')}</h2>
      <div class="gift-modal-sub">${t('giftPanelSub')}</div>
      <div class="gift-grid" id="gift-grid"></div>
      <button class="close-modal-btn" id="gift-close">${t('close')}</button>
    </div>
  `;
  root.appendChild(overlay);
  renderGiftPanel();
  document.getElementById('gift-close').onclick = closeGiftPanel;
  giftPanelTimer = setInterval(() => {
    if (!document.getElementById('gift-panel')) { clearInterval(giftPanelTimer); giftPanelTimer = null; return; }
    updateGiftPanelTimers();
  }, DeviceInfo.isMobile ? 700 : 500);
}

function closeGiftPanel() {
  const el = document.getElementById('gift-panel');
  if (el) el.remove();
  if (giftPanelTimer) { clearInterval(giftPanelTimer); giftPanelTimer = null; }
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
  delete s._giftNotifiedForIndex;
  state.meta.totalGifts = (state.meta.totalGifts || 0) + 1;
  AudioEngine.gift();
  checkAchievements();
  showToast(`🎁 ${t('giftClaimedToast')}: ${t(def.key)}`, 'gift');
  renderGiftPanel();
  updateGiftUI();
  saveGame(true);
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
    showToast(`+${formatNum(amount)} ⚡`, 'success');
  } else if (def.type === 'clickBoost') {
    state.clickBoost.multiplier = def.clickMult;
    state.clickBoost.endsAt = gameTime + def.dur * 1000;
    showToast(`⚡ ×${def.clickMult} ${def.dur} ${t('time25').slice(-3)}`, 'success');
  } else if (def.type === 'wheelCut') {
    applyWheelCut(def.cut);
    showToast(`🎡 −${Math.round(def.cut * 100)}%`, 'success');
    updateWheelBtn();
  } else if (def.type === 'wheelCombo') {
    applyWheelCut(def.cut);
    const amount = Math.floor(unit * def.mult);
    addEnergy(amount);
    showToast(`🎡 −${Math.round(def.cut * 100)}% + ⚡${formatNum(amount)}`, 'success');
    updateWheelBtn();
  } else if (def.type === 'mega') {
    const amount = Math.floor(unit * def.mult);
    addEnergy(amount);
    state.clickBoost.multiplier = def.clickMult;
    state.clickBoost.endsAt = gameTime + def.dur * 1000;
    showToast(`👑 +${formatNum(amount)} ⚡ ×${def.clickMult}`, 'success');
  }
  updateUI();
}

// ============================================================
// КНОПКА КОЛЕСА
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
  const root = document.getElementById('modal-root');
  const overlay = document.createElement('div');
  overlay.className = 'modal-overlay';
  let spinning = false;
  function closeOverlay() {
    AudioEngine.stopWheelSpin();
    overlay.remove();
    }
  overlay.onclick = (e) => { if (e.target !== overlay) return; if (spinning) return; closeOverlay(); };

  const wheelModal = document.createElement('div');
  wheelModal.className = 'wheel-modal';
  wheelModal.innerHTML = `
    <h2>🎡 ${t('wheelTitle')}</h2>
    <div class="wheel-wrapper">
      <div class="wheel-pointer">▼</div>
      <div class="wheel-disc" id="wheelDisc">
        <div class="wheel-center"><div class="wheel-center-icon">⚛️</div></div>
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
    { label: t('wheelLabel500'),      color: '#0088cc', energy: 500,  weight: 22 },
    { label: t('wheelLabel1K'),       color: '#00aa88', energy: 1000, weight: 20 },
    { label: t('wheelLabel25K'),      color: '#8844cc', energy: 2500, weight: 17 },
    { label: t('wheelLabel5K'),       color: '#cc44aa', energy: 5000, weight: 15 },
    { label: t('wheelLabel30'),       color: '#cc8800', cpsSec: 30,   weight: 12 },
    { label: t('wheelLabel60'),       color: '#cc5500', cpsSec: 60,   weight: 8 },
    { label: t('wheelLabel120'),      color: '#cc2222', cpsSec: 120,  weight: 4 },
    { label: t('wheelLabelJackpot'),  color: '#ffcc00', cpsSec: 600,  weight: 2, jackpot: true }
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
      saveGame(true);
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

  // === В обработчике клика ===
  const pow = getClickPower();
  addEnergy(pow);
  // XP за клик: логарифмический рост, чтобы уровни не пролетали
  const clickXP = 1 + Math.floor(Math.log10(Math.max(1, pow)) * 2);
  addXP(clickXP);
  state.stats.clicks++;
  state.meta.totalClicks = (state.meta.totalClicks || 0) + 1;
  AudioEngine.click();
  checkAchievements();
  // ... дальше как было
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
      setTimeout(() => el.remove(), 800);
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
    if (currentTab === 'rebirth') return renderRebirth(container);
    if (currentTab === 'profile') return renderProfile(container);
    renderShop(container);
  } catch (e) {
    console.error('[РЕНДЕР] ✖ Ошибка renderContent:', e);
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
      saveGame();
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
// МЕНЮ МИНИ-ИГР (без simon)
// ============================================================
const GAMES_LIST = [
  { id: 'memory',  icon: '🧠', nameKey: 'gameMemoryName',  descKey: 'gameMemoryDesc',  rewardKey: 'rewardPerSymbol', timeKey: 'time25' },
  { id: 'tap',     icon: '⚡', nameKey: 'gameTapName',     descKey: 'gameTapDesc',     rewardKey: 'rewardPerTap',    timeKey: 'time10' },
  { id: 'colors',  icon: '🎨', nameKey: 'gameColorsName',  descKey: 'gameColorsDesc',  rewardKey: 'rewardPerStep',   timeKey: 'time20' },
  { id: 'pairs',   icon: '🃏', nameKey: 'gamePairsName',   descKey: 'gamePairsDesc',   rewardKey: 'rewardPerPair',   timeKey: 'time40' },
  { id: 'changes', icon: '🔍', nameKey: 'gameChangesName', descKey: 'gameChangesDesc', rewardKey: 'rewardPerStep',   timeKey: 'time30' },
  { id: 'sum',     icon: '➕', nameKey: 'gameSumName',     descKey: 'gameSumDesc',     rewardKey: 'rewardPerTask',   timeKey: 'time25' },
  { id: 'mines',   icon: '💣', nameKey: 'gameMinesName',   descKey: 'gameMinesDesc',   rewardKey: 'rewardPerCell',   timeKey: 'time30' }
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
        <p class="game-reward">💰 ${t(g.rewardKey)}</p>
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
      `;
      card.appendChild(overlay);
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
  if (needRerender && currentTab === 'games') {
    AudioEngine.unlock();
    renderContent();
  }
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
// ДОСТИЖЕНИЯ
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
// ПЕРЕРОЖДЕНИЕ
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
  };  try { localStorage.setItem(SAVE_KEY, JSON.stringify(data)); } catch (e) {}
  updateUI();
  renderContent();
  updateGiftUI();
  AudioEngine.rebirth();
  showToast(`🔄 ${t('rbDone')} (${state.meta.rebirths})`, 'success');
  checkAchievements();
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
        <div class="profile-stat-card"><div class="profile-stat-icon">👆</div><div class="profile-stat-label" id="pl-clicks"></div><div class="profile-stat-val" id="pv-clicks"></div></div>
        <div class="profile-stat-card"><div class="profile-stat-icon">⬆️</div><div class="profile-stat-label" id="pl-ups"></div><div class="profile-stat-val" id="pv-ups"></div></div>
        <div class="profile-stat-card"><div class="profile-stat-icon">✨</div><div class="profile-stat-label" id="pl-xp"></div><div class="profile-stat-val" id="pv-xp"></div></div>
        <div class="profile-stat-card"><div class="profile-stat-icon">⚡</div><div class="profile-stat-label" id="pl-energy"></div><div class="profile-stat-val" id="pv-energy"></div></div>
        <div class="profile-stat-card"><div class="profile-stat-icon">⏱️</div><div class="profile-stat-label" id="pl-playtime"></div><div class="profile-stat-val" id="pv-playtime"></div></div>
        <div class="profile-stat-card"><div class="profile-stat-icon">🔄</div><div class="profile-stat-label" id="pl-rebirths"></div><div class="profile-stat-val" id="pv-rebirths"></div></div>
        <div class="profile-stat-card"><div class="profile-stat-icon">🏆</div><div class="profile-stat-label" id="pl-ach"></div><div class="profile-stat-val" id="pv-ach"></div></div>
        <div class="profile-stat-card"><div class="profile-stat-icon">🎮</div><div class="profile-stat-label" id="pl-games"></div><div class="profile-stat-val" id="pv-games"></div></div>
        <div class="profile-stat-card"><div class="profile-stat-icon">📈</div><div class="profile-stat-label" id="pl-bestlvl"></div><div class="profile-stat-val" id="pv-bestlvl"></div></div>
        <div class="profile-stat-card"><div class="profile-stat-icon">📊</div><div class="profile-stat-label" id="pl-curlvl"></div><div class="profile-stat-val" id="pv-curlvl"></div></div>
        <div class="profile-stat-card"><div class="profile-stat-icon">💎</div><div class="profile-stat-label" id="pl-curenergy"></div><div class="profile-stat-val" id="pv-curenergy"></div></div>
      </div>
    `;
    container.appendChild(profileEl);
  }
  profileEl.querySelector('#prof-avatar').textContent = '👤';
  profileEl.querySelector('#prof-name').textContent = t('profileGuest');
  const statusEl = profileEl.querySelector('#prof-status');
  statusEl.className = 'profile-status';
  statusEl.textContent = t('profileGuest');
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
// БАФФЫ — индикатор активного буста клика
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

  // 1) Карточка "ЗА КЛИК"
  const cpcEl = document.getElementById('cpc');
  if (cpcEl) cpcEl.textContent = formatNum(total);

  if (active) {
    cpcCard.classList.add('boosted');
    cpcNote.style.display = 'block';
    cpcNote.innerHTML =
      `${formatNum(base)} <span class="boost-base">× ${mult}</span>`;
  } else {
    cpcCard.classList.remove('boosted');
    cpcNote.style.display = 'none';
    cpcNote.innerHTML = '';
  }

  // 2) Плашка активных баффов
  // Пока только буст клика. Здесь же можно добавлять другие эффекты.
  let html = '';
  if (active) {
    html += `
      <div class="buff-chip">
        <span class="buff-icon">⚡</span>
        <span>×${mult} клик</span>
        <span class="buff-timer">${formatTime(secLeft * 1000)}</span>
      </div>
    `;
  }
  // Место под будущие баффы (например, ×2 доход, авто-клик и т.п.)
  // if (state.otherBuff) html += `...`;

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

      // Обновление баффов и индикатора "за клик"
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
  const root = document.getElementById('modal-root');
  const overlay = document.createElement('div');
  overlay.className = 'modal-overlay';
  overlay.onclick = (e) => { if (e.target === overlay) closeSettings(); };
  overlay.innerHTML = `
    <div class="modal">
      <h2>⚙️ ${t('settings')}</h2>
      <div class="modal-tabs">
        <button class="modal-tab active" data-stab="general">${t('generalTitle')}</button>
        <button class="modal-tab" data-stab="music">🎵 ${t('musicTitle')}</button>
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
  html += '<div class="setting-row"><div class="setting-label">🎵 ' + t('sfxVolume') + '</div>';
  html += '<input type="range" class="volume-slider" id="sfx-slider" min="0" max="1" step="0.05" value="' + state.settings.sfxVolume + '">';
  html += '<span class="volume-val" id="sfx-val">' + Math.round(state.settings.sfxVolume * 100) + '%</span></div>';
  html += '<div class="setting-row"><div class="setting-label">🎶 ' + t('musicVolume') + '</div>';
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
        console.log('%c[ЯЗЫК] Пользователь вручную выбрал:', 'color:#ffd700', currentLang);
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
      saveGame(true);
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
    sfx.onchange = () => { AudioEngine.click(); saveGame(true); };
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
    mus.onchange = () => saveGame(true);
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
    btn.onclick = () => { AudioEngine.click(); selectMusic(btn.dataset.select); saveGame(true); renderMusicSettings(container); };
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
    btn.onclick = () => { AudioEngine.click(); applyTheme(btn.dataset.select); saveGame(true); renderThemeSettings(container); };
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
  state = createDefaultState();
  state.settings = savedSettings;
  AutoClickerGuard.reset();
  const data = {
    energy: state.energy, level: state.level, xp: state.xp, xpNeeded: state.xpNeeded,
    ups: state.ups, gens: state.gens, stats: state.stats, settings: state.settings,
    gameCooldowns: state.gameCooldowns, meta: state.meta, clickBoost: state.clickBoost
  };  try { localStorage.setItem(SAVE_KEY, JSON.stringify(data)); } catch (e) {}
  updateUI();
  renderContent();
  updateGiftUI();
  updateWheelBtn();
  AudioEngine.reset();
  showToast(t('resetDone'), 'success');
}

function closeSettings() {
  document.getElementById('modal-root').innerHTML = '';
  saveGame(true);
}

// ============================================================
// МИНИ-ИГРЫ — общее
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
  if (window.pairsTimeout) { clearTimeout(window.pairsTimeout); window.pairsTimeout = null; }
  stopGameTimer();
}
function launchGame(id) {
  clearGameTimers();
  activeGame = id;
  state.stats.games++;
  state.meta.totalGames = (state.meta.totalGames || 0) + 1;
  saveGame(true);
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
}

// ============================================================
// 1. MEMORY
// ============================================================
function startMemory(stage) {
  const symbols = ['⚡', '🔥', '💎', '⚛️', '🚀', '💫', '🌟', '🪐'];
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
            saveGame(true);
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

// ============================================================
// 2. TAP
// ============================================================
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
        saveGame(true);
        gameTimers.push(setTimeout(stopGame, 2000));
      });
    } else { taps++; resEl.textContent = taps; AudioEngine.click(); }
  }
  btn.addEventListener('pointerdown', handleTap, { passive: false });
  btn.addEventListener('touchstart', handleTap, { passive: false });
}

// ============================================================
// 3. COLORS
// ============================================================
function startColors(stage) {
  const colors = ['#ff2a2a', '#2aff2a', '#2a2aff', '#ffff2a'];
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
      AudioEngine.playTone(300 + idx * 100, 0.2, 'sine', 0.2);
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
      AudioEngine.playTone(300 + idx * 100, 0.15, 'sine', 0.2);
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
        saveGame(true);
        showing = true;
        gameTimers.push(setTimeout(newRound, 900));
      }
    }, { passive: false });
  });
  newRound();
}

// ============================================================
// 4. PAIRS
// ============================================================
function startPairs(stage) {
  const symbols = ['⚡', '🔥', '💎', '⚛️', '🚀', '💫', '🌟', '🪐'];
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
            saveGame(true);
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

// ============================================================
// 5. CHANGES
// ============================================================
function startChanges(stage) {
  const allSymbols = ['⚡', '🔥', '💎', '⚛️', '🚀', '💫', '🌟', '🪐', '🌐', '🎯'];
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

  // Скрыть все карточки под "?"
  function hideAll() {
    cells.forEach(c => {
      c.textContent = '?';
      c.classList.add('hidden-symbol');
      c.classList.remove('correct', 'wrong');
    });
  }

  // Показать символы (снять "?")
  function revealAll() {
    cells.forEach((c, i) => {
      c.textContent = c.dataset.symbol || '';
      c.classList.remove('hidden-symbol');
    });
  }

  function startRound() {
    if (finished || activeGame !== 'changes') return;
    if (currentRound >= MAX_ROUNDS) {
      finished = true; stopGameTimer();
      const r = getMiniGameReward('changes', correctTotal);
      addEnergy(r); addXP(Math.min(correctTotal, 10));
      AudioEngine.success();
      showToast(`${t('changesGood')} +${formatNum(r)}`, 'success');
      saveGame(true);
      gameTimers.push(setTimeout(stopGame, 2000));
      return;
    }
    currentRound++;
    statusEl.textContent = `${t('changesRound')} ${currentRound} / ${MAX_ROUNDS} ${t('changesLook')}`;

    // 1) Показываем исходные символы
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

    // 2) Через 2 сек — скрываем всё под "?", меняем символы и просим найти
    gameTimers.push(setTimeout(() => {
      // меняем символы у изменённых ячеек
      changedIdx.forEach(i => {
        cells[i].dataset.symbol = allSymbols[Math.floor(Math.random() * allSymbols.length)];
      });
      // скрываем все под "?"
      hideAll();
      phase = 'find'; foundIdx = [];
      statusEl.textContent = `${t('changesRound')} ${currentRound} / ${MAX_ROUNDS} ${t('changesFind')}`;
      // Небольшая пауза, потом открываем — чтобы игрок видел, что изменилось
      gameTimers.push(setTimeout(() => {
        revealAll();
      }, 400));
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

// ============================================================
// 6. SUM (Дешифровка кода)
// ============================================================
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
      saveGame(true);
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

// ============================================================
// 8. MINES
// ============================================================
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
      cell.textContent = '💣';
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
      saveGame(true);
    } else AudioEngine.gameOver();
    gameTimers.push(setTimeout(stopGame, 2000));
  }
  takeBtn.addEventListener('click', () => { if (!roundActive || finished) return; roundActive = false; finalizeRound(); });
  contBtn.addEventListener('click', () => { if (!roundActive || finished) return; });
  startRound();
}

// ============================================================
// ЗАГРУЗКА РЕСУРСОВ (с backup)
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

// Прогресс загрузки — тоже с учётом backup
async function loadAssetsWithProgress(onProgress) {
  const total = LOAD_ASSETS.length;
  let completed = 0;

  console.log('%c[ЗАГРУЗКА] ▶ Старт загрузки ресурсов', 'color:#00f3ff;font-weight:bold');
  console.log('[ЗАГРУЗКА] Всего файлов:', total);

  for (const url of LOAD_ASSETS) {
    let resolved = null;
    try {
      const res = await fetch(url, { method: 'GET', cache: 'force-cache' });
      if (res.ok) {
        resolved = url;
        console.log('%c[ЗАГРУЗКА] ✔ Основной:', 'color:#0aff60', url);
      } else {
        console.warn('[ЗАГРУЗКА] ✖ Основной не доступен:', url, '→', res.status);
      }
    } catch (e) {
      console.warn('[ЗАГРУЗКА] ✖ Ошибка основного:', url, e.message);
    }

    if (!resolved) {
      const backupUrl = ResourceLoader.buildBackupPath(url);
      if (backupUrl) {
        try {
          const res = await fetch(backupUrl, { method: 'GET', cache: 'force-cache' });
          if (res.ok) {
            resolved = backupUrl;
            console.log('%c[ЗАГРУЗКА] ✔ Backup:', 'color:#ffd700', backupUrl);
          } else {
            console.warn('[ЗАГРУЗКА] ✖ Backup не доступен:', backupUrl, '→', res.status);
          }
        } catch (e) {
          console.warn('[ЗАГРУЗКА] ✖ Ошибка backup:', backupUrl, e.message);
        }
      }
    }

    if (!resolved) {
      console.error('%c[ЗАГРУЗКА] ✖✖ Использую заглушку для:', 'color:#ff2a2a;font-weight:bold', url);
    }

    completed++;
    onProgress(completed, total);
  }
  console.log('%c[ЗАГРУЗКА] ✔ Все ресурсы обработаны', 'color:#0aff60;font-weight:bold');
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
      // Запуск кастомных звуков и музыки с учётом backup (асинхронно)
      AudioEngine.preloadCustomSounds().then(() => {
        if (AudioEngine.enabled) {
          const track = getMusicTrack(state.settings.currentTrack || 'track1');
          if (track && track.resolvedUrl) {
            AudioEngine.playMusic({ id: track.id, url: track.resolvedUrl });
          } else if (track) {
            AudioEngine.playMusic({ id: track.id, url: null });
          }
        }
      });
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
  try {
    const saved = localStorage.getItem(SAVE_KEY);
    if (saved) { mergeSaveData(JSON.parse(saved)); migrateState(); }
  } catch (e) { console.warn('[СОХРАНЕНИЕ] Не удалось загрузить локальный прогресс:', e); }
  initGame();
}

// ============================================================
// ЗАПУСК
// ============================================================
window.addEventListener('load', async () => {
  console.log('%c[ПРИЛОЖЕНИЕ] ▶ window.load', 'color:#00f3ff;font-weight:bold;font-size:14px');
  const startTime = performance.now();
  setLoadingProgress(0);
  await loadAssetsWithProgress((done, total) => {
    const pct = (done / total) * 100;
    setLoadingProgress(pct);
  });
  setLoadingProgress(100);
  const elapsed = performance.now() - startTime;
  const wait = Math.max(0, MIN_LOAD_TIME - elapsed);
  console.log('[ПРИЛОЖЕНИЕ] Загрузка ресурсов заняла:', elapsed.toFixed(0) + ' мс');
  // Резолвинг музыки с учётом backup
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
// DEBUG: хоткей для теста буста клика
// Ctrl + Shift + B — вкл/выкл буст ×1.5 на 60 секунд
// ============================================================
window.addEventListener('keydown', (e) => {
  // Не срабатываем в полях ввода
  if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA')) return;

  // Комбинация: Ctrl + Shift + B
  if (!(e.ctrlKey && e.shiftKey && !e.altKey && !e.metaKey)) return;
  if (e.code !== 'KeyB') return;

  e.preventDefault();

  // Если буст уже активен — выключаем
  if (state.clickBoost && gameTime < state.clickBoost.endsAt) {
    state.clickBoost.endsAt = 0;
    state.clickBoost.multiplier = 1;
    console.log('%c[DEBUG] ⚡ Буст выключен', 'color:#ff8800');
  } else {
    state.clickBoost.multiplier = 1.5;
    state.clickBoost.endsAt = gameTime + 60000; // 60 секунд
    console.log('%c[DEBUG] ⚡ Буст ×1.5 на 60 сек включён', 'color:#0aff60');
  }

  // Немедленно перерисовываем индикаторы
  updateBuffsUI();
  if (typeof updateUI === 'function') updateUI();
});