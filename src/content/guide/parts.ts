/** Field Guide: the parts a bus computer is made of. */
import { example } from '../../programs';
import { SCENARIO_PROGRAMS } from '../scenarios';
import { cacheTry, computerTry, instructionTry } from './setups';
import type { GuideEntry } from './types';

const COUNT_ON_LEDS = `; Count up on the LEDs, forever.
        LDI 0
loop:   OUT 2           ; show A on the LEDs (port 2)
        ADD #1
        JMP loop
`;

const PRINT_TEXT = `; Print a message on the terminal, one character at a time.
TERM    = 4
        LDB #msg        ; B points at the next character
next:   LDA [B]
        CMP #0          ; a 0 byte marks the end of the text
        JZ  done
        OUT TERM
        LDA B           ; move B on to the next character
        ADD #1
        LDB A
        JMP next
done:   HLT
msg:    .string "HELLO FROM THE ROM!\\n"
`;

const DIAGONAL = `; Draw a diagonal line, changing colour as it goes.
X       = 0xF0
Y       = 0xF1
COLOR   = 0xF2
        LDI 0
loop:   STA X           ; X = Y = A: a diagonal
        STA Y
        STA COLOR       ; plot it (the colour is the low 4 bits of A)
        ADD #1
        CMP #32         ; the screen is 32 pixels wide
        JNZ loop
        HLT
`;

const BROWNOUT = `; Count on the LEDs and draw on the screen, to keep everything busy.
X       = 0xF0
Y       = 0xF1
COLOR   = 0xF2
        LDI 0
loop:   OUT 2
        STA X
        STA Y
        STA COLOR
        ADD #1
        AND #31
        JMP loop
`;

const CACHE_LOOP = `; A loop that calls a little delay routine far away in the ROM.
COUNT   = 0x80          ; a variable in the (slow) RAM
        LDI 0
        STA COUNT
loop:   LDA COUNT
        ADD #1
        STA COUNT
        OUT 2           ; show it on the LEDs
        CALL wait
        JMP loop

        .org 0x40
wait:   LDI 5
w:      SUB #1
        JNZ w
        RET
`;

