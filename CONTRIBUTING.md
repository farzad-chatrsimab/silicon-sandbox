# Contributing to Silicon Sandbox

Thanks for wanting to make the sandbox better! Silicon Sandbox is a playground for learning how computers work by
building and breaking them, so every contribution should make experimenting more fun or more understandable.

## Ground rules

- **Sandbox first.** Nothing should be locked, gated or forced into a fixed order. Learning content is optional.
- **The board is the machine.** Behaviour must come from what is wired on the board, never from a hardcoded picture.
- **Breaking things is a feature.** When something fails, the simulation should fail realistically and explain why.
- **Original art only.** Draw sprites yourself; don't copy art, characters or music from existing games.
- **Be kind.** See the [Code of Conduct](CODE_OF_CONDUCT.md).

## Getting started

```bash
nvm use            # Node 24 LTS (see .nvmrc)
npm install
npm run dev        # http://localhost:5173/silicon-sandbox/
```

Useful scripts:

| Script             | What it does                                     |
| ------------------ | ------------------------------------------------ |
| `npm run dev`      | Start the Vite dev server                        |
| `npm test`         | Run the Vitest unit tests (engine, assembler, …) |
| `npm run test:e2e` | Run the Playwright smoke tests (builds first)    |
| `npm run lint`     | ESLint + Prettier check                          |
| `npm run format`   | Format everything with Prettier                  |
| `npm run check`    | `svelte-check` + TypeScript in strict mode       |
| `npm run build`    | Production build into `dist/`                    |

Before opening a pull request, please make sure `npm run lint`, `npm run check`, `npm test` and `npm run build` pass.

## Where things live

| Folder          | Contents                                                                    |
| --------------- | --------------------------------------------------------------------------- |
| `src/engine/`   | Pure TypeScript simulation: compiler, CPU, microcode, buses, devices, logic |
| `src/worker/`   | The Web Worker that runs the engine and its typed message protocol          |
| `src/board/`    | Canvas renderer, sprites, hit-testing, wiring, camera                       |
| `src/ui/`       | Svelte 5 components (menus, drawer, inspector, editor, panels…)             |
| `src/content/`  | Field Guide entries, scenarios and challenges (plain data)                  |
| `src/programs/` | Example assembly programs                                                   |
| `src/audio/`    | Web Audio chiptune sound effects                                            |
| `docs/`         | ISA, memory map, architecture and custom chip format                        |

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for how a board turns into a running machine.

## Adding a part

1. Define it in `src/engine/parts/` (ports, properties, power draw, behaviour) and register it.
2. Draw its sprite in `src/board/sprites/` using palette slots only.
3. Add a Field Guide entry in `src/content/guide/` (plain explanation, an analogy and "Under the hood").
4. Add unit tests for its behaviour in `tests/unit/engine/`.

## Commit messages

Use short, imperative subjects (`Add timer interrupt pin`, `Fix carry flag on SUB`). Explain the _why_ in the body
when it isn't obvious.

## Reporting bugs

Share links are the best bug reports: use **File → Share link** and paste the URL into the issue.
