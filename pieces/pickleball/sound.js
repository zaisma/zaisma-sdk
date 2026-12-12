// The stadium's sound, made as it plays from a few tones and noise (no recordings): the hollow pock of the paddle,
// harder the harder the swing; the plastic ball's bounce on the court; the dull thud of the net; the crowd's murmur between
// points, a gasp at a long rally and applause for a point, bigger for a winner. Muted under ?mute=1 or a scripted
// browser unless ?sound=1.

const query = new URLSearchParams(location.search);
const isMuted = !query.has("sound") && (query.has("mute") || navigator.webdriver === true);

/** Starts the sound once the page has been pressed (browsers wait for that). Answers its calls; all quiet when muted. */
export function createSound() {
  let context = null;
  let master = null;
  let noise = null;
  let murmur = null;
  const start = () => {
    if (context || isMuted) return;
    context = new AudioContext();
    master = context.createGain();
    master.gain.value = 0.85;
    const compressor = context.createDynamicsCompressor();
    master.connect(compressor).connect(context.destination);
    noise = context.createBuffer(1, context.sampleRate * 2, context.sampleRate);
    const samples = noise.getChannelData(0);
    for (let index = 0; index < samples.length; index += 1) samples[index] = Math.random() * 2 - 1;
    // The crowd's murmur runs all the time: noise through a voice-like band, gently rising and falling.
    const source = context.createBufferSource();
    source.buffer = noise;
    source.loop = true;
    const band = context.createBiquadFilter();
    band.type = "bandpass";
    band.frequency.value = 520;
    band.Q.value = 0.8;
    const gain = context.createGain();
    gain.gain.value = 0.05;
    source.connect(band).connect(gain).connect(master);
    source.start();
    murmur = { gain };
  };
  addEventListener("pointerdown", start);
  addEventListener("keydown", start);

  /** A short burst of filtered noise with a tone under it: every knock in the game is one. */
  function knock({ frequencyHz, volume, durationSec, q = 4, toneShare = 0.5, toneHz = frequencyHz * 0.5 }) {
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
    source.start(now, Math.random() * 1.5, durationSec + 0.02);
    const tone = context.createOscillator();
    tone.frequency.setValueAtTime(toneHz, now);
    tone.frequency.exponentialRampToValueAtTime(toneHz * 0.7, now + durationSec);
    const toneGain = context.createGain();
    toneGain.gain.setValueAtTime(volume * toneShare, now);
    toneGain.gain.exponentialRampToValueAtTime(0.0001, now + durationSec * 0.8);
    tone.connect(toneGain).connect(master);
    tone.start(now);
    tone.stop(now + durationSec);
  }

  /** Clapping: many short claps, scattered, swelling and fading over durationSec. */
  function applause(sizePct, durationSec) {
    if (!context) return;
    const clapCount = Math.round(40 + sizePct * 2.2);
    for (let index = 0; index < clapCount; index += 1) {
      const at = context.currentTime + Math.random() ** 1.6 * durationSec;
      const source = context.createBufferSource();
      source.buffer = noise;
      const band = context.createBiquadFilter();
      band.type = "bandpass";
      band.frequency.value = 1100 + Math.random() * 1500;
      band.Q.value = 1.2;
      const gain = context.createGain();
      const volume = 0.05 + Math.random() * 0.08 * (sizePct / 100 + 0.4);
      gain.gain.setValueAtTime(volume, at);
      gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.05);
      source.connect(band).connect(gain).connect(master);
      source.start(at, Math.random() * 1.5, 0.07);
    }
  }

  return {
    /** The paddle meeting the ball, at paceMPerSec: the hollow pock pickleball is known by. */
    strike(paceMPerSec) {
      const share = Math.min(1, paceMPerSec / 22);
      knock({ frequencyHz: 1050 + share * 500, volume: 0.5 + share * 0.45, durationSec: 0.07, q: 5, toneShare: 0.9, toneHz: 620 + share * 160 });
    },
    /** The ball on the court; quieter the slower it lands. */
    bounce(speedMPerSec = 10) {
      knock({ frequencyHz: 900, volume: Math.min(0.45, 0.1 + speedMPerSec / 40), durationSec: 0.06, q: 3, toneShare: 0.5, toneHz: 300 });
    },
    /** The net taking the ball: a dull thud, or a tick off the tape. */
    net(isClip) {
      if (isClip) knock({ frequencyHz: 2400, volume: 0.35, durationSec: 0.05, q: 6, toneShare: 0.2 });
      else knock({ frequencyHz: 260, volume: 0.5, durationSec: 0.18, q: 1.2, toneShare: 0.6, toneHz: 110 });
    },
    /** The crowd at the end of a point: sizePct from a polite few to a roar. */
    cheer(sizePct) {
      applause(sizePct, 1.2 + sizePct / 60);
      if (murmur) {
        murmur.gain.gain.setTargetAtTime(0.05 + sizePct / 600, context.currentTime, 0.1);
        murmur.gain.gain.setTargetAtTime(0.05, context.currentTime + 1.5, 0.8);
      }
    },
    /** A paddle swung through nothing: a soft whoosh, as a miss is heard. */
    whoosh() {
      knock({ frequencyHz: 600, volume: 0.18, durationSec: 0.2, q: 0.8, toneShare: 0 });
    },
    /** A hush as a serve is about to go. */
    hush(isHushed) {
      if (murmur) murmur.gain.gain.setTargetAtTime(isHushed ? 0.012 : 0.05, context.currentTime, 0.5);
    },
  };
}
