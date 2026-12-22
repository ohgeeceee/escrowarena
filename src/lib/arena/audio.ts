/**
 * Procedural sound effects — zero audio assets.
 *
 * Every sound is synthesized on demand with the Web Audio API: oscillators,
 * short noise bursts, filters and gain envelopes. The AudioContext is created
 * lazily on the first user gesture and the master gain is kept deliberately low
 * so the effects sit under the UI rather than on top of it.
 */

export type SfxName =
  | "hover"
  | "click"
  | "lock"
  | "lockBot"
  | "tick"
  | "tickHigh"
  | "whoosh"
  | "flip"
  | "impact"
  | "coinRing"
  | "clash"
  | "shatter"
  | "victory"
  | "defeat";

const STORAGE_KEY = "wager-arena:muted";
const MASTER_GAIN = 0.42;

type AudioContextCtor = typeof AudioContext;

let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let noiseBuffer: AudioBuffer | null = null;
let muted = false;
let hydrated = false;
const listeners = new Set<() => void>();

function audioCtor(): AudioContextCtor | null {
  if (typeof window === "undefined") return null;
  const w = window as typeof window & { webkitAudioContext?: AudioContextCtor };
  return window.AudioContext ?? w.webkitAudioContext ?? null;
}

function hydrate(): void {
  if (hydrated || typeof window === "undefined") return;
  hydrated = true;
  try {
    muted = window.localStorage.getItem(STORAGE_KEY) === "1";
  } catch {
    muted = false;
  }
}

function emit(): void {
  for (const listener of listeners) listener();
}

export function hydrateMuted(): void {
  hydrate();
  emit();
}

export function isMuted(): boolean {
  hydrate();
  return muted;
}

export function subscribeMuted(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function setMuted(next: boolean): void {
  hydrate();
  muted = next;
  try {
    window.localStorage.setItem(STORAGE_KEY, next ? "1" : "0");
  } catch {
    /* private mode: mute still applies to this tab */
  }
  emit();
}

function context(): AudioContext | null {
  hydrate();
  const Ctor = audioCtor();
  if (!Ctor) return null;
  if (!ctx) {
    try {
      ctx = new Ctor();
      master = ctx.createGain();
      master.gain.value = MASTER_GAIN;
      master.connect(ctx.destination);
    } catch {
      ctx = null;
      master = null;
      return null;
    }
  }
  if (ctx.state === "suspended") void ctx.resume().catch(() => undefined);
  return ctx;
}

function getNoise(ac: AudioContext): AudioBuffer {
  if (noiseBuffer && noiseBuffer.sampleRate === ac.sampleRate) return noiseBuffer;
  const length = Math.floor(ac.sampleRate * 1.2);
  const buffer = ac.createBuffer(1, length, ac.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < length; i += 1) data[i] = Math.random() * 2 - 1;
  noiseBuffer = buffer;
  return buffer;
}

type ToneOpts = {
  freq: number;
  freqEnd?: number;
  type?: OscillatorType;
  duration: number;
  gain: number;
  when?: number;
  attack?: number;
  detune?: number;
};

function tone(ac: AudioContext, out: AudioNode, o: ToneOpts): void {
  const t0 = ac.currentTime + (o.when ?? 0);
  const osc = ac.createOscillator();
  const g = ac.createGain();
  osc.type = o.type ?? "sine";
  osc.frequency.setValueAtTime(Math.max(20, o.freq), t0);
  if (o.freqEnd !== undefined) {
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, o.freqEnd), t0 + o.duration);
  }
  if (o.detune) osc.detune.setValueAtTime(o.detune, t0);
  const attack = Math.min(o.attack ?? 0.006, o.duration * 0.5);
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(Math.max(0.0002, o.gain), t0 + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + o.duration);
  osc.connect(g);
  g.connect(out);
  osc.start(t0);
  osc.stop(t0 + o.duration + 0.03);
}

type NoiseOpts = {
  duration: number;
  gain: number;
  when?: number;
  type?: BiquadFilterType;
  freq: number;
  freqEnd?: number;
  q?: number;
  attack?: number;
};

