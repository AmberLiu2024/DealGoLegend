import type { Money } from "@deal-room/shared";

const HIGH_VALUE_THRESHOLD: Money = 3_000_000;
let audioContext: AudioContext | null = null;

function context(): AudioContext | null {
  if (typeof window === "undefined") return null;
  audioContext ??= new AudioContext();
  return audioContext;
}

function gainNode(ctx: AudioContext, gain: number, duration: number): GainNode {
  const node = ctx.createGain();
  const now = ctx.currentTime;
  node.gain.setValueAtTime(0.0001, now);
  node.gain.exponentialRampToValueAtTime(gain, now + 0.02);
  node.gain.exponentialRampToValueAtTime(0.0001, now + duration);
  node.connect(ctx.destination);
  return node;
}

function playTone(ctx: AudioContext, frequency: number, start: number, duration: number, gain: number): void {
  const oscillator = ctx.createOscillator();
  oscillator.type = "triangle";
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
  const duration = 1.1;
  const sampleRate = ctx.sampleRate;
  const buffer = ctx.createBuffer(1, Math.floor(sampleRate * duration), sampleRate);
  const channel = buffer.getChannelData(0);
  for (let index = 0; index < channel.length; index += 1) {
    const decay = 1 - index / channel.length;
    channel[index] = (Math.random() * 2 - 1) * decay * decay;
  }

  const noise = ctx.createBufferSource();
  noise.buffer = buffer;

  const filter = ctx.createBiquadFilter();
  filter.type = "lowpass";
  filter.frequency.setValueAtTime(180, ctx.currentTime);
  filter.frequency.exponentialRampToValueAtTime(55, ctx.currentTime + duration);

  noise.connect(filter);
  filter.connect(gainNode(ctx, 0.32, duration));
  noise.start();
  noise.stop(ctx.currentTime + duration);

  playTone(ctx, 48, ctx.currentTime, 0.65, 0.22);
  playTone(ctx, 36, ctx.currentTime + 0.18, 0.75, 0.18);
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
