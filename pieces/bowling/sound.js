// The alley's sound, made as it plays from a few tones and noise (no recordings): the ball's rumble down the boards,
// louder the faster it rolls; each knock of pin on pin, ball on pin and pin on wood from the physics' own hits, so a
// strike sounds like the ten pins it is; the ball dropping into the gutter; and a chime for a strike or a spare. Under it
// the room: the tubes' hum and the other lanes, a ball rolling and pins falling somewhere along the row every few
// seconds; then the lights going down with a clunk and a low synth swell for the cosmic session. Over it the
// interface's own sounds (chunky key presses, screens sliding in, the scoring machine's dots ticking), the music
// (music.js) and the stings: a strike's fanfare, a turkey's bigger one, a gutter's sad bend, the game's last chord.
// Muted under ?mute=1 or a scripted browser unless ?sound=1.

import { createMusic } from "./music.js";

const query = new URLSearchParams(location.search);
const isMuted = !query.has("sound") && (query.has("mute") || navigator.webdriver === true);

/** Starts the sound once the page has been pressed (browsers wait for that). Answers its calls; all quiet when muted. */
export function createSound() {
  let audioContext = null;
  let master = null;
  let noise = null;
  let rumble = null;
  const start = () => {
    if (audioContext || isMuted) return;
    audioContext = new AudioContext();
    master = audioContext.createGain();
    master.gain.value = 0.8;
    const compressor = audioContext.createDynamicsCompressor();
    master.connect(compressor).connect(audioContext.destination);
    // A second of noise, reused by every knock.
    noise = audioContext.createBuffer(1, audioContext.sampleRate, audioContext.sampleRate);
    const samples = noise.getChannelData(0);
    let brownNumber = 0;
    for (let index = 0; index < samples.length; index += 1) {
      brownNumber = (brownNumber + (Math.random() * 2 - 1) * 0.06) * 0.985;
      samples[index] = index % 2 ? Math.random() * 2 - 1 : brownNumber * 6;
    }
    // The rumble runs all the time, silent until the ball rolls: low noise through a low filter.
    const source = audioContext.createBufferSource();
    source.buffer = noise;
    source.loop = true;
    const low = audioContext.createBiquadFilter();
    low.type = "lowpass";
    low.frequency.value = 180;
    const gain = audioContext.createGain();
    gain.gain.value = 0;
    source.connect(low).connect(gain).connect(master);
    source.start();
    rumble = { gain, low };
    // The room: a soft band of noise for the people and the tubes' 120 Hz hum, under everything.
    const room = audioContext.createBufferSource();
    room.buffer = noise;
    room.loop = true;
    const roomBand = audioContext.createBiquadFilter();
    roomBand.type = "bandpass";
    roomBand.frequency.value = 520;
    roomBand.Q.value = 0.6;
    const roomGain = audioContext.createGain();
    roomGain.gain.value = 0.035;
    room.connect(roomBand).connect(roomGain).connect(master);
    room.start();
    const hum = audioContext.createOscillator();
    hum.frequency.value = 120;
    const humGain = audioContext.createGain();
    humGain.gain.value = 0.006;
    hum.connect(humGain).connect(master);
    hum.start();
    ambience = { humGain };
    neighbourSoon();
    music = createMusic(audioContext, master, noise);
    if (moodWanted) music.setMood(moodWanted);
  };
  let music = null;
  let moodWanted = null;
  /** The other lanes: a far ball every few seconds, rolling, then its pins, off to one side. */
  let ambience = null;
  function neighbourSoon() {
    setTimeout(() => {
      if (!audioContext) return;
      if (audioContext.state === "running" && !document.hidden) farLane();
      neighbourSoon();
    }, 3500 + Math.random() * 7000);
  }
  function farLane() {
    const now = audioContext.currentTime;
    const pan = audioContext.createStereoPanner();
    pan.pan.value = (Math.random() < 0.5 ? -1 : 1) * (0.4 + Math.random() * 0.5);
    const far = audioContext.createBiquadFilter();
    far.type = "lowpass";
    far.frequency.value = 2200;
    pan.connect(far).connect(master);
    const rollSec = 2.2 + Math.random() * 0.8;
    const source = audioContext.createBufferSource();
    source.buffer = noise;
    source.loop = true;
    const low = audioContext.createBiquadFilter();
    low.type = "lowpass";
    low.frequency.value = 160;
    const gain = audioContext.createGain();
    gain.gain.setValueAtTime(0, now);
    gain.gain.linearRampToValueAtTime(0.18, now + 0.3);
    gain.gain.linearRampToValueAtTime(0.12, now + rollSec);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + rollSec + 0.4);
    source.connect(low).connect(gain).connect(pan);
    source.start(now);
    source.stop(now + rollSec + 0.5);
    const pinCount = 3 + Math.floor(Math.random() * 12);
    for (let pinIndex = 0; pinIndex < pinCount; pinIndex += 1) {
      knock({ frequencyHz: 1100 + Math.random() * 1200, volume: 0.14 * Math.random() + 0.05, durationSec: 0.12, at: now + rollSec + pinIndex * (0.02 + Math.random() * 0.05), into: pan });
    }
  }
  addEventListener("pointerdown", start, { once: false });
  addEventListener("keydown", start, { once: false });

  function knock({ frequencyHz, volume, durationSec, q: qualityNumber = 6, at: atSec = null, into = null }) {
    if (!audioContext) return;
    const now = atSec ?? audioContext.currentTime;
    const out = into ?? master;
    const source = audioContext.createBufferSource();
    source.buffer = noise;
    const band = audioContext.createBiquadFilter();
    band.type = "bandpass";
    band.frequency.value = frequencyHz;
    band.Q.value = qualityNumber;
    const gain = audioContext.createGain();
    gain.gain.setValueAtTime(volume, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);
    source.connect(band).connect(gain).connect(out);
    source.start(now, Math.random() * 0.8, durationSec + 0.02);
    // The wooden body of the pin: a short tone under the click.
    const tone = audioContext.createOscillator();
    tone.frequency.value = frequencyHz * 0.42;
    const toneGain = audioContext.createGain();
    toneGain.gain.setValueAtTime(volume * 0.5, now);
    toneGain.gain.exponentialRampToValueAtTime(0.0001, now + durationSec * 0.6);
    tone.connect(toneGain).connect(out);
    tone.start(now);
    tone.stop(now + durationSec);
  }

  /** A short synth note: the interface's voice, a square or triangle through a quick envelope. */
  function blip({ hz, toHz = null, durationSec = 0.08, volume: volumeNumber = 0.12, type = "square", at: atSec = null }) {
    if (!audioContext) return;
    const now = atSec ?? audioContext.currentTime;
    const tone = audioContext.createOscillator();
    tone.type = type;
    tone.frequency.setValueAtTime(hz, now);
    if (toHz) tone.frequency.exponentialRampToValueAtTime(toHz, now + durationSec);
    const gain = audioContext.createGain();
    gain.gain.setValueAtTime(volumeNumber, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);
    tone.connect(gain).connect(master);
    tone.start(now);
    tone.stop(now + durationSec + 0.02);
  }
  /** A run of notes, semitones over a root (MIDI), each stepSec apart. */
  function run(root, steps, stepSec, { volume: volumeNumber = 0.12, type = "square", lastSec = 0.35 } = {}) {
    if (!audioContext) return;
    const now = audioContext.currentTime;
    steps.forEach((step, stepIndex) => {
      const isLast = stepIndex === steps.length - 1;
      blip({ hz: 440 * 2 ** ((root + step - 69) / 12), durationSec: isLast ? lastSec : stepSec * 1.4, volume: volumeNumber, type, at: now + stepIndex * stepSec });
    });
  }
  /** A chord held, its notes semitones over a root, swelling and fading. */
  function chord(root, steps, durationSec, volumeNumber = 0.05) {
    if (!audioContext) return;
    const now = audioContext.currentTime;
    for (const [noteIndex, step] of steps.entries()) {
      const tone = audioContext.createOscillator();
      tone.type = "sawtooth";
      tone.frequency.value = 440 * 2 ** ((root + step - 69) / 12);
      tone.detune.value = noteIndex % 2 ? 9 : -9;
      const filter = audioContext.createBiquadFilter();
      filter.type = "lowpass";
      filter.frequency.setValueAtTime(800, now);
      filter.frequency.exponentialRampToValueAtTime(3600, now + 0.25);
      const gain = audioContext.createGain();
      gain.gain.setValueAtTime(0, now);
      gain.gain.linearRampToValueAtTime(volumeNumber, now + 0.04);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);
      tone.connect(filter).connect(gain).connect(master);
      tone.start(now);
      tone.stop(now + durationSec + 0.05);
    }
  }

  let frameKnockCount = 0;
  return {
    /** The music's mood: "title", "league", "cosmic" or null. Waits for the first press when the page hasn't had one. */
    music(mood) {
      moodWanted = mood;
      music?.setMood(mood);
    },
    /**
     * The interface: "press" (a key going down), "hover", "in" (a screen arriving), "out" (one leaving), "turn" (a
     * name sliding across), "tick" (the scoring machine's dot), "join" (a phone joining the lane), "back".
     */
    ui(name) {
      if (!audioContext) return;
      if (name === "press") {
        knock({ frequencyHz: 180, volume: 0.5, durationSec: 0.06, q: 2 });
        blip({ hz: 880, toHz: 1320, durationSec: 0.06, volume: 0.08 });
      } else if (name === "hover") blip({ hz: 1760, durationSec: 0.025, volume: 0.03, type: "triangle" });
      else if (name === "in") {
        blip({ hz: 330, toHz: 990, durationSec: 0.16, volume: 0.06, type: "triangle" });
        knock({ frequencyHz: 3000, volume: 0.12, durationSec: 0.12, q: 0.7 });
      } else if (name === "out") blip({ hz: 990, toHz: 330, durationSec: 0.14, volume: 0.05, type: "triangle" });
      else if (name === "turn") {
        knock({ frequencyHz: 2200, volume: 0.18, durationSec: 0.22, q: 0.5 });
        run(72, [0, 7], 0.07, { volume: 0.06, lastSec: 0.14 });
      } else if (name === "tick") blip({ hz: 2400 + Math.random() * 200, durationSec: 0.012, volume: 0.025 });
      else if (name === "join") run(72, [0, 4, 7, 12], 0.06, { volume: 0.07, type: "triangle", lastSec: 0.25 });
      else if (name === "back") blip({ hz: 660, toHz: 440, durationSec: 0.1, volume: 0.07 });
    },
    /**
     * A sting over the music, which ducks for it: "strike", "spare", "double", "turkey", "gutter", "split", "start"
     * (a game begins) or "over" (the game's last frame is bowled).
     */
    sting(name) {
      if (!audioContext) return;
      const durationSec = { strike: 1.6, double: 1.9, turkey: 2.6, spare: 1.1, gutter: 1.2, start: 1.4, over: 3 }[name] ?? 1;
      music?.duck(durationSec);
      if (name === "strike") {
        run(69, [0, 4, 7, 12, 16], 0.07, { volume: 0.09, lastSec: 0.6 });
        chord(57, [0, 4, 7, 12], 1.4);
      } else if (name === "double") {
        run(71, [0, 4, 7, 12, 16, 19], 0.06, { volume: 0.09, lastSec: 0.7 });
        chord(59, [0, 4, 7, 12], 1.7);
      } else if (name === "turkey") {
        run(69, [0, 4, 7, 12, 7, 12, 16, 19, 24], 0.065, { volume: 0.09, lastSec: 0.9 });
        chord(57, [0, 4, 7, 11, 14], 2.4, 0.06);
        knock({ frequencyHz: 120, volume: 0.9, durationSec: 0.5, q: 1 });
      } else if (name === "spare") {
        run(67, [0, 5, 9, 12], 0.07, { volume: 0.08, type: "triangle", lastSec: 0.4 });
        chord(55, [0, 5, 9], 0.9, 0.04);
      } else if (name === "gutter") {
        // The sad trombone's bend, in square wave.
        [0, 1, 2].forEach((noteIndex) => blip({ hz: 392 * 2 ** (-noteIndex / 12), toHz: 392 * 2 ** ((-noteIndex - 0.6) / 12), durationSec: 0.24, volume: 0.07, at: audioContext.currentTime + noteIndex * 0.26 }));
        blip({ hz: 330, toHz: 250, durationSec: 0.6, volume: 0.08, at: audioContext.currentTime + 0.78 });
      } else if (name === "start") {
        run(57, [0, 7, 12, 16, 19, 24], 0.05, { volume: 0.07, lastSec: 0.4 });
      } else if (name === "over") {
        run(57, [0, 4, 7, 12], 0.12, { volume: 0.08, lastSec: 0.5 });
        setTimeout(() => chord(53, [0, 4, 7, 11, 14, 19], 2.4, 0.055), 500);
      }
    },

    /** The ball rolling at speedMPerSec (0 when it isn't), and whether it's in the gutter. */
    roll(speedMPerSec, isInGutter) {
      if (!rumble) return;
      const loudnessNumber = Math.min(1, speedMPerSec / 9) * (isInGutter ? 0.55 : 0.9);
      rumble.gain.gain.setTargetAtTime(loudnessNumber, audioContext.currentTime, 0.08);
      rumble.low.frequency.setTargetAtTime(isInGutter ? 420 : 140 + speedMPerSec * 14, audioContext.currentTime, 0.1);
    },
    /** A hit the physics heard: pins and the ball knocking. */
    hit(hit) {
      if (!audioContext || hit.speedMPerSec < 0.25 || frameKnockCount > 6) return;
      frameKnockCount += 1;
      const names = [hit.surfaceName, hit.otherSurfaceName];
      const isPin = names.includes("pin");
      if (!isPin) return;
      const isBall = names.includes("ball");
      const volumeNumber = Math.min(1, hit.speedMPerSec / (isBall ? 5 : 3)) * (isBall ? 1 : 0.7);
      knock({ frequencyHz: isBall ? 900 + Math.random() * 300 : 1500 + Math.random() * 900, volume: volumeNumber, durationSec: isBall ? 0.22 : 0.12 });
    },
    /** Once a frame, so a burst of knocks in one frame stays a clatter and never a roar. */
    frame() {
      frameKnockCount = 0;
    },
    /** The ball landing on the boards out of the hand. */
    drop() {
      knock({ frequencyHz: 120, volume: 0.9, durationSec: 0.25, q: 1.5 });
    },
    /** The ball dropping off the lane into the gutter: a hollow thud. */
    gutter() {
      knock({ frequencyHz: 210, volume: 0.7, durationSec: 0.3, q: 2 });
    },
    /** The ball coming back up the return: a rumble under the floor, and the clack as it meets the others. */
    ballReturn() {
      if (!audioContext) return;
      const now = audioContext.currentTime;
      const source = audioContext.createBufferSource();
      source.buffer = noise;
      source.loop = true;
      const low = audioContext.createBiquadFilter();
      low.type = "lowpass";
      low.frequency.value = 90;
      const gain = audioContext.createGain();
      gain.gain.setValueAtTime(0, now);
      gain.gain.linearRampToValueAtTime(0.5, now + 0.6);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 1.6);
      source.connect(low).connect(gain).connect(master);
      source.start(now);
      source.stop(now + 1.7);
      knock({ frequencyHz: 1300, volume: 0.5, durationSec: 0.09, q: 9, at: now + 1.55 });
      knock({ frequencyHz: 1150, volume: 0.25, durationSec: 0.07, q: 9, at: now + 1.68 });
    },
    /** The pinsetter setting a rack: a whirr and the pins knocked onto the deck together. */
    rack() {
      if (!audioContext) return;
      const now = audioContext.currentTime;
      blip({ hz: 70, toHz: 95, durationSec: 0.6, volume: 0.06, type: "sawtooth" });
      knock({ frequencyHz: 900, volume: 0.22, durationSec: 0.1, q: 3, at: now + 0.62 });
      knock({ frequencyHz: 1300, volume: 0.15, durationSec: 0.08, q: 4, at: now + 0.66 });
    },
    /** The house lights going down: a heavy switch clunk, the hum falling away and a low synth swell rising. */
    lightsDown() {
      if (!audioContext) return;
      const now = audioContext.currentTime;
      knock({ frequencyHz: 160, volume: 1, durationSec: 0.35, q: 1.2 });
      knock({ frequencyHz: 2400, volume: 0.35, durationSec: 0.05, q: 4 });
      ambience?.humGain.gain.setTargetAtTime(0.0015, now, 0.4);
      [55, 82.4, 110, 164.8].forEach((frequencyHz, voiceIndex) => {
        const tone = audioContext.createOscillator();
        tone.type = "sawtooth";
        tone.frequency.value = frequencyHz;
        tone.detune.value = (voiceIndex % 2 ? 7 : -7);
        const filter = audioContext.createBiquadFilter();
        filter.type = "lowpass";
        filter.frequency.setValueAtTime(200, now + 0.4);
        filter.frequency.exponentialRampToValueAtTime(1400, now + 2.6);
        filter.frequency.exponentialRampToValueAtTime(300, now + 5.5);
        const gain = audioContext.createGain();
        gain.gain.setValueAtTime(0, now + 0.4);
        gain.gain.linearRampToValueAtTime(0.05, now + 2.2);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + 6);
        tone.connect(filter).connect(gain).connect(master);
        tone.start(now + 0.4);
        tone.stop(now + 6.1);
      });
    },
    /** The house lights back up for a new game: the hum returns. */
    lightsUp() {
      if (ambience) ambience.humGain.gain.setTargetAtTime(0.006, audioContext.currentTime, 0.3);
    },
    /** A bell-like ding for a pin count: the machine's little acknowledgement. */
    chime(callName) {
      if (!audioContext) return;
      const notesHz = callName === "count" ? [1047] : callName === "strike" ? [659, 830, 987, 1318] : [587, 740, 880];
      notesHz.forEach((frequencyHz, noteIndex) => {
        const atSec = audioContext.currentTime + noteIndex * 0.09;
        const tone = audioContext.createOscillator();
        tone.type = "triangle";
        tone.frequency.value = frequencyHz;
        const gain = audioContext.createGain();
        gain.gain.setValueAtTime(0, atSec);
        gain.gain.linearRampToValueAtTime(0.22, atSec + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.0001, atSec + 0.5);
        tone.connect(gain).connect(master);
        tone.start(atSec);
        tone.stop(atSec + 0.55);
      });
    },
  };
}
