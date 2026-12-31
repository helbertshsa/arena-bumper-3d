const MUTE_STORAGE_KEY = 'arena_bumper_muted';

function readMutedStorage() {
  try {
    return localStorage.getItem(MUTE_STORAGE_KEY) === 'true';
  } catch {
    return false;
  }
}

function writeMutedStorage(val) {
  try {
    localStorage.setItem(MUTE_STORAGE_KEY, val ? 'true' : 'false');
  } catch {
    // ignora erro de storage (modo privado/restrito)
  }
}

export class SoundFX {
  constructor() {
    this.ctx = null;
    this.isMuted = readMutedStorage();
    this.bufferCache = new Map(); // nome -> AudioBuffer | null
    this.loadingPromises = new Map();
    this.musicEl = null;
    this.musicVolume = 0.15;
    this.musicRequested = false;
    this.lastBumpTime = 0;

    this.bindUnlock();
  }

  ensureContext() {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  bindUnlock() {
    const unlock = () => {
      const ctx = this.ensureContext();
      if (ctx && ctx.state === 'suspended') {
        ctx.resume().catch(() => {});
      }
      if (this.musicRequested && !this.isMuted) {
        this.startMusic();
      }
    };

    window.addEventListener('pointerdown', unlock, { once: true, passive: true });
    window.addEventListener('touchstart', unlock, { once: true, passive: true });
    window.addEventListener('keydown', unlock, { once: true });
  }

  toggleMute() {
    this.isMuted = !this.isMuted;
    writeMutedStorage(this.isMuted);
    if (this.musicEl) {
      if (this.isMuted) {
        this.musicEl.pause();
      } else if (this.musicRequested) {
        this.musicEl.play().catch(() => {});
      }
    }
    return this.isMuted;
  }

  setMusicVolume(v) {
    this.musicVolume = Math.max(0, Math.min(1, Number(v) || 0));
    if (this.musicEl) {
      this.musicEl.volume = this.musicVolume;
    }
  }

  async tryLoadExternalBuffer(name) {
    if (this.bufferCache.has(name)) {
      return this.bufferCache.get(name);
    }
    if (this.loadingPromises.has(name)) {
      return this.loadingPromises.get(name);
    }

    const promise = (async () => {
      const ctx = this.ensureContext();
      if (!ctx) {
        this.bufferCache.set(name, null);
        return null;
      }

      for (const ext of ['ogg', 'mp3']) {
        try {
          const res = await fetch(`./audio/${name}.${ext}`, { cache: 'force-cache' });
          if (!res.ok) continue;
          const contentType = res.headers.get('content-type') || '';
          if (contentType.includes('text/html')) continue;
          const arr = await res.arrayBuffer();
          const decoded = await ctx.decodeAudioData(arr);
          this.bufferCache.set(name, decoded);
          return decoded;
        } catch {
          // fallback silencioso para síntese
        }
      }

      this.bufferCache.set(name, null);
      return null;
    })();

    this.loadingPromises.set(name, promise);
    const result = await promise;
    this.loadingPromises.delete(name);
    return result;
  }

  playBuffer(buffer, volume = 0.5, rate = 1) {
    const ctx = this.ensureContext();
    if (!ctx || !buffer || this.isMuted) return false;
    try {
      const src = ctx.createBufferSource();
      const gain = ctx.createGain();
      src.buffer = buffer;
      src.playbackRate.value = rate;
      gain.gain.value = volume;
      src.connect(gain);
      gain.connect(ctx.destination);
      src.start();
      return true;
    } catch {
      return false;
    }
  }

  async playExternalOrSynth(name, synthFn, volume = 0.5, rate = 1) {
    if (this.isMuted) return;
    const cached = this.bufferCache.get(name);
    if (cached) {
      this.playBuffer(cached, volume, rate);
      return;
    }
    if (cached === undefined) {
      // Dispara carregamento em cache para próximas chamadas e toca síntese imediata sem latência
      this.tryLoadExternalBuffer(name).catch(() => {});
    }
    synthFn();
  }

  startMusic() {
    this.musicRequested = true;
    if (this.isMuted) return;

    if (this.musicEl) {
      this.musicEl.volume = this.musicVolume;
      this.musicEl.play().catch(() => {});
      return;
    }

    if (this.bufferCache.get('bgm') === null) return;

    (async () => {
      for (const ext of ['ogg', 'mp3']) {
        try {
          const res = await fetch(`./audio/bgm.${ext}`, { method: 'HEAD' });
          const ct = res.headers.get('content-type') || '';
          if (!res.ok || ct.includes('text/html')) continue;

          const audio = new Audio(`./audio/bgm.${ext}`);
          audio.loop = true;
          audio.volume = this.musicVolume;
          this.musicEl = audio;
          if (this.musicRequested && !this.isMuted) {
            audio.play().catch(() => {});
          }
          return;
        } catch {
          // sem música externa; permanece silencioso
        }
      }
      this.bufferCache.set('bgm', null);
    })();
  }

  stopMusic() {
    this.musicRequested = false;
    if (this.musicEl) {
      this.musicEl.pause();
      this.musicEl.currentTime = 0;
    }
  }

  // --- Efeitos Sonoros (Web Audio API Sintetizada + Fallback Externo) ---

  playClick() {
    this.playExternalOrSynth(
      'click',
      () => {
        const ctx = this.ensureContext();
        if (!ctx) return;
        const now = ctx.currentTime;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(640, now);
        osc.frequency.exponentialRampToValueAtTime(280, now + 0.05);
        gain.gain.setValueAtTime(0.14, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.055);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now);
        osc.stop(now + 0.06);
      },
      0.35
    );
  }

