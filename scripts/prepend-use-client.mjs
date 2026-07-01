import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const distDir = path.join(root, "dist");
const directive = '"use client";\n';

// Direct hook usage or browser-only globals mean a subpath entry can't be
// server-rendered on its own. Entries that only wrap Ark UI primitives don't
// need the directive themselves — Ark UI already marks its own hook-using
// modules, so Next establishes the client boundary there instead.
const clientOnlyPattern =
  /\b(useState|useEffect|useLayoutEffect|useRef|useContext|useReducer|useSyncExternalStore|useImperativeHandle|useId|document|window|IntersectionObserver|ResizeObserver|MutationObserver)\s*[.(]/;

function prepend(file) {
  const contents = readFileSync(file, "utf8");
  if (contents.startsWith(directive)) return;
  writeFileSync(file, directive + contents);

  const mapFile = `${file}.map`;
  const map = JSON.parse(readFileSync(mapFile, "utf8"));
  // One added generated line with no source mapping shifts every later
  // line down by one, so a leading ";" (empty mapping segment) keeps all
  // existing line mappings correct without renumbering them.
  map.mappings = `;${map.mappings}`;
  writeFileSync(mapFile, JSON.stringify(map));
}

// The main barrel re-exports every component in one bundled file, so it's
// always a client boundary as a whole.
for (const name of ["index.js", "index.cjs"]) {
  prepend(path.join(distDir, name));
}

for (const entry of readdirSync(distDir)) {
  if (!entry.endsWith(".js") && !entry.endsWith(".cjs")) continue;
  if (entry.startsWith("index.") || entry.startsWith("preset.")) continue;
  const file = path.join(distDir, entry);
  if (clientOnlyPattern.test(readFileSync(file, "utf8"))) prepend(file);
}