function noise(ac: AudioContext, out: AudioNode, o: NoiseOpts): void {
  const t0 = ac.currentTime + (o.when ?? 0);
  const src = ac.createBufferSource();
  src.buffer = getNoise(ac);
  src.loop = true;
  const filter = ac.createBiquadFilter();
  filter.type = o.type ?? "bandpass";
  filter.frequency.setValueAtTime(o.freq, t0);
  if (o.freqEnd !== undefined) {
    filter.frequency.exponentialRampToValueAtTime(Math.max(30, o.freqEnd), t0 + o.duration);
  }
  filter.Q.value = o.q ?? 0.8;
  const g = ac.createGain();
  const attack = Math.min(o.attack ?? 0.004, o.duration * 0.5);
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(Math.max(0.0002, o.gain), t0 + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + o.duration);
  src.connect(filter);
  filter.connect(g);
  g.connect(out);
  src.start(t0);
  src.stop(t0 + o.duration + 0.04);
}

function playInto(ac: AudioContext, out: AudioNode, name: SfxName): void {
  switch (name) {
    case "hover": {
      // tiny mechanical tick: a clipped noise transient + a short high blip
      noise(ac, out, { duration: 0.018, gain: 0.035, type: "highpass", freq: 2200, q: 0.7 });
      tone(ac, out, { freq: 1850, freqEnd: 1250, type: "triangle", duration: 0.028, gain: 0.022 });
      break;
    }
    case "click": {
      noise(ac, out, { duration: 0.02, gain: 0.055, type: "highpass", freq: 1500 });
      tone(ac, out, { freq: 760, freqEnd: 420, type: "triangle", duration: 0.05, gain: 0.07 });
      break;
    }
    case "lock": {
      // deep bass thud + low noise thump + metallic latch click
      tone(ac, out, { freq: 150, freqEnd: 42, duration: 0.34, gain: 0.52, attack: 0.008 });
      tone(ac, out, { freq: 92, freqEnd: 38, type: "triangle", duration: 0.26, gain: 0.26 });
      noise(ac, out, { duration: 0.14, gain: 0.16, type: "lowpass", freq: 260, freqEnd: 90 });
      noise(ac, out, { duration: 0.02, gain: 0.07, type: "highpass", freq: 2600, when: 0.005 });
      tone(ac, out, { freq: 1680, freqEnd: 980, type: "square", duration: 0.022, gain: 0.025, when: 0.004 });
      break;
    }
    case "lockBot": {
      tone(ac, out, { freq: 128, freqEnd: 58, duration: 0.2, gain: 0.24, attack: 0.008 });
      noise(ac, out, { duration: 0.06, gain: 0.06, type: "lowpass", freq: 420, freqEnd: 160 });
      noise(ac, out, { duration: 0.015, gain: 0.04, type: "highpass", freq: 2400 });
      break;
    }
    case "tick": {
      tone(ac, out, { freq: 1320, duration: 0.055, gain: 0.085 });
      tone(ac, out, { freq: 2640, duration: 0.03, gain: 0.03 });
      noise(ac, out, { duration: 0.012, gain: 0.025, type: "highpass", freq: 3000 });
      break;
    }
    case "tickHigh": {
      tone(ac, out, { freq: 740, freqEnd: 880, duration: 0.11, gain: 0.11 });
      tone(ac, out, { freq: 1480, duration: 0.06, gain: 0.045 });
      noise(ac, out, { duration: 0.02, gain: 0.03, type: "highpass", freq: 2400 });
      break;
    }
    case "whoosh": {
      noise(ac, out, {
        duration: 0.5,
        gain: 0.13,
        type: "bandpass",
        freq: 380,
        freqEnd: 2600,
        q: 1.1,
        attack: 0.12,
      });
      break;
    }
    case "flip": {
      noise(ac, out, {
        duration: 0.22,
        gain: 0.1,
        type: "bandpass",
        freq: 1400,
        freqEnd: 4200,
        q: 1.4,
        attack: 0.03,
      });
      tone(ac, out, { freq: 520, freqEnd: 1180, type: "triangle", duration: 0.16, gain: 0.05 });
      break;
    }
    case "impact": {
      tone(ac, out, { freq: 118, freqEnd: 40, duration: 0.42, gain: 0.42, attack: 0.006 });
      tone(ac, out, { freq: 70, freqEnd: 34, type: "triangle", duration: 0.36, gain: 0.28 });
      noise(ac, out, { duration: 0.2, gain: 0.17, type: "lowpass", freq: 900, freqEnd: 120 });
      noise(ac, out, { duration: 0.09, gain: 0.05, type: "highpass", freq: 1900 });
      break;
    }
    case "coinRing": {
      // inharmonic partials with slight beating = ringing metal
      const partials: Array<[number, number, number]> = [
        [1976, 0.11, 1.35],
        [2660, 0.095, 1.1],
        [3515, 0.075, 0.95],
        [4390, 0.06, 0.8],
        [5270, 0.048, 0.65],
        [6740, 0.033, 0.5],
        [8120, 0.022, 0.4],
      ];
      partials.forEach(([f, g, d], i) => {
        tone(ac, out, { freq: f, duration: d, gain: g, when: i * 0.004, attack: 0.002 });
        tone(ac, out, { freq: f + 2.6 + i * 0.4, duration: d * 0.9, gain: g * 0.45, when: i * 0.004 });
      });
      noise(ac, out, { duration: 0.025, gain: 0.075, type: "highpass", freq: 3200 });
      break;
    }
    case "clash": {
      noise(ac, out, {
        duration: 0.3,
        gain: 0.2,
        type: "bandpass",
        freq: 2600,
        freqEnd: 900,
        q: 1.5,
      });
      tone(ac, out, { freq: 190, freqEnd: 76, type: "sawtooth", duration: 0.24, gain: 0.16 });
      tone(ac, out, { freq: 1720, freqEnd: 2380, type: "square", duration: 0.09, gain: 0.05 });
      tone(ac, out, { freq: 2460, freqEnd: 1520, type: "square", duration: 0.1, gain: 0.04, when: 0.04 });
      break;
    }
    case "shatter": {
      noise(ac, out, {
        duration: 0.38,
        gain: 0.17,
        type: "highpass",
        freq: 1800,
        freqEnd: 5200,
        attack: 0.008,
      });
      const shards = [3100, 4200, 2600, 5400, 3700, 4600];
      shards.forEach((f, i) => {
        tone(ac, out, {
          freq: f,
          freqEnd: f * 0.72,
          type: "triangle",
          duration: 0.16,
          gain: 0.04,
          when: 0.02 + i * 0.035,
        });
      });
      break;
    }
    case "victory": {
      // rising chime: C5 E5 G5 C6 E6 + shimmer tail
      const notes: Array<[number, number]> = [
        [523.25, 0],
        [659.25, 0.095],
        [783.99, 0.19],
        [1046.5, 0.285],
        [1318.51, 0.4],
      ];
      notes.forEach(([f, when]) => {
        tone(ac, out, { freq: f, duration: 0.75, gain: 0.11, when, attack: 0.012 });
        tone(ac, out, { freq: f * 2, duration: 0.45, gain: 0.045, when, attack: 0.01 });
        tone(ac, out, { freq: f * 1.5, type: "triangle", duration: 0.5, gain: 0.035, when: when + 0.01 });
      });
      tone(ac, out, { freq: 1567.98, duration: 1.2, gain: 0.05, when: 0.5, attack: 0.02 });
      tone(ac, out, { freq: 2093, duration: 1.1, gain: 0.03, when: 0.54, attack: 0.02 });
      noise(ac, out, { duration: 0.8, gain: 0.018, type: "highpass", freq: 5200, when: 0.42, attack: 0.2 });
      break;
    }
    case "defeat": {
      const notes: Array<[number, number, number]> = [
        [220, 0, 0.55],
        [185, 0.16, 0.55],
        [146.83, 0.33, 0.9],
      ];
      notes.forEach(([f, when, d]) => {
        tone(ac, out, { freq: f, duration: d, gain: 0.14, when, attack: 0.02 });
        tone(ac, out, { freq: f * 0.5, type: "triangle", duration: d, gain: 0.12, when, attack: 0.02 });
        tone(ac, out, { freq: f * 1.498, type: "triangle", duration: d * 0.8, gain: 0.035, when, attack: 0.02 });
      });
      noise(ac, out, { duration: 0.7, gain: 0.03, type: "lowpass", freq: 420, when: 0.05, attack: 0.1 });
      break;
    }
  }
}

/**
 * Play a synthesized effect. Safe to call anywhere in the browser; silently
 * does nothing during SSR, when muted, or before the first user gesture.
 */
export function playSfx(name: SfxName): void {
  if (typeof window === "undefined") return;
  hydrate();
  if (muted) return;
  // Don't create an AudioContext just for hover sounds before any interaction.
  if (name === "hover" && !ctx) return;
  const ac = context();
  if (!ac || !master) return;
  try {
    playInto(ac, master, name);
  } catch {
    /* audio is a progressive enhancement; never let it break gameplay */
  }
}
