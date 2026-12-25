// The sound: the song, decoded whole and played on the audio clock, so its time is exact and every target lands on
// its beat; the song's time is read from that clock, less the speakers' delay. Cuts ring like split crystal, a wrong
// way cracks, a miss thuds; the menus click. Through the sound piece and its starter library. Muted under ?mute=1 or a
// scripted browser unless ?sound=1; then the song's clock runs on the page's own clock instead.
import { createSound as createSoundPiece } from "./pieces/@zaisma/sound/index.js";

const query = new URLSearchParams(location.search);
const isMuted = !query.has("sound") && (query.has("mute") || navigator.webdriver === true);
/** How loud the song plays against the cuts, 0 to 1. */
const SONG_VOLUME_SHARE_NUMBER = 0.82;
/** How many songs stay decoded: the one playing or chosen, and the one before it. */
const KEPT_SONG_COUNT = 2;

export function createSound() {
  const piece = createSoundPiece({ settings: { soundEnabled: !isMuted }, libraries: ["starter"] });
  let isReady = false;
  piece.ready.then(() => {
    isReady = true;
    piece.prepare(["break_glass", "spell_hit_ice", "impact_stone", "ui_deny", "ui_reward", "ui_hover", "ui_fail", "ui_countdown_tick", "ui_countdown_go", "ui_level_up", "ui_success", "ui_click"]).catch(() => null);
  });
  const play = (name, options) => (isReady ? piece.play(name, options) : 0);
  let lastMs = performance.now();
  const tick = (nowMs) => {
    requestAnimationFrame(tick);
    piece.update(Math.min(0.1, (nowMs - lastMs) / 1000));
    lastMs = nowMs;
    if (songGain) songGain.gain.value = piece.settings.get("soundEnabled") ? SONG_VOLUME_SHARE_NUMBER * volumeShare() : 0;
  };
  requestAnimationFrame(tick);

  const decoded = new Map();
  /** The songs being read and decoded now, by their address: one asked for twice is read once. */
  const decoding = new Map();
  /** The songs asked for last, newest last: only these are kept decoded, as each takes about 60 MB. */
  let askedUrls = [];
  let previewSource = null;
  let previewGain = null;
  let latestPreviewNumber = 0;
  /** The audio context when sound may play now; null when muted or not yet allowed. */
  const soundContext = () => (piece.settings.get("soundEnabled") && piece.audioContext?.state === "running" ? piece.audioContext : null);
  const volumeShare = () => (piece.settings.get("volumePct") ?? 100) / 100;
  /** A thump of bass under a hard cut: a low sine falling in pitch, felt more than heard. */
  function thump(strengthShare) {
    const audioContext = soundContext();
    if (!audioContext) return;
    const now = audioContext.currentTime;
    const oscillator = audioContext.createOscillator();
    oscillator.frequency.setValueAtTime(95, now);
    oscillator.frequency.exponentialRampToValueAtTime(42, now + 0.16);
    const gain = audioContext.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(0.32 * strengthShare * volumeShare() + 0.0002, now + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.22);
    oscillator.connect(gain).connect(audioContext.destination);
    oscillator.start(now);
    oscillator.stop(now + 0.25);
  }
  let noise = null;
  /** A second of white noise, made once: the air of a whoosh. */
  function noiseOf(audioContext) {
    if (noise) return noise;
    noise = audioContext.createBuffer(1, audioContext.sampleRate, audioContext.sampleRate);
    const samples = noise.getChannelData(0);
    for (let i = 0; i < samples.length; i += 1) samples[i] = Math.random() * 2 - 1;
    return noise;
  }
  let songSource = null;
  let songGain = null;
  /** The song's clock: on the audio clock while sound plays, on the page's clock otherwise. */
  let clock = null;
  const contextOf = () => (piece.audioContext && piece.audioContext.state === "running" ? piece.audioContext : null);
  const delaySec = (audioContext) => (audioContext.outputLatency || 0) + (audioContext.baseLatency || 0);

  return {
    piece,
    /** Reads and decodes a song ahead of playing it. Answers whether it's ready; without sound it needs nothing. */
    async load(url) {
      askedUrls = [...askedUrls.filter((askedUrl) => askedUrl !== url), url].slice(-KEPT_SONG_COUNT);
      for (const keptUrl of [...decoded.keys()]) if (!askedUrls.includes(keptUrl)) decoded.delete(keptUrl);
      if (decoded.has(url)) return true;
      const audioContext = piece.audioContext;
      if (!audioContext) return true;
      if (!decoding.has(url)) {
        const reading = fetch(url).then((response) => response.arrayBuffer()).then((bytes) => audioContext.decodeAudioData(bytes));
        decoding.set(url, reading.finally(() => decoding.delete(url)));
      }
      const buffer = await decoding.get(url);
      // Others were asked for since: this one isn't kept.
      if (askedUrls.includes(url)) decoded.set(url, buffer);
      return true;
    },
    /** Plays a song from atSec (negative: its start waits that long). */
    startSong(url, atSec = 0) {
      this.stopSong();
      const audioContext = contextOf();
      const buffer = decoded.get(url);
      if (audioContext && buffer) {
        songGain = audioContext.createGain();
        songGain.gain.value = piece.settings.get("soundEnabled") ? SONG_VOLUME_SHARE_NUMBER : 0;
        songGain.connect(audioContext.destination);
        songSource = audioContext.createBufferSource();
        songSource.buffer = buffer;
        songSource.connect(songGain);
        const startAt = audioContext.currentTime + Math.max(0, -atSec);
        songSource.start(startAt, Math.max(0, atSec));
        clock = { context: audioContext, zeroSec: startAt - Math.max(0, atSec) };
      } else {
        clock = { context: null, zeroMs: performance.now() - atSec * 1000 };
      }
      clock.pausedAtSec = null;
    },
    /** Where the song is, seconds: what's coming out of the speakers now. */
    songSec() {
      if (!clock) return 0;
      if (clock.pausedAtSec !== null) return clock.pausedAtSec;
      if (clock.context) return clock.context.currentTime - clock.zeroSec - delaySec(clock.context);
      return (performance.now() - clock.zeroMs) / 1000;
    },
    pauseSong() {
      if (!clock || clock.pausedAtSec !== null) return;
      clock.pausedAtSec = this.songSec();
      if (songSource) {
        songSource.stop();
        songSource = null;
      }
    },
    resumeSong(url) {
      if (!clock || clock.pausedAtSec === null) return;
      // Back a beat or so before where it paused, so the hands find it again.
      this.startSong(url, clock.pausedAtSec - 1.5);
    },
    stopSong() {
      if (songSource) {
        try {
          songSource.stop();
        } catch {
          // Never started.
        }
        songSource.disconnect();
      }
      songSource = null;
      songGain?.disconnect();
      songGain = null;
      clock = null;
    },
    /**
     * A clean cut, by how it landed: { impactShare, isPerfect }. A light cut is a high, thin crack of crystal; a hard one
     * splits lower and fuller over a thump of bass; a perfect one rings out on top.
     */
    cut({ impactShare, isPerfect }, sideShareNumber = 0) {
      play("break_glass", { volumePct: 40 + impactShare * 45, pitchPct: 150 - impactShare * 45 + Math.random() * 15 });
      play("spell_hit_ice", { volumePct: 28 + impactShare * 25 + (isPerfect ? 15 : 0), pitchPct: 150 - impactShare * 25 + sideShareNumber * 10 });
      if (impactShare > 0.45) thump(0.35 + impactShare * 0.65);
      if (isPerfect) play("ui_reward", { volumePct: 22, pitchPct: 140 });
    },
    /** A wrong way: stone knocked, no crystal; harder, the harder the swing. */
    wrongWay(impactShareNumber = 0.5) {
      play("impact_stone", { volumePct: 70 + impactShareNumber * 30, pitchPct: 85 - impactShareNumber * 15 });
      play("ui_deny", { volumePct: 30, pitchPct: 80 });
    },
    /** A swing through the air: a rush of air, louder and higher the faster; panned to its side. */
    whoosh(speedShare, panShare) {
      const audioContext = soundContext();
      if (!audioContext) return;
      const durationSec = 0.16 + speedShare * 0.14;
      const now = audioContext.currentTime;
      const source = audioContext.createBufferSource();
      source.buffer = noiseOf(audioContext);
      const filter = audioContext.createBiquadFilter();
      filter.type = "bandpass";
      filter.Q.value = 1.4;
      filter.frequency.setValueAtTime(500 + speedShare * 600, now);
      filter.frequency.exponentialRampToValueAtTime(1400 + speedShare * 2600, now + durationSec * 0.45);
      filter.frequency.exponentialRampToValueAtTime(600, now + durationSec);
      const gain = audioContext.createGain();
      const peakGainNumber = (0.05 + speedShare * 0.16) * volumeShare();
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, peakGainNumber), now + durationSec * 0.4);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);
      const pan = audioContext.createStereoPanner();
      pan.pan.value = Math.max(-1, Math.min(1, panShare));
      source.connect(filter).connect(gain).connect(pan).connect(audioContext.destination);
      source.start(now, Math.random() * 0.5, durationSec + 0.05);
    },
    /** A few seconds of a song while it's chosen: from its first drop, faded in, quieter than play. */
    async preview(url, atSec) {
      const previewNumber = (latestPreviewNumber += 1);
      this.stopPreview();
      const audioContext = soundContext();
      if (!audioContext) return;
      await this.load(url);
      if (previewNumber !== latestPreviewNumber) return;
      const buffer = decoded.get(url);
      if (!buffer) return;
      const now = audioContext.currentTime;
      previewGain = audioContext.createGain();
      previewGain.gain.setValueAtTime(0.0001, now);
      previewGain.gain.exponentialRampToValueAtTime(0.5 * volumeShare() + 0.0001, now + 0.6);
      previewGain.connect(audioContext.destination);
      previewSource = audioContext.createBufferSource();
      previewSource.buffer = buffer;
      previewSource.loop = true;
      previewSource.loopStart = Math.max(0, atSec);
      previewSource.loopEnd = Math.min(buffer.duration, atSec + 20);
      previewSource.connect(previewGain);
      previewSource.start(now, Math.max(0, Math.min(atSec, buffer.duration - 1)));
    },
    stopPreview() {
      if (!previewSource) return;
      const audioContext = previewSource.context;
      const source = previewSource;
      const gain = previewGain;
      gain.gain.cancelScheduledValues(audioContext.currentTime);
      gain.gain.setValueAtTime(Math.max(0.0001, gain.gain.value), audioContext.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.0001, audioContext.currentTime + 0.3);
      source.stop(audioContext.currentTime + 0.32);
      setTimeout(() => gain.disconnect(), 400);
      previewSource = null;
      previewGain = null;
    },
    miss() {
      play("ui_fail", { volumePct: 28, pitchPct: 70 });
    },
    multiplierUp() {
      play("ui_level_up", { volumePct: 45 });
    },
    countdown(isGo) {
      play(isGo ? "ui_countdown_go" : "ui_countdown_tick", { volumePct: 55 });
    },
    done(isWon) {
      play(isWon ? "ui_success" : "ui_fail", { volumePct: 70 });
    },
    click: () => play("ui_click", { volumePct: 60 }),
    hover: () => play("ui_hover", { volumePct: 35 }),
  };
}
