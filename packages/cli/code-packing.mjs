// Packs a game's code at upload, in what's sent, never in the folder. A game of plain modules is hundreds of files, each
// found only once the one importing it has arrived, so a phone waits through one round trip after another before any of it
// runs. Here everything index.html's module scripts import becomes a few files under packed-code/, which index.html
// starts instead.
//
// Every original is sent as well, exactly as it is, for whatever loads one by its address (a worker, a sound, a model).
// Packed, a module still knows the address it had (its import.meta.url), is run once, as a module, and in its order.
//
// Left as it is: a game already bundled or with little code, and any game this can't pack surely the same (an import map
// with scopes, an import whose address the game works out as it runs, one with a query, a file that isn't there).
import { mkdir, mkdtemp, readFile, realpath, stat, writeFile } from "node:fs/promises";
import { dirname, join, posix, relative, sep } from "node:path";

/** Whether an upload packs its code. */
export const CODE_PACKING_MODES = ["on", "off"];
/** Where the packed code goes in what's sent. */
const PACKED_FOLDER = "packed-code";
/** A game whose page imports fewer files than this is sent as it is: there's little to win. */
const LEAST_MODULE_COUNT = 12;
const CODE_EXTENSION_PATTERN = /\.m?js$/i;
const MODULE_URL_NAME = "ZAISMA_MODULE_URL_";

/** Why a game's code stays as it is, said to its developer; quiet where there was nothing to pack. */
class NotPacked extends Error {}

const attributeOf = (attributes, name) => {
  const match = attributes.match(new RegExp(`(?:^|\\s)${name}(?:\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s"'>]+)))?(?=\\s|$)`, "i"));
  return match ? (match[1] ?? match[2] ?? match[3] ?? "") : null;
};
/** A page with its comments blanked, every place in it kept. */
const withoutComments = (page) => page.replace(/<!--[\s\S]*?-->/g, (comment) => " ".repeat(comment.length));

/** The page's scripts: { start, end, attributes, text }, from the page's text. */
function scriptsOf(page) {
  return [...withoutComments(page).matchAll(/<script\b((?:"[^"]*"|'[^']*'|[^"'>])*)>([\s\S]*?)<\/script\s*>/gi)].map((match) => ({
    start: match.index,
    end: match.index + match[0].length,
    attributes: match[1],
    text: page.slice(match.index + match[0].length - match[0].match(/<\/script\s*>$/i)[0].length - match[2].length, match.index + match[0].length - match[0].match(/<\/script\s*>$/i)[0].length),
  }));
}

