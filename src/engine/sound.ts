import type { MaterialPresetId } from '../types/ar';

class TactileAudioEngine {
  private ctx: AudioContext | null = null;
  private muted = false;
  private lastImpactAt = 0;

  setMuted(muted: boolean) {
    this.muted = muted;
  }

  isMuted(): boolean {
    return this.muted;
  }

  private ensureContext(): AudioContext | null {
    if (this.muted || typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext })
          .webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  unlock() {
    this.ensureContext();
  }

  playImpact(material: MaterialPresetId, speed: number) {
    const nowMs = performance.now();
    if (nowMs - this.lastImpactAt < 65) return;
    if (speed < 0.75) return;
    this.lastImpactAt = nowMs;

    const ctx = this.ensureContext();
    if (!ctx) return;

    const gainScale = Math.min(1, Math.max(0.08, (speed - 0.5) / 8.5));
    const t = ctx.currentTime;

    const master = ctx.createGain();
    master.gain.setValueAtTime(0.001, t);
    master.connect(ctx.destination);

    if (material === 'steel' || material === 'bronze' || material === 'crystal') {
      // Metallic / crystalline resonant partial pair
      const baseFreq =
        material === 'crystal' ? 1120 : material === 'steel' ? 680 : 490;
      const ratio = material === 'crystal' ? 1.49 : 1.73;
      const decay = material === 'crystal' ? 0.34 : 0.28;

      const osc1 = ctx.createOscillator();
      const osc2 = ctx.createOscillator();
      osc1.type = 'sine';
      osc2.type = 'triangle';
      osc1.frequency.setValueAtTime(baseFreq + Math.random() * 40, t);
      osc2.frequency.setValueAtTime(baseFreq * ratio, t);

      master.gain.exponentialRampToValueAtTime(0.18 * gainScale, t + 0.006);
      master.gain.exponentialRampToValueAtTime(0.001, t + decay);

      osc1.connect(master);
      osc2.connect(master);
      osc1.start(t);
      osc2.start(t);
      osc1.stop(t + decay + 0.02);
      osc2.stop(t + decay + 0.02);
      return;
    }

    if (material === 'ceramic') {
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(860 + Math.random() * 60, t);
      osc.frequency.exponentialRampToValueAtTime(520, t + 0.09);

      master.gain.exponentialRampToValueAtTime(0.16 * gainScale, t + 0.004);
      master.gain.exponentialRampToValueAtTime(0.001, t + 0.11);

      osc.connect(master);
      osc.start(t);
      osc.stop(t + 0.13);
      return;
    }

    if (material === 'silicone') {
      // Elastic boing
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(160, t);
      osc.frequency.exponentialRampToValueAtTime(290, t + 0.07);
      osc.frequency.exponentialRampToValueAtTime(190, t + 0.18);

      master.gain.exponentialRampToValueAtTime(0.22 * gainScale, t + 0.01);
      master.gain.exponentialRampToValueAtTime(0.001, t + 0.2);

      osc.connect(master);
      osc.start(t);
      osc.stop(t + 0.22);
      return;
    }

    // Wood / Clay / Stone knock
    const startFreq =
      material === 'wood' ? 320 : material === 'clay' ? 210 : 150;
    const endFreq = material === 'wood' ? 140 : 68;
    const decay = material === 'wood' ? 0.11 : 0.13;

    const osc = ctx.createOscillator();
    osc.type = material === 'wood' ? 'triangle' : 'sine';
    osc.frequency.setValueAtTime(startFreq + Math.random() * 25, t);
    osc.frequency.exponentialRampToValueAtTime(endFreq, t + decay);

    master.gain.exponentialRampToValueAtTime(0.24 * gainScale, t + 0.005);
    master.gain.exponentialRampToValueAtTime(0.001, t + decay);

    osc.connect(master);
    osc.start(t);
    osc.stop(t + decay + 0.02);
  }

  playMaterialize() {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const t = ctx.currentTime;
    const freqs = [330, 495, 660];
    freqs.forEach((f, idx) => {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(f, t + idx * 0.05);
      g.gain.setValueAtTime(0.001, t + idx * 0.05);
      g.gain.exponentialRampToValueAtTime(0.08, t + idx * 0.05 + 0.03);
      g.gain.exponentialRampToValueAtTime(0.001, t + idx * 0.05 + 0.42);
      osc.connect(g);
      g.connect(ctx.destination);
      osc.start(t + idx * 0.05);
      osc.stop(t + idx * 0.05 + 0.45);
    });
  }
}

export const soundEngine = new TactileAudioEngine();
