#!/usr/bin/env node
// Runs a package npm serves as a developer gets it: installed into a new, empty folder, with nothing of this repository beside it.
// The upload command's 0.172.0 passed every check here and on npm, then stopped on start for every developer: a module it
// imports was left out of the package, and only an install outside the repository shows that. So the publish workflows run
// the packed file this way before publishing (public-mirror/workflows/publish-*.yml), and npm run ship runs the version npm
// serves after (scripts/ship.mjs). It lives in public-mirror/ and is scripts/published-run.mjs in the public repository, beside
// the workflows that run it (scripts/public-mirror.mjs), so it imports nothing of this repository.
//
// The upload command (@zaisma/cli): its version is the one asked for, `zaisma help --json` lists its commands, and
// `zaisma check` passes a small sample game. The game server (@zaisma/game-server): its version, it imports, and
// `zaisma-game-server relay` starts and answers a request with its structured error.
//
//   node public-mirror/published-run.mjs @zaisma/cli@0.179.0                       the version npm serves
//   node public-mirror/published-run.mjs @zaisma/cli --package-file cli.tgz --version 0.179.0   a packed file, before it's published
// Prints each step, then RUN PASS or RUN FAIL with what didn't start; exit code 0 or 1. --json prints the result as data.
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

export const RUN_PACKAGE_NAMES = ["@zaisma/cli", "@zaisma/game-server"];
/** How long npm may take to install the package into the empty folder. */
export const INSTALL_TIMEOUT_SEC = 300;
/**
 * How long an install that npm answers "no matching version" (ETARGET) is tried again: a version just published is in the
 * registry's document before every server npm installs from has it (the ship's first run of game server 2.43.0, Dec 10, 2026).
 */
export const NOT_YET_SERVED_WAIT_SEC = 300;
export const NOT_YET_SERVED_INTERVAL_SEC = 15;
/** How long one command of the package may take to start and answer. */
export const STEP_TIMEOUT_SEC = 60;
const OUTPUT_TAIL_LINE_COUNT = 6;
/** The game the game server runs for while it's checked: never a real one, and only on this machine. */
export const CHECK_GAME_SLUG = "published-run-check";
const SAMPLE_GAME_HTML = '<!doctype html>\n<html lang="en">\n<head><meta charset="utf-8"><title>Published run check</title></head>\n<body><canvas width="320" height="240"></canvas><script>document.querySelector("canvas").getContext("2d").fillRect(0, 0, 10, 10);</script></body>\n</html>\n';

/** A command's run: its exit code (null when it was stopped at its timeout) and what it printed, both streams together. */
export function runCommand(command, commandArguments, { cwd, timeoutSec = STEP_TIMEOUT_SEC, env = process.env } = {}) {
  return new Promise((resolvePromise) => {
    const child = spawn(command, commandArguments, { cwd, env, stdio: ["ignore", "pipe", "pipe"] });
    let output = "";
    let isTimedOut = false;
    child.stdout.on("data", (chunk) => (output += chunk));
    child.stderr.on("data", (chunk) => (output += chunk));
    const timer = setTimeout(() => {
      isTimedOut = true;
      child.kill("SIGKILL");
    }, timeoutSec * 1000);
    child.on("error", (error) => {
      clearTimeout(timer);
      resolvePromise({ exitCode: null, output: `${output}${error.message}`, isTimedOut });
    });
    child.on("close", (exitCode) => {
      clearTimeout(timer);
      resolvePromise({ exitCode: isTimedOut ? null : exitCode, output, isTimedOut });
    });
  });
}

const tailOf = (output) => output.trim().split("\n").filter((line) => line.trim()).slice(-OUTPUT_TAIL_LINE_COUNT).join(" | ");
const stepOf = (name, isPass, note) => ({ name, is_pass: isPass, note });
const failedRunNote = (what, answer) => `${what} ${answer.isTimedOut ? `didn't finish in ${STEP_TIMEOUT_SEC}s` : `stopped (exit code ${answer.exitCode})`}: ${tailOf(answer.output) || "it printed nothing"}`;

/** A port nothing on this machine listens on right now, as the system hands one out. */
export function freePort() {
  return new Promise((resolvePromise, reject) => {
    const probe = createServer();
    probe.once("error", reject);
    probe.listen(0, "127.0.0.1", () => {
      const { port } = probe.address();
      probe.close(() => resolvePromise(port));
    });
  });
}

