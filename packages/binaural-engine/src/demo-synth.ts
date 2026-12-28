import { seededPrng, type StemRole } from '@burns-8d/core';

export interface SynthesizedDemoStem {
  id: string;
  name: string;
  role: StemRole;
  left: Float32Array<ArrayBuffer>;
  right: Float32Array<ArrayBuffer>;
}

export interface SynthesizedDemoPack {
  title: string;
  bpm: number;
  sampleRate: number;
  durationSec: number;
  stems: SynthesizedDemoStem[];
}

function midiToHz(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

/**
 * Generates a musical 16-second, 5-stem multitrack (Lead Vocal synth, Backing Harmonies,
 * Electric Rhodes Piano, Sub Bass, and Drums) so users can audition full multi-stem
 * binaural 8D choreography immediately with zero audio uploads.
 */
export function generateDemoStemData(sampleRate = 44100, durationSec = 16): SynthesizedDemoPack {
  const bpm = 120;
  const beatSec = 60 / bpm; // 0.5s
  const numSamples = Math.round(sampleRate * durationSec);
  const rng = seededPrng(20261228);

  const leadL = new Float32Array(numSamples);
  const leadR = new Float32Array(numSamples);
  const bgvL = new Float32Array(numSamples);
  const bgvR = new Float32Array(numSamples);
  const pianoL = new Float32Array(numSamples);
  const pianoR = new Float32Array(numSamples);
  const bassL = new Float32Array(numSamples);
  const bassR = new Float32Array(numSamples);
  const drumL = new Float32Array(numSamples);
  const drumR = new Float32Array(numSamples);

  // Chord progression: Dm9 -> Bbmaj7 -> Fmaj7 -> C6 (2 bars each over 8 bars / 16s)
  const chords: number[][] = [
    [50, 53, 57, 60, 64], // Dm9
    [46, 50, 53, 57, 62], // Bbmaj7
    [53, 57, 60, 64, 67], // Fmaj7
    [48, 52, 55, 57, 62], // C6/9
  ];
  const bassRoots = [38, 34, 41, 36]; // D2, Bb1, F2, C2

  // Expressive vocal melody notes (midi, startBeat, durBeats)
  const melody: Array<[number, number, number]> = [
    [69, 0, 1.5], [72, 1.5, 0.5], [74, 2, 1.5], [72, 3.5, 0.5],
    [69, 4, 2.0], [67, 6, 1.5], [65, 7.5, 0.5],
    [62, 8, 1.5], [65, 9.5, 0.5], [69, 10, 2.0], [67, 12, 1.5], [65, 13.5, 0.5],
    [64, 14, 2.0],
    [69, 16, 1.0], [72, 17, 1.0], [74, 18, 1.5], [76, 19.5, 0.5],
    [77, 20, 2.0], [76, 22, 1.0], [74, 23, 1.0],
    [72, 24, 2.0], [74, 26, 1.0], [72, 27, 1.0],
    [69, 28, 4.0],
  ];

  // 1) Backing Vocal Harmony Choir (wide stereo stacked saw/sine voices with vibrato)
  for (let i = 0; i < numSamples; i++) {
    const t = i / sampleRate;
    const barIdx = Math.floor(t / (beatSec * 4));
    const chordIdx = Math.floor(barIdx / 2) % chords.length;
    const chord = chords[chordIdx];
    const barPhase = (t % (beatSec * 8)) / (beatSec * 8);
    const swell = Math.sin(Math.PI * Math.min(1, barPhase)) * 0.8 + 0.2;

    let sumL = 0;
    let sumR = 0;
    for (let v = 1; v < chord.length; v++) {
      const f = midiToHz(chord[v] + 12);
      const vib = 1 + Math.sin(2 * Math.PI * (4.6 + v * 0.3) * t) * 0.004;
      const panL = v % 2 === 0 ? 0.9 : 0.45;
      const panR = v % 2 === 0 ? 0.45 : 0.9;
      const wave =
        Math.sin(2 * Math.PI * f * vib * t) * 0.65 +
        Math.sin(2 * Math.PI * f * 2 * vib * t) * 0.22 +
        Math.sin(2 * Math.PI * f * 3 * vib * t) * 0.08;
      sumL += wave * panL;
      sumR += wave * panR;
    }
    bgvL[i] = sumL * 0.085 * swell;
    bgvR[i] = sumR * 0.085 * swell;
  }

  // 2) Electric Rhodes Piano (warm bell attack + gentle stereo tremolo)
  for (let bar = 0; bar < 8; bar++) {
    const chord = chords[Math.floor(bar / 2) % chords.length];
    const hitBeats = [bar * 4, bar * 4 + 2.5];
    for (const beat of hitBeats) {
      const startSample = Math.round(beat * beatSec * sampleRate);
      const lenSamples = Math.min(numSamples - startSample, Math.round(2.4 * sampleRate));
      for (let k = 0; k < lenSamples; k++) {
        const localT = k / sampleRate;
        const env = (1 - Math.exp(-localT * 90)) * Math.exp(-localT * 1.45);
        const bellEnv = Math.exp(-localT * 9);
        let sample = 0;
        for (const midi of chord) {
          const f = midiToHz(midi);
          sample += Math.sin(2 * Math.PI * f * localT) + Math.sin(2 * Math.PI * f * 2 * localT) * 0.28 * bellEnv;
        }
        const pan = 0.5 + 0.35 * Math.sin(2 * Math.PI * 1.8 * ((startSample + k) / sampleRate));
        const val = sample * env * 0.075;
        pianoL[startSample + k] += val * (1 - pan * 0.45);
        pianoR[startSample + k] += val * (0.55 + pan * 0.45);
      }
    }
  }

  // 3) Lead Vocal Synth (expressive formant-like harmonic voice with vibrato + glide)
  for (const [midi, startBeat, durBeats] of melody) {
    const startSample = Math.round(startBeat * beatSec * sampleRate);
    const lenSamples = Math.min(numSamples - startSample, Math.round(durBeats * beatSec * sampleRate));
    const f = midiToHz(midi);
    for (let k = 0; k < lenSamples; k++) {
      const localT = k / sampleRate;
      const u = k / Math.max(1, lenSamples);
      const env = Math.min(1, localT / 0.045) * Math.min(1, (1 - u) * 7.5);
      const vib = 1 + Math.sin(2 * Math.PI * 5.3 * localT) * 0.006 * Math.min(1, localT * 2.5);
      // Blended vocal harmonic spectrum (fundamental + warm 2nd/3rd/4th formants)
      const val =
        (Math.sin(2 * Math.PI * f * vib * localT) * 0.58 +
          Math.sin(2 * Math.PI * f * 2 * vib * localT) * 0.25 +
          Math.sin(2 * Math.PI * f * 3 * vib * localT) * 0.12 +
          Math.sin(2 * Math.PI * f * 5 * vib * localT) * 0.05) *
        env *
        0.34;
      leadL[startSample + k] += val;
      leadR[startSample + k] += val * 0.98;
    }
  }

  // 4) Sub Bass (punchy deep sine + subtle 2nd harmonic warmth)
  for (let bar = 0; bar < 8; bar++) {
    const rootMidi = bassRoots[Math.floor(bar / 2) % bassRoots.length];
    const f = midiToHz(rootMidi);
    const hitBeats = [bar * 4, bar * 4 + 1.5, bar * 4 + 3];
    for (const beat of hitBeats) {
      const startSample = Math.round(beat * beatSec * sampleRate);
      const lenSamples = Math.min(numSamples - startSample, Math.round(1.1 * beatSec * sampleRate));
      for (let k = 0; k < lenSamples; k++) {
        const localT = k / sampleRate;
        const env = Math.min(1, localT / 0.012) * Math.exp(-localT * 3.1);
        const val =
          (Math.sin(2 * Math.PI * f * localT) * 0.8 +
            Math.sin(2 * Math.PI * f * 2 * localT) * 0.22 * Math.exp(-localT * 7)) *
          env *
          0.38;
        bassL[startSample + k] += val;
        bassR[startSample + k] += val;
      }
    }
  }

  // 5) Drums (kick, snare, stereo hi-hat groove)
  const totalBeats = Math.round(durationSec / beatSec);
  for (let b = 0; b < totalBeats; b++) {
    const beatInBar = b % 4;
    const startSample = Math.round(b * beatSec * sampleRate);

    // Kick on 0 & 2 (and syncopated 2.5)
    if (beatInBar === 0 || beatInBar === 2) {
      const kickLen = Math.min(numSamples - startSample, Math.round(0.26 * sampleRate));
      let phase = 0;
      for (let k = 0; k < kickLen; k++) {
        const t = k / sampleRate;
        const freq = 48 + 115 * Math.exp(-t * 32);
        phase += (2 * Math.PI * freq) / sampleRate;
        const env = Math.exp(-t * 14);
        const v = Math.sin(phase) * env * 0.44;
        drumL[startSample + k] += v;
        drumR[startSample + k] += v;
      }
    }

    // Snare on 1 & 3
    if (beatInBar === 1 || beatInBar === 3) {
      const snareLen = Math.min(numSamples - startSample, Math.round(0.18 * sampleRate));
      for (let k = 0; k < snareLen; k++) {
        const t = k / sampleRate;
        const noise = (rng() * 2 - 1) * Math.exp(-t * 22);
        const body = Math.sin(2 * Math.PI * 190 * t) * Math.exp(-t * 28);
        const v = (noise * 0.24 + body * 0.16);
        drumL[startSample + k] += v * 0.96;
        drumR[startSample + k] += v;
      }
    }

    // 8th-note hi-hats
    for (const sub of [0, 0.5]) {
      const hatStart = Math.round((b + sub) * beatSec * sampleRate);
      const hatLen = Math.min(numSamples - hatStart, Math.round(0.055 * sampleRate));
      let prevNoise = 0;
      for (let k = 0; k < hatLen; k++) {
        const t = k / sampleRate;
        const n = rng() * 2 - 1;
        const hp = n - prevNoise * 0.85;
        prevNoise = n;
        const v = hp * Math.exp(-t * 72) * (sub === 0 ? 0.085 : 0.055);
        drumL[hatStart + k] += v * (sub === 0 ? 0.8 : 1.0);
        drumR[hatStart + k] += v * (sub === 0 ? 1.0 : 0.78);
      }
    }
  }

  return {
    title: 'Midnight Choir (5-Stem Demo)',
    bpm,
    sampleRate,
    durationSec,
    stems: [
      { id: 'demo-lead', name: 'Lead Vocal', role: 'lead_vocals', left: leadL, right: leadR },
      { id: 'demo-bgv', name: 'Backing Harmonies', role: 'backing_vocals', left: bgvL, right: bgvR },
      { id: 'demo-piano', name: 'Rhodes Piano', role: 'piano', left: pianoL, right: pianoR },
      { id: 'demo-bass', name: 'Sub Bass', role: 'bass', left: bassL, right: bassR },
      { id: 'demo-drums', name: 'Drums & Hats', role: 'drums', left: drumL, right: drumR },
    ],
  };
}

/**
 * Convenience wrapper that turns synthesized Float32Arrays into Web Audio AudioBuffers.
 */
export function createDemoStemBuffers(ctx: BaseAudioContext): {
  title: string;
  bpm: number;
  durationSec: number;
  stems: Array<{ id: string; name: string; role: StemRole; buffer: AudioBuffer }>;
} {
  const pack = generateDemoStemData(ctx.sampleRate, 16);
  return {
    title: pack.title,
    bpm: pack.bpm,
    durationSec: pack.durationSec,
    stems: pack.stems.map((s) => {
      const buffer = ctx.createBuffer(2, s.left.length, pack.sampleRate);
      buffer.copyToChannel(s.left, 0);
      buffer.copyToChannel(s.right, 1);
      return { id: s.id, name: s.name, role: s.role, buffer };
    }),
  };
}
