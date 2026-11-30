import type { MaterialId } from '../../shared/types.ts';

const STORAGE_MUTED_KEY = 'stroyka_audio_muted';
const STORAGE_VOLUME_KEY = 'stroyka_audio_volume';
const MAX_ACTIVE_VOICES = 10;

class SoundEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private muted = false;
  private volume = 0.75;
  private activeVoices = 0;
  private cooldowns: Record<string, number> = {};
  private listeners = new Set<() => void>();

  private musicTimer: number | null = null;
  private musicEnabled = false;
  private musicStep = 0;

  constructor() {
    if (typeof window !== 'undefined') {
      try {
        const savedMuted = window.localStorage.getItem(STORAGE_MUTED_KEY);
        if (savedMuted === 'true') this.muted = true;
        const savedVol = Number(window.localStorage.getItem(STORAGE_VOLUME_KEY));
        if (Number.isFinite(savedVol) && savedVol >= 0 && savedVol <= 1) {
          this.volume = savedVol;
        }
      } catch {
        // ignore storage access issues
      }
    }
  }

  private notifyListeners() {
    this.listeners.forEach((fn) => fn());
  }

  public subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private ensureCtx(): { ctx: AudioContext; out: GainNode } | null {
    if (this.muted || this.volume <= 0.005) return null;
    if (!this.ctx && typeof window !== 'undefined') {
      const AC =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext })
          .webkitAudioContext;
      if (AC) {
        this.ctx = new AC();
        this.masterGain = this.ctx.createGain();
        this.masterGain.gain.setValueAtTime(this.muted ? 0 : this.volume, this.ctx.currentTime);
        this.masterGain.connect(this.ctx.destination);
      }
    }
    if (!this.ctx || !this.masterGain) return null;
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return { ctx: this.ctx, out: this.masterGain };
  }

  private syncMasterGain() {
    if (this.ctx && this.masterGain) {
      const target = this.muted ? 0 : this.volume;
      this.masterGain.gain.setTargetAtTime(target, this.ctx.currentTime, 0.015);
    }
  }

  private canPlay(key: string, minGapMs: number): boolean {
    if (this.activeVoices >= MAX_ACTIVE_VOICES) return false;
    const now = performance.now();
    const prev = this.cooldowns[key] ?? 0;
    if (now - prev < minGapMs) return false;
    this.cooldowns[key] = now;
    return true;
  }

  private playTone(params: {
    type: OscillatorType;
    startFreq: number;
    endFreq?: number;
    duration: number;
    gainPeak: number;
    delay?: number;
    filterHz?: number;
  }) {
    const audio = this.ensureCtx();
    if (!audio || this.activeVoices >= MAX_ACTIVE_VOICES) return;

    const { ctx, out } = audio;
    const startAt = ctx.currentTime + (params.delay ?? 0);
    const stopAt = startAt + Math.max(0.04, params.duration);
    const safeStartFreq = Math.max(25, params.startFreq);
    const safeEndFreq = Math.max(25, params.endFreq ?? params.startFreq);
    const safeGain = Math.max(0.002, Math.min(0.45, params.gainPeak));

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    let filter: BiquadFilterNode | null = null;

    osc.type = params.type;
    osc.frequency.setValueAtTime(safeStartFreq, startAt);
    if (safeEndFreq !== safeStartFreq) {
      osc.frequency.exponentialRampToValueAtTime(safeEndFreq, stopAt - 0.01);
    }

    gain.gain.setValueAtTime(0.0001, startAt);
    gain.gain.linearRampToValueAtTime(safeGain, startAt + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, stopAt - 0.005);

    if (params.filterHz) {
      filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(params.filterHz, startAt);
      osc.connect(filter);
      filter.connect(gain);
    } else {
      osc.connect(gain);
    }
    gain.connect(out);

    this.activeVoices += 1;
    osc.onended = () => {
      this.activeVoices = Math.max(0, this.activeVoices - 1);
      try {
        osc.disconnect();
        filter?.disconnect();
        gain.disconnect();
      } catch {
        // already disconnected
      }
    };

    try {
      osc.start(startAt);
      osc.stop(stopAt);
    } catch {
      this.activeVoices = Math.max(0, this.activeVoices - 1);
    }
  }

  public setMuted(muted: boolean) {
    this.muted = muted;
    this.syncMasterGain();
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.setItem(STORAGE_MUTED_KEY, String(muted));
      } catch {
        // ignore
      }
    }
    this.notifyListeners();
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public setVolume(nextVol: number) {
    const clamped = Math.max(0, Math.min(1, Number(nextVol) || 0));
    this.volume = clamped;
    if (clamped > 0.005 && this.muted) {
      this.muted = false;
    }
    this.syncMasterGain();
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.setItem(STORAGE_VOLUME_KEY, String(clamped));
        window.localStorage.setItem(STORAGE_MUTED_KEY, String(this.muted));
      } catch {
        // ignore
      }
    }
    this.notifyListeners();
  }

  public getVolume(): number {
    return this.volume;
  }

  public playPlace(floating = false) {
    if (!this.canPlay('place', 60)) return;
    this.playTone({
      type: floating ? 'sine' : 'triangle',
      startFreq: floating ? 420 : 240,
      endFreq: floating ? 680 : 140,
      duration: 0.11,
      gainPeak: 0.14,
    });
  }

  public playLaunch(powerRatio: number) {
    if (!this.canPlay('launch', 120)) return;
    const startFreq = 140 + Math.max(0, Math.min(1, powerRatio)) * 120;
    this.playTone({
      type: 'sawtooth',
      startFreq,
      endFreq: Math.max(85, startFreq * 0.75),
      duration: 0.22,
      gainPeak: 0.16,
      filterHz: 900,
    });
  }

  public playImpact(materialId: MaterialId, intensity: number) {
    if (!this.canPlay('impact', 95)) return;
    const vol = Math.min(0.22, Math.max(0.02, intensity * 0.02));
    if (vol < 0.028) return;

    if (materialId === 'metal' || materialId === 'tin') {
      const base = materialId === 'tin' ? 520 : 340;
      this.playTone({
        type: 'triangle',
        startFreq: base + Math.random() * 50,
        endFreq: base * 0.55,
        duration: 0.16,
        gainPeak: vol,
      });
    } else if (materialId === 'glass') {
      this.playTone({
        type: 'sine',
        startFreq: 1200 + Math.random() * 360,
        endFreq: 620,
        duration: 0.12,
        gainPeak: vol * 0.85,
      });
    } else if (materialId === 'wood' || materialId === 'log' || materialId === 'plank') {
      this.playTone({
        type: 'triangle',
        startFreq: 210 + Math.random() * 45,
        endFreq: 85,
        duration: 0.09,
        gainPeak: vol,
      });
    } else {
      this.playTone({
        type: 'sine',
        startFreq: 125 + Math.random() * 25,
        endFreq: 48,
        duration: 0.12,
        gainPeak: vol * 1.1,
      });
    }
  }

  public playShatter(materialId: MaterialId) {
    if (!this.canPlay('shatter', 160)) return;
    const notes = materialId === 'glass' ? [1560, 2100] : [220, 150];
    notes.forEach((freq, idx) => {
      this.playTone({
        type: materialId === 'glass' ? 'sine' : 'sawtooth',
        startFreq: freq,
        endFreq: freq * 0.5,
        duration: 0.12,
        gainPeak: 0.09,
        delay: idx * 0.03,
      });
    });
  }

  public playChime() {
    if (!this.canPlay('chime', 300)) return;
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((freq, i) => {
      this.playTone({
        type: 'sine',
        startFreq: freq,
        duration: 0.24,
        gainPeak: 0.11,
        delay: i * 0.06,
      });
    });
  }

  public playMagnetSnap() {
    if (!this.canPlay('magnet', 180)) return;
    this.playTone({
      type: 'triangle',
      startFreq: 340,
      endFreq: 680,
      duration: 0.1,
      gainPeak: 0.13,
    });
    this.playTone({
      type: 'sine',
      startFreq: 880,
      endFreq: 1180,
      duration: 0.11,
      gainPeak: 0.1,
      delay: 0.03,
    });
  }

  public playDroneDeliver() {
    if (!this.canPlay('drone', 350)) return;
    this.playTone({
      type: 'sine',
      startFreq: 480,
      endFreq: 720,
      duration: 0.18,
      gainPeak: 0.09,
    });
    this.playTone({
      type: 'triangle',
      startFreq: 880,
      endFreq: 980,
      duration: 0.09,
      gainPeak: 0.1,
      delay: 0.2,
    });
  }

  public playDynamite() {
    this.playDynamiteExplosion();
  }

  public playDynamiteExplosion() {
    if (!this.canPlay('dynamite', 250)) return;
    const audio = this.ensureCtx();
    if (!audio) return;
    const { ctx, out } = audio;

    // Low boom oscillator
    this.playTone({
      type: 'sawtooth',
      startFreq: 150,
      endFreq: 34,
      duration: 0.42,
      gainPeak: 0.28,
      filterHz: 520,
    });

    // Sub punch
    this.playTone({
      type: 'sine',
      startFreq: 95,
      endFreq: 28,
      duration: 0.38,
      gainPeak: 0.26,
    });

    // Short filtered noise burst for realistic blast crackle (auto-terminates)
    if (this.activeVoices < MAX_ACTIVE_VOICES) {
      const length = Math.floor(ctx.sampleRate * 0.35);
      const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < length; i++) {
        data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (length * 0.35));
      }
      const src = ctx.createBufferSource();
      src.buffer = buffer;
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(1400, ctx.currentTime);
      filter.frequency.exponentialRampToValueAtTime(160, ctx.currentTime + 0.34);
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.24, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.35);

      src.connect(filter);
      filter.connect(gain);
      gain.connect(out);
      this.activeVoices += 1;
      src.onended = () => {
        this.activeVoices = Math.max(0, this.activeVoices - 1);
        try {
          src.disconnect();
          filter.disconnect();
          gain.disconnect();
        } catch {
          // ignore
        }
      };
      src.start(ctx.currentTime);
      src.stop(ctx.currentTime + 0.36);
    }
  }

  public playScoreBonus() {
    if (!this.canPlay('scoreBonus', 340)) return;
    [587.33, 783.99, 1046.5].forEach((freq, i) => {
      this.playTone({
        type: 'triangle',
        startFreq: freq,
        duration: 0.18,
        gainPeak: 0.11,
        delay: i * 0.05,
      });
    });
  }

  public playWrongSpot() {
    if (!this.canPlay('wrongSpot', 380)) return;
    this.playTone({
      type: 'triangle',
      startFreq: 310,
      endFreq: 210,
      duration: 0.11,
      gainPeak: 0.11,
    });
    this.playTone({
      type: 'triangle',
      startFreq: 210,
      endFreq: 145,
      duration: 0.13,
      gainPeak: 0.1,
      delay: 0.09,
    });
  }

  public playPenalty() {
    if (!this.canPlay('penalty', 380)) return;
    [280, 190].forEach((freq, i) => {
      this.playTone({
        type: 'sawtooth',
        startFreq: freq,
        duration: 0.17,
        gainPeak: 0.11,
        delay: i * 0.12,
        filterHz: 900,
      });
    });
  }

  public setMusicEnabled(enabled: boolean) {
    this.musicEnabled = enabled;
    if (enabled) {
      if (this.musicTimer !== null) return;
      const melody = [392, 440, 523.25, 659.25, 587.33, 523.25, 440, 392];
      const tick = () => {
        if (!this.musicEnabled) return;
        const freq = melody[this.musicStep % melody.length];
        this.musicStep += 1;
        this.playTone({
          type: 'sine',
          startFreq: freq,
          duration: 0.42,
          gainPeak: 0.032,
        });
        this.musicTimer = window.setTimeout(tick, 520);
      };
      tick();
    } else if (this.musicTimer !== null) {
      clearTimeout(this.musicTimer);
      this.musicTimer = null;
    }
    this.notifyListeners();
  }

  public isMusicEnabled(): boolean {
    return this.musicEnabled;
  }
}

export const soundEngine = new SoundEngine();
