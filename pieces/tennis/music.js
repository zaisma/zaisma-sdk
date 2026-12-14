// The match's music, the sound piece's: the Zaisma Open's theme (sounds/tracks.json), a bright, bouncy tune in F at
// 112 beats a minute, made from its notes on the player's device (no recordings, so nothing to license). The whole
// theme for the title, its drums and bass alone building under the flight into the stadium, quiet through the points
// as a real match is, soft over the result; and short cues for the start, a game won and the match's end.

const TRACK_NAME = "zaisma_open";

/** play(moodName) eases to a mood ("silent", "theme", "build", "soft"); cue(cueName) plays "start", "game", "won" or "lost". */
export function createMusic(sound) {
  const music = sound.piece.music;
  let isPlaying = false;
  /** The theme starting: a mood asked for meanwhile waits for it, so no section is changed before there's a track. */
  let starting = null;
  let wantedMoodName = "silent";
  const ready = sound.piece.ready.then(() => true, () => false);
  async function goTo(moodName) {
    if (!(await ready)) return;
    if (starting) await starting;
    if (moodName !== wantedMoodName) return;
    if (moodName === "silent") {
      if (isPlaying) music.stop({ fadeSec: 0.8 });
      isPlaying = false;
      return;
    }
    if (!isPlaying) {
      isPlaying = true;
      starting = music.use(TRACK_NAME, { fadeSec: 0.6 }).catch(() => {
        isPlaying = false;
      });
      await starting;
      starting = null;
      if (!isPlaying || wantedMoodName !== moodName) return;
      if (moodName !== "theme") music.go(moodName, { on: "now" });
      return;
    }
    music.go(moodName);
  }
  return {
    play(moodName) {
      wantedMoodName = moodName;
      goTo(moodName);
    },
    cue(cueName) {
      ready.then((isReady) => {
        if (!isReady) return;
        if (isPlaying && !starting) music.cue(cueName);
        else sound.piece.play(`open_cue_${cueName}`);
      });
    },
  };
}
