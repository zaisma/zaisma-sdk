// This piece's statement, piece.json, as a module for its own code to read. "zaisma pieces check --fix" writes it: never edit it.
export default {
  "statement_version_number": 1,
  "name": "@zaisma/character",
  "piece_version": "1.0.0",
  "kind": "extension",
  "standard": "@zaisma/standard",
  "summary": "A third-person character that feels good to play: snappy movement with a forgiving jump, a camera that turns freely, locks over the shoulder and zooms into first person, abilities that are cast, cool down and hit, and online play where your own moves answer at once. On the body, input and the online core; or with a game's own character.",
  "license": "MIT",
  "entry_path": "index.js",
  "server_entry_path": "server.js",
  "file_paths": [
    "index.js",
    "index.d.ts",
    "define.js",
    "level.js",
    "collide.js",
    "piece.json.js",
    "README.md",
    "MOVEMENT.md",
    "LICENSE.txt"
  ],
  "server_file_paths": [
    "server.js",
    "server.d.ts",
    "index.d.ts",
    "define.js",
    "level.js",
    "collide.js",
    "piece.json.js"
  ],
  "needs": [
    {
      "name": "@zaisma/net",
      "version_range": "^2.0.0",
      "kind": "piece"
    },
    {
      "name": "@zaisma/body",
      "version_range": "^1.1.0",
      "kind": "piece"
    },
    {
      "name": "@zaisma/input",
      "version_range": "^1.0.0",
      "kind": "piece"
    },
    {
      "name": "@zaisma/piece",
      "version_range": "^1.0.0",
      "kind": "piece"
    },
    {
      "name": "three",
      "version_range": ">=0.160.0 <1.0.0",
      "kind": "library"
    }
  ],
  "settings": [
    {
      "name": "walk_speed_m_per_sec",
      "value_kind": "number",
      "default_value": 4.5,
      "minimum_number": 0,
      "maximum_number": 50,
      "maximum_character_count": null,
      "choices": null,
      "summary": "How fast a character moves with its stick pushed all the way, metres a second. A character's own walkSpeedPct, in its state, scales it for one character (a slow, a haste)."
    },
    {
      "name": "sprint_speed_pct",
      "value_kind": "number",
      "default_value": 160,
      "minimum_number": 100,
      "maximum_number": 400,
      "maximum_character_count": null,
      "choices": null,
      "summary": "How much faster a character moves while its input says isSprinting, as a share of its walk."
    },
    {
      "name": "speed_up_duration_sec",
      "value_kind": "number",
      "default_value": 0.06,
      "minimum_number": 0,
      "maximum_number": 2,
      "maximum_character_count": null,
      "choices": null,
      "summary": "How long a character takes to reach full speed from standing on the ground: small is snappy, 0 is at once."
    },
    {
      "name": "slow_down_duration_sec",
      "value_kind": "number",
      "default_value": 0.05,
      "minimum_number": 0,
      "maximum_number": 2,
      "maximum_character_count": null,
      "choices": null,
      "summary": "How long a character takes to stop from full speed on the ground once its stick is let go."
    },
    {
      "name": "air_control_pct",
      "value_kind": "number",
      "default_value": 85,
      "minimum_number": 0,
      "maximum_number": 100,
      "maximum_character_count": null,
      "choices": null,
      "summary": "How much a character in the air can change where it's going, as a share of what it can on the ground."
    },
    {
      "name": "turn_speed_deg_per_sec",
      "value_kind": "number",
      "default_value": 1080,
      "minimum_number": 30,
      "maximum_number": 5000,
      "maximum_character_count": null,
      "choices": null,
      "summary": "How fast a character turns to face where it's going, degrees a second."
    },
    {
      "name": "jump_height_m",
      "value_kind": "number",
      "default_value": 1.5,
      "minimum_number": 0,
      "maximum_number": 40,
      "maximum_character_count": null,
      "choices": null,
      "summary": "How high a jump reaches, metres. A character's own jumpHeightPct, in its state, scales it for one character (a super jump)."
    },
    {
      "name": "jump_rise_duration_sec",
      "value_kind": "number",
      "default_value": 0.3,
      "minimum_number": 0.05,
      "maximum_number": 3,
      "maximum_character_count": null,
      "choices": null,
      "summary": "How long a jump takes to reach its top: with jump_height_m it sets how hard things fall. Short is snappy, long is floaty."
    },
    {
      "name": "maximum_fall_speed_m_per_sec",
      "value_kind": "number",
      "default_value": 45,
      "minimum_number": 1,
      "maximum_number": 200,
      "maximum_character_count": null,
      "choices": null,
      "summary": "The fastest a character falls, metres a second."
    },
    {
      "name": "maximum_jump_count",
      "value_kind": "integer",
      "default_value": 1,
      "minimum_number": 1,
      "maximum_number": 10,
      "maximum_character_count": null,
      "choices": null,
      "summary": "How many jumps a character has before it lands again: 2 is a double jump."
    },
    {
      "name": "ledge_grace_duration_sec",
      "value_kind": "number",
      "default_value": 0.12,
      "minimum_number": 0,
      "maximum_number": 1,
      "maximum_character_count": null,
      "choices": null,
      "summary": "How long after running off a ledge a character can still jump as if it stood on it."
    },
    {
      "name": "jump_buffer_duration_sec",
      "value_kind": "number",
      "default_value": 0.12,
      "minimum_number": 0,
      "maximum_number": 1,
      "maximum_character_count": null,
      "choices": null,
      "summary": "How long before landing a jump press still counts: the jump comes the moment it lands."
    },
    {
      "name": "step_height_m",
      "value_kind": "number",
      "default_value": 0.35,
      "minimum_number": 0,
      "maximum_number": 2,
      "maximum_character_count": null,
      "choices": null,
      "summary": "The highest step or kerb a character walks up without jumping."
    },
    {
      "name": "maximum_slope_deg",
      "value_kind": "number",
      "default_value": 50,
      "minimum_number": 0,
      "maximum_number": 85,
      "maximum_character_count": null,
      "choices": null,
      "summary": "The steepest ground a character stands and walks on; steeper slides it off."
    },
    {
      "name": "character_radius_m",
      "value_kind": "number",
      "default_value": 0.3,
      "minimum_number": 0.05,
      "maximum_number": 3,
      "maximum_character_count": null,
      "choices": null,
      "summary": "How wide a character is to the level: the radius of the upright capsule it collides as."
    },
    {
      "name": "character_height_m",
      "value_kind": "number",
      "default_value": 1.5,
      "minimum_number": 0.2,
      "maximum_number": 10,
      "maximum_character_count": null,
      "choices": null,
      "summary": "How tall a character is to the level, from its feet."
    },
    {
      "name": "maximum_health_point_count",
      "value_kind": "integer",
      "default_value": 100,
      "minimum_number": 1,
      "maximum_number": 100000,
      "maximum_character_count": null,
      "choices": null,
      "summary": "A character's health when it starts, and the most it has."
    },
    {
      "name": "knockback_slow_down_duration_sec",
      "value_kind": "number",
      "default_value": 0.45,
      "minimum_number": 0.01,
      "maximum_number": 5,
      "maximum_character_count": null,
      "choices": null,
      "summary": "How long a knocked-back character takes to slide to a stop on the ground."
    },
    {
      "name": "camera_distance_m",
      "value_kind": "number",
      "default_value": 7,
      "minimum_number": 0,
      "maximum_number": 200,
      "maximum_character_count": null,
      "choices": null,
      "summary": "How far behind the character the camera starts, metres. The player zooms it between the minimum and the maximum."
    },
    {
      "name": "camera_minimum_distance_m",
      "value_kind": "number",
      "default_value": 0.5,
      "minimum_number": 0,
      "maximum_number": 50,
      "maximum_character_count": null,
      "choices": null,
      "summary": "The nearest the player zooms the camera. At it, with first_person_enabled, the view is the character's own eyes."
    },
    {
      "name": "camera_maximum_distance_m",
      "value_kind": "number",
      "default_value": 20,
      "minimum_number": 0,
      "maximum_number": 200,
      "maximum_character_count": null,
      "choices": null,
      "summary": "The farthest the player zooms the camera."
    },
    {
      "name": "camera_zoom_step_m",
      "value_kind": "number",
      "default_value": 1.5,
      "minimum_number": 0.1,
      "maximum_number": 20,
      "maximum_character_count": null,
      "choices": null,
      "summary": "How far one notch of the wheel zooms."
    },
    {
      "name": "camera_height_m",
      "value_kind": "number",
      "default_value": 1.3,
      "minimum_number": 0,
      "maximum_number": 20,
      "maximum_character_count": null,
      "choices": null,
      "summary": "How high above the character's feet the camera looks, metres: about its eyes."
    },
    {
      "name": "camera_shoulder_offset_m",
      "value_kind": "number",
      "default_value": 0.7,
      "minimum_number": 0,
      "maximum_number": 5,
      "maximum_character_count": null,
      "choices": null,
      "summary": "How far right of the character the camera sits while the shoulder is locked."
    },
    {
      "name": "camera_field_of_view_deg",
      "value_kind": "number",
      "default_value": 70,
      "minimum_number": 20,
      "maximum_number": 120,
      "maximum_character_count": null,
      "choices": null,
      "summary": "How wide the camera sees, degrees from top to bottom."
    },
    {
      "name": "camera_minimum_pitch_deg",
      "value_kind": "number",
      "default_value": -80,
      "minimum_number": -89,
      "maximum_number": 0,
      "maximum_character_count": null,
      "choices": null,
      "summary": "How far the camera looks down, degrees below level."
    },
    {
      "name": "camera_maximum_pitch_deg",
      "value_kind": "number",
      "default_value": 80,
      "minimum_number": 0,
      "maximum_number": 89,
      "maximum_character_count": null,
      "choices": null,
      "summary": "How far the camera looks up, degrees above level."
    },
    {
      "name": "camera_collision_enabled",
      "value_kind": "boolean",
      "default_value": true,
      "minimum_number": null,
      "maximum_number": null,
      "maximum_character_count": null,
      "choices": null,
      "summary": "Whether the camera comes in front of a wall rather than going through it."
    },
    {
      "name": "first_person_enabled",
      "value_kind": "boolean",
      "default_value": true,
      "minimum_number": null,
      "maximum_number": null,
      "maximum_character_count": null,
      "choices": null,
      "summary": "Whether zooming all the way in gives the character's own eyes, its body hidden from its player."
    },
    {
      "name": "shoulder_lock_mode",
      "value_kind": "choice",
      "default_value": "toggle",
      "minimum_number": null,
      "maximum_number": null,
      "maximum_character_count": null,
      "choices": [
        "toggle",
        "hold",
        "always",
        "off"
      ],
      "summary": "The shoulder lock: the camera over the character's shoulder, the mouse turning the view with no button held and the character facing where it looks, for fighting and aiming. toggle: its action turns it on and off; hold: on while held; always; off."
    }
  ],
  "hooks": [
    {
      "name": "before_cast",
      "hook_kind": "decision",
      "summary": "Asked in the step, wherever a character is stepped, before it starts an ability: (isAllowed, { characterId, abilityName, state }). Answer false to refuse it (no energy, a silence). Answer from the state alone, so every game and the game server answer the same."
    },
    {
      "name": "cast_started",
      "hook_kind": "event",
      "summary": "Told when a character starts an ability: { characterId, abilityName }. Once, in each game that steps it, never again on a replay."
    },
    {
      "name": "jumped",
      "hook_kind": "event",
      "summary": "Told when a character leaves the ground in a jump: { characterId, jumpNumber }. Once, never again on a replay."
    },
    {
      "name": "landed",
      "hook_kind": "event",
      "summary": "Told when a character lands: { characterId, fallSpeedMPerSec }. Once, never again on a replay."
    },
    {
      "name": "fell_out",
      "hook_kind": "event",
      "summary": "Told when a character fell below the level's fallOutHeightM and was put back at a start: { characterId }."
    },
    {
      "name": "before_hit",
      "hook_kind": "decision",
      "summary": "Asked where a hit is judged (the game server; with no server code, the game of the one who was hit) before it counts: (hit, { attackerId, targetId, abilityName, roomState }), hit being { damagePointCount, knockbackMPerSec, knockUpMPerSec, stunDurationSec }. Answer another hit (a block halves it, a team mate takes none), or null to let it pass."
    },
    {
      "name": "hit",
      "hook_kind": "event",
      "summary": "Told where a hit is judged, once it counted: { attackerId, targetId, abilityName, damagePointCount, remainingHealthPointCount }."
    },
    {
      "name": "knocked_out",
      "hook_kind": "event",
      "summary": "Told where a hit is judged when it brings a character's health to 0: { attackerId, targetId, abilityName }. The character stands still until the game gives it health again (a respawn)."
    },
    {
      "name": "hit_taken",
      "hook_kind": "event",
      "summary": "Told in every player's game when a character took a hit, as its state says: { characterId, healthPointCount }. For the flash, the sound, the number."
    },
    {
      "name": "hit_landed",
      "hook_kind": "event",
      "summary": "Told in the attacker's own game the moment its swing meets someone on its screen: { attackerId, targetId, abilityName }. For the feel only: whether it counts is judged where hits are."
    },
    {
      "name": "model_made",
      "hook_kind": "event",
      "summary": "Told when the view made a character's model: { characterId, model }, model being the body or the game's own. Put a sword in its hand here."
    }
  ]
};
