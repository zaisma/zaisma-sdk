// A game's rules in Rust, for @zaisma/engine: `zaisma rules new` starts them in the game's rules folder, and
// `zaisma rules build` builds them into rules.wasm with the build script the game's own copy of the engine
// holds (pieces/@zaisma/engine/rules/build.mjs), so the build always matches the engine the game has.
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const ENGINE_FOLDER = "pieces/@zaisma/engine";
const BUILD_SCRIPT_PATH = `${ENGINE_FOLDER}/rules/build.mjs`;

export const RULES_ERROR_CODES = {
  engine_missing: "rules: the game's folder has no @zaisma/engine with a rules kit, which the rules are written against and built with.",
  rules_exist: "rules new: the game already has a rules folder.",
  no_rules: "rules build: the game has no rules folder with a Cargo.toml.",
  bad_rules_manifest: "rules build: the rules' Cargo.toml names no package.",
  rust_missing: "rules build: Rust's cargo isn't on this computer.",
  rust_target_missing: "rules build: Rust is here without its wasm32-unknown-unknown target.",
  rules_not_built: "rules build: the rules didn't compile; the message is the compiler's own words.",
};

const manifestOf = (packageName) => `# The game's rules. \`npx @zaisma/cli rules build\` builds them into ../rules.wasm, and local play builds them again
# whenever a file here is saved.
[package]
name = "${packageName}"
version = "0.1.0"
edition = "2024"

[lib]
crate-type = ["cdylib"]

[dependencies]
zaisma_rules = { path = "../${ENGINE_FOLDER}/rules" }

# Built in well under a second while the game is worked on.
[profile.dev]
opt-level = 1
debug = false
panic = "abort"

# Built small and fast to upload: \`npx @zaisma/cli rules build --release\`.
[profile.release]
opt-level = 3
lto = "fat"
codegen-units = 1
panic = "abort"
strip = true
`;

const STARTER_SOURCE = `//! The game's rules: what it remembers and how each step changes it. The same code runs in every player's
//! browser and in the room, on the engine's core, so everyone gets the very same world.
//!
//! Build with \`npx @zaisma/cli rules build\`; local play builds again whenever this file is saved, and the
//! running game takes the new rules and keeps its place. What the rules state the same way keeps what it held;
//! what they state another way starts fresh, and the engine says which.
use zaisma_rules::*;

rules! {
    name: "my_game",
    ticks_per_sec: 30,
    maximum_player_count: 8,
    // Kinds of things, each with the most there can be at once. A field without a start is 0, false or no thing.
    things {
        walkers: Walker[8] {
            player_index: u32,
            place_m: Vec3,
            facing_yaw_rad: f32,
        }
    }
    // The game's own numbers.
    game { step_count: u32 }
    // The game's feel: changed while it runs with no build (world.settings.set in the page).
    settings {
        walk_speed_m_per_sec: f32 = 4.0 in 0.0..=20.0,
    }
    // What a player presses.
    input { move_x: f32, move_y: f32 }
    // What the rules tell the page, for sounds and effects.
    events { Joined { player_index: u32 } }
}

/// Runs once, when a world is new.
fn start(_world: &mut World) {}

/// Runs every step: 30 times a second here, on every device alike.
fn step(world: &mut World) {
    for player_index in world.players.joined() {
        world.walkers.add(Walker { player_index, ..Walker::default() });
        world.events.send(Joined { player_index });
    }
    for player_index in world.players.left() {
        world.walkers.retain(|walker| walker.player_index != player_index);
    }
    for walker in world.walkers.iter_mut() {
        let input = world.players.input_of(walker.player_index);
        let heading = Vec3::new(input.move_x, 0.0, -input.move_y).limited_to(1.0);
        walker.place_m += heading * (world.settings.walk_speed_m_per_sec * world.tick_duration_sec);
        if heading.length() > 0.01 {
            walker.facing_yaw_rad = heading.x.atan2(heading.z);
        }
    }
    world.game.step_count += 1;
}

#[cfg(test)]
mod tests {
    use super::*;

    /// \`cargo test\` in this folder runs the rules as they are, with no browser.
    #[test]
    fn a_walker_walks_where_its_player_presses() {
        let mut world = World::fresh();
        world.players.join(0, false);
        world.players.press(0, Input { move_x: 1.0, move_y: 0.0 });
        for _ in 0..30 {
            world.take_step();
        }
        let walker = world.walkers.iter().next().expect("the player's walker");
        assert!((walker.place_m.x - 4.0).abs() < 0.01, "a second at 4 m a second: {}", walker.place_m.x);
    }
}
`;

/**
 * Starts a game's rules: rules/Cargo.toml and rules/src/lib.rs, a small set of rules that builds and runs as it is.
 * Answers { written_paths } or { error: { code, message, fix } }.
 */
export function newRules(gameFolder, gameName) {
  if (!existsSync(join(gameFolder, BUILD_SCRIPT_PATH))) return { error: { code: "engine_missing", message: `There's no ${ENGINE_FOLDER} with a rules kit in ${gameFolder}.`, fix: "Add the engine to the game first: zaisma pieces add @zaisma/engine" } };
  if (existsSync(join(gameFolder, "rules"))) return { error: { code: "rules_exist", message: "The game already has a rules folder.", fix: "Change rules/src/lib.rs, then build it: zaisma rules build" } };
  const packageName = `${gameName.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^[^a-z]+|_+$/g, "") || "game"}_rules`;
  mkdirSync(join(gameFolder, "rules/src"), { recursive: true });
  writeFileSync(join(gameFolder, "rules/Cargo.toml"), manifestOf(packageName));
  writeFileSync(join(gameFolder, "rules/src/lib.rs"), STARTER_SOURCE);
  writeFileSync(join(gameFolder, "rules/.gitignore"), "target/\nCargo.lock\n");
  return { written_paths: ["rules/Cargo.toml", "rules/src/lib.rs"] };
}

/** Builds a game's rules with the build script of the game's own engine. Answers what the script answers (its --json line). */
export function buildRules(gameFolder, isRelease) {
  const scriptPath = join(gameFolder, BUILD_SCRIPT_PATH);
  if (!existsSync(scriptPath)) return { is_built: false, build_duration_ms: 0, size_bytes: null, written_paths: [], error: { code: "engine_missing", message: `There's no ${ENGINE_FOLDER} with a rules kit in ${gameFolder}.`, fix: "Add the engine to the game first: zaisma pieces add @zaisma/engine" } };
  const ran = spawnSync(process.execPath, [scriptPath, gameFolder, "--json", ...(isRelease ? ["--release"] : [])], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  try {
    return JSON.parse(ran.stdout.trim().split("\n").pop());
  } catch {
    return { is_built: false, build_duration_ms: 0, size_bytes: null, written_paths: [], error: { code: "rules_not_built", message: `The engine's build script answered nothing to read: ${`${ran.stderr ?? ""}`.trim().slice(0, 2000) || ran.error?.message}`, fix: "Add the engine again so its files are whole: zaisma pieces add @zaisma/engine" } };
  }
}
