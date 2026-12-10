<div align="center">

```
 ██ ███ █   ███  ██  █  ██       ██  █  ██  ██  ██   █  █ █
█    █  █    █  █   █ █ █ █     █   █ █ █ █ █ █ █ █ █ █ █ █
 █   █  █    █  █   █ █ █ █      █  ███ █ █ █ █ ██  █ █  █
  █  █  █    █  █   █ █ █ █       █ █ █ █ █ █ █ █ █ █ █ █ █
██  ███ ███ ███  ██  █  █ █     ██  █ █ █ █ ██  ██   █  █ █
```

**A sandbox for building and breaking computers.**

[**▶ Play it in your browser**](https://farzad-chatrsimab.github.io/silicon-sandbox/)

</div>

---

Silicon Sandbox is an open-ended, 8-bit retro playground where you build, break and tinker with computers to
understand how they work. It is not a course and it has no levels: it is a construction toy and a circuit simulator
in one. Drop parts onto a motherboard, wire them up, flip the power switch and watch what happens.

<p align="center">
  <img src="docs/screenshot.png" width="900"
    alt="The prebuilt computer running: the CPU, memory and devices wired on a green motherboard, the CPU's live registers in the Inspector, and its assembly program in the code editor below.">
</p>

## Features

- **The board is the machine.** The simulation runs whatever you actually built and wired: two RAM chips at different
  addresses, a missing clock, three displays, a bus wired to the wrong place.
- **Breaking things is a feature.** Unplug wires mid-run, pull the RAM, overclock, flip bits, inject faults. The
  machine fails realistically and the diagnostics panel explains why.
- **Inspect everything.** Click any part, wire, register or byte to see what it is, what it is doing right now and
  why it matters.
- **Zoom through abstraction levels:** system view → inside the CPU → logic gates.
- **A real (tiny) CPU:** an original 8-bit educational processor with visible, editable microcode.
- **Assembler and editor** with syntax highlighting, inline errors, a machine-code view and ten example programs.
- **Tinkering tools:** probes, a logic analyzer, watches and breakpoints, rewind, wire cutters, fault injection and a
  Microcode Lab where you can invent your own instructions ([guide](docs/TOOLS.md)).
- **Custom chips:** package a group of parts into your own chip, give it a pixel icon and reuse it on any board
  ([how](docs/CUSTOM_CHIPS.md)).
- **Share builds** as a link and remix other people's.
- **Optional learning layers** ([how they work](docs/LEARNING.md)): a 95-entry Field Guide where almost every page drops
  a working example on your board, 14 starter scenarios, 8 challenges with automatic checkers and personal bests,
  “What's happening?” live narration of the running machine, and 35 discoveries to stumble on.
- **Chiptune sound** for every click, wire and short circuit, a Sound Chip your programs can play tunes on, a
  ticking slow clock, a CRT mode and five palette themes.
- **Accessible:** every part can be placed, wired, inspected and run from the keyboard, with pixel-style focus rings,
  labelled controls, a reduced-motion setting (it follows your system by default) and contrast-checked themes.
- **Works on tablets** (touch, drag and pinch to zoom). Phones get a friendly heads-up and can still look around.
- **Quick to load:** the start menu needs about 35 kB of compressed JavaScript; the sandbox, the guide and the code
  editor arrive when you first open them.

## Tech stack

| Area            | Choice                                                             |
| --------------- | ------------------------------------------------------------------ |
| Build           | Vite 8 (static output)                                             |
| Language        | TypeScript 6 (strict)                                              |
| UI              | Svelte 5 with runes (no SvelteKit)                                 |
| Board rendering | HTML Canvas 2D, pixel-perfect, hand-written hit-testing and wiring |
| Simulation      | Pure TypeScript engine in a Web Worker (typed message protocol)    |
| Code editor     | CodeMirror 6 with a custom assembly language mode                  |
| Persistence     | IndexedDB (idb-keyval), localStorage, lz-string share links        |
| Audio           | Web Audio API, synthesised on the fly                              |
| Fonts           | Press Start 2P, Pixelify Sans, VT323 (self-hosted, OFL)            |
| Tests           | Vitest (engine, assembler, compiler) and Playwright (end-to-end)   |
| Quality         | ESLint, Prettier, svelte-check                                     |

## Run it locally

You need Node.js 24 LTS (`nvm use` reads `.nvmrc`) and npm.

```bash
npm install
npm run dev
```

Then open http://localhost:5173/silicon-sandbox/.

| Script             | What it does                       |
| ------------------ | ---------------------------------- |
| `npm run dev`      | Dev server with hot reload         |
| `npm run build`    | Production build into `dist/`      |
| `npm run preview`  | Serve the production build locally |
| `npm test`         | Unit tests (Vitest)                |
| `npm run test:e2e` | End-to-end tests (Playwright)      |
| `npm run lint`     | ESLint and Prettier check          |
| `npm run format`   | Format all files                   |
| `npm run check`    | Type-check Svelte and TypeScript   |

The first time you run the end-to-end tests, install a browser with `npx playwright install chromium`, or use the
Chrome you already have with `PW_CHANNEL=chrome npm run test:e2e`.

## Deploy to GitHub Pages

Every push to `main` runs `.github/workflows/deploy.yml`, which installs, lints, type-checks, tests, builds and
publishes `dist/` to GitHub Pages.

**One-time setup:** in your repository go to **Settings → Pages → Build and deployment → Source** and choose
**GitHub Actions**. The site then appears at `https://<username>.github.io/silicon-sandbox/`.

If you fork the project under a different repository name, change `base` in `vite.config.ts` to match.

## The SS-8 CPU at a glance

8-bit data, 8-bit addresses (256 bytes of memory), a separate 256-port I/O space, registers A, B, PC, SP, IR and
FLAGS (C, Z, N). One-byte opcodes with an optional one-byte operand. Full details in [docs/ISA.md](docs/ISA.md).

| Group      | Instructions                                                                 |
| ---------- | ---------------------------------------------------------------------------- |
| Control    | `NOP` `HLT`                                                                  |
| Load/store | `LDI n` `LDA a` `LDA [B]` `LDA B` `LDB a` `LDB #n` `LDB A` `STA a` `STA [B]` |
| ALU        | `ADD` `SUB` `AND` `OR` `XOR` `CMP` (with `B` or `#n`), `NOT` `SHL` `SHR`     |
| Jumps      | `JMP a` `JZ a` `JNZ a` `JC a` `CALL a` `RET`                                 |
| Stack      | `PUSH A/B/F` `POP A/B/F`                                                     |
| I/O        | `IN p` `OUT p`                                                               |

Default memory map: ROM `00–7F`, RAM `80–EF`, memory-mapped devices `F0–FF`; see
[docs/MEMORY_MAP.md](docs/MEMORY_MAP.md).

## Roadmap

- [x] Phase 1: scaffold, palette, boot screen, start menu, deployment
- [x] Phase 2: engine core (compiler, CPU, microcode, buses, assembler)
- [x] Phase 3: canvas sandbox (drawer, wiring, inspector, undo/redo, save/share)
- [x] Phase 4: running and visualising (worker, stepping, packets, rewind)
- [x] Phase 5: zoom levels, logic gates, custom chips
- [x] Phase 6: tinkering tools, Microcode Lab, code editor, example programs
- [x] Phase 7: Field Guide, scenarios, challenges, narration, discoveries
- [x] Phase 8: sound, CRT, accessibility, mobile, polish

Ideas for later (contributions welcome):

- [ ] A step-by-step tutorial mode for complete beginners
- [ ] More example programs and challenges (a tiny music tracker, a snake game)
- [ ] Printable schematics: export a board as an SVG diagram
- [ ] Translations

## Contributing

Contributions are welcome! Read [CONTRIBUTING.md](CONTRIBUTING.md) and the [Code of Conduct](CODE_OF_CONDUCT.md).
[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) explains how the engine and the app fit together.

## License

[MIT](LICENSE). Fonts are licensed under the SIL Open Font License; see [LICENSE-FONTS.md](LICENSE-FONTS.md).
