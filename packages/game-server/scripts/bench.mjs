// The test bench's Glass (bench/glass.ts) as one JavaScript module: the site's components, layout and game page, bundled from apps/site's
// source. The package build writes it to dist/bench/glass.js; in the repository, bin/local-play.js bundles it when the bench starts, so
// the bench always draws the design as the source has it.
import { build } from "esbuild";
import { fileURLToPath } from "node:url";
import { relative, sep } from "node:path";

const entry = fileURLToPath(new URL("../bench/glass.ts", import.meta.url));

// The site's Worker modules the game page's imports reach (cloudflare:workers, cloudflare:email) exist only on Cloudflare. Nothing the bench
// draws uses them, so they become empty classes of the same names.
const cloudflareStandIn = {
  name: "cloudflare-stand-in",
  setup(builder) {
    builder.onResolve({ filter: /^cloudflare:/ }, (given) => ({ path: given.path, namespace: "cloudflare-stand-in" }));
    builder.onLoad({ filter: /.*/, namespace: "cloudflare-stand-in" }, () => ({ contents: "export class WorkerEntrypoint {}\nexport class DurableObject {}\nexport class EmailMessage {}\n", loader: "js" }));
  },
};

const repositoryRoot = fileURLToPath(new URL("../../../", import.meta.url));
const textFilterStandIn = fileURLToPath(new URL("../bench/text-filter-stand-in.ts", import.meta.url));
const repositoryPath = (path) => relative(repositoryRoot, path).split(sep).join("/");

/**
 * The bundle is published (npm's @zaisma/game-server and the public repository), so it carries only what the bench draws. The site's and
 * core's modules have no side effects worth keeping (the components' do: each defines itself and its CSS as it loads, all but the list of
 * pages the checks open), so a module nothing drawn uses is left out whole; Zaisma's text filter becomes the
 * bench's stand-in, which passes every text; and comments, which speak to Zaisma's own sessions, are dropped.
 */
const onlyWhatTheBenchDraws = {
  name: "only-what-the-bench-draws",
  setup(builder) {
    builder.onResolve({ filter: /.*/ }, async (given) => {
      if (given.pluginData?.isResolving || given.path.startsWith("cloudflare:")) return undefined;
      const resolved = await builder.resolve(given.path, { kind: given.kind, importer: given.importer, resolveDir: given.resolveDir, pluginData: { isResolving: true } });
      if (resolved.errors.length || resolved.external) return undefined;
      const path = repositoryPath(resolved.path);
      if (path === "packages/core/src/text-filter.ts") return { path: textFilterStandIn };
      if (/^(apps\/site\/src\/(?!components\/(?!checked-pages\.ts))|packages\/core\/src\/)/.test(path)) return { ...resolved, sideEffects: false };
      return undefined;
    });
  },
};

/** Modules that never reach the published bundle: Zaisma's checks, safety, sign-in and admin code, and the list of its pages. The build fails if one does. */
export const NEVER_BUNDLED_PATTERN = /^(packages\/core\/src\/(text-filter|chat-filter|scan\/|review|report-weights|country-blocks|teen-meetings|security-log|sealed-secrets|outreach-|errors)|apps\/site\/src\/(components\/checked-pages|admin|auth|password-hash|account-protection|security-alerts|ncmec|turnstile|leaked-keys|session-proofs|scan|review|triage|schemas|api|developer|email-))/;

/** Bundle bench/glass.ts into outFile, and answer esbuild's record of what it bundled. */
export async function buildBenchGlass(outFile) {
  const built = await build({ entryPoints: [entry], outfile: outFile, bundle: true, format: "esm", platform: "node", target: "node22", logLevel: "error", plugins: [cloudflareStandIn, onlyWhatTheBenchDraws], legalComments: "none", minifyWhitespace: true, metafile: true });
  const bundled = Object.values(built.metafile.outputs).flatMap((output) => Object.entries(output.inputs).filter(([, input]) => input.bytesInOutput > 0).map(([path]) => path));
  const neverBundled = bundled.filter((path) => NEVER_BUNDLED_PATTERN.test(path));
  if (neverBundled.length) throw new Error(`The bench's Glass would publish Zaisma's private code: ${neverBundled.join(", ")}. Leave it out of what the game page imports for the bench.`);
  return built.metafile;
}
