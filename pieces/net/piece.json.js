// This piece's statement, piece.json, as a module for its own code to read. "zaisma pieces check --fix" writes it: never edit it.
export default {
  "statement_version_number": 1,
  "name": "@zaisma/net",
  "piece_version": "2.4.0",
  "kind": "foundation",
  "standard": "@zaisma/standard",
  "summary": "The online core: one room carries every kind of sync a game uses, characters, objects, events, turns and worlds of bodies many players act on at once. Each piece says what it shares, never how, and it runs the same on Zaisma's relay, on a game server in Zaisma's rooms, and on that game server run on a developer's own machine.",
  "license": "MIT",
  "entry_path": "index.js",
  "server_entry_path": "server.js",
  "file_paths": [
    "index.js",
    "index.d.ts",
    "core.js",
    "sync.js",
    "simulation.js",
    "bits.js",
    "shape.js",
    "timing.js",
    "wire.js",
    "kinds/define.js",
    "kinds/events.js",
    "kinds/objects.js",
    "kinds/characters.js",
    "kinds/turns.js",
    "kinds/world.js",
    "piece.json.js",
    "README.md",
    "LICENSE.txt"
  ],
  "server_file_paths": [
    "server.js",
    "index.js",
    "server.d.ts",
    "index.d.ts",
    "core.js",
    "sync.js",
    "simulation.js",
    "bits.js",
    "shape.js",
    "timing.js",
    "wire.js",
    "kinds/define.js",
    "kinds/events.js",
    "kinds/objects.js",
    "kinds/characters.js",
    "kinds/turns.js",
    "kinds/world.js",
    "piece.json.js"
  ],
  "needs": [
    {
      "name": "@zaisma/piece",
      "version_range": "^1.0.0",
      "kind": "piece"
    }
  ],
  "settings": [
    {
      "name": "minimum_interpolation_delay_ms",
      "value_kind": "number",
      "default_value": 50,
      "minimum_number": 0,
      "maximum_number": 500,
      "maximum_character_count": null,
      "choices": null,
      "summary": "The least time behind the newest snapshot that what other players move is drawn. It grows by itself to how late and unevenly snapshots arrive, so nothing stalls or jumps; lower it for fights that need the freshest view, raise it to smooth a poor connection more."
    },
    {
      "name": "maximum_interpolation_delay_ms",
      "value_kind": "number",
      "default_value": 0,
      "minimum_number": 0,
      "maximum_number": 1000,
      "maximum_character_count": null,
      "choices": null,
      "summary": "The most time behind the newest snapshot that what other players move is drawn, however late snapshots come. 0 is no limit."
    },
    {
      "name": "interpolation_delay_mode",
      "value_kind": "choice",
      "default_value": "adaptive",
      "minimum_number": null,
      "maximum_number": null,
      "maximum_character_count": null,
      "choices": [
        "adaptive",
        "fixed"
      ],
      "summary": "adaptive draws others as little behind as their snapshots' lateness allows, never counting a stall a lost packet caused; fixed always draws them minimum_interpolation_delay_ms behind, so a hit is judged at the same delay every time."
    },
    {
      "name": "maximum_extrapolation_ms",
      "value_kind": "number",
      "default_value": 100,
      "minimum_number": 0,
      "maximum_number": 250,
      "maximum_character_count": null,
      "choices": null,
      "summary": "How far past the newest snapshot something another player moves keeps going while the next snapshot is late, before it holds still. 0 never guesses."
    },
    {
      "name": "correction_smoothing_sec",
      "value_kind": "number",
      "default_value": 0.045,
      "minimum_number": 0,
      "maximum_number": 1,
      "maximum_character_count": null,
      "choices": null,
      "summary": "How quickly a correction eases away when whoever is in charge saw something this player's game ran ahead somewhere else: most of it is gone in about twice this. 0 jumps at once."
    },
    {
      "name": "maximum_replay_pct",
      "value_kind": "number",
      "default_value": 50,
      "minimum_number": 5,
      "maximum_number": 100,
      "maximum_character_count": null,
      "choices": null,
      "summary": "In a world, the most work a player's game spends going back and running steps again when the word differs from what it ran ahead, as a share of the steps it runs forward. Past it, a correction waits for the next step with room for it, so a crowded world never starves a game; raise it for a world of few players that wants every correction at once."
    },
    {
      "name": "snapshots_per_sec",
      "value_kind": "integer",
      "default_value": 20,
      "minimum_number": 1,
      "maximum_number": 60,
      "maximum_character_count": null,
      "choices": null,
      "summary": "How many times a second whoever is the word on something says where it is: the game server, or on the relay each player's game for its own. Never more than the steps a second, and nothing is said while nothing changes."
    },
    {
      "name": "maximum_snapshot_size_bytes",
      "value_kind": "integer",
      "default_value": 1100,
      "minimum_number": 200,
      "maximum_number": 16000,
      "maximum_character_count": null,
      "choices": null,
      "summary": "The most one snapshot holds. What doesn't fit waits for the next and goes first there, so a crowded moment costs a little freshness, never a flood; under about 1,200 a snapshot also fits one datagram on a developer's own server."
    },
    {
      "name": "maximum_rewind_ms",
      "value_kind": "number",
      "default_value": 500,
      "minimum_number": 0,
      "maximum_number": 1000,
      "maximum_character_count": null,
      "choices": null,
      "summary": "How far back a hit may be judged by what the attacker saw, counted from the step their input was made for: a player further behind than this is judged at this, so a slow connection is never an advantage."
    },
    {
      "name": "turn_time_limit_sec",
      "value_kind": "number",
      "default_value": 0,
      "minimum_number": 0,
      "maximum_number": 604800,
      "maximum_character_count": null,
      "choices": null,
      "summary": "How long a player has for their turn before it passes to the next. 0 is no limit."
    },
    {
      "name": "objects_owner_left_mode",
      "value_kind": "choice",
      "default_value": "remove",
      "minimum_number": null,
      "maximum_number": null,
      "maximum_character_count": null,
      "choices": [
        "remove",
        "give_to_authority"
      ],
      "summary": "What happens to a player's shared objects when they leave: removed, or handed to whoever is in charge of the room (the game server, or the room's host on the relay)."
    }
  ],
  "hooks": [
    {
      "name": "before_event",
      "hook_kind": "decision",
      "summary": "On a game server, asked before a player's event reaches anyone, with true and the event ({ playerId, eventName, payload, toPlayerIds, roomState }); answer false to stop it."
    },
    {
      "name": "before_object_change",
      "hook_kind": "decision",
      "summary": "On a game server, asked before a player makes, changes or removes a shared object, with true and the change ({ playerId, changeKind, object, changes, roomState }); answer false to refuse it, and that player's copy is put right."
    },
    {
      "name": "before_input",
      "hook_kind": "decision",
      "summary": "Where a player's inputs are taken (the game server, or the host's game for a world on the relay), asked before an input moves their character or their thing in a world, with the input as received and checked ({ kindName, entityId, playerId, roomState }); answer another input to change it, or null for none."
    },
    {
      "name": "before_turn_move",
      "hook_kind": "decision",
      "summary": "Where the room is decided (the game server, or the host's game on the relay), asked before a player's move in their turn counts, with true and the move ({ playerId, turnNumber, move, roomState }); answer false to refuse it."
    },
    {
      "name": "entity_priority",
      "hook_kind": "decision",
      "summary": "Where something is said to the players, asked how urgent a character or a thing in a world is for one viewer, with its usual urgency (1, or 8 for the viewer's own) and ({ kindName, entityId, viewerPlayerId, roomState }); answer more for what must stay freshest, less for what's far away, or 0 to hide it from that viewer. viewerPlayerId is null on the relay, where everyone hears the same."
    },
    {
      "name": "corrected",
      "hook_kind": "event",
      "summary": "In a player's game, told when whoever is in charge saw the player's own character or thing somewhere other than the game had it, with how far each field was off ({ kindName, entityId, difference, isSnapped })."
    },
    {
      "name": "mismatch",
      "hook_kind": "event",
      "summary": "Told once when the other side shares something else than this one (other kinds, other fields, or another ticksPerSec), so nothing it sends can be read ({ fromPlayerId, fix })."
    },
    {
      "name": "emitted",
      "hook_kind": "event",
      "summary": "Told when a character's or a world's step says something happened (emit), where it's run for the first time: in the player's own game once (never on a replay), and on the game server with what the player saw ({ kindName, entityId, eventName, payload, tickIndex, playerId, viewTickNumber, isReplay })."
    },
    {
      "name": "ticks_caught_up",
      "hook_kind": "event",
      "summary": "On a game server, told when the room's steps fell behind its clock (a busy machine, a late call) and it ran the steps it owed at once, or skipped them when there were too many ({ caughtUpTickCount, skippedTickCount })."
    },
    {
      "name": "inputs_late",
      "hook_kind": "event",
      "summary": "In a player's game, told when whoever is in charge says this player's inputs arrived after their step had run, before the game moves further ahead to make up for it ({ lateTickCount })."
    },
    {
      "name": "stalled",
      "hook_kind": "event",
      "summary": "In a player's game with a game server, told as soon as the game server hasn't answered this game's inputs for well past a trip there and back (three pings, at least half a second): a stalled connection, long before the room gives up on it. Show a hint. ({ quietMs })"
    },
    {
      "name": "resumed",
      "hook_kind": "event",
      "summary": "In a player's game, told when the game server is heard again after stalled ({ stalledMs })."
    }
  ]
};
