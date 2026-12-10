/** Field Guide: logic gates and the building blocks made from them. */
import { SCENARIO_CHIPS } from '../scenarios';
import {
  adderTry,
  bitsTry,
  chipTry,
  computerTry,
  counterTry,
  decoderTry,
  flipFlopTry,
  gateTry,
  muxTry,
  oscillatorTry,
  registerTry,
  setup,
  splitterTry,
  wiresTry,
} from './setups';
import type { GuideEntry } from './types';

export const LOGIC_ENTRIES: GuideEntry[] = [
  {
    id: 'gate-and',
    title: 'AND gate',
    category: 'logic',
    summary: 'Outputs 1 only when all of its inputs are 1.',
    parts: ['and'],
    keywords: ['and', 'gate', 'boolean', 'mask', 'both'],
    body: `An **AND gate** outputs 1 only when input A _and_ input B are both 1. A single 0 on any input makes the output 0.

Inside a computer, AND is how you _mask_: keep some bits and clear the others. The CPU's \`AND #15\` keeps the low four bits of A and clears the top four (see [[op-and]]).

Give it three or four inputs in the Inspector: then all of them must be 1.`,
    analogy: 'Two switches one after the other on the same wire: the lamp lights only when both are closed.',
    related: ['logic-gates', 'gate-or', 'gate-nand', 'op-and'],
    tryIt: gateTry('and', 'Click the switches: the lamp lights only when A and B are both on.'),
  },
  {
    id: 'gate-or',
    title: 'OR gate',
    category: 'logic',
    summary: 'Outputs 1 when any of its inputs is 1.',
    parts: ['or'],
    keywords: ['or', 'gate', 'boolean', 'either'],
    body: `An **OR gate** outputs 1 when input A _or_ input B (or both) is 1. Only all-zeros give a 0.

In a computer, OR _sets_ bits: \`OR #128\` turns on bit 7 of A and leaves the rest alone (see [[op-or]]). OR is also how several alarms can share one bell: any of them rings it.`,
    analogy: 'Two switches side by side, each able to light the lamp on its own.',
    related: ['logic-gates', 'gate-and', 'gate-nor', 'op-or'],
    tryIt: gateTry('or', 'Click the switches: the lamp lights when A or B (or both) is on.'),
  },
  {
    id: 'gate-not',
    title: 'NOT gate',
    category: 'logic',
    summary: 'Flips its input: 0 becomes 1 and 1 becomes 0.',
    parts: ['not'],
    keywords: ['not', 'inverter', 'invert', 'gate', 'boolean', 'oscillator'],
    body: `A **NOT gate** (an _inverter_) has one input and outputs the opposite. It is the smallest gate, and the most surprising one: wire its output back to its own input and it can never settle. Every change makes it change again, so it oscillates.

The simulator notices a wire that never settles, marks it as unknown and tells you in the [[problems|Problems]] list.`,
    deeper: `A ring of an odd number of NOT gates is a real oscillator, and the slowness of each gate (its [[timing|propagation delay]]) sets how fast it ticks. Early computers made clocks this way.`,
    related: ['logic-gates', 'gate-nand', 'timing', 'op-not'],
    tryIt: oscillatorTry(
      'This NOT gate feeds its own input. Press Run: it can never settle, so the simulator marks the wire unknown (?) and the Problems list explains. Cut the loop wire with the scissors (K) to calm it down.',
    ),
  },
  {
    id: 'gate-nand',
    title: 'NAND gate',
    category: 'logic',
    summary: 'AND followed by NOT: outputs 0 only when all of its inputs are 1.',
    parts: ['nand'],
    keywords: ['nand', 'universal', 'gate', 'boolean', 'not and'],
    body: `A **NAND gate** is an AND gate with its answer flipped: the output is 1 unless every input is 1.

That sounds like a small thing, but NAND is _universal_: you can build every other gate from NANDs alone, and from those gates a whole computer. Real chips are mostly NAND-like gates for exactly that reason (see [[nand-universal]]).`,
    related: ['nand-universal', 'gate-and', 'gate-not', 'logic-gates'],
    tryIt: gateTry(
      'nand',
      'Click the switches: the lamp goes out only when A and B are both on. It is the opposite of AND.',
    ),
  },
  {
    id: 'gate-nor',
    title: 'NOR gate',
    category: 'logic',
    summary: 'OR followed by NOT: outputs 1 only when all of its inputs are 0.',
    parts: ['nor'],
    keywords: ['nor', 'gate', 'boolean', 'latch', 'not or', 'universal'],
    body: `A **NOR gate** is an OR gate with its answer flipped: the output is 1 only when every input is 0.

Like NAND, NOR is universal. And two NOR gates with each one's output wired into the other's input make a _latch_: a circuit that remembers one bit. That is the first step from logic towards memory (see [[memory-cells]]).`,
    related: ['memory-cells', 'flip-flop', 'gate-or', 'logic-gates'],
    tryIt: gateTry('nor', 'Click the switches: the lamp lights only when both A and B are off.'),
  },
  {
    id: 'gate-xor',
    title: 'XOR gate',
    category: 'logic',
    summary: 'Outputs 1 when its inputs are different.',
    parts: ['xor'],
    keywords: ['xor', 'exclusive or', 'gate', 'parity', 'difference', 'sum'],
    body: `An **XOR gate** (exclusive OR) outputs 1 when its inputs differ: one is 1 and the other is 0. Two 1s give 0.

XOR is the _sum_ bit of binary addition: 1 + 1 = 10 in binary, so the sum bit is 0 and a 1 carries (see [[binary-addition]]). It's also a controlled inverter: XOR with 1 flips a bit, XOR with 0 leaves it, which is what \`XOR #255\` does to every bit of A (see [[op-xor]]).`,
    deeper: `With more inputs, XOR outputs 1 when an odd number of them are 1. That's called _parity_, and it's an old trick for spotting a flipped bit in memory or on a wire.`,
    related: ['binary-addition', 'gate-and', 'op-xor', 'logic-gates'],
    tryIt: gateTry('xor', 'Click the switches: the lamp lights when exactly one of A and B is on.'),
  },
  {
    id: 'toggle',
    title: 'Switches and buttons',
    category: 'logic',
    summary: 'Inputs you control: a switch stays where you put it, a button only while you hold it.',
    parts: ['toggle', 'button'],
    keywords: ['switch', 'button', 'input', 'toggle', 'push button', 'click'],
    body: `An **input switch** sends a steady 0 or 1 out of its Y pin: click it to flip it. A **push button** sends 1 only while you hold it down, which makes it good for one clock pulse at a time, or for a reset.

They are how you talk to a logic circuit. Lamps are how it talks back (see [[lamp]]).`,
    related: ['lamp', 'constant', 'logic-gates'],
    tryIt: setup(
      'a switch, a button and two lamps',
      'Click the switch: its lamp stays on. Press and hold the button: its lamp lights only while you hold it.',
      (b) => {
        const t = b.part('toggle', 0, 0, {}, 'Switch');
        const btn = b.part('button', 0, 4, {}, 'Button');
        b.wire(t, 'Y', b.part('lamp', 6, 0, { color: 9 }), 'A');
        b.wire(btn, 'Y', b.part('lamp', 6, 4, { color: 11 }), 'A');
        return { x: 0, y: 8, w: 22 };
      },
    ),
  },
  {
    id: 'lamp',
    title: 'Lamp',
    category: 'logic',
    summary: 'Lights up when its input is 1.',
    parts: ['lamp'],
    keywords: ['light', 'output', 'led', 'indicator'],
    body: `A **lamp** shows one bit: lit for 1, dark for 0. When its input isn't driven by anything, or its signal is unknown, it shows a **?** instead, because the wire is _floating_ (see [[signals]]).

Pick its colour in the Inspector: it doesn't change anything, but four red lamps for errors and a green one for "all good" make a circuit easier to read.`,
    related: ['toggle', 'signals', 'hexdigit'],
    tryIt: setup(
      'a switch with a lamp, and a lamp on its own',
      'Click the switch: the first lamp follows it. The second lamp has no input at all, so it shows ? (floating). Wire the switch to it too.',
      (b) => {
        const t = b.part('toggle', 0, 0, {}, 'Switch');
        b.wire(t, 'Y', b.part('lamp', 6, 0, { color: 9 }, 'Wired'), 'A');
        b.part('lamp', 6, 5, { color: 11 }, 'Floating');
        return { x: 0, y: 9, w: 22 };
      },
    ),
  },
  {
    id: 'constant',
    title: 'Constant',
    category: 'logic',
    summary: 'A fixed value: a permanent 0 or 1, or a number on a bus.',
    parts: ['constant'],
    keywords: ['fixed', 'tie', 'high', 'low', 'value', 'pull-up'],
    body: `A **constant** always outputs the same value. With a width of 1 it's a permanent 0 or 1, the way real circuits tie unused inputs to power or ground so they don't float. Wider, it puts a whole number on a bus: a handy way to feed a [[register]] or an [[adder]] without eight switches.`,
    related: ['toggle', 'signals', 'register'],
    tryIt: setup(
      'a constant 1 and a constant 0 into an AND gate',
      'The gate gets a fixed 1 and a fixed 0, so its lamp is off. Select the 0 constant and set its Value to 1 in the Inspector.',
      (b) => {
        const one = b.part('constant', 0, 0, { value: 1 }, '1');
        const zero = b.part('constant', 0, 3, { value: 0 }, '0');
        const g = b.part('and', 5, 0);
        b.wire(one, 'Y', g, 'A');
        b.wire(zero, 'Y', g, 'B');
        b.wire(g, 'Y', b.part('lamp', 12, 1, { color: 9 }), 'A');
        return { x: 0, y: 6, w: 22 };
      },
    ),
  },
  {
    id: 'hexdigit',
    title: 'Hex digit',
    category: 'logic',
    summary: 'Shows a 4-bit or 8-bit bus as hexadecimal digits.',
    parts: ['hexdigit'],
    keywords: ['hex', 'display', 'digit', 'probe', 'number'],
    body: `A **hex digit** reads a bus and shows its value in [[hex|hexadecimal]]: one digit (0 to F) for 4 bits, two digits for 8. It's the easiest way to watch a [[counter]] or a [[register]] without a row of lamps.`,
    related: ['hex', 'counter', 'splitter'],
    tryIt: bitsTry(
      'The four switches are joined into one 4-bit bus. Click them and watch the digit: 1, 2, 4 and 8 add up to anything from 0 to F (fifteen).',
    ),
  },
  {
    id: 'flip-flop',
    title: 'Flip-flops and latches',
    category: 'logic',
    summary: 'Circuits that remember one bit: the start of all memory.',
    parts: ['dff', 'tff', 'jkff', 'srlatch'],
    keywords: ['flip-flop', 'latch', 'memory', 'bit', 'd flip-flop', 'sr latch', 'jk', 't flip-flop', 'edge'],
    body: `Gates forget: their output only depends on their inputs _right now_. Wire gates in a loop and they can hold on to a value. That is a **latch**, and it's how a computer remembers anything (see [[memory-cells]]).

- **SR latch**: S (set) makes Q 1, R (reset) makes it 0, and with both at 0 it keeps what it had. Setting both at once is forbidden: Q and not-Q would both want to be 0.
- **D flip-flop**: on each rising edge of CLK, Q copies D. Between edges, D can do what it likes; Q holds still. This is the workhorse of [[register|registers]].
- **T flip-flop**: on each rising edge, if T is 1, Q flips. Chain them and you get a [[counter]].
- **JK flip-flop**: J sets, K resets, both together flip, neither holds, all on the clock edge.

**NQ** is always the opposite of Q. **CLR** forces Q to 0 at any time.`,
    deeper: `The clock edge is the clever part: everything in a computer changes at the same instant, so a flip-flop never sees a half-finished value from its neighbours. Without it, signals racing through gates of different lengths would arrive in a muddle.`,
    related: ['memory-cells', 'register', 'counter', 'clock', 'gate-nor'],
    tryIt: flipFlopTry(
      'Top: set D with its switch, then press CLK. Q only copies D when you press. Bottom: SET lights Q and it stays lit after you let go, until RESET.',
    ),
  },
  {
    id: 'register',
    title: 'Register',
    category: 'logic',
    summary: 'Stores a whole byte (or a smaller word) at the tick of a clock.',
    parts: ['register'],
    keywords: ['register', 'store', 'latch', 'byte', 'word', 'load'],
    body: `A **register** is a row of [[flip-flop|D flip-flops]] sharing one clock: when **LD** is 1 (or left unwired), each rising edge of CLK copies the D bus into Q. **CLR** empties it.

The CPU is mostly registers: A, B, PC, SP, IR, MAR and FLAGS are all registers like this one, plus the wiring that decides which one loads from the bus on each tick (see [[cpu-registers]] and [[microcode]]).`,
    related: ['flip-flop', 'cpu-registers', 'memory-cells'],
    tryIt: registerTry(
      'The register holds 00. Press CLK: it loads the constant (2A). Turn LD off and change the constant’s value: pressing CLK no longer loads it.',
    ),
  },
  {
    id: 'mux',
    title: 'Multiplexer',
    category: 'logic',
    summary: 'A data selector: SEL picks which input reaches the output.',
    parts: ['mux'],
    keywords: ['mux', 'multiplexer', 'selector', 'select', 'switch'],
    body: `A **multiplexer** is a switch for signals: it has several data inputs and passes exactly one of them to Y. **SEL** is the number of the input to pass: 0 picks D0, 1 picks D1. With 4 inputs, SEL is a 2-bit number.

Inside a CPU, multiplexers decide what goes where: which register feeds the ALU, whether the next PC is PC + 1 or a jump address. Set its width to send whole buses instead of single bits.`,
    related: ['decoder', 'logic-gates', 'cpu-registers'],
    tryIt: muxTry('SEL is 0, so the lamp shows D0. Flip SEL: now it shows D1. Flip D0 and D1 to check.'),
  },
  {
    id: 'decoder',
    title: 'Decoder',
    category: 'logic',
    summary: 'Turns a binary number into one active line out of many.',
    parts: ['decoder'],
    keywords: ['decoder', 'demultiplexer', 'address decoding', 'select', 'one-hot'],
    body: `A **decoder** reads a small number on A and lights exactly one of its outputs: input 2 raises Y2, input 3 raises Y3, and so on. With **EN** at 0, no output is on.

That's _address decoding_: how a computer picks which chip should answer. The top bits of the address go into a decoder, and each output enables one chip (see [[memory-map]]). In the SS-8 each device does this for itself, using its base address.`,
    related: ['memory-map', 'mux', 'bustap'],
    tryIt: decoderTry(
      'The switches make a number from 0 to 3: A0 is worth 1 and A1 is worth 2. Exactly one lamp lights: the one with that number.',
    ),
  },
  {
    id: 'adder',
    title: 'Adder',
    category: 'logic',
    summary: 'Adds two binary numbers, with a carry in and a carry out.',
    parts: ['adder'],
    keywords: ['adder', 'add', 'sum', 'carry', 'arithmetic', 'alu'],
    body: `An **adder** adds A, B and a carry in (CI), giving a sum (S) and a carry out (CO). A 1-bit adder is a _full adder_; set its width for bigger numbers. Chained together, the carry out of one feeds the carry in of the next, exactly like carrying a 1 in written addition.

The ALU in the CPU contains an adder like this, and subtracting is adding the [[negative-numbers|negative]] (see [[binary-addition]]).`,
    related: ['binary-addition', 'gate-xor', 'negative-numbers', 'op-add'],
    tryIt: adderTry(
      'Click the switches: 1 + 1 makes Sum 0 and Carry out 1 (that’s 10, two in binary). Turn on Carry in too: 1 + 1 + 1 = 11, three.',
    ),
  },
  {
    id: 'counter',
    title: 'Counter',
    category: 'logic',
    summary: 'Counts clock ticks in binary.',
    parts: ['counter'],
    keywords: ['counter', 'count', 'binary', 'clock', 'divider'],
    body: `A **counter** adds one on every rising edge of CLK (while **EN** is 1, or left unwired). **CLR** puts it back to 0. When it's about to wrap from its maximum back to 0, **CO** (carry out) goes high, so you can chain counters for bigger numbers.

Each bit of a counter flips half as often as the bit below it, so a counter also _divides_ a clock: bit 3 ticks at a sixteenth of the speed.`,
    related: ['flip-flop', 'clock', 'hex', 'splitter'],
    tryIt: counterTry(
      'The clock ticks twice a second and the counter counts the ticks: 0 to 9, then A to F, then back to 0.',
    ),
  },
  {
    id: 'splitter',
    title: 'Splitter',
    category: 'logic',
    summary: 'Splits a bus into single bits, or joins bits into a bus.',
    parts: ['splitter'],
    keywords: ['splitter', 'bus', 'bits', 'join', 'merge', 'split', 'fan out'],
    body: `A **bus** is a bundle of wires that carries a number, one bit per wire. A **splitter** fans a bus out into its separate bits (B0 is the lowest), so you can send one bit to a lamp or a gate. Set **Direction** to join and it does the opposite: single bits in, one bus out.`,
    related: ['buses', 'counter', 'hexdigit', 'binary'],
    tryIt: splitterTry(
      'The counter’s bus is split into four lamps. Bit 0 flips on every tick, bit 1 every second tick, bit 2 every fourth…',
    ),
  },
  {
    id: 'bustap',
    title: 'Bus tap',
    category: 'logic',
    summary: 'Listens to an address or data bus and splits it into 8 logic bits.',
    parts: ['bustap'],
    keywords: ['bus tap', 'probe', 'listen', 'address decoding', 'monitor'],
    body: `The computer's [[buses]] carry bytes in packets between chips, not logic levels you can wire to a gate. A **bus tap** bridges the two worlds: connect its BUS pin to an address or data bus and its 8 outputs show the bits of whatever is on it.

It only listens and never drives, so it's safe anywhere. Use it to watch a bus with lamps, or to build your own address decoder from gates.`,
    related: ['buses', 'decoder', 'memory-map'],
    tryIt: computerTry(
      'a computer with a bus tap on its address bus',
      'The bus tap listens to the address bus; the four lamps show its lowest bits. Press Run and watch the CPU step through its program, address by address.',
      {
        hz: 2,
        program: `; Count on the LEDs, forever.
        LDI 0
loop:   OUT 2
        ADD #1
        JMP loop
`,
        row1: [{ type: 'rom' }, { type: 'leds', label: 'LEDs' }],
      },
      (b, ids) => {
        const bx = ids.bounds.x + ids.bounds.w + 1;
        const tap = b.part('bustap', bx, 1, {}, 'Bus tap');
        const end = Math.max(...ids.rails.a.keys());
        b.wire(ids.rails.a.get(end)!, 'J', tap, 'BUS', [[bx - 1, 11]]);
        for (let i = 0; i < 4; i++) {
          const lamp = b.part('lamp', bx + 6 + i * 3, 5 + i, { color: 9 });
          b.wire(tap, `B${3 - i}`, lamp, 'A');
        }
      },
    ),
  },
  {
    id: 'wires',
    title: 'Wires and junctions',
    category: 'logic',
    summary: 'Wires carry signals between pins; junctions let them branch.',
    parts: ['junction'],
    keywords: ['wire', 'junction', 'net', 'branch', 'connect', 'route'],
    body: `A **wire** connects two pins, and every pin joined by wires shares one signal: together they're called a _net_. A **junction** is a solder dot where wires meet, so one output can feed many inputs.

Drag from a pin to start a wire, click to add bends, and finish on another pin or on a wire (which adds a junction). Wire colours show what's flowing: logic 1 is bright, logic 0 dim, buses have their own colours, and a red wire means trouble.

Only one output should drive a net. Two outputs on one wire fight: that's a [[short-circuits|short circuit]].`,
    related: ['signals', 'short-circuits', 'buses'],
    tryIt: wiresTry(
      'One switch, one junction, three lamps: they all share one signal. Click the switch, then try wiring a fourth lamp to the junction.',
    ),
  },
  {
    id: 'custom-chips',
    title: 'Custom chips',
    category: 'logic',
    summary: 'Package a circuit as a chip of your own, and reuse it anywhere.',
    parts: ['pin'],
    keywords: ['chip', 'custom chip', 'abstraction', 'module', 'package', 'pin', 'reuse'],
    body: `Once a circuit works, you can stop thinking about its insides. Select it and press **Make a chip** (Ctrl+G): it becomes a single part with pins, which you can copy as often as you like. Put **Chip Pin** parts where signals should go in and out: each one becomes a pin on the chip.

Double-click a chip to go inside and see it work, or to change its design; every copy changes with it. Chips can contain other chips, which is how real computers are designed: gates make adders, adders make an ALU, the ALU goes in a CPU.`,
    analogy:
      'Like a recipe that says “make a pie crust”: once you know how, you don’t need the steps written out every time.',
    deeper: `This idea, hiding details behind a simple outline, is called _abstraction_. It's the most powerful trick in computing. See the custom chips guide (docs/CUSTOM_CHIPS.md in the repository) for every detail.`,
    related: ['binary-addition', 'gate-xor', 'gate-and'],
    tryIt: chipTry(
      'This half adder is a custom chip: an XOR and an AND gate inside. Click the switches, then double-click the chip to go inside and watch it work. Esc comes back out.',
      SCENARIO_CHIPS.HALF_ADDER,
    ),
  },
];

/** The gates on their own, for the "logic gates" overview. */
export const GATE_IDS = ['gate-and', 'gate-or', 'gate-not', 'gate-nand', 'gate-nor', 'gate-xor'];
