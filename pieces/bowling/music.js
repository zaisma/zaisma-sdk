// The alley's music: an 1980s synth score played in the browser from oscillators and noise, never a recording, so
// it's light and the game can steer it. A drum machine, a bass, pads and an arpeggio, scheduled a little ahead on the
// audio clock. Two moods: "league" (laid back, warm, the house lights on) and "cosmic" (driving and bright, for the
// lights-down session), with "title" as league without drums. A sting ducks it, and it comes back on the next bar.

/** Each mood: beats a minute, the chords (root notes, MIDI) a bar each, and which parts play. */
const MOODS = {
  title: { beatsPerMin: 92, chords: [45, 41, 48, 43], hasDrums: false, hasArp: true, brightHz: 1400, volume: 0.5 },
  league: { beatsPerMin: 96, chords: [45, 41, 48, 43], hasDrums: true, hasArp: false, brightHz: 1600, volume: 0.42 },
  cosmic: { beatsPerMin: 112, chords: [42, 38, 45, 40], hasDrums: true, hasArp: true, brightHz: 3200, volume: 0.5 },
};
/** A minor chord on a root, as the pad plays it. */
const PAD_STEPS = [0, 3, 7, 12];
/** The arpeggio's sixteenths over the chord. */
const ARP_STEPS = [0, 7, 12, 15, 12, 7, 3, 7, 0, 7, 12, 19, 15, 12, 7, 3];
/** How far ahead the notes are put on the clock, seconds, and how often the scheduler looks, ms. */
const LOOK_AHEAD_SEC = 0.25;
const SCHEDULE_INTERVAL_MS = 60;

const hzOf = (midi) => 440 * 2 ** ((midi - 69) / 12);

