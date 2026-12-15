# xivgame-rtti

Interactive UML class diagrams recovered from the MSVC run-time type information (RTTI) of
`ffxivgame.exe`, the 32-bit game executable of FINAL FANTASY XIV 1.23b.

This is an unofficial, fan-made research tool. It is not affiliated with or endorsed by Square Enix.
FINAL FANTASY is a trademark of Square Enix Holdings Co., Ltd.

**Live site:** <https://xivlegacy.github.io/xivgame-rtti/>

**No game data ships with this repository or the live site.** There is no executable and no data
extracted from one. You supply your own copy of the executable, which is parsed in your browser and
not uploaded.

## What it shows

- **Overview**: counts, a namespace map, the largest inheritance and template families, all types.
- **Class view**: a type with all its ancestors and its derived types to a chosen depth, with
  optional template argument dependencies and vftable slots. A side panel lists base displacements,
  template arguments, vftables and the mangled name.
- **Family view**: the whole tree below a root class.
- **Namespace view**: the types declared in a scope, with their immediate outside bases.
- **Template view**: a generic class and its instantiations, joined by `<<bind>>` edges.
- Search, light and dark themes, export to SVG, PlantUML and Mermaid, and JSON export of the model.
  Large Mermaid exports need a higher `maxTextSize` or `maxEdges` than Mermaid's defaults. PlantUML
  exports shorten class names that are too long for it.

## Quick start

Requires Node.js 22.18 or newer.

```
npm install
npm run extract -- path/to/ffxivgame.exe
npm run dev
```

`npm run dev` prints the local address. Without extracted data the site shows a drop zone instead:
drop the executable, or a JSON export, onto the page. It is parsed in your browser and nothing is
uploaded. Add `?fixture` to the address for a small synthetic example.

## Regenerating data

```
npm run extract -- path/to/ffxivgame.exe [output.json]
```

The default output is `public/data/rtti.json`, which is gitignored. The data format is
described in `src/core/model.ts`.

## Building a static site

```
npm run build
npm run preview
```

The site is exported to `out/` and needs no server code. To host it under a sub-path, set
`NEXT_PUBLIC_BASE_PATH` (for example `/rtti`) for both commands. Loading an executable in the browser
needs HTTPS or `localhost`.

**Before publishing `out/`:** the build copies `public/` into it, including `public/data/rtti.json`
if you generated one. Delete `out/data/` if you do not intend to distribute data derived from the game.

## How the recovery works

1. **Type descriptors.** Data sections are scanned for MSVC decorated type names (`.?AV`, `.?AU`
   and so on).
2. **Complete object locators.** Each one names a type descriptor, the offset of a vfptr within the
   object and a class hierarchy descriptor.
3. **Hierarchy.** The class hierarchy descriptor holds a preorder array of base class descriptors,
   with displacements and attribute bits. Direct bases are read from that order.
4. **Vftables.** A vftable is the run of code pointers that follows a pointer to a locator. It ends
   at a non-code value or at the next vftable. It is also cut where code reads or takes an address
   inside the run (found with a small x86 length decoder, ignoring calls through a slot), where a
   data pointer marks a dword that does not look like a function, and where a derived class's table
   is shorter.
5. **Names.** A TypeScript demangler turns the decorated names into scopes, template names and
   template arguments. Instantiations are grouped into families by qualified template name.
6. **Slots.** Each slot is compared by address with the matching base vftable and labelled
   inherited, overridden, new or pure. A pure slot is one that points at the CRT `_purecall` stub.

MSVC cuts very long decorated names and ends them with a hash. Those types are shown as far as the
text goes and marked as truncated (`cut` in diagram boxes). Their namespaces are lost, so they appear
in the global scope. A truncated template joins a family when exactly one family has the same
unqualified name, which is an inference.

## Limits

- **RTTI holds no member fields, method names, signatures or template parameter names.** Slots are
  shown by index and address. Template parameters are numbered T1, T2 and so on.
- **Non-polymorphic types are absent** unless they appear as a base class or template argument of a
  type that has RTTI. Even a template argument only links to a type that has its own descriptor.
  Code built without RTTI is invisible.
- **Associations and composition cannot be recovered.** The edges are inheritance, template
  instantiation and template argument use.
- **Where a vftable ends is a heuristic.** A table can be a few slots too long or too short.
- **Template definitions are reconstructed from instantiations.** Default arguments,
  specializations and the original declaration are unknown.
- **Slot comparison is by address.** The linker can fold identical functions, so equal addresses do
  not prove inheritance.
- Some vftables have no identified owning base, mostly where virtual inheritance is involved.
- Large diagrams are capped and can be expanded step by step.
- Only 32-bit x86 MSVC images are supported.

## Development

```
npm run typecheck
npm test
```

- `src/core/`: PE reader, RTTI scanner, demangler and model. Runs in Node and in the browser.
- `src/app/`: the Next.js App Router site, with layout by elkjs and pan and zoom by d3.
- `scripts/`: the extractor, the static preview server and a demangler cross-check.
- `tests/`: tests on synthetic, hand-written inputs only.

`node scripts/check-demangler.ts names.txt undname.txt` compares the demangler with the output of
`llvm-undname` over a list of names that you provide.

## Deployment

A push to `main` runs the checks, builds the static export and publishes it to GitHub Pages. Pull
requests run the checks and the build without publishing. The workflow is
`.github/workflows/deploy.yml`.

## License

MIT, see `LICENSE`. The license covers this source code only, not the game or anything derived
from it.

The built site bundles third-party libraries, including elkjs (EPL-2.0 or GPL-3.0-or-later). Their
licenses are in [`public/THIRD-PARTY-NOTICES.txt`](public/THIRD-PARTY-NOTICES.txt), which is served
with the site.
