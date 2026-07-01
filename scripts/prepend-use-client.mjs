import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const directive = '"use client";\n';
const targets = ["dist/index.js", "dist/index.cjs"];

for (const target of targets) {
  const file = path.join(root, target);
  const contents = readFileSync(file, "utf8");
  if (contents.startsWith(directive)) continue;
  writeFileSync(file, directive + contents);

  const mapFile = `${file}.map`;
  const map = JSON.parse(readFileSync(mapFile, "utf8"));
  // One added generated line with no source mapping shifts every later
  // line down by one, so a leading ";" (empty mapping segment) keeps all
  // existing line mappings correct without renumbering them.
  map.mappings = `;${map.mappings}`;
  writeFileSync(mapFile, JSON.stringify(map));
}
