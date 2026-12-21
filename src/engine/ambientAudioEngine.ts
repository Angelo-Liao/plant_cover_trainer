import type { TrainingMode } from '../types/plant';

/**
 * Natural ambient field-recording player using verified CC0 (Public Domain) recordings:
 * - Herbaceous mode: /audio/meadow-breeze.mp3 (CC0 field recording, Freesound #529670 by bruno.auzet)
 * - Canopy mode:     /audio/canopy-breeze.mp3 (CC0 field recording, Freesound #751473 by Borgory)
 *
 * Decodes into Web Audio AudioBuffers for sample-accurate gapless looping and silky smooth
 * volume crossfades across training modes, breeze toggle, and mute state.
 */
export class AmbientNatureAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private meadowGain: GainNode | null = null;
  private canopyGain: GainNode | null = null;

  private meadowSource: AudioBufferSourceNode | null = null;
  private canopySource: AudioBufferSourceNode | null = null;
  private meadowBuffer: AudioBuffer | null = null;
  private canopyBuffer: AudioBuffer | null = null;
  private loadPromise: Promise<void> | null = null;

  private enabled = false;
  private disposed = false;
  private mode: TrainingMode = 'herbaceous';
  private breezeActive = true;
  private foliageDensity = 0.5;

  private ensureContext(): AudioContext | null {
    if (this.disposed || typeof window === 'undefined') return null;
    if (this.ctx) return this.ctx;

    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;

    const ctx = new AudioCtx();
    this.ctx = ctx;

    const masterGain = ctx.createGain();
    masterGain.gain.value = 0.0001;
    masterGain.connect(ctx.destination);
    this.masterGain = masterGain;

    const meadowGain = ctx.createGain();
    meadowGain.gain.value = this.mode === 'herbaceous' ? 1.0 : 0.0001;
    meadowGain.connect(masterGain);
    this.meadowGain = meadowGain;

    const canopyGain = ctx.createGain();
    canopyGain.gain.value = this.mode === 'canopy' ? 1.0 : 0.0001;
    canopyGain.connect(masterGain);
    this.canopyGain = canopyGain;

    return ctx;
  }

  private async loadAudioBuffers(ctx: AudioContext): Promise<void> {
    if (this.meadowBuffer && this.canopyBuffer) return;
    if (this.loadPromise) return this.loadPromise;

    const fetchAndDecode = async (url: string): Promise<AudioBuffer | null> => {
      try {
        const res = await fetch(url);
        if (!res.ok) return null;
        const arr = await res.arrayBuffer();
        return await ctx.decodeAudioData(arr);
      } catch {
        return null;
      }
    };

    this.loadPromise = (async () => {
      const base = import.meta.env.BASE_URL;
      const [meadowBuf, canopyBuf] = await Promise.all([
        fetchAndDecode(`${base}audio/meadow-breeze.mp3`),
        fetchAndDecode(`${base}audio/canopy-breeze.mp3`),
      ]);
      if (this.disposed) return;
      this.meadowBuffer = meadowBuf;
      this.canopyBuffer = canopyBuf;
      this.startLoopsIfReady();
      this.syncGains();
    })();

    return this.loadPromise;
  }

  private startLoopsIfReady(): void {
    if (!this.ctx || this.disposed) return;

    if (this.meadowBuffer && !this.meadowSource && this.meadowGain) {
      const src = this.ctx.createBufferSource();
      src.buffer = this.meadowBuffer;
      src.loop = true;
      // Trim tiny MP3 encoder lead/trail padding (~30ms) for seamless loop wraparound
      src.loopStart = 0.04;
      src.loopEnd = Math.max(1, this.meadowBuffer.duration - 0.06);
      src.connect(this.meadowGain);
      src.start(0, 0.04);
      this.meadowSource = src;
    }

    if (this.canopyBuffer && !this.canopySource && this.canopyGain) {
      const src = this.ctx.createBufferSource();
      src.buffer = this.canopyBuffer;
      src.loop = true;
      src.loopStart = 0.04;
      src.loopEnd = Math.max(1, this.canopyBuffer.duration - 0.06);
      src.connect(this.canopyGain);
      src.start(0, 0.04);
      this.canopySource = src;
    }
  }

  private syncGains(): void {
    if (!this.ctx || !this.masterGain || !this.meadowGain || !this.canopyGain) return;
    const now = this.ctx.currentTime;

    // Gentle, comfortable listening level; softens smoothly when breeze is paused / rest pose
    const densityScale = 0.88 + this.foliageDensity * 0.22;
    const breezeScale = this.breezeActive ? 1.0 : 0.32;
    const targetMaster = this.enabled ? 0.42 * breezeScale * densityScale : 0.0001;
    this.masterGain.gain.setTargetAtTime(targetMaster, now, this.enabled ? 0.45 : 0.18);

    // Smooth crossfade between meadow grass recording and forest canopy leaves recording
    this.meadowGain.gain.setTargetAtTime(this.mode === 'herbaceous' ? 1.05 : 0.0001, now, 0.5);
    this.canopyGain.gain.setTargetAtTime(this.mode === 'canopy' ? 0.92 : 0.0001, now, 0.5);
  }

  public async setEnabled(nextEnabled: boolean): Promise<void> {
    this.enabled = nextEnabled;

    if (nextEnabled) {
      const ctx = this.ensureContext();
      if (!ctx) return;
      if (ctx.state === 'suspended') {
        try {
          await ctx.resume();
        } catch {
          // Ignore browser autoplay rejection outside user gesture
        }
      }
      await this.loadAudioBuffers(ctx);
      if (this.enabled && !this.disposed) {
        this.startLoopsIfReady();
        this.syncGains();
      }
    } else {
      this.syncGains();
      const ctx = this.ctx;
      if (ctx && ctx.state === 'running') {
        window.setTimeout(() => {
          if (!this.enabled && this.ctx && this.ctx.state === 'running') {
            this.ctx.suspend().catch(() => {});
          }
        }, 700);
      }
    }
  }

  public updateSceneState(params: {
    mode: TrainingMode;
    breezeActive: boolean;
    foliageDensity: number;
  }): void {
    this.mode = params.mode;
    this.breezeActive = params.breezeActive;
    this.foliageDensity = Math.max(0, Math.min(1, params.foliageDensity));
    this.syncGains();
  }

  public dispose(): void {
    this.disposed = true;
    for (const src of [this.meadowSource, this.canopySource]) {
      if (src) {
        try {
          src.stop();
        } catch {
          // Already stopped
        }
      }
    }
    this.meadowSource = null;
    this.canopySource = null;
    if (this.ctx) {
      this.ctx.close().catch(() => {});
      this.ctx = null;
    }
  }
}