export const PART_ENTRIES: GuideEntry[] = [
  {
    id: 'cpu',
    title: 'CPU',
    category: 'parts',
    summary: 'The brain: it fetches instructions from memory and carries them out, one clock tick at a time.',
    parts: ['cpu'],
    keywords: ['processor', 'central processing unit', 'brain', 'alu', 'registers'],
    body: `The **CPU** (central processing unit) runs programs. It only knows a few simple tricks, but it does them very fast and never gets bored: read an instruction from memory, work out what it means, do it, then move on to the next one. That loop is the [[fetch-execute|fetch–decode–execute cycle]].

Inside are a handful of [[cpu-registers|registers]]: **A** and **B** hold the numbers being worked on, **PC** remembers where the next instruction is, **SP** points at the top of the [[stack]], and **FLAGS** note whether the last result was zero, negative or carried. The **ALU** (arithmetic logic unit) does the sums.

The CPU talks to everything else over three [[buses]]: it puts an address on the address bus, a byte travels on the data bus, and the control bus says whether it is a read or a write.

## Plugging it in
- **CLK** from a [[clock]]: one micro-step per tick. No clock, no thinking.
- **A**, **D** and **C** (address, data, control) to the bus, where memory and devices listen.
- **PWR** from a [[psu|power supply]]. It draws 5 units, more than any other part.

Double-click the CPU to look inside while it runs: you can see every register change and the [[microcode]] step that changed it.`,
    analogy:
      'A very fast and very literal cook following a recipe one card at a time: read the card, do exactly what it says, pick up the next card.',
    deeper: `The SS-8 is rated for 1 MHz: clock it faster and it starts making mistakes (see [[overclocking]]). Its **Reset address** setting says where PC starts, and **Stack top** where SP starts. In the [[microcode-lab|Microcode Lab]] you can rewrite how every instruction works, or invent new ones.`,
    related: ['fetch-execute', 'cpu-registers', 'clock', 'buses', 'microcode'],
    tryIt: computerTry(
      'a computer counting on its LEDs',
      'Press Run: the CPU counts on the LEDs. Double-click the CPU to look inside it, then press S to step through one instruction at a time.',
      { hz: 10, program: COUNT_ON_LEDS, row1: [{ type: 'rom' }, { type: 'leds', label: 'LEDs' }] },
    ),
  },
  {
    id: 'clock',
    title: 'Clock',
    category: 'parts',
    summary: 'The heartbeat: each tick moves the CPU (and every flip-flop) one step forward.',
    parts: ['clock'],
    keywords: ['oscillator', 'hertz', 'hz', 'frequency', 'tick', 'speed', 'crystal'],
    body: `A **clock** makes a square wave: its CLK pin goes 0, 1, 0, 1… at a steady rate. Parts that care about time act on the _rising edge_, the moment the signal goes from 0 to 1. The [[cpu|CPU]] does one micro-step per rising edge, so the clock sets how fast the whole computer thinks.

Speed is counted in **hertz** (Hz): ticks per second. 1 kHz is a thousand ticks a second; 1 MHz is a million. At **Manual** the clock only ticks when you click it, so you can follow every single step.

> Slow the clock right down (1 Hz) and the coloured packets on the buses crawl along, so you can watch each byte travel.`,
    deeper: `Every part has a speed limit. The CPU, ROM and RAM are rated for 1 MHz; above that, signals don't have time to settle before the next tick and you get [[overclocking|glitches]]. The **Oscillating** setting pauses just this clock. One clock can drive many things: the CPU, a [[timer]], [[counter|counters]] and [[flip-flop|flip-flops]].`,
    related: ['timing', 'overclocking', 'fetch-execute', 'flip-flop'],
    tryIt: computerTry(
      'a computer with a hand-cranked clock',
      'This clock is set to Manual. Press Run, then click the clock: each click is one tick, so one micro-step of the CPU. After a few clicks, set its frequency to 10 Hz in the Inspector.',
      { hz: 0, program: COUNT_ON_LEDS, row1: [{ type: 'rom' }, { type: 'leds', label: 'LEDs' }] },
    ),
  },
  {
    id: 'psu',
    title: 'Power supply',
    category: 'parts',
    summary: 'Feeds electricity to every powered part, up to its capacity.',
    parts: ['psu'],
    keywords: ['power', 'brownout', 'voltage', 'electricity', 'load', 'trip', 'battery'],
    body: `Chips need electricity. The **power supply** feeds a power rail, and every part with a PWR pin draws a number of units from it: the CPU 5, the pixel display 4, a disk 3, RAM 2, most other chips 1. Logic gates, switches and lamps don't need power at all.

Its **capacity** is how much it can deliver. Ask for more and the voltage sags: a **brownout**. Parts start to misbehave and bits come out wrong. Ask for more than 1.5 × its capacity and its protection **trips**, cutting the power to everything. Switch it off and on again to reset it.

Click the supply to see its load in the Inspector. A chip with no power is drawn dark and does nothing at all.`,
    analogy: 'Like the water pipe into a house: open every tap at once and the pressure drops for everyone.',
    deeper: `A CPU without power doesn't run, and RAM without power forgets. Everything on one power rail shares one supply: big builds need a bigger supply (40 or 100 units), or several supplies, each feeding its own rail.`,
    related: ['short-circuits', 'cpu', 'ram'],
    tryIt: computerTry(
      'a computer with a supply that is too small',
      'This supply gives 12 units but the parts on its rail want 14: a brownout. Press Run and watch the screen go wrong. Click the supply to see its load, then raise its capacity to 25.',
      {
        hz: 1000,
        psu: { capacity: 12 },
        program: BROWNOUT,
        row1: [
          { type: 'rom' },
          { type: 'ram' },
          { type: 'leds', label: 'LEDs' },
          { type: 'display', label: 'Screen' },
        ],
      },
    ),
  },
  {
    id: 'rom',
    title: 'ROM',
    category: 'parts',
    summary: 'Read-only memory: the program lives here, and it keeps its contents with the power off.',
    parts: ['rom'],
    keywords: ['read-only memory', 'program', 'firmware', 'memory', 'wait states'],
    body: `**ROM** (read-only memory) holds the program. When the [[cpu|CPU]] puts an address in the ROM's range on the address bus and asks to read, the ROM answers with the byte stored there. The CPU can't change it: writes are ignored, and the [[problems|Problems]] list points them out, because they are usually a mistake.

After a reset the CPU starts reading at address 0x00, so the ROM normally sits at **base address** 0x00. By default it answers 128 addresses, 0x00 to 0x7F, one byte each.

Select the ROM and press E to see its program in the [[code-editor|code editor]]: change it and press **Load into ROM**.`,
    analogy:
      'A printed book: you can read any page as often as you like, but you can’t rewrite it in pencil.',
    deeper: `Real ROMs were written at the factory, or by burning tiny fuses with a special programmer. **Wait states** make it slow, like a cheap chip: every access costs extra clock cycles, which is where a [[cache]] helps. Move its base address and the CPU no longer finds its program at 0x00: it runs whatever (if anything) answers there instead.`,
    related: ['ram', 'memory-map', 'code-editor', 'assembly'],
    tryIt: instructionTry(
      'Press Run: the display shows 7. Select the ROM, press E, change the 7 to another number and press Load into ROM.',
      `; Show a number, then stop.
        LDI 7
        OUT 3           ; the display is on port 3
        HLT
`,
    ),
  },
  {
    id: 'ram',
    title: 'RAM',
    category: 'parts',
    summary:
      'Working memory for variables and the stack: fast to read and write, but it forgets when the power goes off.',
    parts: ['ram'],
    keywords: ['random access memory', 'memory', 'variables', 'store', 'load'],
    body: `**RAM** (random-access memory) is the computer's scratch paper. Programs keep their variables in it, and the CPU keeps its [[stack]] at the top of it. Any address can be read or written at any time, in any order: that's the _random access_.

By default it sits at addresses 0x80 to 0xEF, just above the ROM. \`STA\` stores A into it and \`LDA\` reads it back (see [[op-sta]] and [[op-lda]]).

When the power goes off, RAM forgets. Set **Power-on contents** to random garbage to see what real RAM holds when it wakes up: a program must clear its variables before using them.`,
    analogy: 'A whiteboard: quick to write, quick to read, wiped clean when everyone goes home.',
    deeper: `The stack grows down from 0xF0. A program that pushes too much grows the stack down into its own variables and wrecks them: a stack overflow. Two chips must never answer the same address: overlap two RAMs and both talk at once, a [[short-circuits|bus conflict]].`,
    related: ['rom', 'stack', 'memory-map', 'op-sta', 'op-lda'],
    tryIt: instructionTry(
      'Press Run. The count lives in RAM at 0x80: double-click the RAM to watch that byte change.',
      `; Keep a count in RAM.
COUNT   = 0x80          ; a variable: the first byte of RAM
        LDI 0
        STA COUNT
loop:   LDA COUNT
        ADD #1
        STA COUNT       ; RAM remembers it
        OUT 3           ; show it
        JMP loop
`,
    ),
  },
  {
    id: 'leds',
    title: 'LED row',
    category: 'parts',
    summary: 'Eight lights that show one byte in binary.',
    parts: ['leds'],
    keywords: ['lights', 'output', 'binary', 'byte', 'port 2'],
    body: `The **LED row** shows a byte as eight lights: bit 7 on the left, bit 0 on the right, and a lit LED is a 1. It's the quickest way to see what a program is doing, and the best way to learn to read [[binary]].

It's an I/O device on port 2: \`OUT 2\` copies A to the LEDs, and they keep showing it until the next write.

The same eight bits also come out of the **Q pins** on top, so a program can drive [[gate-and|logic gates]], [[lamp|lamps]] or anything else directly.`,
    related: ['binary', 'io-ports', 'op-out'],
    tryIt: computerTry(
      'a computer counting on its LEDs',
      'Press Run. The LEDs count in binary: the rightmost one flips every time, the next one every second time, and so on. From the left the lights are worth 128, 64, 32, 16, 8, 4, 2 and 1.',
      {
        hz: 1000,
        program: example('led-counter')!.source,
        row1: [{ type: 'rom' }, { type: 'leds', label: 'LEDs' }],
      },
    ),
  },
  {
    id: 'sevenseg',
    title: '7-segment display',
    category: 'parts',
    summary: 'Shows a byte as a number: in hex, decimal or signed decimal.',
    parts: ['sevenseg'],
    keywords: ['seven segment', 'number', 'digits', 'display', 'port 3', 'decimal'],
    body: `Seven little bars can draw any digit: that's the **7-segment display**, as on alarm clocks and microwaves. Write a byte to it (port 3: \`OUT 3\`) and it shows the number.

**Show as** chooses how: hexadecimal (00 to FF), decimal (0 to 255) or signed (−128 to 127, where bytes above 127 count as negative; see [[negative-numbers]]).`,
    related: ['hex', 'negative-numbers', 'io-ports'],
    tryIt: instructionTry(
      'Press Run. It counts down past zero: 2, 1, 0, 255, 254… Set the display to Signed in the Inspector and the same bytes read −1, −2…',
      `; Count down, past zero.
        LDI 5
loop:   OUT 3
        SUB #1
        JMP loop
`,
      2,
    ),
  },
  {
    id: 'terminal',
    title: 'Terminal',
    category: 'parts',
    summary: 'A text screen: programs print on it one character at a time.',
    parts: ['terminal'],
    keywords: ['text', 'screen', 'print', 'console', 'characters', 'port 4', 'ascii'],
    body: `The **terminal** is a screen for text. Every character is a number, its [[ascii|ASCII code]]: 72 is H, 73 is I. Write a code to port 4 (\`OUT 4\`) and the terminal prints that character and moves the cursor on.

A few codes are special: 10 starts a new line, 13 goes back to the start of the line, 12 clears the screen and 8 is backspace.

Programs usually keep their text in ROM (\`.string "HI"\`) and print it with a loop, one character at a time, until they reach the 0 byte that marks the end.`,
    related: ['ascii', 'keyboard', 'io-ports'],
    tryIt: computerTry(
      'a computer printing on a terminal',
      'Press Run: the program prints its message letter by letter. Select the ROM, press E and change the text after .string, then press Load into ROM.',
      {
        hz: 1000,
        program: PRINT_TEXT,
        row1: [{ type: 'rom' }, { type: 'terminal', label: 'Terminal' }],
      },
    ),
  },
  {
    id: 'display',
    title: 'Pixel display',
    category: 'parts',
    summary: 'A 32 × 32 screen with 16 colours.',
    parts: ['display'],
    keywords: ['screen', 'pixels', 'graphics', 'colour', 'color', 'draw', 'video'],
    body: `The **pixel display** is a tiny screen: 32 × 32 dots, each one of 16 colours. It is memory-mapped from 0xF0, so programs talk to it with \`STA\`:

- **X** (0xF0) and **Y** (0xF1) choose a pixel. 0, 0 is the top-left corner.
- Writing a colour (0 to 15) to **COLOR** (0xF2) paints that pixel.
- Writing 0x80 plus a colour to **CTRL** (0xF3) clears the whole screen to that colour. Bit 0 of CTRL turns on auto-advance: X moves right by one after every pixel, which is handy for drawing rows.`,
    deeper: `Real computers keep the whole picture in memory (video RAM) and a chip reads it out many times a second. 32 × 32 pixels at 4 bits each would need 512 bytes, twice the SS-8's whole address space, so this display keeps its own pixels and you send them one at a time.`,
    related: ['memory-map', 'op-sta', 'binary'],
    tryIt: computerTry(
      'a computer drawing on a pixel display',
      'Press Run: a diagonal line appears, one pixel per loop. Try changing STA X to a fixed column, or add 0x80 + 1 written to 0xF3 at the start to clear the screen first.',
      { hz: 1000, program: DIAGONAL, row1: [{ type: 'rom' }, { type: 'display', label: 'Screen' }] },
    ),
  },
  {
    id: 'keyboard',
    title: 'Keyboard',
    category: 'parts',
    summary: 'Lets a program read the keys you press.',
    parts: ['keyboard'],
    keywords: ['keys', 'typing', 'input', 'port 1', 'arrow keys'],
    body: `Click the **keyboard** part, then type: each key waits in a small queue inside it. The program reads port 1 (\`IN 1\`) to take the next key's [[ascii|ASCII code]] from the queue. With no key waiting it reads 0, so programs usually loop until they get something else.

The arrow keys arrive as 0x11 (up), 0x12 (down), 0x13 (left) and 0x14 (right). Press Esc to stop typing into the board.

The **INT** pin is 1 while keys are waiting. Wire it to an [[interrupts|interrupt controller]] and the CPU can react the moment a key is pressed, instead of asking over and over.`,
    related: ['ascii', 'terminal', 'interrupts', 'op-in'],
    tryIt: computerTry(
      'a computer echoing keys to a terminal',
      'Press Run, click the keyboard and type: every key appears on the terminal, and its code on the LEDs.',
      {
        hz: 10000,
        program: example('keyboard-echo')!.source,
        row1: [{ type: 'rom' }, { type: 'keyboard', label: 'Keyboard' }, { type: 'leds', label: 'LEDs' }],
        row2: [{ type: 'terminal', label: 'Terminal' }],
      },
    ),
  },
  {
    id: 'switches',
    title: 'Switch bank',
    category: 'parts',
    summary: 'Eight switches the CPU reads as one byte.',
    parts: ['switches'],
    keywords: ['input', 'switches', 'dip', 'port 0', 'byte'],
    body: `The **switch bank** is the opposite of the [[leds|LED row]]: eight switches you click, which the program reads as one byte. \`IN 0\` copies them into A, bit 7 on the left.

Its D pins on top let logic take over: wire a signal to one and it replaces that switch. That way a circuit of gates can hand numbers to the CPU.`,
    related: ['leds', 'io-ports', 'op-in', 'binary'],
    tryIt: computerTry(
      'a computer copying switches to LEDs',
      'Press Run and click the switches: the LEDs copy them. Then put ADD #1 between the IN and the OUT and load the program again.',
      {
        hz: 1000,
        program: `; Copy the switches to the LEDs, forever.
loop:   IN  0           ; read the switches
        OUT 2           ; show them on the LEDs
        JMP loop
`,
        row1: [{ type: 'rom' }, { type: 'switches', label: 'Switches' }, { type: 'leds', label: 'LEDs' }],
      },
    ),
  },
  {
    id: 'sound',
    title: 'Sound chip',
    category: 'parts',
    summary: 'A one-voice chiptune synthesiser.',
    parts: ['sound'],
    keywords: ['audio', 'music', 'beep', 'note', 'synth', 'chiptune', 'square wave'],
    body: `The **sound chip** plays one note at a time, in the buzzy style of old game consoles. Write a note number to **NOTE** (port 5) to play it: 1 is the lowest, 96 the highest and 0 is silence. Each step up is a semitone, and 12 steps make an octave.

**CTRL** (port 6) shapes the sound:
- bits 0–1: the wave. 0 square, 1 triangle, 2 pulse, 3 noise.
- bits 2–3: how quiet. 0 is loudest.
- bit 4: pluck. Notes fade out by themselves.`,
    deeper: `Notes are just numbers, so a tune is a list of bytes in ROM and a loop that plays them with a pause between each. Noise (wave 3) makes drums and explosions.`,
    related: ['io-ports', 'op-out'],
    tryIt: computerTry(
      'a computer playing a tune',
      'Turn your sound on and press Run. Select the ROM and press E to see how the tune is stored as numbers.',
      {
        hz: 10000,
        program: example('melody')!.source,
        row1: [
          { type: 'rom' },
          { type: 'ram' },
          { type: 'sound', label: 'Sound chip' },
          { type: 'leds', label: 'LEDs' },
        ],
      },
    ),
  },
  {
    id: 'storage',
    title: 'Storage (disk)',
    category: 'parts',
    summary: 'A slow disk that keeps its data with the power off.',
    parts: ['storage'],
    keywords: ['disk', 'drive', 'save', 'persistent', 'blocks', 'seek'],
    body: `**Storage** keeps data when everything else forgets: 16 blocks of 16 bytes, saved with the board. It's slow, like a real disk: after you choose a block it has to _seek_, and the program must wait until it's ready.

It uses four I/O ports, from port 8:
- **BLOCK** (8): which block, 0 to 15. Writing it starts a seek.
- **OFFSET** (9): which byte within the block.
- **DATA** (10): read or write the byte at OFFSET. OFFSET then moves on by one.
- **STATUS** (11): reads 0x80 while busy.

A program that ignores STATUS and reads too soon gets nonsense, and the [[problems|Problems]] list says so.`,
    deeper: `Disks are thousands of times slower than RAM, which is why computers copy what they need into RAM first. **Access time** sets how slow this one is.`,
    related: ['ram', 'io-ports'],
    tryIt: computerTry(
      'a computer that counts its own boots',
      'Press Run: it adds one to a number kept on the disk and shows it. Then press Power cycle (next to Reset): RAM forgets everything, but the disk remembers, and the count goes up again.',
      {
        hz: 10000,
        program: SCENARIO_PROGRAMS.BOOT_COUNTER,
        row1: [
          { type: 'rom' },
          { type: 'sevenseg', label: 'Boots', props: { mode: 'dec' } },
          { type: 'storage', label: 'Disk' },
        ],
        row2: [{ type: 'terminal', label: 'Terminal' }],
      },
    ),
  },
  {
    id: 'timer',
    title: 'Timer',
    category: 'parts',
    summary: 'Counts clock ticks and raises an alarm when it runs out.',
    parts: ['timer'],
    keywords: ['interval', 'alarm', 'countdown', 'interrupt', 'tick'],
    body: `A **timer** counts the ticks of the clock on its CLK pin, down from **RELOAD** to zero. At zero it starts over from RELOAD and _expires_: with interrupts turned on it raises its **INT** pin, which can [[interrupts|interrupt]] the CPU. That's how a computer does something every so often (blink a cursor, move a game character) without counting in a loop.

Its registers are memory-mapped from 0xF4:
- **COUNT** (0xF4): the count right now.
- **RELOAD** (0xF5): where it starts each time.
- **CTRL** (0xF6): bit 0 starts it counting, bit 1 turns on INT. Any write to CTRL also acknowledges an expiry, so INT goes back to 0.`,
    related: ['interrupts', 'clock'],
    tryIt: computerTry(
      'a computer with a timer interrupting it',
      'Press Run. The LEDs count as fast as they can, and four times a second the timer interrupts to add one to Ticks. Change 250 in the program to make the ticks faster or slower.',
      {
        hz: 1000,
        program: SCENARIO_PROGRAMS.TIMER_TICK,
        row1: [
          { type: 'rom' },
          { type: 'ram' },
          { type: 'leds', label: 'LEDs' },
          { type: 'sevenseg', label: 'Ticks', props: { mode: 'dec' } },
          { type: 'timer', label: 'Timer' },
          { type: 'irq', label: 'Interrupts' },
        ],
      },
      (b, ids) => {
        const [, , , , timer, irq] = ids.devices;
        b.wire(ids.clock!, 'CLK', timer!, 'CLK');
        b.wire(timer!, 'INT', irq!, 'IN0');
      },
    ),
  },
  {
    id: 'interrupts',
    title: 'Interrupts',
    category: 'parts',
    summary: 'Devices can interrupt the CPU: drop everything, run a handler, then carry on.',
    parts: ['irq'],
    keywords: ['interrupt controller', 'irq', 'handler', 'vector', 'pic', 'polling', 'eoi'],
    body: `Without interrupts, a program has to keep asking every device "anything for me?" That's called _polling_. With interrupts, a device taps the CPU on the shoulder instead.

The **interrupt controller** has four request inputs, IN0 to IN3. When one of them goes from 0 to 1, the CPU finishes the instruction it's on, pushes PC onto the [[stack]] and jumps to that input's handler at address **VECTOR + 2 × n**. The handler does its job and ends with \`RET\`, and the interrupted program carries on as if nothing had happened.

Its registers are memory-mapped from 0xF8:
- **MASK** (0xF8): one bit per input. 1 lets that input interrupt.
- **VECTOR** (0xF9): where the handlers start.
- **STATUS** (0xFA): which inputs are waiting or being handled. Writing anything here means _end of interrupt_: the next one may come.`,
    analogy:
      'Polling is checking your phone every minute in case someone messaged; an interrupt is the phone ringing.',
    deeper: `The CPU does not save FLAGS for you. A handler that changes them (most do) should start with \`PUSH F\` and finish with \`POP F\`, or the interrupted program may take a wrong turn at its next jump. \`HLT\` waits for an interrupt, so a program can sleep until something happens.`,
    related: ['timer', 'keyboard', 'stack', 'op-ret', 'op-push'],
    tryIt: computerTry(
      'a computer with a timer interrupting it',
      'Press Run: the main loop counts on the LEDs while the timer interrupts it four times a second. Select the ROM, press E and click the gutter beside tick: to set a breakpoint: the CPU stops inside the handler.',
      {
        hz: 1000,
        program: SCENARIO_PROGRAMS.TIMER_TICK,
        row1: [
          { type: 'rom' },
          { type: 'ram' },
          { type: 'leds', label: 'LEDs' },
          { type: 'sevenseg', label: 'Ticks', props: { mode: 'dec' } },
          { type: 'timer', label: 'Timer' },
          { type: 'irq', label: 'Interrupts' },
        ],
      },
      (b, ids) => {
        const [, , , , timer, irq] = ids.devices;
        b.wire(ids.clock!, 'CLK', timer!, 'CLK');
        b.wire(timer!, 'INT', irq!, 'IN0');
      },
    ),
  },
  {
    id: 'cache',
    title: 'Cache',
    category: 'parts',
    summary: 'A small, fast memory that keeps copies of recently used bytes.',
    parts: ['cache'],
    keywords: ['hit', 'miss', 'line', 'wait states', 'speed', 'memory'],
    body: `Slow memory makes the CPU wait: every access to a chip with wait states costs extra clock cycles. A **cache** sits between the CPU and the slow memory and keeps copies of the bytes used lately. When the CPU asks for one of them again, that's a **hit**: the cache answers at once. Otherwise it's a **miss**: the cache fetches a whole _line_ (a few neighbouring bytes) from the slow memory and keeps it for next time.

Programs reuse the same bytes again and again (loops!) and use their neighbours soon after, so even a tiny cache catches most accesses.

Its bottom pins plug into the CPU's bus, like any chip. The pins on top (A, D, C) are a second bus, where the slow memory lives.`,
    deeper: `This cache is _direct-mapped_ (each address can only go in one line) and _write-through_ (writes go straight on to the memory). With too few lines, busy addresses keep pushing each other out and hits drop: try **Lines** at 2.`,
    related: ['ram', 'rom', 'memory-map'],
    tryIt: cacheTry(
      'The ROM and RAM above are slow (3 wait states) and sit behind the cache. Press Run, then click the cache: the Inspector shows its hits. Set Lines to 2 and watch the hit rate fall.',
      CACHE_LOOP,
    ),
  },
];
