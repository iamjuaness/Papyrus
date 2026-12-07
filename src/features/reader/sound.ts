/** Sounds made on the spot from noise, so the app ships no recordings. */

export type Ambient = "off" | "rain" | "fire" | "room";

export const AMBIENTS: Record<Ambient, string> = {
  off: "Silencio",
  rain: "Lluvia",
  fire: "Chimenea",
  room: "Sala de lectura",
};

let shared: AudioContext | null = null;

function audio() {
  shared ??= new AudioContext();
  void shared.resume();
  return shared;
}

/** `soft` noise is a random walk: most of its weight is in the low notes. */
function noise(context: AudioContext, seconds: number, soft: boolean) {
  const buffer = context.createBuffer(
    1,
    Math.round(context.sampleRate * seconds),
    context.sampleRate,
  );
  const data = buffer.getChannelData(0);
  let last = 0;
  for (let i = 0; i < data.length; i++) {
    const white = Math.random() * 2 - 1;
    last = soft ? (last + 0.02 * white) / 1.02 : white;
    data[i] = soft ? last * 3.5 : white * 0.4;
  }
  return buffer;
}

/** Short pops over the noise: drops on a window, or sparks in a fire. */
function sprinkle(buffer: AudioBuffer, perSecond: number, strength: number) {
  const data = buffer.getChannelData(0);
  for (let n = 0; n < buffer.duration * perSecond; n++) {
    const start = Math.floor(Math.random() * (data.length - 600));
    const loud = Math.random() ** 3 * strength;
    for (let i = 0; i < 600; i++)
      data[start + i] += (Math.random() * 2 - 1) * loud * Math.exp(-i / 90);
  }
}

const SCENES = {
  rain: { soft: false, low: 400, high: 5000, pops: 60, strength: 0.7, gain: 0.35 },
  fire: { soft: true, low: 40, high: 2500, pops: 7, strength: 1.6, gain: 0.6 },
  room: { soft: true, low: 30, high: 320, pops: 0, strength: 0, gain: 0.45 },
};

/** Plays a scene until stopped. */
export function startAmbient(kind: Exclude<Ambient, "off">, volume: number) {
  const context = audio();
  const scene = SCENES[kind];
  const buffer = noise(context, 12, scene.soft);
  if (scene.pops) sprinkle(buffer, scene.pops, scene.strength);
  const source = new AudioBufferSourceNode(context, { buffer, loop: true });
  const high = new BiquadFilterNode(context, { type: "highpass", frequency: scene.low });
  const low = new BiquadFilterNode(context, { type: "lowpass", frequency: scene.high });
  const gain = new GainNode(context, { gain: 0 });
  gain.gain.setTargetAtTime((volume / 100) * scene.gain, context.currentTime, 0.5);
  source.connect(high).connect(low).connect(gain).connect(context.destination);
  source.start();
  return {
    stop: () => {
      source.stop();
      gain.disconnect();
    },
  };
}

/** A sheet of paper sliding over another. */
export function playPage(volume: number) {
  const context = audio();
  const now = context.currentTime;
  const source = new AudioBufferSourceNode(context, {
    buffer: noise(context, 0.35, false),
  });
  const band = new BiquadFilterNode(context, { type: "bandpass", Q: 0.8 });
  band.frequency.setValueAtTime(1500, now);
  band.frequency.exponentialRampToValueAtTime(5000, now + 0.25);
  const gain = new GainNode(context, { gain: 0.0001 });
  gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, volume / 140), now + 0.08);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.34);
  source.connect(band).connect(gain).connect(context.destination);
  source.start();
}
