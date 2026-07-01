# ADR 0002 — Per-component subpath exports and "use client" boundaries

**Date:** 2026-07-01
**Status:** Accepted

---

## Context

The published package had a single entry point: `src/index.ts` barrel-exported every component, and `tsup` bundled all of it into one `dist/index.js`/`dist/index.cjs`. Two integration problems came out of an audit of the package as a consumable library:

1. **Missing React Server Components boundary.** No file in the package carried a `"use client"` directive, including `Version14UiProvider` itself. Any consumer on Next.js App Router crashed importing the provider or any interactive component into a Server Component.
2. **A single 892 KB / ~22,000-line `dist/index.d.ts`.** Because `Typography` exports `styled()`-based components with full CSS-prop passthrough, TypeScript's declaration bundler (`rollup-plugin-dts`, used by `tsup`'s `dts: true`) inlined PandaCSS's entire CSS-property type graph into the one shared declaration file — paid by every consumer regardless of whether they use `Typography`.

---

## Decision

Split the build into one `tsup` entry per component folder (`src/components/{base,docs,landing}/*/index.ts`) plus `provider`, in addition to the existing `index` (barrel) and `preset` entries. `package.json#exports` gained a matching subpath per component (e.g. `@version14/ui/button`), so consumers can import a single component directly instead of going through the barrel.

`"use client"` is injected by a postbuild script (`scripts/prepend-use-client.mjs`), not written as a literal directive in source:
- The main barrel (`dist/index.{js,cjs}`) always gets the directive — it bundles the entire interactive surface into one file, so it's a client boundary as a whole.
- Each per-component subpath output is scanned for direct hook calls or browser globals (`useState`, `useEffect`, `useRef`, `document`, `window`, `IntersectionObserver`, etc.) and only gets the directive if it uses one directly. Components that merely spread props onto an Ark UI primitive (e.g. `Dialog`, `Dropdown`, `Select`) don't need their own directive — Ark UI already ships `"use client"` on its own hook-using modules, so Next establishes the client boundary there.

---

## Rationale

**Why a postbuild script instead of writing `"use client"` in source:** esbuild strips a literal module-level directive when bundling multiple files into one, both when it's in source and when passed through tsup's `banner` option (esbuild parses banner text as a directive too, and drops it under the same "module level directives cause errors when bundled" rule). A third-party plugin (`esbuild-plugin-preserve-directives`) exists for this, but its declared peer (`esbuild@^0.21`) doesn't match the version tsup 8.5 embeds (`0.27.7`), and it silently no-op'd in testing. Prepending the directive to the already-written output file, and shifting its sourcemap `mappings` by one leading `;` to compensate for the added line, is the only approach that reliably worked.

**Why per-component entries instead of leaving the barrel alone:** splitting the build is what lets TypeScript avoid loading `Typography`'s 860 KB of CSS-property types for a consumer who only imports `Button`. `dist/index.d.ts` dropped from 892 KB to 4.4 KB because it now just re-exports each component's own (mostly tiny) declaration file instead of inlining everything.

**Why per-folder granularity, not per-file:** matches the existing `src/components/*/index.ts` structure and keeps the `package.json#exports` map a 1:1 mirror of the component folders. A component folder that bundles multiple files (e.g. `typography/` bundling both `Typography.tsx` and `CodeBlock.tsx`) shares one directive decision for the whole subpath.

---

## Trade-offs

- Generating 34 bundled declaration files in one `tsup` run exhausts Node's default heap (`ERR_WORKER_OUT_OF_MEMORY` below ~6 GB) because each entry's `.d.ts` still independently walks the shared PandaCSS type graph before rollup-plugin-dts can dedupe via re-exports. `scripts/prepend-use-client.mjs` runs after tsup regardless, but the `build` script now exports `NODE_OPTIONS=--max-old-space-size=6144` for the whole chain to make this reliable in CI. This ceiling may need revisiting if more components are added or if CI runner memory is more constrained than assumed.
- `splitting: false` is unchanged, so each of the 34 output files duplicates its own small copy of the `@styled-system/css` runtime helpers rather than sharing one chunk. Accepted because enabling `splitting: true` would reopen the "use client" placement problem per-chunk and only affects the ESM output (esbuild doesn't code-split CJS), for a duplication cost of a few KB per file.
- The barrel (`@version14/ui`) still ships every component's JS in one file; subpath imports are opt-in. Consumers who don't switch still pay the old cost for JS (though tree-shaking already limited that) and get no `.d.ts` size benefit unless they import per-component.

---

## Consequences

- `tsup.config.ts` computes its `entry` map at config-load time by scanning `src/components/{base,docs,landing}/*` — adding a new component folder automatically gets its own subpath entry and `.d.ts`, but `package.json#exports` still needs its subpath added by hand.
- `scripts/prepend-use-client.mjs` runs after `tsup` in the `build` script and must keep matching the actual `dist/*.js`/`*.cjs` output; it deliberately does not hardcode the component list.
- Consumers can now do `import { Button } from "@version14/ui/button"` for a smaller type/JS surface, or keep `import { Button } from "@version14/ui"` for the existing barrel behavior — both are supported and tested.