/** The upload command, installed: its commands list, and its check passes a sample game. */
async function cliSteps(folder) {
  const bin = join(folder, "node_modules/.bin/zaisma");
  const steps = [];
  const help = await runCommand(bin, ["help", "--json"], { cwd: folder });
  let commandCount = 0;
  try {
    commandCount = JSON.parse(help.output).commands.length;
  } catch {}
  steps.push(help.exitCode === 0 && commandCount > 0 ? stepOf("starts", true, `zaisma help lists ${commandCount} commands`) : stepOf("starts", false, failedRunNote("zaisma help --json", help)));
  if (!steps[0].is_pass) return steps;
  const sampleFolder = join(folder, "sample-game");
  mkdirSync(sampleFolder, { recursive: true });
  writeFileSync(join(sampleFolder, "index.html"), SAMPLE_GAME_HTML);
  const check = await runCommand(bin, ["check", sampleFolder], { cwd: folder });
  steps.push(check.exitCode === 0 ? stepOf("checks a game", true, "zaisma check passes a sample game") : stepOf("checks a game", false, failedRunNote("zaisma check on a sample game", check)));
  return steps;
}

/** The game server, installed: it imports, and its runner starts and answers a request. */
async function gameServerSteps(folder) {
  const steps = [];
  const importScript = "const module = await import('@zaisma/game-server'); if (typeof module.defineGameServer !== 'function' || typeof module.verifyPass !== 'function') { console.error('its exports lack defineGameServer or verifyPass'); process.exit(1); }";
  const imported = await runCommand(process.execPath, ["--input-type=module", "--eval", importScript], { cwd: folder });
  steps.push(imported.exitCode === 0 ? stepOf("imports", true, "import \"@zaisma/game-server\" loads") : stepOf("imports", false, failedRunNote("import \"@zaisma/game-server\"", imported)));
  steps.push(await startAndAnswer(folder));
  return steps;
}

