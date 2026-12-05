import * as Tone from "tone";

/** Metronome voices, all synthesized (nothing to download). `play` schedules
 *  one click at audio-context time `t`; `accent` = first beat of the bar. */
export interface ClickVoice {
  play(t: number, accent: boolean): void;
  silence(): void;
  dispose(): void;
}

export const CLICK_SOUNDS = [
  { id: "beep", label: "Beep", hint: "Classic electronic metronome" },
  { id: "woodblock", label: "Woodblock", hint: "Warm, wooden tock" },
  { id: "stick", label: "Sticks", hint: "Drumsticks clicked together" },
  { id: "cowbell", label: "Cowbell", hint: "Cuts through a loud mix" },
  { id: "hihat", label: "Hi-hat", hint: "Closed hat, sits under the music" },
  { id: "kickhat", label: "Kick + hat", hint: "Kick on 1, hat on the rest" },
  { id: "soft", label: "Soft tick", hint: "Gentle sine blip" },
] as const;

export type ClickSoundId = (typeof CLICK_SOUNDS)[number]["id"];

/** Tone refuses a note scheduled before one it already has queued on the same
 *  synth; a dropped click is better than an exception in the audio scheduler. */
function safe(fn: () => void) {
  try {
    fn();
  } catch {}
}

/** Build a voice routed into `out` (a gain node for click volume).
 *  Volume goes in the constructor: setting `.volume.value` afterwards is
 *  scheduled ~0.1 s ahead, so an immediate preview would play at full level. */
export function makeClickVoice(id: ClickSoundId, out: Tone.ToneAudioNode): ClickVoice {
  const nodes: { dispose(): unknown }[] = [];
  const keep = <T extends { dispose(): unknown }>(n: T) => (nodes.push(n), n);
  const base = {
    silence() {},
    dispose() {
      nodes.forEach((n) => n.dispose());
    },
  };

  switch (id) {
    case "woodblock": {
      const syn = keep(new Tone.MembraneSynth({
        pitchDecay: 0.008, octaves: 2,
        envelope: { attack: 0.001, decay: 0.08, sustain: 0, release: 0.02 }, volume: -3,
      }).connect(out));
      return { ...base, play: (t, a) => safe(() => syn.triggerAttackRelease(a ? "A5" : "E5", 0.05, t)) };
    }
    case "stick": {
      const bp = keep(new Tone.Filter({ type: "bandpass", frequency: 3200, Q: 3 }).connect(out));
      const syn = keep(new Tone.NoiseSynth({
        noise: { type: "white" },
        envelope: { attack: 0.0005, decay: 0.035, sustain: 0, release: 0.01 }, volume: 12,
      }).connect(bp));
      return {
        ...base,
        play: (t, a) =>
          safe(() => {
            bp.frequency.setValueAtTime(a ? 4200 : 3000, t);
            syn.triggerAttackRelease(0.03, t, a ? 1 : 0.7);
          }),
      };
    }
    case "cowbell": {
      const syn = keep(new Tone.MetalSynth({
        harmonicity: 1.4, modulationIndex: 3, resonance: 2600, octaves: 0.6,
        envelope: { attack: 0.001, decay: 0.18, release: 0.05 }, volume: -14,
      }).connect(out));
      return { ...base, play: (t, a) => safe(() => syn.triggerAttackRelease(a ? 800 : 560, 0.12, t, a ? 1 : 0.75)) };
    }
    case "hihat": {
      const hp = keep(new Tone.Filter({ type: "highpass", frequency: 7000 }).connect(out));
      const syn = keep(new Tone.NoiseSynth({
        noise: { type: "white" },
        envelope: { attack: 0.001, decay: 0.045, sustain: 0, release: 0.01 }, volume: -3,
      }).connect(hp));
      return { ...base, play: (t, a) => safe(() => syn.triggerAttackRelease(0.04, t, a ? 1 : 0.6)) };
    }
    case "kickhat": {
      const kick = keep(new Tone.MembraneSynth({
        pitchDecay: 0.04, octaves: 6,
        envelope: { attack: 0.001, decay: 0.25, sustain: 0, release: 0.05 }, volume: -2,
      }).connect(out));
      const hp = keep(new Tone.Filter({ type: "highpass", frequency: 7000 }).connect(out));
      const hat = keep(new Tone.NoiseSynth({
        envelope: { attack: 0.001, decay: 0.04, sustain: 0, release: 0.01 }, volume: 0,
      }).connect(hp));
      return {
        ...base,
        play: (t, a) => safe(() => (a ? kick.triggerAttackRelease("C1", 0.2, t) : hat.triggerAttackRelease(0.03, t, 0.7))),
      };
    }
    case "soft": {
      const syn = keep(new Tone.Synth({
        oscillator: { type: "sine" },
        envelope: { attack: 0.002, decay: 0.06, sustain: 0, release: 0.02 }, volume: -3,
      }).connect(out));
      return {
        ...base,
        play: (t, a) => safe(() => syn.triggerAttackRelease(a ? "E6" : "A5", 0.04, t)),
        silence: () => syn.triggerRelease(),
      };
    }
    case "beep":
    default: {
      const syn = keep(new Tone.Synth({
        oscillator: { type: "square" },
        envelope: { attack: 0.001, decay: 0.045, sustain: 0, release: 0.01 }, volume: -2,
      }).connect(out));
      return {
        ...base,
        play: (t, a) => safe(() => syn.triggerAttackRelease(a ? "C6" : "G5", 0.03, t)),
        silence: () => syn.triggerRelease(),
      };
    }
  }
}