/** Starts the music on context into out (it waits silent until a mood is asked). Answers { setMood(name|null), duck(sec) }. */
export function createMusic(audioContext, out, noise) {
  const bus = audioContext.createGain();
  bus.gain.value = 0;
  const tone = audioContext.createBiquadFilter();
  tone.type = "lowpass";
  tone.frequency.value = 1600;
  bus.connect(tone).connect(out);
  // A tape-like echo on the arpeggio and snare.
  const echo = audioContext.createDelay(1);
  const echoGain = audioContext.createGain();
  echoGain.gain.value = 0.28;
  echo.connect(echoGain).connect(echo);
  echoGain.connect(bus);

  let mood = null;
  let nextStepAtSec = 0;
  let stepIndex = 0;
  let duckedUntilSec = 0;

  function voice({ type = "sawtooth", hz, at: atSec, durationSec, volume, attackSec = 0.005, filterHz = null, toEcho = false, detuneCents = 0 }) {
    const oscillator = audioContext.createOscillator();
    oscillator.type = type;
    oscillator.frequency.value = hz;
    oscillator.detune.value = detuneCents;
    const gain = audioContext.createGain();
    gain.gain.setValueAtTime(0, atSec);
    gain.gain.linearRampToValueAtTime(volume, atSec + attackSec);
    gain.gain.exponentialRampToValueAtTime(0.0001, atSec + durationSec);
    let node = oscillator;
    if (filterHz) {
      const filter = audioContext.createBiquadFilter();
      filter.type = "lowpass";
      filter.frequency.value = filterHz;
      node = node.connect(filter);
    }
    node.connect(gain).connect(bus);
    if (toEcho) gain.connect(echo);
    oscillator.start(atSec);
    oscillator.stop(atSec + durationSec + 0.05);
  }
  function hit({ at: atSec, durationSec, volume, filterType, filterHz, q: qualityNumber = 1, toEcho = false }) {
    const source = audioContext.createBufferSource();
    source.buffer = noise;
    const filter = audioContext.createBiquadFilter();
    filter.type = filterType;
    filter.frequency.value = filterHz;
    filter.Q.value = qualityNumber;
    const gain = audioContext.createGain();
    gain.gain.setValueAtTime(volume, atSec);
    gain.gain.exponentialRampToValueAtTime(0.0001, atSec + durationSec);
    source.connect(filter).connect(gain).connect(bus);
    if (toEcho) gain.connect(echo);
    source.start(atSec, Math.random() * 0.5, durationSec + 0.02);
  }
  function kick(atSec) {
    const oscillator = audioContext.createOscillator();
    oscillator.frequency.setValueAtTime(140, atSec);
    oscillator.frequency.exponentialRampToValueAtTime(42, atSec + 0.12);
    const gain = audioContext.createGain();
    gain.gain.setValueAtTime(0.9, atSec);
    gain.gain.exponentialRampToValueAtTime(0.0001, atSec + 0.3);
    oscillator.connect(gain).connect(bus);
    oscillator.start(atSec);
    oscillator.stop(atSec + 0.32);
  }

  /** One sixteenth of the mood, at its time on the clock. */
  function playStep(atSec, step, sixteenthSec) {
    const { chords, hasDrums, hasArp } = MOODS[mood];
    const barIndex = Math.floor(step / 16) % chords.length;
    const stepInBarIndex = step % 16;
    const root = chords[barIndex];
    if (stepInBarIndex === 0) for (const [noteIndex, semitoneNumber] of PAD_STEPS.entries()) {
      voice({ hz: hzOf(root + 12 + semitoneNumber), at: atSec, durationSec: sixteenthSec * 16, volume: 0.035, attackSec: 0.4, filterHz: 1200, detuneCents: noteIndex % 2 ? 8 : -8 });
    }
    // The bass: eighths on the root, an octave jump on the off beat.
    if (stepInBarIndex % 2 === 0) voice({ type: "square", hz: hzOf(root - 12 + (stepInBarIndex % 4 === 2 ? 12 : 0)), at: atSec, durationSec: sixteenthSec * 1.6, volume: 0.12, filterHz: 700 });
    if (hasArp) voice({ type: "square", hz: hzOf(root + 24 + ARP_STEPS[stepInBarIndex]), at: atSec, durationSec: sixteenthSec * 0.9, volume: 0.03, filterHz: 2600, toEcho: true });
    if (hasDrums) {
      if (stepInBarIndex % 4 === 0) kick(atSec);
      if (stepInBarIndex === 4 || stepInBarIndex === 12) hit({ at: atSec, durationSec: 0.18, volume: 0.5, filterType: "bandpass", filterHz: 1800, q: 0.8, toEcho: true });
      if (stepInBarIndex % 2 === 1 || mood === "cosmic") hit({ at: atSec, durationSec: 0.04, volume: stepInBarIndex % 2 ? 0.16 : 0.08, filterType: "highpass", filterHz: 8000 });
    }
  }

  setInterval(() => {
    if (!mood || audioContext.state !== "running") return;
    const sixteenthSec = 60 / MOODS[mood].beatsPerMin / 4;
    if (nextStepAtSec < audioContext.currentTime) nextStepAtSec = audioContext.currentTime + 0.05;
    while (nextStepAtSec < audioContext.currentTime + LOOK_AHEAD_SEC) {
      if (nextStepAtSec >= duckedUntilSec) playStep(nextStepAtSec, stepIndex, sixteenthSec);
      nextStepAtSec += sixteenthSec;
      stepIndex += 1;
    }
  }, SCHEDULE_INTERVAL_MS);

  return {
    /** The music's mood: "title", "league", "cosmic", or null for none. A change starts on the next bar's first beat. */
    setMood(name) {
      if (name === mood) return;
      const now = audioContext.currentTime;
      if (!name) {
        bus.gain.setTargetAtTime(0, now, 0.4);
        mood = null;
        return;
      }
      const isFresh = !mood;
      mood = name;
      if (isFresh) stepIndex = 0;
      else stepIndex = Math.ceil(stepIndex / 16) * 16;
      echo.delayTime.value = (60 / MOODS[name].beatsPerMin) * 0.75;
      bus.gain.setTargetAtTime(MOODS[name].volume, now, 0.6);
      tone.frequency.setTargetAtTime(MOODS[name].brightHz, now, 0.8);
    },
    /** Holds the music back for durationSec while a sting plays, then it picks up on the beat. */
    duck(durationSec) {
      const now = audioContext.currentTime;
      duckedUntilSec = now + durationSec;
      bus.gain.cancelScheduledValues(now);
      bus.gain.setTargetAtTime(mood ? MOODS[mood].volume * 0.15 : 0, now, 0.05);
      bus.gain.setTargetAtTime(mood ? MOODS[mood].volume : 0, now + durationSec, 0.3);
    },
  };
}
