// The alley's sound, made as it plays from a few tones and noise (no recordings): the ball's rumble down the boards,
// louder the faster it rolls; each knock of pin on pin, ball on pin and pin on wood from the physics' own hits, so a
// strike sounds like the ten pins it is; the ball dropping into the gutter; and a chime for a strike or a spare.
// Muted under ?mute=1 or a scripted browser unless ?sound=1.

const query = new URLSearchParams(location.search);
const isMuted = !query.has("sound") && (query.has("mute") || navigator.webdriver === true);

/** Starts the sound once the page has been pressed (browsers wait for that). Answers its calls; all quiet when muted. */
export function createSound() {
  let context = null;
  let master = null;
  let noise = null;
  let rumble = null;
  const start = () => {
    if (context || isMuted) return;
    context = new AudioContext();
    master = context.createGain();
    master.gain.value = 0.8;
    const compressor = context.createDynamicsCompressor();
    master.connect(compressor).connect(context.destination);
    // A second of noise, reused by every knock.
    noise = context.createBuffer(1, context.sampleRate, context.sampleRate);
    const samples = noise.getChannelData(0);
    let brown = 0;
    for (let index = 0; index < samples.length; index += 1) {
      brown = (brown + (Math.random() * 2 - 1) * 0.06) * 0.985;
      samples[index] = index % 2 ? Math.random() * 2 - 1 : brown * 6;
    }
    // The rumble runs all the time, silent until the ball rolls: low noise through a low filter.
    const source = context.createBufferSource();
    source.buffer = noise;
    source.loop = true;
    const low = context.createBiquadFilter();
    low.type = "lowpass";
    low.frequency.value = 180;
    const gain = context.createGain();
    gain.gain.value = 0;
    source.connect(low).connect(gain).connect(master);
    source.start();
    rumble = { gain, low };
  };
  addEventListener("pointerdown", start, { once: false });
  addEventListener("keydown", start, { once: false });

  function knock({ frequencyHz, volume, durationSec, q = 6 }) {
    if (!context) return;
    const now = context.currentTime;
    const source = context.createBufferSource();
    source.buffer = noise;
    const band = context.createBiquadFilter();
    band.type = "bandpass";
    band.frequency.value = frequencyHz;
    band.Q.value = q;
    const gain = context.createGain();
    gain.gain.setValueAtTime(volume, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);
    source.connect(band).connect(gain).connect(master);
    source.start(now, Math.random() * 0.8, durationSec + 0.02);
    // The wooden body of the pin: a short tone under the click.
    const tone = context.createOscillator();
    tone.frequency.value = frequencyHz * 0.42;
    const toneGain = context.createGain();
    toneGain.gain.setValueAtTime(volume * 0.5, now);
    toneGain.gain.exponentialRampToValueAtTime(0.0001, now + durationSec * 0.6);
    tone.connect(toneGain).connect(master);
    tone.start(now);
    tone.stop(now + durationSec);
  }

  let knocksThisFrame = 0;
  return {
    /** The ball rolling at speedMPerSec (0 when it isn't), and whether it's in the gutter. */
    roll(speedMPerSec, isInGutter) {
      if (!rumble) return;
      const loudness = Math.min(1, speedMPerSec / 9) * (isInGutter ? 0.55 : 0.9);
      rumble.gain.gain.setTargetAtTime(loudness, context.currentTime, 0.08);
      rumble.low.frequency.setTargetAtTime(isInGutter ? 420 : 140 + speedMPerSec * 14, context.currentTime, 0.1);
    },
    /** A hit the physics heard: pins and the ball knocking. */
    hit(hit) {
      if (!context || hit.speedMPerSec < 0.25 || knocksThisFrame > 6) return;
      knocksThisFrame += 1;
      const names = [hit.surfaceName, hit.otherSurfaceName];
      const isPin = names.includes("pin");
      if (!isPin) return;
      const isBall = names.includes("ball");
      const volume = Math.min(1, hit.speedMPerSec / (isBall ? 5 : 3)) * (isBall ? 1 : 0.7);
      knock({ frequencyHz: isBall ? 900 + Math.random() * 300 : 1500 + Math.random() * 900, volume, durationSec: isBall ? 0.22 : 0.12 });
    },
    /** Once a frame, so a burst of knocks in one frame stays a clatter and never a roar. */
    frame() {
      knocksThisFrame = 0;
    },
    /** The ball landing on the boards out of the hand. */
    drop() {
      knock({ frequencyHz: 120, volume: 0.9, durationSec: 0.25, q: 1.5 });
    },
    /** A bright little run for a strike, a softer one for a spare. */
    chime(callName) {
      if (!context) return;
      const notesHz = callName === "strike" ? [659, 830, 987, 1318] : [587, 740, 880];
      notesHz.forEach((frequencyHz, noteIndex) => {
        const at = context.currentTime + noteIndex * 0.09;
        const tone = context.createOscillator();
        tone.type = "triangle";
        tone.frequency.value = frequencyHz;
        const gain = context.createGain();
        gain.gain.setValueAtTime(0, at);
        gain.gain.linearRampToValueAtTime(0.22, at + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.5);
        tone.connect(gain).connect(master);
        tone.start(at);
        tone.stop(at + 0.55);
      });
    },
  };
}