/** A path in the game from an address its page or an import map names; null for one outside the game. */
function gamePathOf(address, fromFolder = "") {
  if (/^[a-z][a-z0-9+.-]*:|^\/\//i.test(address)) return null;
  if (address.startsWith("/")) throw new NotPacked(`it loads ${address} from the top of its site`);
  if (/[?#]/.test(address)) throw new NotPacked(`it loads ${address}, with a query`);
  return posix.normalize(posix.join(fromFolder, decodeURI(address)));
}

/** Where the import map sends a bare name: the longest entry that fits, as browsers pick it. */
function mappedAddress(imports, name) {
  if (name in imports) return imports[name];
  const prefix = Object.keys(imports).filter((key) => key.endsWith("/") && name.startsWith(key)).sort((first, second) => second.length - first.length)[0];
  return prefix === undefined ? null : imports[prefix] + name.slice(prefix.length);
}

/**
 * Packs the code of the files to upload (each { path, full, sizeBytes, contentText }), writing what's new into
 * temporaryFolder. Answers { files, changes }: the files to send, and what changed or why nothing did, for people.
 * isPassing takes the packed files and answers whether they pass the checks an upload is held to.
 */
export async function packCode(files, { temporaryFolder, packingMode = "on", isPassing = () => true }) {
  const page = files.find((file) => file.path === "index.html");
  if (packingMode === "off" || !page?.contentText) return { files, changes: [] };
  try {
    return await packed(files, page, { temporaryFolder, isPassing });
  } catch (error) {
    if (error instanceof NotPacked) return { files, changes: error.message ? [`Left the game's code in its own files: ${error.message}`] : [] };
    // esbuild says what it couldn't read: the code is sent as it is, and the browser is the judge of it.
    if (Array.isArray(error.errors)) return { files, changes: [`Left the game's code in its own files: ${error.errors[0]?.text ?? "it couldn't be read"}`] };
    throw error;
  }
}

async function packed(files, page, { temporaryFolder, isPassing }) {
  const pageText = page.contentText;
  const codeFiles = files.filter((file) => CODE_EXTENSION_PATTERN.test(file.path));
  const scripts = scriptsOf(pageText);
  const moduleScripts = scripts.filter((script) => attributeOf(script.attributes, "type")?.trim().toLowerCase() === "module");
  if (!moduleScripts.length || codeFiles.length < LEAST_MODULE_COUNT || files.some((file) => file.path.startsWith(`${PACKED_FOLDER}/`))) throw new NotPacked("");
  if (/<base\b/i.test(withoutComments(pageText))) throw new NotPacked("its page sets a <base>");

  let imports = {};
  for (const script of scripts.filter(({ attributes }) => attributeOf(attributes, "type")?.trim().toLowerCase() === "importmap")) {
    let importMap;
    try {
      importMap = JSON.parse(script.text);
    } catch {
      throw new NotPacked("its import map isn't JSON");
    }
    if (importMap.scopes || importMap.integrity) throw new NotPacked("its import map has scopes or integrity");
    imports = { ...importMap.imports, ...imports };
  }

  let esbuild;
  try {
    esbuild = await import("esbuild");
  } catch {
    throw new NotPacked("esbuild, which packs it, isn't installed (it comes with @zaisma/cli unless npm leaves out optional packages)");
  }

  // The code laid out as it's sent, whatever folders and links it comes from.
  const codeFolder = await realpath(await mkdtemp(join(temporaryFolder, "code-")));
  const layFile = async (path, text) => {
    const full = join(codeFolder, ...path.split("/"));
    await mkdir(dirname(full), { recursive: true });
    await writeFile(full, text);
    return full;
  };
  const codePaths = new Set();
  for (const file of codeFiles) {
    await layFile(file.path, file.contentText ?? (await readFile(file.full)));
    codePaths.add(file.path);
  }
  // The page's own scripts, whose address is the page's.
  const pageScriptPaths = new Set();
  const entries = [];
  for (const [i, script] of moduleScripts.entries()) {
    const address = attributeOf(script.attributes, "src");
    if (attributeOf(script.attributes, "integrity") !== null) throw new NotPacked("a script on its page has an integrity");
    if (address === null) {
      // The page's own script, as a module beside the page.
      const path = `zaisma-page-script-${i + 1}.js`;
      codePaths.add(path);
      pageScriptPaths.add(path);
      entries.push({ script, path, full: await layFile(path, script.text) });
      continue;
    }
    const path = gamePathOf(address.trim());
    if (path === null || path.startsWith("_zaisma/")) continue;
    if (!codePaths.has(path)) throw new NotPacked(`its page starts ${path}, which isn't among its files`);
    entries.push({ script, path, full: join(codeFolder, ...path.split("/")) });
  }
  if (!entries.length) throw new NotPacked("");

  const gamePath = (full) => relative(codeFolder, full).split(sep).join("/");
  const modulePaths = [];
  const readAsModule = {
    name: "zaisma-modules",
    setup(build) {
      build.onResolve({ filter: /.*/ }, ({ path: name, importer, kind }) => {
        if (kind === "entry-point" || !importer) return null;
        const isBare = !/^\.{0,2}\//.test(name);
        const mapped = mappedAddress(imports, name);
        if (isBare && mapped === null) {
          if (/^[a-z][a-z0-9+.-]*:/i.test(name)) return { path: name, external: true };
          throw new NotPacked(`${gamePath(importer)} imports ${name}, which its import map doesn't name`);
        }
        // An import whose folder is searched as it's bundled (import(`./levels/${name}.js`)) is esbuild's own to find.
        if (name.includes("*")) return null;
        const path = mapped === null ? gamePathOf(name, posix.dirname(gamePath(importer))) : gamePathOf(mapped);
        if (path === null) return { path: mapped, external: true };
        if (!codePaths.has(path)) throw new NotPacked(`${gamePath(importer)} imports ${path}, which isn't among its code files`);
        return { path: join(codeFolder, ...path.split("/")) };
      });
      build.onLoad({ filter: CODE_EXTENSION_PATTERN }, async ({ path: full }) => {
        const path = gamePath(full);
        let text = await readFile(full, "utf8");
        if (/\bimport\.meta(?!\s*\.\s*(?:url|env|hot|dirname|filename)\b)/.test(text)) throw new NotPacked(`${path} uses import.meta for more than its address`);
        // A piece says what its computed imports load (its engine's build, a library it's handed); a game's own could be any
        // of its modules, which would then run twice.
        if (!path.includes("@zaisma/") && /\bimport\s*\(\s*(?:\/\*[\s\S]*?\*\/\s*)*(?!["'`\s/])/.test(text)) throw new NotPacked(`${path} works out an address it imports as it runs`);
        if (text.includes("import.meta.url")) {
          // Files are read side by side: each takes its number before it waits for anything.
          const moduleIndex = modulePaths.push(pageScriptPaths.has(path) ? "./" : path) - 1;
          text = (await esbuild.transform(text, { loader: "js", format: "esm", target: "esnext", define: { "import.meta.url": `${MODULE_URL_NAME}${moduleIndex}` } })).code;
        }
        // Named a module, so nothing in it is taken for Node's own kind of file.
        return { contents: `${text}\nexport {};`, loader: "js", resolveDir: dirname(full) };
      });
    },
  };
  const built = await esbuild.build({
    entryPoints: entries.map((entry, i) => ({ in: entry.full, out: `${posix.basename(entry.path).replace(CODE_EXTENSION_PATTERN, "")}${entries.length > 1 ? `-${i + 1}` : ""}` })),
    outdir: join(codeFolder, PACKED_FOLDER),
    entryNames: "[name]-[hash]",
    chunkNames: "[name]-[hash]",
    bundle: true,
    splitting: true,
    write: false,
    metafile: true,
    format: "esm",
    platform: "browser",
    target: "esnext",
    charset: "utf8",
    absWorkingDir: codeFolder,
    preserveSymlinks: true,
    logLevel: "silent",
    plugins: [readAsModule],
  }).catch((error) => {
    // What a plugin threw comes back inside esbuild's own error.
    const thrown = error.errors?.map((given) => given.detail).find((detail) => detail instanceof NotPacked);
    throw thrown ?? error;
  });
  const moduleCount = Object.keys(built.metafile.inputs).length;
  if (moduleCount < LEAST_MODULE_COUNT) throw new NotPacked("");

  const addressFrom = (folder, path) => (path === "./" ? `${posix.relative(folder, ".")}/` : encodeURI(posix.relative(folder, path)));
  const packedFiles = [];
  for (const output of built.outputFiles) {
    const path = gamePath(output.path);
    const text = output.text.replace(new RegExp(`\\b${MODULE_URL_NAME}(\\d+)\\b`, "g"), (_, index) => `new URL(${JSON.stringify(addressFrom(posix.dirname(path), modulePaths[Number(index)]))}, import.meta.url).href`);
    const full = join(temporaryFolder, ...path.split("/"));
    await mkdir(dirname(full), { recursive: true });
    await writeFile(full, text);
    packedFiles.push({ path, full, sizeBytes: (await stat(full)).size, contentText: text });
  }
  if (!(await isPassing(packedFiles))) throw new NotPacked("packed, it wouldn't pass the check the way its own files do");

  // The page starts the packed code; the rest of it is as it was.
  const outputPathOf = new Map(Object.entries(built.metafile.outputs).filter(([, output]) => output.entryPoint).map(([path, output]) => [output.entryPoint, path]));
  let packedPage = pageText;
  for (const { script, path } of [...entries].reverse()) {
    const attributes = script.attributes.replace(/(^|\s)src\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'>]+)/i, "$1").trim();
    packedPage = `${packedPage.slice(0, script.start)}<script ${attributes} src="${encodeURI(outputPathOf.get(path))}"></script>${packedPage.slice(script.end)}`;
  }
  const pageFull = join(temporaryFolder, PACKED_FOLDER, "index.html");
  await writeFile(pageFull, packedPage);
  const packedPageFile = { ...page, full: pageFull, sizeBytes: (await stat(pageFull)).size, contentText: packedPage };
  return {
    files: [...files.map((file) => (file === page ? packedPageFile : file)), ...packedFiles],
    changes: [`Packed the ${moduleCount} code files the game starts with into ${packedFiles.length} in ${PACKED_FOLDER}/, so it opens sooner; index.html starts those, and every file of yours is sent too`],
  };
}
