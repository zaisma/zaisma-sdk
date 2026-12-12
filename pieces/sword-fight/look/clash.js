// The look, part three: what a blade meeting a blade or a body looks like. Steel on steel is a hot glint the size of
// a fist and a spray of sparks that fall and cool; a perfect parry burns gold for longer; a cut that lands is a short
// slash and a few sparks off the edge. Nothing here is bigger than a fighter's head or brighter than a lantern,
// so the fight stays readable through every hit. play.js adds these to the effects piece and
// plays them by name; a game made from this template changes them here.

const glint = (sizeM, lifeSec, colors) => ({
  element_kind: "particles",
  material: "glow",
  emit: { burst_count: 1 },
  move: { speed_m_per_sec: 0 },
  fade: { life_sec: lifeSec, life_variation_pct: 0, size_over_life_m: [sizeM * 0.4, sizeM, sizeM * 0.5], size_variation_pct: 0, colors_over_life: colors, opacity_over_life_pct: [100, 70, 0], glow_pct: 110 },
});

const sparks = (burstCount, speedMPerSec, lifeSec, colors) => ({
  element_kind: "particles",
  material: "spark",
  emit: { burst_count: burstCount },
  move: { direction_kind: "random", speed_m_per_sec: speedMPerSec, speed_variation_pct: 60, drag_per_sec: 2, gravity_pct: 100 },
  fade: {
    life_sec: lifeSec,
    life_variation_pct: 50,
    size_over_life_m: [0.05, 0.016],
    size_variation_pct: 40,
    colors_over_life: colors,
    opacity_over_life_pct: [100, 100, 0],
    glow_pct: 260,
    facing_kind: "velocity",
    streak_duration_sec: 0.035,
  },
});

const embers = (burstCount, colors) => ({
  element_kind: "particles",
  material: "ember",
  emit: { burst_count: burstCount },
  move: { direction_kind: "random", speed_m_per_sec: 1.4, speed_variation_pct: 60, drag_per_sec: 1.5, gravity_pct: 25 },
  fade: { life_sec: 0.9, life_variation_pct: 40, size_over_life_m: [0.022, 0.008], size_variation_pct: 40, colors_over_life: colors, opacity_over_life_pct: [100, 80, 0], glow_pct: 160 },
});

const light = (strengthLux, durationSec) => ({ element_kind: "flash", color: "#ffc070", strength_lux: strengthLux, radius_m: 3, duration_sec: durationSec, strength_over_life_pct: [100, 40, 0] });

const STEEL_COLORS = ["#fff3d0", "#ffb347", "#ff6a1a"];
const GOLD_COLORS = ["#fff6d8", "#ffd060", "#ff9a20"];

/** The effect files, as the effects piece's format has them. */
export const CLASH_EFFECTS = [
  {
    effect_format_version_number: 1,
    name: "blade_clash",
    summary: "Steel on steel: a hot glint and a spray of sparks that fall and cool.",
    family: "hits",
    elements: [glint(0.22, 0.07, ["#fff8e8", "#ffd9a0"]), sparks(30, 5.5, 0.45, STEEL_COLORS), embers(5, ["#ffcf80", "#ff7a20"]), light(6, 0.1)],
  },
  {
    effect_format_version_number: 1,
    name: "blade_clash_perfect",
    summary: "A perfect parry: a gold glint that holds, a ring of light and a shower of sparks.",
    family: "hits",
    importance: "high",
    elements: [
      glint(0.3, 0.12, ["#fff8e0", "#ffe08a", "#ffb040"]),
      {
        element_kind: "particles",
        material: "glow",
        emit: { burst_count: 1 },
        move: { speed_m_per_sec: 0 },
        fade: { life_sec: 0.24, life_variation_pct: 0, size_over_life_m: [0.15, 0.9], size_variation_pct: 0, colors_over_life: ["#ffe7a8"], opacity_over_life_pct: [45, 20, 0] },
        shape: "ring",
      },
      sparks(48, 7, 0.55, GOLD_COLORS),
      embers(12, ["#ffe08a", "#ff9a20"]),
      light(10, 0.2),
    ],
  },
  {
    effect_format_version_number: 1,
    name: "blade_cut",
    summary: "A cut that lands: a short slash along the swing and a few sparks off the edge.",
    family: "hits",
    elements: [
      {
        element_kind: "particles",
        material: "energy",
        emit: { burst_count: 1 },
        move: { speed_m_per_sec: 0 },
        fade: { life_sec: 0.14, life_variation_pct: 0, size_over_life_m: [0.55, 0.8, 0.85], size_variation_pct: 10, colors_over_life: ["#ffffff", "#ffd2b0", "#ff8a60"], opacity_over_life_pct: [80, 55, 0], glow_pct: 150, spin_deg_per_sec: 300 },
        shape: "crescent",
      },
      glint(0.2, 0.06, ["#ffffff", "#ffc8a0"]),
      sparks(12, 4.5, 0.35, STEEL_COLORS),
      light(5, 0.1),
    ],
  },
];

/**
 * The light a blade throws on what's around it, in the same lux as the courtyard's lanterns (35 to 70). It's right beside
 * the fighters' faces, so it stays under a lantern's worth: a warm glow for a moment, never enough to wash them out.
 */
export const CLASH_LIGHTS = {
  clash: { color: "#ffe2a8", strengthLux: 30, rangeM: 2.5, durationSec: 0.14 },
  perfect: { color: "#ffd27a", strengthLux: 40, rangeM: 3, durationSec: 0.3 },
  /** A landed cut: least for a flick that barely counts, most for a full or heavy cut. */
  cut: { color: "#ffb08a", leastStrengthLux: 18, mostStrengthLux: 40, rangeM: 2.5, durationSec: 0.18 },
};
