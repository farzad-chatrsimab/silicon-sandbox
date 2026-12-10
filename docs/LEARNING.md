# Learning layers

Silicon Sandbox is a construction toy first. Everything on this page is optional: none of
it blocks anything, unlocks anything or nags. It is there for when you want a nudge.

## Field Guide (<kbd>H</kbd>)

A searchable pocket encyclopedia with 95 entries in five shelves: big ideas (binary, buses,
the fetch–execute cycle, the stack…), computer parts, logic parts, every SS-8 instruction,
and the tools. Open it with the book button in the top bar, with <kbd>H</kbd>, from the
start menu, or from the Inspector ("Read … in the Field Guide") for whatever part you have
selected.

Almost every entry has a **Try it** button. It drops a small working setup on your board,
beside what you already have, with a note saying what to do with it. Undo takes it away
again.

**Adding an entry.** Entries live in `src/content/guide/` as plain data (`GuideEntry` in
`types.ts`). The text uses a tiny format parsed in `src/content/markup.ts` and rendered by
a Svelte component (never as raw HTML): blank lines between paragraphs, `## headings`,
`- lists`, `> callouts`, fenced code blocks, `**bold**`, `_italic_`, `` `code` `` and
`[[id]]` or `[[id|text]]` links to other entries. A `tryIt.build(b)` function builds the
setup with a `BoardBuilder`, starting at (0, 0). Unit tests check every link, that every
part and instruction has an entry, and that every Try it setup compiles without errors
(except the one broken on purpose, for the Problems entry) and runs.

## Starter scenarios

The scenario gallery (start menu → Scenarios) holds 14 ready-made boards to poke at: the
smallest working computer, a computer with two RAM chips, a fight on the bus, a brownout,
interrupts, a disk, latches, adders, and one that is broken in several ways for you to
repair. Each board carries a note with ideas to try. Opening one never replaces your board
without a way back: the toast offers to return to it.

Scenarios are `Scenario` objects in `src/content/scenarios.ts`, built in code with
`BoardBuilder` or `computerBoard`.

## Challenges

Open-ended puzzles with an automatic checker and a personal best, on the Challenges page:

| Challenge          | Kind        | Score (lower is better)                          |
| ------------------ | ----------- | ------------------------------------------------ |
| Bare bones         | Hardware    | Parts left (solved at 8, par 5)                  |
| XOR from NANDs     | Logic       | NAND gates (par 4)                               |
| One bit of memory  | Logic       | Gates (par 4)                                    |
| Repair shop        | Hardware    | Changes made (par 4)                             |
| Secret code lock   | Programming | Different instructions run (19)                  |
| Smiley in under 20 | Programming | Different instructions (solved under 20, par 15) |
| NAND-only adder    | Logic       | NAND gates (par 32)                              |
| Fast multiplier    | Programming | Clock ticks (solved under 2000, par 1000)        |

Starting one opens its board with a bar along the top: the goal, your best, **Rules &
hints** (rules, a scoring explanation, hints revealed one at a time and Field Guide links)
and **Check**. Checking runs in its own Web Worker, so a program that never stops cannot
freeze the page: after 20 seconds the check gives up and says so. A failed check says
what went wrong in words (and, for the smiley, shows your screen next to the target). A
pass records your score if it beats your best, along with the board, so you can open your
best solution later. Bests live in localStorage.

**How a checker works.** Each challenge (`src/content/challenges/`) has a `starter()` board
and a `check(board)` function. Checkers use the helpers in `harness.ts`: find the parts
they need by label, refuse parts the rules don't allow, compile and boot a fresh `Machine`,
drive switches and keys, run until a condition holds, and report readable lines. Some
challenges have a `pass` mark as well as a `par`: their starting board already works, so
you solve them by improving it. The unit tests solve every challenge (and fail it in the
ways people do), so the par values are known to be reachable.

## What's happening? (<kbd>W</kbd>)

Live narration while the machine runs: the speech-bubble button in the run bar, or
<kbd>W</kbd>. Every couple of seconds a caption over the board says what is going on in
plain words, for example:

> The CPU runs about 210 instructions a second, going round and round `main` and `tick`.
> Each time round it sends A to the LEDs, adds 1 to A, jumps back to `main`, and does 7
> more things.

The narrator (`src/ui/narrate/narrator.ts`) samples every frame: where each CPU is in its
program (mapped to the labels of the program in ROM), which outputs changed, what the
terminal printed, how many pixels changed, whether the CPU is waiting for a key, stuck on
a jump to itself, halted, frozen for want of a clock or short of power. It then picks the
three most useful sentences. The captions sit in an ARIA live region, so screen readers
read them too. While you single-step, the step-by-step caption explains each micro-step
instead.

## Discoveries

35 little badges for things you stumble on: your first wire, a chip of your own, a short
circuit, a brownout, a cosmic ray, a program that never ends, a jump to itself, the stack,
an interrupt, time travel, a solved challenge… Each pops up once as a toast with a sound
(switch the pop-ups off in Settings) and is collected on the Challenges page, where the
ones you haven't found yet show a hint instead of their name.

The list is in `src/content/discoveries.ts`; `src/ui/discover/spotter.ts` decides what
counts, from the frames of the running machine, its run-time diagnostics and edits to the
board. Pasting a ready-made setup doesn't count as building it, and problems a board
already had when it loaded only count once you run or change it.
