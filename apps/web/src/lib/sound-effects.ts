import type { Money } from "@deal-go-legend/shared";

const HIGH_VALUE_THRESHOLD: Money = 3_000_000;
let audioContext: AudioContext | null = null;

function context(): AudioContext | null {
  if (typeof window === "undefined") return null;
  audioContext ??= new AudioContext();
  return audioContext;
}

function gainNode(ctx: AudioContext, gain: number, duration: number, attack = 0.02): GainNode {
  const node = ctx.createGain();
  const now = ctx.currentTime;
  node.gain.setValueAtTime(0.0001, now);
  node.gain.exponentialRampToValueAtTime(gain, now + attack);
  node.gain.exponentialRampToValueAtTime(0.0001, now + duration);
  node.connect(ctx.destination);
  return node;
}

function playTone(ctx: AudioContext, frequency: number, start: number, duration: number, gain: number, type: OscillatorType = "triangle"): void {
  const oscillator = ctx.createOscillator();
  oscillator.type = type;
  oscillator.frequency.setValueAtTime(frequency, start);
  oscillator.connect(gainNode(ctx, gain, duration));
  oscillator.start(start);
  oscillator.stop(start + duration);
}

function playLightSound(ctx: AudioContext): void {
  const now = ctx.currentTime;
  playTone(ctx, 523.25, now, 0.16, 0.13);
  playTone(ctx, 659.25, now + 0.12, 0.16, 0.12);
  playTone(ctx, 783.99, now + 0.24, 0.22, 0.11);
}

function playThunderSound(ctx: AudioContext): void {
  const duration = 1.45;
  const sampleRate = ctx.sampleRate;
  const buffer = ctx.createBuffer(1, Math.floor(sampleRate * duration), sampleRate);
  const channel = buffer.getChannelData(0);
  for (let index = 0; index < channel.length; index += 1) {
    const decay = 1 - index / channel.length;
    const crack = index < sampleRate * 0.12 ? 1.5 : 1;
    channel[index] = (Math.random() * 2 - 1) * decay * decay * crack;
  }

  const noise = ctx.createBufferSource();
  noise.buffer = buffer;

  const filter = ctx.createBiquadFilter();
  filter.type = "lowpass";
  filter.frequency.setValueAtTime(520, ctx.currentTime);
  filter.frequency.exponentialRampToValueAtTime(65, ctx.currentTime + duration);

  const compressor = ctx.createDynamicsCompressor();
  compressor.threshold.setValueAtTime(-24, ctx.currentTime);
  compressor.knee.setValueAtTime(18, ctx.currentTime);
  compressor.ratio.setValueAtTime(5, ctx.currentTime);
  compressor.attack.setValueAtTime(0.003, ctx.currentTime);
  compressor.release.setValueAtTime(0.35, ctx.currentTime);

  noise.connect(filter);
  filter.connect(compressor);
  compressor.connect(gainNode(ctx, 0.55, duration, 0.006));
  noise.start();
  noise.stop(ctx.currentTime + duration);

  playTone(ctx, 64, ctx.currentTime, 0.22, 0.2, "sawtooth");
  playTone(ctx, 43, ctx.currentTime + 0.08, 0.9, 0.34, "sawtooth");
  playTone(ctx, 32, ctx.currentTime + 0.28, 1.05, 0.28, "triangle");
}

export function unlockAudioEffects(): void {
  const ctx = context();
  if (!ctx) return;
  ctx.resume()
    .then(() => {
      const buffer = ctx.createBuffer(1, 1, ctx.sampleRate);
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.connect(ctx.destination);
      source.start();
    })
    .catch(() => undefined);
}

export function playCaseOpenSound(value: Money): void {
  const ctx = context();
  if (!ctx) return;
  ctx.resume()
    .then(() => {
      if (value >= HIGH_VALUE_THRESHOLD) {
        playThunderSound(ctx);
      } else {
        playLightSound(ctx);
      }
    })
    .catch(() => undefined);
}