/** zaisma-game-server relay on a free port: started once it says so, then a request that must come back as its structured error. */
async function startAndAnswer(folder) {
  const port = await freePort();
  const child = spawn(join(folder, "node_modules/.bin/zaisma-game-server"), ["relay", "--game", CHECK_GAME_SLUG, "--port", String(port)], { cwd: folder, stdio: ["ignore", "pipe", "pipe"] });
  let output = "";
  const started = new Promise((resolvePromise) => {
    const listen = (chunk) => {
      output += chunk;
      if (output.includes(`on port ${port}`)) resolvePromise("started");
    };
    child.stdout.on("data", listen);
    child.stderr.on("data", listen);
    child.on("error", (error) => {
      output += error.message;
      resolvePromise("stopped");
    });
    child.on("close", () => resolvePromise("stopped"));
    setTimeout(() => resolvePromise("timed_out"), STEP_TIMEOUT_SEC * 1000).unref();
  });
  try {
    const startState = await started;
    if (startState !== "started") return stepOf("starts and answers", false, `zaisma-game-server relay ${startState === "timed_out" ? `didn't start in ${STEP_TIMEOUT_SEC}s` : `stopped before it started (exit code ${child.exitCode})`}: ${tailOf(output) || "it printed nothing"}`);
    const response = await fetch(`http://127.0.0.1:${port}/v1/requests/${CHECK_GAME_SLUG}`, { method: "POST", headers: { "content-type": "text/plain" }, body: "{}", signal: AbortSignal.timeout(STEP_TIMEOUT_SEC * 1000) });
    const text = await response.text();
    let errorCode = null;
    try {
      errorCode = JSON.parse(text).error?.code ?? null;
    } catch {}
    if (typeof errorCode !== "string") return stepOf("starts and answers", false, `zaisma-game-server relay started but answered a request with ${response.status} ${text.slice(0, 160)}, not its structured error`);
    return stepOf("starts and answers", true, `zaisma-game-server relay started on a free port and answered a request (${errorCode})`);
  } catch (error) {
    return stepOf("starts and answers", false, `zaisma-game-server relay started but didn't answer: ${error.message}`);
  } finally {
    child.kill("SIGKILL");
  }
}

/**
 * Installs packageName into a new empty folder (from npm at `version`, or from `packageFile`, a file `npm pack` made) and runs it
 * as a developer would. Answers { package_name, version, is_pass, steps: [{ name, is_pass, note }], note }: note is one line,
 * naming what didn't start. The folder is removed after, unless keepFolder.
 */
export async function runPublishedPackage({ packageName, version = null, packageFile = null, keepFolder = false, notYetServedWaitSec = NOT_YET_SERVED_WAIT_SEC }) {
  if (!RUN_PACKAGE_NAMES.includes(packageName)) throw new Error(`published-run runs ${RUN_PACKAGE_NAMES.join(" and ")}, not ${packageName}.`);
  if (!version && !packageFile) throw new Error("Give the version npm serves, or the packed file to run.");
  const folder = mkdtempSync(join(tmpdir(), "zaisma-published-run-"));
  const label = `${packageName}${version ? ` ${version}` : ""}${packageFile ? " (packed)" : ""}`;
  const finish = (steps) => {
    const failed = steps.filter((step) => !step.is_pass);
    const note = failed.length ? `${label} doesn't run from a clean folder: ${failed.map((step) => step.note).join("; ")}` : `${label} runs from a clean folder: ${steps.map((step) => step.note).join(", ")}`;
    return { package_name: packageName, version, is_pass: !failed.length, steps, note };
  };
  try {
    writeFileSync(join(folder, "package.json"), `${JSON.stringify({ name: "zaisma-published-run", private: true, type: "module" })}\n`);
    const installSpec = packageFile ? resolve(packageFile) : `${packageName}@${version}`;
    // npm's own cache may hold a just-published version's "not found": --prefer-online asks the registry.
    const installOnce = () => runCommand("npm", ["install", "--no-audit", "--no-fund", "--ignore-scripts", "--prefer-online", "--loglevel=error", installSpec], { cwd: folder, timeoutSec: INSTALL_TIMEOUT_SEC });
    let install = await installOnce();
    // A version npm lists but doesn't serve yet: tried again every NOT_YET_SERVED_INTERVAL_SEC, up to NOT_YET_SERVED_WAIT_SEC.
    for (let waitedSec = 0; !packageFile && install.exitCode !== 0 && /ETARGET/.test(install.output) && waitedSec < notYetServedWaitSec; waitedSec += NOT_YET_SERVED_INTERVAL_SEC) {
      await new Promise((resolvePromise) => setTimeout(resolvePromise, NOT_YET_SERVED_INTERVAL_SEC * 1000));
      install = await installOnce();
    }
    if (install.exitCode !== 0) return finish([stepOf("installs", false, failedRunNote(`npm install ${packageFile ? "of the packed file" : installSpec}`, install))]);
    let installedVersion = null;
    try {
      installedVersion = JSON.parse(readFileSync(join(folder, "node_modules", packageName, "package.json"), "utf8")).version;
    } catch {}
    const versionStep = version && installedVersion !== version ? stepOf("version", false, `installed ${installedVersion ?? "nothing"}, not ${version}`) : stepOf("version", true, `installs as ${installedVersion}`);
    if (!versionStep.is_pass) return finish([versionStep]);
    return finish([versionStep, ...(packageName === "@zaisma/cli" ? await cliSteps(folder) : await gameServerSteps(folder))]);
  } finally {
    if (!keepFolder) rmSync(folder, { recursive: true, force: true });
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const commandArguments = process.argv.slice(2);
  const valueOf = (flag) => (commandArguments.includes(flag) ? commandArguments[commandArguments.indexOf(flag) + 1] : null);
  const isJson = commandArguments.includes("--json");
  const [spec] = commandArguments;
  const atIndex = spec ? spec.lastIndexOf("@") : -1;
  const packageName = atIndex > 0 ? spec.slice(0, atIndex) : spec;
  const version = atIndex > 0 ? spec.slice(atIndex + 1) : valueOf("--version");
  if (!spec || spec.startsWith("--") || !RUN_PACKAGE_NAMES.includes(packageName) || (!version && !valueOf("--package-file"))) {
    console.log(`Usage: node scripts/published-run.mjs <${RUN_PACKAGE_NAMES.join(" | ")}>@<version> | <package> --package-file <file.tgz> [--version <version>] [--json]`);
    process.exit(2);
  }
  const result = await runPublishedPackage({ packageName, version, packageFile: valueOf("--package-file") });
  if (isJson) console.log(JSON.stringify(result));
  else {
    for (const step of result.steps) console.log(`  ${step.is_pass ? "✓" : "✗"} ${step.name}: ${step.note}`);
    console.log(`${result.is_pass ? "RUN PASS" : "RUN FAIL"} ${result.note}`);
  }
  process.exit(result.is_pass ? 0 : 1);
}
