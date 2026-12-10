/**
 * Discoveries: little badges for things you stumble on while building and breaking
 * computers (the first short circuit, the first chip of your own, the first program that
 * never ends). They pop up once, never block anything, and never gate content: the list
 * on the Challenges page is only there for the fun of collecting them.
 *
 * What makes each one happen lives in `ui/state/discoveryWatch.ts`.
 */
import type { IconName } from '../assets/icons';

export type DiscoveryGroup = 'building' | 'breaking' | 'programs' | 'tools' | 'challenges';

export interface Discovery {
  id: string;
  group: DiscoveryGroup;
  title: string;
  /** What you found, and why it's interesting. */
  text: string;
  /** A nudge, shown while it's still undiscovered. */
  hint: string;
  icon: IconName;
  /** A Field Guide entry to read more. */
  guide?: string;
}

export const GROUP_NAMES: Record<DiscoveryGroup, string> = {
  building: 'Building',
  breaking: 'Breaking',
  programs: 'Programs',
  tools: 'Tools',
  challenges: 'Challenges',
};

export const DISCOVERIES: Discovery[] = [
  // Building
  {
    id: 'first-wire',
    group: 'building',
    title: 'Connected',
    text: 'You wired an output to an input. A whole computer is only this, done thousands of times.',
    hint: 'Draw a wire from one pin to another.',
    icon: 'wire',
    guide: 'wires',
  },
  {
    id: 'custom-chip',
    group: 'building',
    title: 'Chip designer',
    text: 'You packed parts into a chip of your own, with pins on the outside. That is how big designs stay small enough to think about.',
    hint: 'Select some parts and make them into a chip.',
    icon: 'chip',
    guide: 'custom-chips',
  },
  {
    id: 'nested-chip',
    group: 'building',
    title: 'Chips in chips',
    text: 'Your chip has another chip inside it. Gates make adders, adders make an ALU, the ALU goes into a CPU: it is chips all the way down.',
    hint: 'Put a chip of your own inside another one.',
    icon: 'layers',
    guide: 'custom-chips',
  },
  {
    id: 'first-program',
    group: 'building',
    title: 'Programmer',
    text: 'You put a program into memory. To the chip it is only bytes: the CPU is what makes them mean something.',
    hint: 'Write a program and load it into a ROM.',
    icon: 'code',
    guide: 'assembly',
  },
  {
    id: 'brain-surgery',
    group: 'building',
    title: 'Brain surgery',
    text: 'You ran a CPU on microcode you changed yourself. You have redesigned its instruction set!',
    hint: 'Change an instruction in the Microcode Lab, then run a program.',
    icon: 'micro',
    guide: 'microcode-lab',
  },

  // Breaking
  {
    id: 'short-circuit',
    group: 'breaking',
    title: 'Short circuit!',
    text: 'Two outputs drove one wire with opposite values. On a real board that means heat and smoke; here the wire just reads ?.',
    hint: 'Connect two outputs to the same wire.',
    icon: 'bolt',
    guide: 'short-circuits',
  },
  {
    id: 'oscillation',
    group: 'breaking',
    title: 'It won’t sit still',
    text: 'A loop of gates kept flipping itself and never settled. Tamed, that is a ring oscillator: one way to build a clock.',
    hint: 'Feed a NOT gate’s output back into its own input.',
    icon: 'wave',
    guide: 'timing',
  },
  {
    id: 'sr-forbidden',
    group: 'breaking',
    title: 'The forbidden state',
    text: 'You set and reset a latch at the same time, so its two outputs stopped being opposites. Designers make sure that never happens.',
    hint: 'Turn on S and R of an SR latch together.',
    icon: 'warning',
    guide: 'memory-cells',
  },
  {
    id: 'psu-tripped',
    group: 'breaking',
    title: 'Tripped!',
    text: 'You asked a power supply for far more than it could give, and its protection cut the power.',
    hint: 'Load a power supply with far too many parts.',
    icon: 'power',
    guide: 'psu',
  },
  {
    id: 'brownout',
    group: 'breaking',
    title: 'Brownout',
    text: 'The power supply was only a little overloaded, so it kept going, but the voltage sagged and bits flipped at random.',
    hint: 'Overload a power supply, but only a little.',
    icon: 'bolt',
    guide: 'psu',
  },
  {
    id: 'live-cut',
    group: 'breaking',
    title: 'Snip!',
    text: 'You cut a wire while the machine was running. Try the clock wire, a data line or an address line, and watch what breaks.',
    hint: 'Cut a wire with the scissors (K) while the machine runs.',
    icon: 'cut',
    guide: 'faults',
  },
  {
    id: 'saboteur',
    group: 'breaking',
    title: 'Saboteur',
    text: 'You broke the machine on purpose, with a stuck wire or a flipped bit. Engineers hunt faults like these with test patterns: can you tell what broke from what goes wrong?',
    hint: 'Break a wire or flip a bit on purpose.',
    icon: 'flag',
    guide: 'faults',
  },
  {
    id: 'cosmic-ray',
    group: 'breaking',
    title: 'Cosmic ray',
    text: 'A bit flipped all by itself. Particles from space really do this to memory, which is why some computers check their memory as they go.',
    hint: 'Ask the sky for a cosmic ray.',
    icon: 'star',
    guide: 'bit-flips',
  },
  {
    id: 'overclock',
    group: 'breaking',
    title: 'Overclocked',
    text: 'You ran the CPU faster than it is rated for. Signals had no time to settle, so random bits came out wrong.',
    hint: 'Turn the clock up past what the CPU can take.',
    icon: 'clock',
    guide: 'overclocking',
  },
  {
    id: 'bus-conflict',
    group: 'breaking',
    title: 'Talking over each other',
    text: 'Two chips answered the same address at once, and the data bus got garbled. Every chip needs an address range of its own.',
    hint: 'Give two memory chips overlapping addresses.',
    icon: 'warning',
    guide: 'memory-map',
  },

  // Programs
  {
    id: 'halted',
    group: 'programs',
    title: 'The end',
    text: 'Your program reached HLT and the CPU stopped. Reset starts it again from the top.',
    hint: 'Run a program that ends with HLT.',
    icon: 'pause',
    guide: 'fetch-execute',
  },
  {
    id: 'forever',
    group: 'programs',
    title: 'Round and round',
    text: 'Your program went round its loop thousands of times and never stopped. That is normal: most real programs loop forever, waiting for something to do.',
    hint: 'Let a program that never halts run for a while.',
    icon: 'reset',
    guide: 'loops-and-jumps',
  },
  {
    id: 'spin',
    group: 'programs',
    title: 'Going nowhere',
    text: 'The CPU ran a jump to itself, over and over. Programs often end like this instead of with HLT, because an interrupt can still wake them.',
    hint: 'End a program with a jump to itself.',
    icon: 'undo',
    guide: 'loops-and-jumps',
  },
  {
    id: 'stack',
    group: 'programs',
    title: 'On the stack',
    text: 'Something went onto the stack, at the top of RAM. CALL leaves its way back there, and PUSH saves a register for later.',
    hint: 'Use CALL or PUSH in a program.',
    icon: 'layers',
    guide: 'stack',
  },
  {
    id: 'lost-stack',
    group: 'programs',
    title: 'Lost the way back',
    text: 'A CALL saved its return address where there is no memory, so it was lost. The stack has to live in RAM.',
    hint: 'Run a program that uses CALL with its RAM taken away.',
    icon: 'warning',
    guide: 'stack',
  },
  {
    id: 'off-the-rails',
    group: 'programs',
    title: 'Off the rails',
    text: 'The CPU tried to run a byte that is not an instruction. Usually that means a program ran past its end into its data.',
    hint: 'Let a program run off its own end.',
    icon: 'warning',
    guide: 'fetch-execute',
  },
  {
    id: 'thin-air',
    group: 'programs',
    title: 'Reading thin air',
    text: 'The CPU read an address no chip answers, and got whatever was floating on the bus.',
    hint: 'Read from an address that no chip covers.',
    icon: 'eye',
    guide: 'memory-map',
  },
  {
    id: 'read-only',
    group: 'programs',
    title: 'Read-only',
    text: 'The program tried to write to ROM. ROM ignores writes: that is what read-only means.',
    hint: 'Store something at a ROM address.',
    icon: 'memory',
    guide: 'rom',
  },
  {
    id: 'interrupt',
    group: 'programs',
    title: 'Interrupted!',
    text: 'The CPU put its program aside to handle an interrupt, then went back to it. That is how computers react to the world without waiting for it.',
    hint: 'Wire a timer or a keyboard to the interrupt controller.',
    icon: 'bolt',
    guide: 'interrupts',
  },
  {
    id: 'hello',
    group: 'programs',
    title: 'It talks!',
    text: 'Your computer printed text. Each letter is just a number (its ASCII code) sent to an output port.',
    hint: 'Print a message on the terminal.',
    icon: 'pencil',
    guide: 'ascii',
  },
  {
    id: 'keys',
    group: 'programs',
    title: 'Hello, computer',
    text: 'You typed, and a program read your keys. That is input: the outside world getting in.',
    hint: 'Type on the keyboard part while a program reads it.',
    icon: 'hand',
    guide: 'keyboard',
  },
  {
    id: 'pixels',
    group: 'programs',
    title: 'Pixel painter',
    text: 'Your program drew on the pixel display. Every picture on every screen is just numbers in memory.',
    hint: 'Light up some pixels on the pixel display.',
    icon: 'grid',
    guide: 'display',
  },
  {
    id: 'beep',
    group: 'programs',
    title: 'Beep!',
    text: 'The sound chip played a note. To a computer a note is just a number: how fast to wiggle the speaker.',
    hint: 'Send a note to the sound chip.',
    icon: 'sound',
    guide: 'sound',
  },
  {
    id: 'disk',
    group: 'programs',
    title: 'Written to disk',
    text: 'Your program wrote to the disk. Unlike RAM, the disk remembers through a power cycle.',
    hint: 'Write a byte to the storage drive.',
    icon: 'save',
    guide: 'storage',
  },

  // Tools
  {
    id: 'micro-step',
    group: 'tools',
    title: 'Slow motion',
    text: 'You stepped a single clock cycle. An instruction takes a few: fetch it, decode it, carry it out.',
    hint: 'Micro-step with M.',
    icon: 'micro',
    guide: 'stepping',
  },
  {
    id: 'time-travel',
    group: 'tools',
    title: 'Time traveller',
    text: 'You went back in time. Real computers can’t, but a simulator can keep its past.',
    hint: 'Step back (B), or drag the timeline.',
    icon: 'rewind',
    guide: 'stepping',
  },
  {
    id: 'breakpoint',
    group: 'tools',
    title: 'Caught in the act',
    text: 'The debugger stopped the CPU right where you asked. That is how programmers catch bugs in the act.',
    hint: 'Set a breakpoint, then run.',
    icon: 'flag',
    guide: 'debugger',
  },

  // Challenges
  {
    id: 'puzzler',
    group: 'challenges',
    title: 'Puzzler',
    text: 'You solved a challenge. There is always a lower score to chase…',
    hint: 'Solve any challenge.',
    icon: 'trophy',
  },
  {
    id: 'on-par',
    group: 'challenges',
    title: 'On par',
    text: 'You got a challenge down to par: as good as the answer its designer had in mind.',
    hint: 'Get a challenge score down to par.',
    icon: 'star',
  },
  {
    id: 'champion',
    group: 'challenges',
    title: 'Champion',
    text: 'You solved every challenge. Now go and beat your own bests.',
    hint: 'Solve every challenge.',
    icon: 'trophy',
  },
];

const BY_ID = new Map(DISCOVERIES.map((d) => [d.id, d]));

export const discovery = (id: string): Discovery | undefined => BY_ID.get(id);

/** Runtime problems (diagnostic codes) that count as discoveries. */
export const DIAGNOSTIC_DISCOVERIES: Record<string, string> = {
  'short-circuit': 'short-circuit',
  oscillation: 'oscillation',
  'sr-forbidden': 'sr-forbidden',
  'psu-tripped': 'psu-tripped',
  'stuck-wire': 'saboteur',
  'bit-flip': 'saboteur',
  'cosmic-ray': 'cosmic-ray',
  overclock: 'overclock',
  'bus-conflict': 'bus-conflict',
  'stack-lost': 'lost-stack',
  'unknown-opcode': 'off-the-rails',
  'floating-read': 'thin-air',
  'rom-write': 'read-only',
};
