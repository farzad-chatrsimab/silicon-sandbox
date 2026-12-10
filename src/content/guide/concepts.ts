/** Field Guide: the big ideas, from bits up to programs. */
import { SCENARIO_CHIPS } from '../scenarios';
import {
  allGatesTry,
  bitsTry,
  chipTry,
  computerTry,
  counterTry,
  delayTry,
  instructionTry,
  nandTry,
  registerTry,
  setup,
  shortTry,
} from './setups';
import type { GuideEntry } from './types';

export const CONCEPT_ENTRIES: GuideEntry[] = [
  {
    id: 'what-is-a-computer',
    title: 'What is a computer?',
    category: 'concepts',
    summary: 'A machine that follows a list of tiny instructions, very fast. Here is what it is made of.',
    keywords: ['computer', 'overview', 'start', 'introduction', 'parts', 'motherboard'],
    body: `A computer is a machine that follows a list of very simple instructions, called a _program_, millions of times a second. Every computer, from a pocket calculator to a games console, has the same few parts:

- a [[cpu|CPU]], which follows the instructions;
- **memory**: [[rom|ROM]] holds the program, [[ram|RAM]] holds the numbers it is working on;
- **input and output**: [[keyboard|keys]], [[switches]], [[leds|lights]], [[terminal|text]] and [[display|pixel]] screens, [[sound]];
- [[buses]], bundles of wires that carry addresses and data between all of them;
- a [[clock]] to keep everyone in step, and a [[psu|power supply]].

Everything else is detail. In this sandbox every one of these parts is something you can place, wire, poke and break.

## Where to go next
Start with [[binary]] and [[logic-gates]] to see how a computer thinks in 0s and 1s, or jump straight to the [[fetch-execute|fetch–decode–execute cycle]] to see how it runs a program.`,
    analogy:
      'A computer is like a kitchen: the CPU is the cook, the ROM is the recipe book, the RAM is the worktop, and the buses are the cook’s arms fetching things.',
    related: ['cpu', 'buses', 'fetch-execute', 'binary'],
    tryIt: computerTry(
      'the smallest computer that does something',
      'Here is a whole computer: clock, CPU, power, a ROM with a program, and LEDs. Press Run. Then try pulling things out: delete the clock wire, or the power wire, and see what stops.',
      {
        hz: 100,
        program: `; Count on the LEDs, forever.
        LDI 0
loop:   OUT 2
        ADD #1
        JMP loop
`,
        row1: [{ type: 'rom' }, { type: 'leds', label: 'LEDs' }],
      },
    ),
  },
  {
    id: 'binary',
    title: 'Binary',
    category: 'concepts',
    summary: 'Counting with only 0 and 1, the way every computer does.',
    keywords: ['binary', 'bits', 'bytes', 'base 2', 'counting', 'place value', 'zero', 'one'],
    body: `Computers are made of switches, and a switch is either off or on: 0 or 1. So computers count in **binary**, using only those two digits.

It works like ordinary counting, but each place is worth _twice_ the one to its right instead of ten times: 1, 2, 4, 8, 16, 32, 64, 128. To read a binary number, add up the places that have a 1:

\`\`\`text
  128  64  32  16   8   4   2   1
    0   0   1   0   1   0   1   0   =  32 + 8 + 2  =  42
\`\`\`

One binary digit is a **bit**. Eight bits make a **byte**, which can hold any whole number from 0 to 255. The SS-8 is an _8-bit_ computer: its registers, its memory cells and its data bus all hold one byte.`,
    analogy:
      'Counting on your fingers, but each finger is worth double the one before: with eight fingers you can count to 255.',
    deeper: `Why not ten digits, like us? Telling two levels apart (on or off) is easy and reliable, even with electrical noise. Telling ten levels apart would be fragile. A few early computers tried it; binary won.`,
    related: ['hex', 'leds', 'negative-numbers', 'binary-addition'],
    tryIt: bitsTry(
      'Each switch is one bit, worth 1, 2, 4 or 8. Switch some on and the digit shows their total: turn on 8 and 2 to make ten (shown as A).',
    ),
  },
  {
    id: 'hex',
    title: 'Hexadecimal',
    category: 'concepts',
    summary: 'A short way of writing binary: one hex digit for every four bits.',
    keywords: ['hex', 'hexadecimal', 'base 16', '0x', 'nibble', 'digits'],
    body: `Long rows of 0s and 1s are hard to read, so programmers write bytes in **hexadecimal** (hex): counting in sixteens. After 0–9 come the letters A (10), B, C, D, E and F (15).

The trick is that one hex digit is exactly four bits, so a byte is always two hex digits:

\`\`\`text
  binary  0010 1010
  hex        2    A    =  0x2A  =  42
\`\`\`

The \`0x\` in front just says "this is hex". In this app, addresses and memory contents are usually shown in hex: the RAM starts at 0x80 (128), the screen at 0xF0 (240).`,
    related: ['binary', 'hexdigit', 'memory-map'],
    tryIt: counterTry(
      'The counter counts the clock’s ticks in hex: 0 to 9, then A to F (fifteen), then it starts over at 0 because four bits can’t hold sixteen.',
    ),
  },
  {
    id: 'signals',
    title: 'Signals: 0, 1 and the in-betweens',
    category: 'concepts',
    summary: 'A wire is 1, 0, floating (nobody drives it) or unknown (nobody can tell).',
    keywords: ['signal', 'high', 'low', 'floating', 'unknown', 'z', 'x', 'high impedance', 'wire colours'],
    body: `Every wire in a digital circuit carries a signal, and in a perfect world it's always **1** (high) or **0** (low). Real wires have two more states, and the sandbox shows both:

- **Floating** (Z): nothing drives the wire. It might read as anything, so a lamp on it shows ?. An input left unwired floats.
- **Unknown** (X): something is wrong. Two outputs fight over the wire, or a signal never settles. The wire turns red.

The colours of the wires tell you which is which: bright for 1, dim for 0, and their own colours for buses, power and the clock.`,
    related: ['wires', 'short-circuits', 'lamp', 'constant'],
    tryIt: setup(
      'a switch, a lamp, and an unwired gate',
      'Click the switch and watch the wire change colour. The AND gate’s second input is not wired, so it floats: its output lamp shows ?. Wire a constant to it.',
      (b) => {
        const t = b.part('toggle', 0, 0, {}, 'Switch');
        const g = b.part('and', 6, 0);
        b.wire(t, 'Y', g, 'A');
        b.wire(g, 'Y', b.part('lamp', 13, 1, { color: 9 }), 'A');
        return { x: 0, y: 6, w: 22 };
      },
    ),
  },
  {
    id: 'logic-gates',
    title: 'Logic gates',
    category: 'concepts',
    summary: 'Tiny decision-makers that turn 0s and 1s into other 0s and 1s.',
    keywords: ['gates', 'boolean', 'logic', 'truth table', 'and', 'or', 'not'],
    body: `A **logic gate** looks at one or two bits and outputs one bit, by a fixed rule. There are only a few kinds:

- [[gate-and|AND]]: 1 if both inputs are 1.
- [[gate-or|OR]]: 1 if either input is 1.
- [[gate-not|NOT]]: the opposite of its input.
- [[gate-xor|XOR]]: 1 if the inputs differ.
- [[gate-nand|NAND]] and [[gate-nor|NOR]]: AND and OR with the answer flipped.

That's all. Every calculation a computer does, from adding numbers to drawing a game, is these rules, applied by millions of gates, very fast. A gate's rule is written as a _truth table_: every combination of inputs, and the output for each.`,
    related: ['nand-universal', 'binary-addition', 'gate-and', 'gate-xor'],
    tryIt: allGatesTry(
      'Both switches feed all six kinds of gate at once. Click A and B through 00, 01, 10 and 11 and compare the lamps with the truth tables.',
    ),
  },
  {
    id: 'nand-universal',
    title: 'Everything from NAND',
    category: 'concepts',
    summary: 'One kind of gate is enough to build every other gate, and a whole computer.',
    keywords: ['nand', 'universal', 'functional completeness', 'build from nand'],
    body: `Here's a surprising fact: you only need **one** kind of gate. With enough [[gate-nand|NAND]] gates you can build every other gate:

- **NOT A** is A NAND A (both inputs tied together).
- **A AND B** is NOT (A NAND B): a NAND followed by a NAND-as-NOT.
- **A OR B** is (NOT A) NAND (NOT B).

From those you can build adders, flip-flops, registers, a CPU: everything. Engineers love this, because a factory can make billions of one simple shape.`,
    deeper: `NOR is universal too. The computer that guided Apollo to the Moon was built entirely from NOR gates, thousands of them.`,
    related: ['gate-nand', 'logic-gates', 'binary-addition'],
    tryIt: nandTry(
      'Every gate here is a NAND. Click A and B: the three lamps behave like NOT A, A AND B and A OR B.',
    ),
  },
  {
    id: 'binary-addition',
    title: 'Adding in binary',
    category: 'concepts',
    summary: 'How gates add numbers: a sum bit, a carry bit, and a chain of adders.',
    keywords: ['addition', 'half adder', 'full adder', 'carry', 'ripple', 'sum', 'alu'],
    body: `Adding two bits has only four cases: 0 + 0 = 0, 0 + 1 = 1, 1 + 0 = 1, and 1 + 1 = 10 (two, in binary). So the answer has a **sum** bit and a **carry** bit.

Look closely: the sum is 1 when the inputs differ, which is [[gate-xor|XOR]]. The carry is 1 when both are 1, which is [[gate-and|AND]]. One XOR and one AND add two bits: a **half adder**.

To add bigger numbers, each column also has to add the carry from the column to its right, just like written addition. A **full adder** adds three bits (A, B and the carry in). Chain eight of them, each carry out feeding the next carry in, and you can add two bytes: that's the heart of the CPU's ALU.`,
    deeper: `In a chain the carry ripples from one adder to the next, so the top bit has to wait for all the others. That's why it's called a _ripple-carry_ adder, and why fast computers use cleverer "carry look-ahead" circuits.`,
    related: ['adder', 'gate-xor', 'negative-numbers', 'op-add'],
    tryIt: chipTry(
      'This chip is a half adder. Turn on A and B: 1 + 1 gives Sum 0 and Carry 1, which is 10, two in binary. Double-click the chip to see the XOR and AND gates inside.',
      SCENARIO_CHIPS.HALF_ADDER,
    ),
  },
  {
    id: 'negative-numbers',
    title: 'Negative numbers',
    category: 'concepts',
    summary: 'How a byte can mean −128 to 127: two’s complement.',
    keywords: ['negative', 'signed', "two's complement", 'twos complement', 'minus', 'subtract', 'borrow'],
    body: `A byte holds 0 to 255, so where do negative numbers come from? From a convention called **two's complement**: bytes from 128 to 255 are read as −128 to −1.

It sounds odd, but watch what happens when you count down: 2, 1, 0, then 0 − 1 wraps around to 255. So 255 behaves exactly like −1, 254 like −2, and so on. Add 1 to 255 and you get 0, just as −1 + 1 = 0.

The neat result is that the CPU doesn't need separate circuits for negative numbers: the same adder works for both. Bit 7 tells you the sign (1 means negative), which is why the CPU's **N** flag is simply bit 7 of the result (see [[flags]]).`,
    deeper: `To negate a number in two's complement, flip all its bits and add 1: \`NOT\` then \`ADD #1\`. Try it on 5 (00000101): flipped is 11111010, plus 1 is 11111011, which is 251, or −5.`,
    related: ['binary', 'flags', 'sevenseg', 'op-sub'],
    tryIt: instructionTry(
      'Press Run: the display counts 3, 2, 1, 0, 255, 254… Select the display and set Show as to Signed: now it counts 0, −1, −2.',
      `; Count down past zero.
        LDI 3
loop:   OUT 3
        SUB #1
        JMP loop
`,
      2,
    ),
  },
  {
    id: 'timing',
    title: 'Timing and delays',
    category: 'concepts',
    summary: 'Gates take time to switch, so signals ripple through a circuit instead of arriving at once.',
    keywords: ['delay', 'propagation', 'timing', 'race', 'glitch', 'slow-mo', 'settle'],
    body: `Nothing is instant. Each gate takes a tiny moment to switch after its input changes: its _propagation delay_. A signal passing through a chain of gates arrives a little later at each step.

That's why computers need a [[clock]]: between two ticks, all the signals inside get time to _settle_ to their final values. The next tick only happens when everything is ready. Make the clock too fast and some signals are still on their way: see [[overclocking]].

Set the speed to **Slow-mo** in the run bar and you can watch changes crawl through the gates one by one. **Gate step** (G) jumps to the next moment anything changes.`,
    related: ['clock', 'overclocking', 'gate-not', 'stepping'],
    tryIt: delayTry(
      'Set the speed to Slow-mo, press Run, and flip the switch: watch the change hop from gate to gate before the lamp answers.',
    ),
  },
  {
    id: 'memory-cells',
    title: 'How memory remembers',
    category: 'concepts',
    summary: 'From a loop of two gates to a register to a whole RAM chip.',
    keywords: ['memory', 'latch', 'flip-flop', 'remember', 'storage', 'feedback', 'state'],
    body: `A gate has no memory: change its inputs and its output follows. But wire two gates in a loop, each one's output feeding the other, and the loop can hold itself in one of two positions. Nudge it with a SET or RESET signal and it _stays_ there. That's a **latch**, and it remembers one bit (see [[flip-flop]]).

Add a clock and you get a **flip-flop**, which only changes at a clock tick. Put eight side by side and you have a **register**: one byte. Thousands of those, plus a [[decoder]] to pick one by its address, and you have **RAM** (see [[ram]]).

All of it forgets when the power goes off: the loops need electricity to keep holding.`,
    related: ['flip-flop', 'register', 'ram', 'gate-nor'],
    tryIt: registerTry(
      'A register is eight flip-flops in a row. Press CLK to make it remember the constant’s value. Then change the value: the register keeps the old one until the next CLK.',
    ),
  },
  {
    id: 'buses',
    title: 'Buses: address, data and control',
    category: 'concepts',
    summary: 'The shared roads every chip in a computer uses to talk.',
    keywords: ['bus', 'address bus', 'data bus', 'control bus', 'packets', 'read', 'write', 'motherboard'],
    body: `If every chip had its own wires to every other chip, a computer would be a hopeless tangle. Instead they share a few bundles of wires called **buses**:

- the **address bus** says _which_ byte: the CPU puts an address on it;
- the **data bus** carries the byte itself, in either direction;
- the **control bus** says _what to do_: read or write, memory or I/O.

To read, the CPU puts an address on the address bus and raises "read" on the control bus. The one chip whose range includes that address answers, putting the byte on the data bus. Every other chip stays quiet. Writing works the same way the other way round.

On the board, the coloured packets travelling along the bus wires are those reads and writes.`,
    analogy:
      'Like a party line: everyone can hear, everyone can speak, but only one at a time, or nobody understands anything.',
    deeper: `Only one chip may drive the data bus at a time. If two answer the same address (their ranges overlap), they both talk at once: a [[short-circuits|bus conflict]]. Real computers make sure each chip only answers its own range: [[memory-map|address decoding]].`,
    related: ['memory-map', 'short-circuits', 'cpu', 'bustap'],
    tryIt: computerTry(
      'a computer with its buses slowed down',
      'The clock runs at 4 Hz so you can watch the packets: addresses go out from the CPU, bytes come back from the ROM, and every OUT sends a byte to the LEDs.',
      {
        hz: 4,
        program: `; Count on the LEDs, forever.
        LDI 0
loop:   OUT 2
        ADD #1
        JMP loop
`,
        row1: [{ type: 'rom' }, { type: 'leds', label: 'LEDs' }],
      },
    ),
  },
  {
    id: 'memory-map',
    title: 'Addresses and the memory map',
    category: 'concepts',
    summary: 'Every chip answers its own range of addresses. Here is who lives where.',
    keywords: ['memory map', 'address', 'address space', 'base address', 'overlap', 'decoding', 'map'],
    body: `The SS-8 can put 256 different addresses on its address bus, 0x00 to 0xFF. Each chip on the bus is told which part of that range is its own (its **base address** and **size**), and only answers there. The plan of who lives where is the **memory map**:

\`\`\`text
  0x00–0x7F   ROM: the program
  0x80–0xEF   RAM: variables, and the stack (from 0xEF down)
  0xF0–0xF3   pixel display: X, Y, COLOR, CTRL
  0xF4–0xF6   timer: COUNT, RELOAD, CTRL
  0xF8–0xFA   interrupt controller: MASK, VECTOR, STATUS
\`\`\`

Reading an address where nothing lives gets 0xFF: the empty bus. Two chips with overlapping ranges both answer, and fight (see [[short-circuits]]).

Small devices like the LEDs and the keyboard don't use up memory addresses: they live in a separate set of 256 **I/O ports** instead (see [[io-ports]]).`,
    related: ['io-ports', 'buses', 'ram', 'rom', 'display'],
    tryIt: computerTry(
      'a computer with two RAM chips',
      'Two RAM chips share the memory: one answers 0x80–0xAF, the other 0xB0–0xEF. Select each to see its range. Try making the ranges overlap and press Run.',
      {
        hz: 1000,
        program: `; Write to both RAM chips and read the bytes back.
        LDI 42
        STA 0x80        ; the first RAM chip
        LDI 7
        STA 0xC0        ; the second RAM chip
        LDA 0x80
        OUT 2           ; 42 on the LEDs
        LDA 0xC0
        OUT 3           ; 7 on the display
        HLT
`,
        row1: [
          { type: 'rom' },
          { type: 'ram', label: 'RAM low', props: { base: 0x80, size: 0x30 } },
          { type: 'ram', label: 'RAM high', props: { base: 0xb0, size: 0x40 } },
          { type: 'leds', label: 'LEDs' },
          { type: 'sevenseg', label: 'Display', props: { mode: 'dec' } },
        ],
      },
    ),
  },
  {
    id: 'io-ports',
    title: 'I/O ports',
    category: 'concepts',
    summary: 'A second set of 256 addresses, just for input and output devices.',
    keywords: ['io', 'i/o', 'port', 'in', 'out', 'peripheral', 'memory-mapped', 'port-mapped'],
    body: `Besides its 256 memory addresses, the SS-8 has 256 **I/O ports**, a separate address space for input and output devices. \`IN p\` reads port p into A and \`OUT p\` writes A to it. The control bus has an IO line that tells the chips which space the CPU means.

The standard ports:

\`\`\`text
  0  switches            5  sound NOTE
  1  keyboard            6  sound CTRL
  2  LEDs                8–11  storage: BLOCK, OFFSET,
  3  7-segment display         DATA, STATUS
  4  terminal
\`\`\`

The pixel display, timer and interrupt controller are _memory-mapped_ instead: they use ordinary memory addresses, so programs talk to them with \`LDA\` and \`STA\`. Any device can be switched between the two in its **Address space** setting.`,
    related: ['memory-map', 'op-in', 'op-out', 'leds'],
    tryIt: computerTry(
      'a computer with switches, LEDs and a display',
      'Press Run and click the switches. The program reads port 0 and writes the value to port 2 (the LEDs) and port 3 (the display).',
      {
        hz: 1000,
        program: `; Switches to LEDs and the display.
loop:   IN  0           ; port 0: the switches
        OUT 2           ; port 2: the LEDs
        OUT 3           ; port 3: the 7-segment display
        JMP loop
`,
        row1: [
          { type: 'rom' },
          { type: 'switches', label: 'Switches' },
          { type: 'leds', label: 'LEDs' },
          { type: 'sevenseg', label: 'Display', props: { mode: 'dec' } },
        ],
      },
    ),
  },
  {
    id: 'fetch-execute',
    title: 'Fetch, decode, execute',
    category: 'concepts',
    summary: 'The loop at the heart of every CPU: get an instruction, work out what it means, do it.',
    keywords: ['fetch', 'decode', 'execute', 'cycle', 'instruction', 'program counter', 'loop'],
    body: `A CPU does the same three things over and over, for as long as it has power:

- **Fetch**: send the address in PC (the program counter) to memory, read the byte that comes back into IR (the instruction register), and add 1 to PC.
- **Decode**: look at the byte in IR to see which instruction it is.
- **Execute**: do it. That might mean fetching one more byte (a number or an address), using the ALU, reading or writing memory, or changing PC to jump somewhere else.

Then it starts again with the next instruction. Each of those small moves takes one tick of the [[clock]]: an instruction takes 3 to 7 ticks in all (see [[microcode]]).

Double-click the CPU and step with M (micro-step) to watch every tick of the cycle.`,
    analogy: 'Reading a recipe: find your place, read the next line, do what it says, move your finger down.',
    related: ['cpu', 'cpu-registers', 'microcode', 'clock'],
    tryIt: instructionTry(
      'Double-click the CPU to look inside, then press M again and again: each press is one clock tick. Watch PC go to the address bus, the byte come back into IR, and then the instruction happen.',
      `; Three instructions to step through.
        LDI 5
        ADD #3
        OUT 3
        HLT
`,
      1,
    ),
  },
  {
    id: 'cpu-registers',
    title: 'Registers inside the CPU',
    category: 'concepts',
    summary: 'A, B, PC, SP, IR, MAR, OPR and FLAGS: the CPU’s own tiny memories.',
    keywords: ['registers', 'accumulator', 'program counter', 'stack pointer', 'instruction register', 'mar'],
    body: `The CPU keeps what it's working on in **registers**, tiny memories built right into it. They're much faster than RAM, but there are only a few:

- **A** (the accumulator): the main working number. Most results end up here.
- **B**: a second number, or a pointer to a memory address (\`LDA [B]\`).
- **PC** (program counter): the address of the next instruction.
- **SP** (stack pointer): the top of the [[stack]].
- **IR** (instruction register): the instruction being run.
- **MAR** (memory address register): the address on the address bus.
- **OPR** (operand register): a number or address the instruction needs.
- **FLAGS**: three bits about the last result: Z, C and N (see [[flags]]).

You can only use A, B, SP, PC and FLAGS from a program; the rest are the CPU's own business. Watch them all live in the Debug tab, or double-click the CPU.`,
    related: ['cpu', 'flags', 'register', 'fetch-execute'],
    tryIt: instructionTry(
      'Open the Debug tab and press S to step one instruction at a time: watch A, B and PC change in the register list.',
      `; Move numbers between registers.
        LDI 10          ; A = 10
        LDB #3          ; B = 3
        ADD B           ; A = A + B = 13
        LDB A           ; B = A
        OUT 3
        HLT
`,
      2,
    ),
  },
  {
    id: 'flags',
    title: 'Flags: Z, C and N',
    category: 'concepts',
    summary:
      'Three bits that remember what the last calculation was like, so the program can make decisions.',
    keywords: ['flags', 'zero', 'carry', 'negative', 'status', 'compare', 'condition'],
    body: `After most arithmetic and logic instructions, the CPU sets three **flags**:

- **Z** (zero): the result was 0.
- **C** (carry): the result didn't fit in a byte. After a subtraction or \`CMP\`, it means _borrow_: the second number was bigger.
- **N** (negative): bit 7 of the result is 1 (see [[negative-numbers]]).

Flags are how a program makes decisions. \`CMP #10\` subtracts 10 from A without keeping the answer, just the flags. Then \`JZ\` jumps if Z is set (A was 10), \`JNZ\` if it isn't, and \`JC\` if C is set (A was smaller than 10). See [[loops-and-jumps]].`,
    related: ['loops-and-jumps', 'op-cmp', 'op-jz', 'negative-numbers'],
    tryIt: instructionTry(
      'The program counts up and stops when A reaches 10, thanks to CMP and JNZ. Open the Debug tab and step (S) to watch the Z flag turn on at the end.',
      `; Count to 10, then stop.
        LDI 0
loop:   OUT 3
        ADD #1
        CMP #10         ; is A 10 yet? (sets Z if so)
        JNZ loop        ; no: go round again
        OUT 3
        HLT
`,
    ),
  },
  {
    id: 'assembly',
    title: 'Assembly language',
    category: 'concepts',
    summary: 'Writing programs as words like LDI and JMP instead of raw numbers.',
    keywords: [
      'assembly',
      'assembler',
      'program',
      'code',
      'mnemonic',
      'label',
      'directive',
      'machine code',
      'comments',
    ],
    body: `The CPU only understands numbers: 0x10 means "load the next byte into A". Nobody wants to write programs like that, so we write **assembly language** instead, and an _assembler_ turns it into the numbers (the _machine code_).

\`\`\`asm
; Count down from 10 on the LEDs.
LEDS = 2                ; a name for a number
        LDI 10          ; load 10 into A
loop:   OUT LEDS        ; a label marks an address
        SUB #1          ; # means "this number itself"
        JNZ loop        ; jump back while A isn't 0
        HLT
\`\`\`

- Each line is one instruction: a short name (a _mnemonic_) and maybe a number or an address.
- **Labels** (\`loop:\`) name an address, so you can jump there without counting bytes.
- **Constants** (\`LEDS = 2\`) give numbers names.
- Everything after \`;\` is a comment, for people.
- Numbers can be decimal (42), hex (0x2A), binary (0b101010) or a character ('*').
- \`.string "HI"\` stores text, \`.byte 1, 2, 3\` stores bytes, \`.org 0x40\` moves on to an address.

Every instruction has its own page in this guide: see the Instructions section.`,
    related: ['code-editor', 'op-ldi', 'op-jmp', 'loops-and-jumps'],
    tryIt: instructionTry(
      'Select the ROM and press E to open the code editor. Change 10 to 5, press Load into ROM, then Run.',
      `; Count down from 10 on the LEDs.
LEDS = 2
        LDI 10
loop:   OUT LEDS
        OUT 3
        SUB #1
        JNZ loop
        OUT 3
        HLT
`,
      2,
    ),
  },
  {
    id: 'loops-and-jumps',
    title: 'Loops and decisions',
    category: 'concepts',
    summary: 'How a straight list of instructions can repeat, wait and choose.',
    keywords: ['loop', 'jump', 'branch', 'if', 'while', 'condition', 'goto', 'control flow'],
    body: `A program is a list, and normally the CPU runs it top to bottom. **Jumps** change that by putting a new address into PC:

- \`JMP a\` always jumps: going back to an earlier label makes a **loop** that runs forever.
- \`JZ\`, \`JNZ\` and \`JC\` only jump if a [[flags|flag]] says so: that's a **decision**.

Put them together and you get every pattern there is: "do this 10 times", "wait until a key is pressed", "if the ball hits the wall, bounce".

\`\`\`asm
wait:   IN 1            ; read the keyboard
        CMP #0          ; nothing pressed?
        JZ wait         ; then keep waiting
\`\`\``,
    related: ['flags', 'op-jmp', 'op-jz', 'op-jnz', 'op-call'],
    tryIt: instructionTry(
      'Press Run: an outer loop counts on the display while an inner loop wastes time between counts. Change 50 to 5 in the program to speed it up.',
      `; A loop inside a loop.
        LDI 0
outer:  OUT 3           ; show the count
        LDB A           ; keep it safe in B
        LDI 50
inner:  SUB #1          ; count 50 down to 0...
        JNZ inner       ; ...just to pass the time
        LDA B
        ADD #1
        JMP outer
`,
      1000,
    ),
  },
  {
    id: 'stack',
    title: 'The stack',
    category: 'concepts',
    summary: 'A pile of bytes at the top of RAM, for saving values and remembering where to return.',
    keywords: ['stack', 'push', 'pop', 'call', 'return', 'sp', 'subroutine', 'overflow', 'lifo'],
    body: `The **stack** is a pile of bytes kept at the top of RAM. \`PUSH\` puts a byte on top of the pile, \`POP\` takes the top one off again: last in, first out. The SP register points at the top.

Its most important job is **subroutines**. \`CALL a\` pushes the return address (where to come back to) and jumps to a; \`RET\` pops it back into PC. Because it's a pile, subroutines can call other subroutines, and each RET goes back to the right place.

The stack starts at 0xF0 and grows _downwards_: the first push writes to 0xEF, the next to 0xEE. Push too much and it grows down into your variables: a _stack overflow_.`,
    analogy: 'A pile of plates: you can only add to the top, and you take from the top too.',
    related: ['op-push', 'op-pop', 'op-call', 'op-ret', 'ram'],
    tryIt: instructionTry(
      'The program calls a subroutine three times. Open the Debug tab, add a watch for sp, and step (S): SP drops by one on each CALL and comes back on each RET. Double-click the RAM to see the return address sitting at 0xEF.',
      `; Call a subroutine three times.
        LDI 1
        CALL double     ; A = 2
        CALL double     ; A = 4
        CALL double     ; A = 8
        OUT 3
        HLT

double: LDB A           ; A = A + A
        ADD B
        OUT 2
        RET
`,
      4,
    ),
  },
  {
    id: 'ascii',
    title: 'Text and ASCII',
    category: 'concepts',
    summary: 'Letters are numbers too: every character has a code.',
    keywords: ['ascii', 'text', 'characters', 'letters', 'string', 'encoding', 'chr'],
    body: `A computer can only store numbers, so text is stored as numbers too, using an agreed code. The classic one is **ASCII**: 65 is "A", 66 is "B", 97 is "a", 48 is the digit "0", 32 is a space and 10 is a new line.

The terminal prints the character for any code you send it, and the keyboard sends the code of each key you press. A message in a program is just a row of codes in memory, ending with a 0 so the printing loop knows when to stop:

\`\`\`asm
msg:    .string "HI"    ; stores 72, 73, 0
\`\`\`

A handy trick: upper- and lower-case letters are exactly 32 apart, so \`AND #0xDF\` turns a letter into a capital.`,
    related: ['terminal', 'keyboard', 'binary'],
    tryIt: computerTry(
      'a computer printing the alphabet',
      'Press Run: the program sends 65, 66, 67… to the terminal, and the terminal draws A, B, C… Change 65 to 97 for lower case.',
      {
        hz: 1000,
        program: `; Print the alphabet.
TERM    = 4
        LDI 65          ; 65 is 'A'
next:   OUT TERM
        ADD #1
        CMP #91         ; past 'Z' (90)?
        JNZ next
        HLT
`,
        row1: [{ type: 'rom' }, { type: 'terminal', label: 'Terminal' }],
      },
    ),
  },
  {
    id: 'microcode',
    title: 'Microcode',
    category: 'concepts',
    summary: 'Every instruction is a tiny program of control signals, one step per clock tick.',
    keywords: ['microcode', 'micro-step', 'control signals', 'control unit', 'decoder', 'micro-instruction'],
    body: `How does the CPU actually _do_ \`LDA 0x80\`? Inside it, every register and the ALU are connected to one internal bus, and **control signals** decide, on each tick, who talks and who listens: "PC, put your value on the bus; MAR, copy it."

Each instruction is a short list of such steps, its **microcode**. For example, \`LDI n\` is:

\`\`\`text
  PCO MARI | MEMO AI PC+ END
\`\`\`

Step 1: PC drives the bus, MAR copies it (so memory gets the address). Step 2: memory drives the bus with the byte there, A copies it, PC counts on, and the instruction ends. Before every instruction come the two _fetch_ steps, \`PCO MARI | MEMO II PC+\`.

In the [[microcode-lab|Microcode Lab]] you can change any instruction's steps, or invent new instructions.`,
    deeper: `Real CPUs either store microcode in a little ROM inside the chip, or wire the control signals directly from gates ("hard-wired" control). Microcode is easier to change, which is why it was a favourite of early computer designers.`,
    related: ['microcode-lab', 'fetch-execute', 'cpu-registers'],
    tryIt: instructionTry(
      'Double-click the CPU to look inside, then press M to micro-step: the panel shows each step’s signals lighting up. Select the CPU and open the Microcode Lab from the Inspector to read every instruction’s steps.',
      `; Two small instructions to micro-step through.
        LDI 7
        ADD #1
        OUT 3
        HLT
`,
      1,
    ),
  },
  {
    id: 'short-circuits',
    title: 'Short circuits and bus fights',
    category: 'concepts',
    summary: 'Two outputs driving one wire at once: one says 1, the other 0, and nobody wins.',
    keywords: [
      'short circuit',
      'bus conflict',
      'contention',
      'fight',
      'overlap',
      'smoke',
      'multiple drivers',
    ],
    body: `An output pin _drives_ its wire: it pushes it up to 1 or pulls it down to 0. Wire two outputs together and set one to 1 and the other to 0, and they fight. In real hardware a lot of current flows and something gets hot. That's a **short circuit**. The sandbox marks the wire red and unknown, and the [[problems|Problems]] list explains.

Buses have the same problem. Only one chip may drive the data bus at a time. If two chips answer the same address (say two RAMs with overlapping ranges), both put a byte on the bus at once: a **bus conflict**, and the CPU reads garbage.

The fix is always the same: make sure only one thing talks at a time.`,
    related: ['signals', 'buses', 'memory-map', 'problems'],
    tryIt: shortTry(
      'Switch 1 is on and switch 2 is off, and they share one wire: the wire goes red (a short circuit). Turn switch 2 on too: they agree, so the fight stops.',
    ),
  },
  {
    id: 'overclocking',
    title: 'Overclocking',
    category: 'concepts',
    summary: 'Running a chip faster than it is rated for: faster, until it isn’t.',
    keywords: ['overclock', 'speed', 'glitch', 'too fast', 'mhz', 'timing', 'unstable'],
    body: `Every chip has a top speed. Run its clock faster and signals inside don't have time to settle before the next tick, so it starts reading half-changed values: wrong bits, wrong instructions, crashes. That's **overclocking**.

The SS-8 CPU, ROM and RAM are rated for 1 MHz. Set the clock to 2 or 4 MHz and the CPU starts _glitching_: now and then it gets a bit wrong. The further past its rating, the more often. The [[problems|Problems]] list warns you.`,
    deeper: `Gamers overclock real computers, with extra cooling, because chips are often rated with a safety margin. Push too far and the machine crashes at random moments, the hardest kind of bug to track down.`,
    related: ['clock', 'timing', 'bit-flips'],
    tryIt: computerTry(
      'a computer clocked twice as fast as it should be',
      'The clock is at 2 MHz, twice the CPU’s rating. Press Run and watch the LEDs: now and then a glitch spoils the count, and the Problems list warns about it. Set the clock back to 1 MHz.',
      {
        hz: 2_000_000,
        program: `; Count on the LEDs, slowly.
        LDI 0
loop:   OUT 2
        LDB A
        LDI 200
wait:   SUB #1
        JNZ wait
        LDA B
        ADD #1
        JMP loop
`,
        row1: [{ type: 'rom' }, { type: 'leds', label: 'LEDs' }],
      },
    ),
  },
  {
    id: 'bit-flips',
    title: 'Bit flips and cosmic rays',
    category: 'concepts',
    summary: 'Sometimes a bit in memory just flips by itself. Programs (and people) should expect it.',
    keywords: ['cosmic ray', 'bit flip', 'soft error', 'radiation', 'fault', 'corruption', 'ecc'],
    body: `Particles from space (cosmic rays) pass through everything, including memory chips. Very occasionally one knocks a bit from 0 to 1 or 1 to 0: a **bit flip**. It's rare in one chip, but with billions of bits in millions of computers, it happens every day.

In the [[problems|Problems]] tab, **Cosmic ray** flips one random bit in a RAM chip or a CPU register. Sometimes nothing visible happens (the bit wasn't being used); sometimes the program goes haywire. See [[faults]] for the other ways to break things on purpose.`,
    deeper: `Servers and spacecraft use _error-correcting_ memory, which stores a few extra check bits per byte (a cousin of the [[gate-xor|XOR]] parity trick) so a single flipped bit can be spotted and fixed.`,
    related: ['faults', 'ram', 'gate-xor'],
    tryIt: instructionTry(
      'Press Run. The count lives in RAM at 0x80. Open the Problems tab and press Cosmic ray a few times: when a ray hits the count, the display jumps.',
      `; Keep a count in RAM.
COUNT   = 0x80
        LDI 0
        STA COUNT
loop:   LDA COUNT
        ADD #1
        STA COUNT
        OUT 3
        JMP loop
`,
      10,
    ),
  },
];