  playJump() {
    this.playExternalOrSynth(
      'jump',
      () => {
        const ctx = this.ensureContext();
        if (!ctx) return;
        const now = ctx.currentTime;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(240, now);
        osc.frequency.exponentialRampToValueAtTime(580, now + 0.14);
        gain.gain.setValueAtTime(0.18, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now);
        osc.stop(now + 0.17);
      },
      0.45
    );
  }

  playDash() {
    this.playExternalOrSynth(
      'dash',
      () => {
        const ctx = this.ensureContext();
        if (!ctx) return;
        const now = ctx.currentTime;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(210, now);
        osc.frequency.exponentialRampToValueAtTime(75, now + 0.18);

        const filter = ctx.createBiquadFilter();
        filter.type = 'lowpass';
        filter.frequency.setValueAtTime(950, now);
        filter.frequency.exponentialRampToValueAtTime(220, now + 0.18);

        gain.gain.setValueAtTime(0.22, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.2);

        osc.connect(filter);
        filter.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now);
        osc.stop(now + 0.21);
      },
      0.5
    );
  }

  playBump(intensity = 1) {
    const nowMs = performance.now();
    if (nowMs - this.lastBumpTime < 75) return; // anti-spam por frame
    this.lastBumpTime = nowMs;

    const clamped = Math.max(0.4, Math.min(1.6, intensity));
    this.playExternalOrSynth(
      'bump',
      () => {
        const ctx = this.ensureContext();
        if (!ctx) return;
        const now = ctx.currentTime;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(140 * clamped, now);
        osc.frequency.exponentialRampToValueAtTime(42, now + 0.13);
        gain.gain.setValueAtTime(0.28 * Math.min(1.2, clamped), now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now);
        osc.stop(now + 0.15);
      },
      0.45 * clamped,
      0.9 + clamped * 0.15
    );
  }

  playRingWarning() {
    this.playExternalOrSynth(
      'warning',
      () => {
        const ctx = this.ensureContext();
        if (!ctx) return;
        const now = ctx.currentTime;
        for (let i = 0; i < 2; i++) {
          const t = now + i * 0.16;
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = 'square';
          osc.frequency.setValueAtTime(680, t);
          osc.frequency.setValueAtTime(520, t + 0.06);
          gain.gain.setValueAtTime(0.09, t);
          gain.gain.exponentialRampToValueAtTime(0.001, t + 0.12);
          osc.connect(gain);
          gain.connect(ctx.destination);
          osc.start(t);
          osc.stop(t + 0.13);
        }
      },
      0.4
    );
  }

  playRingFall() {
    this.playExternalOrSynth(
      'fall',
      () => {
        const ctx = this.ensureContext();
        if (!ctx) return;
        const now = ctx.currentTime;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(190, now);
        osc.frequency.exponentialRampToValueAtTime(48, now + 0.42);
        const filter = ctx.createBiquadFilter();
        filter.type = 'lowpass';
        filter.frequency.setValueAtTime(500, now);
        gain.gain.setValueAtTime(0.18, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.44);
        osc.connect(filter);
        filter.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now);
        osc.stop(now + 0.45);
      },
      0.45
    );
  }

  playElimination() {
    this.playExternalOrSynth(
      'elimination',
      () => {
        const ctx = this.ensureContext();
        if (!ctx) return;
        const now = ctx.currentTime;
        const notes = [440, 330, 220];
        notes.forEach((freq, idx) => {
          const t = now + idx * 0.11;
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = 'sawtooth';
          osc.frequency.setValueAtTime(freq, t);
          osc.frequency.exponentialRampToValueAtTime(freq * 0.75, t + 0.12);
          gain.gain.setValueAtTime(0.13, t);
          gain.gain.exponentialRampToValueAtTime(0.001, t + 0.14);
          osc.connect(gain);
          gain.connect(ctx.destination);
          osc.start(t);
          osc.stop(t + 0.15);
        });
      },
      0.5
    );
  }

  playCountdown(isGo = false) {
    this.playExternalOrSynth(
      'countdown',
      () => {
        const ctx = this.ensureContext();
        if (!ctx) return;
        const now = ctx.currentTime;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(isGo ? 880 : 520, now);
        gain.gain.setValueAtTime(0.18, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + (isGo ? 0.28 : 0.12));
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now);
        osc.stop(now + (isGo ? 0.3 : 0.13));
      },
      0.45,
      isGo ? 1.25 : 1.0
    );
  }

  playPowerUp() {
    this.playExternalOrSynth(
      'powerup',
      () => {
        const ctx = this.ensureContext();
        if (!ctx) return;
        const now = ctx.currentTime;
        const notes = [587.33, 880];
        notes.forEach((freq, idx) => {
          const t = now + idx * 0.06;
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = 'sine';
          osc.frequency.setValueAtTime(freq, t);
          gain.gain.setValueAtTime(0.16, t);
          gain.gain.exponentialRampToValueAtTime(0.001, t + 0.14);
          osc.connect(gain);
          gain.connect(ctx.destination);
          osc.start(t);
          osc.stop(t + 0.15);
        });
      },
      0.45
    );
  }

  playLaser() {
    this.playExternalOrSynth(
      'laser',
      () => {
        const ctx = this.ensureContext();
        if (!ctx) return;
        const now = ctx.currentTime;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(980, now);
        osc.frequency.exponentialRampToValueAtTime(160, now + 0.24);
        const filter = ctx.createBiquadFilter();
        filter.type = 'bandpass';
        filter.frequency.setValueAtTime(1200, now);
        gain.gain.setValueAtTime(0.24, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.26);
        osc.connect(filter);
        filter.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now);
        osc.stop(now + 0.27);
      },
      0.55
    );
  }

  playVictory() {
    this.playExternalOrSynth(
      'victory',
      () => {
        const ctx = this.ensureContext();
        if (!ctx) return;
        const now = ctx.currentTime;
        const notes = [523.25, 659.25, 783.99, 1046.5];
        notes.forEach((freq, idx) => {
          const t = now + idx * 0.09;
          const dur = idx === notes.length - 1 ? 0.35 : 0.12;
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = 'triangle';
          osc.frequency.setValueAtTime(freq, t);
          gain.gain.setValueAtTime(0.18, t);
          gain.gain.exponentialRampToValueAtTime(0.001, t + dur);
          osc.connect(gain);
          gain.connect(ctx.destination);
          osc.start(t);
          osc.stop(t + dur + 0.02);
        });
      },
      0.55
    );
  }
}

export const soundFX = new SoundFX();
export default soundFX;
