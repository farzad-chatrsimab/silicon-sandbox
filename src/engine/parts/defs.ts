/**
 * Every built-in part: its pins, size, editable properties, power draw and speed rating.
 * Pure data: the engine uses it to compile boards, the editor to draw and inspect them.
 *
 * Layout convention for bus devices: everything that plugs into the "motherboard"
 * (ADDR, DATA, CTRL, PWR) sits on the bottom edge, so devices line up above the bus.
 */
import type { ChipDef, PartCategory, PartInstance, PortDef, PortKind, PropField, Props } from '../types';

export interface PartDef {
  type: string;
  name: string;
  category: PartCategory;
  /** One-line description for the parts drawer. */
  blurb: string;
  keywords?: string[];
  /** Power draw in "units" (0 = needs no power pin). */
  power: number;
  /** Highest clock (Hz) the part is rated for; faster = overclocked. */
  maxHz?: number;
  /** Field Guide entry id. */
  guide: string;
  defaults: Props;
  fields: PropField[];
  /** Register names for bus devices with a fixed register file. */
  registers?: string[];
  size(props: Props): { w: number; h: number };
  ports(props: Props): PortDef[];
  /** For a custom chip: its design (name, colour, icon, pins). */
  chip?: ChipDef;
}

// ------------------------------------------------------------------ shared fields

const SPACE_FIELD: PropField = {
  key: 'space',
  label: 'Address space',
  type: 'select',
  options: [
    { value: 'mem', label: 'Memory (LDA / STA)' },
    { value: 'io', label: 'I/O port (IN / OUT)' },
  ],
  help: 'Memory-mapped devices answer LDA/STA; port-mapped devices answer IN/OUT.',
};

const BASE_FIELD: PropField = {
  key: 'base',
  label: 'Base address',
  type: 'hex',
  min: 0,
  max: 255,
  help: 'The first address (or port) this device answers.',
};

const WAITS_FIELD: PropField = {
  key: 'waits',
  label: 'Wait states',
  type: 'number',
  min: 0,
  max: 8,
  advanced: true,
  help: 'Extra clock cycles the CPU must wait on every access. Slow memory = more wait states.',
};

export const HZ_OPTIONS = [
  0, 0.5, 1, 2, 4, 10, 25, 100, 1_000, 10_000, 100_000, 1_000_000, 2_000_000, 4_000_000,
];

function hzLabel(hz: number): string {
  if (hz === 0) return 'Manual (pulse)';
  if (hz >= 1e6) return `${hz / 1e6} MHz`;
  if (hz >= 1e3) return `${hz / 1e3} kHz`;
  return `${hz} Hz`;
}

/** The standard bottom-edge plug of a bus device. */
function busPins(w: number): PortDef[] {
  return [
    {
      id: 'A',
      label: 'A',
      kind: 'addr',
      width: 8,
      dir: 'in',
      side: 'bottom',
      pos: 1,
      doc: 'Address bus: which byte the CPU is asking for',
    },
    {
      id: 'D',
      label: 'D',
      kind: 'data',
      width: 8,
      dir: 'io',
      side: 'bottom',
      pos: 3,
      doc: 'Data bus: the byte travelling to or from the CPU',
    },
    {
      id: 'C',
      label: 'C',
      kind: 'ctrl',
      width: 0,
      dir: 'in',
      side: 'bottom',
      pos: 5,
      doc: 'Control bus: read and write strobes',
    },
    { id: 'PWR', label: '+', kind: 'pwr', width: 0, dir: 'in', side: 'bottom', pos: w - 1, doc: 'Power in' },
  ];
}

function bitRow(
  prefix: string,
  count: number,
  side: PortDef['side'],
  dir: PortDef['dir'],
  kind: PortKind = 'bit',
  start = 1,
  msbFirst = true,
): PortDef[] {
  return Array.from({ length: count }, (_, i) => {
    const bit = msbFirst ? count - 1 - i : i;
    return { id: `${prefix}${bit}`, label: `${bit}`, kind, width: 1, dir, side, pos: start + i };
  });
}

const fixed = (w: number, h: number) => (): { w: number; h: number } => ({ w, h });

function num(p: Props, k: string, d: number): number {
  const v = p[k];
  return typeof v === 'number' && Number.isFinite(v) ? v : d;
}

// ------------------------------------------------------------------ core

const cpu: PartDef = {
  type: 'cpu',
  name: 'CPU',
  category: 'core',
  blurb: 'The SS-8 processor: fetches, decodes and executes instructions.',
  keywords: ['processor', 'ss-8', 'alu', 'registers', 'microcode'],
  power: 5,
  maxHz: 1_000_000,
  guide: 'cpu',
  defaults: { resetPc: 0, stackTop: 0xf0, microcode: '' },
  fields: [
    {
      key: 'resetPc',
      label: 'Reset address',
      type: 'hex',
      min: 0,
      max: 255,
      help: 'Where PC starts after power-on or reset.',
    },
    {
      key: 'stackTop',
      label: 'Stack top',
      type: 'hex',
      min: 0,
      max: 255,
      help: 'SP after reset. The first PUSH writes to the address just below it.',
    },
  ],
  size: fixed(12, 10),
  ports: () => [
    {
      id: 'CLK',
      label: 'CLK',
      kind: 'clk',
      width: 1,
      dir: 'in',
      side: 'left',
      pos: 5,
      doc: 'Clock in: one micro-step per rising edge',
    },
    {
      id: 'A',
      label: 'ADDR',
      kind: 'addr',
      width: 8,
      dir: 'out',
      side: 'right',
      pos: 3,
      doc: 'Address bus out (driven by MAR)',
    },
    {
      id: 'D',
      label: 'DATA',
      kind: 'data',
      width: 8,
      dir: 'io',
      side: 'right',
      pos: 5,
      doc: 'Data bus in/out',
    },
    {
      id: 'C',
      label: 'CTRL',
      kind: 'ctrl',
      width: 0,
      dir: 'io',
      side: 'right',
      pos: 7,
      doc: 'Control bus: RD, WR, IO, IRQ, INTA',
    },
    { id: 'PWR', label: '+', kind: 'pwr', width: 0, dir: 'in', side: 'bottom', pos: 10, doc: 'Power in' },
  ],
};

const clock: PartDef = {
  type: 'clock',
  name: 'Clock',
  category: 'core',
  blurb: 'A square-wave oscillator: the heartbeat that steps everything forward.',
  keywords: ['oscillator', 'crystal', 'frequency', 'hz', 'heartbeat'],
  power: 1,
  guide: 'clock',
  defaults: { hz: 4, running: true },
  fields: [
    {
      key: 'hz',
      label: 'Frequency',
      type: 'select',
      options: HZ_OPTIONS.map((hz) => ({ value: hz, label: hzLabel(hz) })),
      help: 'Ticks per simulated second. Manual = one tick per press of PULSE.',
    },
    { key: 'running', label: 'Oscillating', type: 'bool', help: 'Pause just this clock.' },
  ],
  size: fixed(6, 4),
  ports: () => [
    { id: 'CLK', label: 'OUT', kind: 'clk', width: 1, dir: 'out', side: 'right', pos: 2, doc: 'Clock out' },
    { id: 'PWR', label: '+', kind: 'pwr', width: 0, dir: 'in', side: 'bottom', pos: 3, doc: 'Power in' },
  ],
};

const psu: PartDef = {
  type: 'psu',
  name: 'Power Supply',
  category: 'core',
  blurb: 'Nothing runs without power. Overload it and you get a brownout.',
  keywords: ['power', 'psu', 'battery', 'voltage', 'brownout'],
  power: 0,
  guide: 'psu',
  defaults: { capacity: 25, on: true },
  fields: [
    {
      key: 'capacity',
      label: 'Capacity',
      type: 'select',
      options: [
        { value: 12, label: '12 units (small)' },
        { value: 25, label: '25 units (standard)' },
        { value: 40, label: '40 units (big)' },
        { value: 100, label: '100 units (lab bench)' },
      ],
      help: 'How much load it can carry before the voltage sags.',
    },
    { key: 'on', label: 'Switched on', type: 'bool' },
  ],
  size: fixed(6, 4),
  ports: () => [
    { id: 'PWR', label: 'OUT', kind: 'pwr', width: 0, dir: 'out', side: 'right', pos: 2, doc: 'Power out' },
  ],
};

const rom: PartDef = {
  type: 'rom',
  name: 'ROM',
  category: 'core',
  blurb: 'Read-only memory: holds a program that survives power-off.',
  keywords: ['memory', 'program', 'read-only', 'firmware', 'eprom'],
  power: 1,
  maxHz: 1_000_000,
  guide: 'rom',
  defaults: { space: 'mem', base: 0x00, size: 128, waits: 0, data: '', source: '' },
  fields: [
    SPACE_FIELD,
    BASE_FIELD,
    {
      key: 'size',
      label: 'Size (bytes)',
      type: 'number',
      min: 1,
      max: 256,
      help: 'How many addresses it answers.',
    },
    WAITS_FIELD,
  ],
  size: fixed(8, 5),
  ports: () => busPins(8),
};

const ram: PartDef = {
  type: 'ram',
  name: 'RAM',
  category: 'core',
  blurb: 'Read/write memory for variables and the stack. Forgets everything at power-off.',
  keywords: ['memory', 'variables', 'stack', 'sram', 'store'],
  power: 2,
  maxHz: 1_000_000,
  guide: 'ram',
  defaults: { space: 'mem', base: 0x80, size: 112, waits: 0, fill: 'zero', data: '' },
  fields: [
    SPACE_FIELD,
    BASE_FIELD,
    { key: 'size', label: 'Size (bytes)', type: 'number', min: 1, max: 256 },
    WAITS_FIELD,
    {
      key: 'fill',
      label: 'Power-on contents',
      type: 'select',
      options: [
        { value: 'zero', label: 'All zeros' },
        { value: 'random', label: 'Random garbage (realistic)' },
      ],
      advanced: true,
    },
  ],
  size: fixed(8, 5),
  ports: () => busPins(8),
};

// ------------------------------------------------------------------ I/O devices

const leds: PartDef = {
  type: 'leds',
  name: 'LED Row',
  category: 'io',
  blurb: 'Eight lights showing one byte in binary. Its pins can also drive gate circuits.',
  keywords: ['output', 'lights', 'binary', 'gpio', 'port'],
  power: 1,
  guide: 'leds',
  defaults: { space: 'io', base: 0x02, color: 8 },
  fields: [
    SPACE_FIELD,
    BASE_FIELD,
    {
      key: 'color',
      label: 'LED colour',
      type: 'select',
      options: [
        { value: 8, label: 'Green' },
        { value: 11, label: 'Red' },
        { value: 9, label: 'Amber' },
        { value: 12, label: 'Blue' },
      ],
    },
  ],
  registers: ['OUT'],
  size: fixed(10, 4),
  ports: () => [...bitRow('Q', 8, 'top', 'out'), ...busPins(10)],
};

const sevenseg: PartDef = {
  type: 'sevenseg',
  name: '7-Segment Display',
  category: 'io',
  blurb: 'Shows a byte as digits, like a calculator.',
  keywords: ['output', 'digits', 'number', 'display', 'calculator'],
  power: 1,
  guide: 'sevenseg',
  defaults: { space: 'io', base: 0x03, mode: 'hex' },
  fields: [
    SPACE_FIELD,
    BASE_FIELD,
    {
      key: 'mode',
      label: 'Show as',
      type: 'select',
      options: [
        { value: 'hex', label: 'Hexadecimal (00–FF)' },
        { value: 'dec', label: 'Decimal (0–255)' },
        { value: 'signed', label: 'Signed (−128–127)' },
      ],
    },
  ],
  registers: ['VALUE'],
  size: fixed(8, 6),
  ports: () => busPins(8),
};

const terminal: PartDef = {
  type: 'terminal',
  name: 'Terminal',
  category: 'io',
  blurb: 'A character screen: write ASCII codes and text appears.',
  keywords: ['output', 'text', 'ascii', 'screen', 'console', 'print'],
  power: 2,
  guide: 'terminal',
  defaults: { space: 'io', base: 0x04 },
  fields: [SPACE_FIELD, BASE_FIELD],
  registers: ['CHAR'],
  size: fixed(14, 10),
  ports: () => busPins(14),
};

const display: PartDef = {
  type: 'display',
  name: 'Pixel Display',
  category: 'io',
  blurb: 'A 32×32 screen with 16 colours, driven through four registers.',
  keywords: ['output', 'graphics', 'screen', 'pixels', 'video', 'game'],
  power: 4,
  maxHz: 2_000_000,
  guide: 'display',
  defaults: { space: 'mem', base: 0xf0 },
  fields: [SPACE_FIELD, BASE_FIELD],
  registers: ['X', 'Y', 'COLOR', 'CTRL'],
  size: fixed(10, 10),
  ports: () => busPins(10),
};

const keyboard: PartDef = {
  type: 'keyboard',
  name: 'Keyboard',
  category: 'io',
  blurb: 'Type on it (or your real keyboard) and the CPU can read the keys.',
  keywords: ['input', 'keys', 'typing', 'ascii'],
  power: 1,
  guide: 'keyboard',
  defaults: { space: 'io', base: 0x01 },
  fields: [SPACE_FIELD, BASE_FIELD],
  registers: ['KEY'],
  size: fixed(10, 5),
  ports: () => [
    {
      id: 'INT',
      label: 'INT',
      kind: 'bit',
      width: 1,
      dir: 'out',
      side: 'right',
      pos: 2,
      doc: 'High while a key is waiting',
    },
    ...busPins(10),
  ],
};

const switches: PartDef = {
  type: 'switches',
  name: 'Switch Bank',
  category: 'io',
  blurb: 'Eight toggle switches the CPU can read as a byte.',
  keywords: ['input', 'toggle', 'dip', 'bits', 'gpio'],
  power: 1,
  guide: 'switches',
  defaults: { space: 'io', base: 0x00, value: 0 },
  fields: [
    SPACE_FIELD,
    BASE_FIELD,
    { key: 'value', label: 'Switch positions', type: 'hex', min: 0, max: 255 },
  ],
  registers: ['IN'],
  size: fixed(10, 4),
  ports: () => [...bitRow('D', 8, 'top', 'in'), ...busPins(10)],
};

const sound: PartDef = {
  type: 'sound',
  name: 'Sound Chip',
  category: 'io',
  blurb: 'A one-voice chiptune synth: square, triangle, pulse or noise.',
  keywords: ['audio', 'music', 'beep', 'synth', 'speaker'],
  power: 2,
  guide: 'sound',
  defaults: { space: 'io', base: 0x05 },
  fields: [SPACE_FIELD, BASE_FIELD],
  registers: ['NOTE', 'CTRL'],
  size: fixed(8, 5),
  ports: () => busPins(8),
};

const storage: PartDef = {
  type: 'storage',
  name: 'Storage (Disk)',
  category: 'io',
  blurb: 'Slow but persistent: 16 blocks of 16 bytes that survive power-off.',
  keywords: ['disk', 'drive', 'save', 'persistent', 'file', 'slow'],
  power: 3,
  guide: 'storage',
  defaults: { space: 'io', base: 0x08, latencyUs: 5000, data: '' },
  fields: [
    SPACE_FIELD,
    BASE_FIELD,
    { key: 'latencyUs', label: 'Access time (µs)', type: 'number', min: 0, max: 1_000_000, advanced: true },
  ],
  registers: ['BLOCK', 'OFFSET', 'DATA', 'STATUS'],
  size: fixed(8, 5),
  ports: () => busPins(8),
};

const timer: PartDef = {
  type: 'timer',
  name: 'Timer',
  category: 'io',
  blurb: 'Counts its own clock down and can raise an interrupt when it hits zero.',
  keywords: ['counter', 'interrupt', 'periodic', 'tick'],
  power: 1,
  guide: 'timer',
  defaults: { space: 'mem', base: 0xf4 },
  fields: [SPACE_FIELD, BASE_FIELD],
  registers: ['COUNT', 'RELOAD', 'CTRL'],
  size: fixed(8, 5),
  ports: () => [
    {
      id: 'CLK',
      label: 'CLK',
      kind: 'clk',
      width: 1,
      dir: 'in',
      side: 'left',
      pos: 2,
      doc: 'The clock it counts',
    },
    {
      id: 'INT',
      label: 'INT',
      kind: 'bit',
      width: 1,
      dir: 'out',
      side: 'right',
      pos: 2,
      doc: 'High when it expired (until acknowledged)',
    },
    ...busPins(8),
  ],
};

const irq: PartDef = {
  type: 'irq',
  name: 'Interrupt Controller',
  category: 'io',
  blurb: 'Collects interrupt requests and tells the CPU where to jump.',
  keywords: ['interrupt', 'irq', 'pic', 'vector', 'isr'],
  power: 1,
  guide: 'interrupts',
  defaults: { space: 'mem', base: 0xf8 },
  fields: [SPACE_FIELD, BASE_FIELD],
  registers: ['MASK', 'VECTOR', 'STATUS'],
  size: fixed(8, 6),
  ports: () => [
    ...Array.from({ length: 4 }, (_, i) => ({
      id: `IN${i}`,
      label: `${i}`,
      kind: 'bit' as const,
      width: 1,
      dir: 'in' as const,
      side: 'left' as const,
      pos: i + 1,
      doc: `Interrupt request input ${i} (rising edge)`,
    })),
    ...busPins(8),
  ],
};

const cache: PartDef = {
  type: 'cache',
  name: 'Cache',
  category: 'io',
  blurb: 'A small fast memory between the CPU and slow RAM. Hits are instant.',
  keywords: ['memory hierarchy', 'hit', 'miss', 'speed', 'lines'],
  power: 2,
  guide: 'cache',
  defaults: { base: 0x00, size: 0xf0, lines: 8, lineSize: 4 },
  fields: [
    { ...BASE_FIELD, help: 'First address it caches.' },
    { key: 'size', label: 'Cached range (bytes)', type: 'number', min: 1, max: 256 },
    {
      key: 'lines',
      label: 'Lines',
      type: 'select',
      options: [2, 4, 8, 16].map((n) => ({ value: n, label: `${n} lines` })),
    },
    {
      key: 'lineSize',
      label: 'Line size',
      type: 'select',
      options: [1, 2, 4, 8].map((n) => ({ value: n, label: `${n} bytes` })),
    },
  ],
  size: fixed(8, 7),
  ports: () => [
    {
      id: 'A2',
      label: 'A',
      kind: 'addr',
      width: 8,
      dir: 'out',
      side: 'top',
      pos: 1,
      doc: 'Address bus to the slow memory',
    },
    {
      id: 'D2',
      label: 'D',
      kind: 'data',
      width: 8,
      dir: 'io',
      side: 'top',
      pos: 3,
      doc: 'Data bus to the slow memory',
    },
    {
      id: 'C2',
      label: 'C',
      kind: 'ctrl',
      width: 0,
      dir: 'out',
      side: 'top',
      pos: 5,
      doc: 'Control bus to the slow memory',
    },
    ...busPins(8),
  ],
};

// ------------------------------------------------------------------ logic gates

function gate(type: string, name: string, blurb: string, inputs: boolean): PartDef {
  return {
    type,
    name,
    category: 'logic',
    blurb,
    keywords: ['gate', 'logic', 'boolean', type],
    power: 0,
    guide: inputs ? 'gate-' + type : 'gate-not',
    defaults: inputs ? { inputs: 2 } : {},
    fields: inputs
      ? [
          {
            key: 'inputs',
            label: 'Inputs',
            type: 'select',
            options: [2, 3, 4].map((n) => ({ value: n, label: `${n} inputs` })),
            structural: true,
          },
        ]
      : [],
    size: (p) => {
      if (!inputs) return { w: 4, h: 2 };
      const n = num(p, 'inputs', 2);
      return { w: 4, h: n <= 2 ? 4 : n + 1 };
    },
    ports: (p) => {
      if (!inputs) {
        return [
          { id: 'A', kind: 'bit', width: 1, dir: 'in', side: 'left', pos: 1 },
          { id: 'Y', kind: 'bit', width: 1, dir: 'out', side: 'right', pos: 1 },
        ];
      }
      const n = Math.min(4, Math.max(2, num(p, 'inputs', 2)));
      const ins: PortDef[] = Array.from({ length: n }, (_, i) => ({
        id: String.fromCharCode(65 + i),
        kind: 'bit',
        width: 1,
        dir: 'in',
        side: 'left',
        pos: n === 2 ? 1 + i * 2 : i + 1,
      }));
      const h = n <= 2 ? 4 : n + 1;
      return [...ins, { id: 'Y', kind: 'bit', width: 1, dir: 'out', side: 'right', pos: Math.floor(h / 2) }];
    },
  };
}

const logicGates: PartDef[] = [
  gate('and', 'AND Gate', 'Output is 1 only when every input is 1.', true),
  gate('or', 'OR Gate', 'Output is 1 when any input is 1.', true),
  gate('not', 'NOT Gate', 'Flips its input: 0 becomes 1, 1 becomes 0.', false),
  gate('nand', 'NAND Gate', 'NOT-AND. Every other gate can be built from these!', true),
  gate('nor', 'NOR Gate', 'NOT-OR. Also universal: it can build any circuit.', true),
  gate('xor', 'XOR Gate', 'Output is 1 when an odd number of inputs are 1.', true),
];

function widthField(min = 1, max = 8, key = 'width', label = 'Width (bits)'): PropField {
  return {
    key,
    label,
    type: 'select',
    options: Array.from({ length: max - min + 1 }, (_, i) => ({
      value: min + i,
      label: `${min + i} bit${min + i > 1 ? 's' : ''}`,
    })),
    structural: true,
  };
}

function busKind(width: number): PortKind {
  return width > 1 ? 'bus' : 'bit';
}

const toggle: PartDef = {
  type: 'toggle',
  name: 'Input Switch',
  category: 'logic',
  blurb: 'A single switch you flip by hand: outputs 0 or 1.',
  keywords: ['input', 'switch', 'bit', 'manual'],
  power: 0,
  guide: 'toggle',
  defaults: { on: false },
  fields: [{ key: 'on', label: 'On', type: 'bool' }],
  size: fixed(3, 2),
  ports: () => [{ id: 'Y', kind: 'bit', width: 1, dir: 'out', side: 'right', pos: 1 }],
};

const button: PartDef = {
  type: 'button',
  name: 'Push Button',
  category: 'logic',
  blurb: 'Outputs 1 only while you hold it down.',
  keywords: ['input', 'momentary', 'press', 'bit'],
  power: 0,
  guide: 'toggle',
  defaults: {},
  fields: [],
  size: fixed(3, 2),
  ports: () => [{ id: 'Y', kind: 'bit', width: 1, dir: 'out', side: 'right', pos: 1 }],
};

const lamp: PartDef = {
  type: 'lamp',
  name: 'Output Lamp',
  category: 'logic',
  blurb: 'Lights up when its input is 1. Red if it cannot tell.',
  keywords: ['output', 'led', 'light', 'bit'],
  power: 0,
  guide: 'lamp',
  defaults: { color: 8 },
  fields: [
    {
      key: 'color',
      label: 'Colour',
      type: 'select',
      options: [
        { value: 8, label: 'Green' },
        { value: 11, label: 'Red' },
        { value: 9, label: 'Amber' },
        { value: 12, label: 'Blue' },
      ],
    },
  ],
  size: fixed(2, 2),
  ports: () => [{ id: 'A', kind: 'bit', width: 1, dir: 'in', side: 'left', pos: 1 }],
};

const constant: PartDef = {
  type: 'constant',
  name: 'Constant',
  category: 'logic',
  blurb: 'Always outputs the same value: tie an input high or low.',
  keywords: ['high', 'low', 'vcc', 'ground', 'tie', 'value'],
  power: 0,
  guide: 'constant',
  defaults: { value: 1, width: 1 },
  fields: [widthField(), { key: 'value', label: 'Value', type: 'hex', min: 0, max: 255 }],
  size: (p) => ({ w: num(p, 'width', 1) > 1 ? 3 : 2, h: 2 }),
  ports: (p) => {
    const w = num(p, 'width', 1);
    return [{ id: 'Y', kind: busKind(w), width: w, dir: 'out', side: 'right', pos: 1 }];
  },
};

const hexdigit: PartDef = {
  type: 'hexdigit',
  name: 'Hex Digit',
  category: 'logic',
  blurb: 'Shows a 4- or 8-bit logic bus as hex digits.',
  keywords: ['output', 'display', 'hex', 'probe'],
  power: 0,
  guide: 'hexdigit',
  defaults: { width: 4 },
  fields: [
    {
      key: 'width',
      label: 'Input width',
      type: 'select',
      options: [
        { value: 4, label: '4 bits (one digit)' },
        { value: 8, label: '8 bits (two digits)' },
      ],
      structural: true,
    },
  ],
  size: (p) => ({ w: num(p, 'width', 4) > 4 ? 6 : 4, h: 4 }),
  ports: (p) => [{ id: 'A', kind: 'bus', width: num(p, 'width', 4), dir: 'in', side: 'left', pos: 2 }],
};

// ------------------------------------------------------------------ building blocks

const dff: PartDef = {
  type: 'dff',
  name: 'D Flip-Flop',
  category: 'blocks',
  blurb: 'Remembers one bit: copies D to Q on each rising clock edge.',
  keywords: ['flip-flop', 'memory', 'latch', 'register', 'bit', 'storage'],
  power: 0,
  guide: 'flip-flop',
  defaults: {},
  fields: [],
  size: fixed(4, 4),
  ports: () => [
    { id: 'D', kind: 'bit', width: 1, dir: 'in', side: 'left', pos: 1 },
    { id: 'CLK', kind: 'clk', width: 1, dir: 'in', side: 'left', pos: 3 },
    { id: 'Q', kind: 'bit', width: 1, dir: 'out', side: 'right', pos: 1 },
    { id: 'NQ', label: 'Q̄', kind: 'bit', width: 1, dir: 'out', side: 'right', pos: 3 },
    {
      id: 'CLR',
      kind: 'bit',
      width: 1,
      dir: 'in',
      side: 'bottom',
      pos: 2,
      doc: 'Clear (optional): forces Q to 0',
    },
  ],
};

const tff: PartDef = {
  type: 'tff',
  name: 'T Flip-Flop',
  category: 'blocks',
  blurb: 'Toggles Q on each rising clock edge while T is 1. Chain them to count!',
  keywords: ['flip-flop', 'toggle', 'counter', 'divider'],
  power: 0,
  guide: 'flip-flop',
  defaults: {},
  fields: [],
  size: fixed(4, 4),
  ports: () => [
    { id: 'T', kind: 'bit', width: 1, dir: 'in', side: 'left', pos: 1 },
    { id: 'CLK', kind: 'clk', width: 1, dir: 'in', side: 'left', pos: 3 },
    { id: 'Q', kind: 'bit', width: 1, dir: 'out', side: 'right', pos: 1 },
    { id: 'NQ', label: 'Q̄', kind: 'bit', width: 1, dir: 'out', side: 'right', pos: 3 },
    { id: 'CLR', kind: 'bit', width: 1, dir: 'in', side: 'bottom', pos: 2, doc: 'Clear (optional)' },
  ],
};

const jkff: PartDef = {
  type: 'jkff',
  name: 'JK Flip-Flop',
  category: 'blocks',
  blurb: 'J sets, K resets, both together toggle, on each rising clock edge.',
  keywords: ['flip-flop', 'jk', 'memory'],
  power: 0,
  guide: 'flip-flop',
  defaults: {},
  fields: [],
  size: fixed(4, 4),
  ports: () => [
    { id: 'J', kind: 'bit', width: 1, dir: 'in', side: 'left', pos: 1 },
    { id: 'CLK', kind: 'clk', width: 1, dir: 'in', side: 'left', pos: 2 },
    { id: 'K', kind: 'bit', width: 1, dir: 'in', side: 'left', pos: 3 },
    { id: 'Q', kind: 'bit', width: 1, dir: 'out', side: 'right', pos: 1 },
    { id: 'NQ', label: 'Q̄', kind: 'bit', width: 1, dir: 'out', side: 'right', pos: 3 },
  ],
};

const srlatch: PartDef = {
  type: 'srlatch',
  name: 'SR Latch',
  category: 'blocks',
  blurb: 'The simplest memory: S sets it, R resets it, no clock needed.',
  keywords: ['latch', 'memory', 'set', 'reset'],
  power: 0,
  guide: 'flip-flop',
  defaults: {},
  fields: [],
  size: fixed(4, 4),
  ports: () => [
    { id: 'S', kind: 'bit', width: 1, dir: 'in', side: 'left', pos: 1 },
    { id: 'R', kind: 'bit', width: 1, dir: 'in', side: 'left', pos: 3 },
    { id: 'Q', kind: 'bit', width: 1, dir: 'out', side: 'right', pos: 1 },
    { id: 'NQ', label: 'Q̄', kind: 'bit', width: 1, dir: 'out', side: 'right', pos: 3 },
  ],
};

const register: PartDef = {
  type: 'register',
  name: 'Register',
  category: 'blocks',
  blurb: 'Stores a whole number of bits when LOAD is 1 at a clock edge.',
  keywords: ['memory', 'storage', 'flip-flops', 'byte'],
  power: 0,
  guide: 'register',
  defaults: { width: 8 },
  fields: [widthField(2, 8)],
  size: fixed(6, 5),
  ports: (p) => {
    const w = num(p, 'width', 8);
    return [
      { id: 'D', kind: busKind(w), width: w, dir: 'in', side: 'left', pos: 1 },
      { id: 'LD', label: 'LOAD', kind: 'bit', width: 1, dir: 'in', side: 'left', pos: 3 },
      { id: 'CLK', kind: 'clk', width: 1, dir: 'in', side: 'left', pos: 4 },
      { id: 'Q', kind: busKind(w), width: w, dir: 'out', side: 'right', pos: 2 },
      { id: 'CLR', kind: 'bit', width: 1, dir: 'in', side: 'bottom', pos: 3, doc: 'Clear (optional)' },
    ];
  },
};

const mux: PartDef = {
  type: 'mux',
  name: 'Multiplexer',
  category: 'blocks',
  blurb: 'A switch for signals: SEL picks which input reaches the output.',
  keywords: ['selector', 'switch', 'mux', 'choose'],
  power: 0,
  guide: 'mux',
  defaults: { width: 1, inputs: 2 },
  fields: [
    widthField(),
    {
      key: 'inputs',
      label: 'Inputs',
      type: 'select',
      options: [
        { value: 2, label: '2 inputs (1 select bit)' },
        { value: 4, label: '4 inputs (2 select bits)' },
      ],
      structural: true,
    },
  ],
  size: (p) => ({ w: 4, h: num(p, 'inputs', 2) === 4 ? 6 : 5 }),
  ports: (p) => {
    const w = num(p, 'width', 1);
    const n = num(p, 'inputs', 2) === 4 ? 4 : 2;
    const ins: PortDef[] = Array.from({ length: n }, (_, i) => ({
      id: `D${i}`,
      kind: busKind(w),
      width: w,
      dir: 'in',
      side: 'left',
      pos: n === 2 ? 1 + i * 2 : i + 1,
    }));
    return [
      ...ins,
      {
        id: 'SEL',
        kind: busKind(n === 4 ? 2 : 1),
        width: n === 4 ? 2 : 1,
        dir: 'in',
        side: 'bottom',
        pos: 2,
      },
      { id: 'Y', kind: busKind(w), width: w, dir: 'out', side: 'right', pos: 2 },
    ];
  },
};

const decoder: PartDef = {
  type: 'decoder',
  name: 'Decoder',
  category: 'blocks',
  blurb: 'Turns a binary number into one active output line. Great for address decoding.',
  keywords: ['demux', 'address decoder', 'one-hot', 'select'],
  power: 0,
  guide: 'decoder',
  defaults: { bits: 2 },
  fields: [
    {
      key: 'bits',
      label: 'Input bits',
      type: 'select',
      options: [
        { value: 1, label: '1 → 2 outputs' },
        { value: 2, label: '2 → 4 outputs' },
        { value: 3, label: '3 → 8 outputs' },
      ],
      structural: true,
    },
  ],
  size: (p) => ({ w: 5, h: (1 << num(p, 'bits', 2)) + 1 }),
  ports: (p) => {
    const n = Math.min(3, Math.max(1, num(p, 'bits', 2)));
    const outs: PortDef[] = Array.from({ length: 1 << n }, (_, i) => ({
      id: `Y${i}`,
      kind: 'bit',
      width: 1,
      dir: 'out',
      side: 'right',
      pos: i + 1,
    }));
    return [
      { id: 'A', kind: busKind(n), width: n, dir: 'in', side: 'left', pos: 1 },
      {
        id: 'EN',
        kind: 'bit',
        width: 1,
        dir: 'in',
        side: 'left',
        pos: 2,
        doc: 'Enable (optional, defaults to on)',
      },
      ...outs,
    ];
  },
};

const adder: PartDef = {
  type: 'adder',
  name: 'Adder',
  category: 'blocks',
  blurb: 'Adds two numbers. Width 1 is a full adder; chain them for more bits.',
  keywords: ['add', 'sum', 'carry', 'arithmetic', 'alu'],
  power: 0,
  guide: 'adder',
  defaults: { width: 1 },
  fields: [widthField()],
  size: fixed(5, 5),
  ports: (p) => {
    const w = num(p, 'width', 1);
    return [
      { id: 'A', kind: busKind(w), width: w, dir: 'in', side: 'left', pos: 1 },
      { id: 'B', kind: busKind(w), width: w, dir: 'in', side: 'left', pos: 3 },
      {
        id: 'CI',
        label: 'Cin',
        kind: 'bit',
        width: 1,
        dir: 'in',
        side: 'top',
        pos: 2,
        doc: 'Carry in (optional)',
      },
      { id: 'S', kind: busKind(w), width: w, dir: 'out', side: 'right', pos: 2 },
      { id: 'CO', label: 'Cout', kind: 'bit', width: 1, dir: 'out', side: 'bottom', pos: 2 },
    ];
  },
};

const counter: PartDef = {
  type: 'counter',
  name: 'Counter',
  category: 'blocks',
  blurb: 'Counts up by one on every rising clock edge.',
  keywords: ['count', 'increment', 'program counter', 'timer'],
  power: 0,
  guide: 'counter',
  defaults: { width: 4 },
  fields: [widthField(2, 8)],
  size: fixed(6, 5),
  ports: (p) => {
    const w = num(p, 'width', 4);
    return [
      {
        id: 'EN',
        kind: 'bit',
        width: 1,
        dir: 'in',
        side: 'left',
        pos: 1,
        doc: 'Enable (optional, defaults to on)',
      },
      { id: 'CLK', kind: 'clk', width: 1, dir: 'in', side: 'left', pos: 2 },
      { id: 'CLR', kind: 'bit', width: 1, dir: 'in', side: 'left', pos: 3, doc: 'Clear (optional)' },
      { id: 'Q', kind: busKind(w), width: w, dir: 'out', side: 'right', pos: 2 },
      {
        id: 'CO',
        label: 'CO',
        kind: 'bit',
        width: 1,
        dir: 'out',
        side: 'right',
        pos: 4,
        doc: 'Carry out: 1 when the count wraps',
      },
    ];
  },
};

const splitter: PartDef = {
  type: 'splitter',
  name: 'Splitter',
  category: 'blocks',
  blurb: 'Splits a bus into single bits, or joins bits into a bus.',
  keywords: ['bus', 'bits', 'join', 'merge', 'fan-out', 'ribbon'],
  power: 0,
  guide: 'splitter',
  defaults: { width: 4, mode: 'split' },
  fields: [
    widthField(2, 8),
    {
      key: 'mode',
      label: 'Direction',
      type: 'select',
      options: [
        { value: 'split', label: 'Split: bus → bits' },
        { value: 'join', label: 'Join: bits → bus' },
      ],
      structural: true,
    },
  ],
  size: (p) => ({ w: 3, h: num(p, 'width', 4) + 1 }),
  ports: (p) => {
    const w = num(p, 'width', 4);
    const split = p.mode !== 'join';
    return [
      { id: 'BUS', kind: 'bus', width: w, dir: split ? 'in' : 'out', side: split ? 'left' : 'right', pos: 1 },
      ...Array.from({ length: w }, (_, i) => ({
        id: `B${i}`,
        label: `${i}`,
        kind: 'bit' as const,
        width: 1,
        dir: (split ? 'out' : 'in') as PortDef['dir'],
        side: (split ? 'right' : 'left') as PortDef['side'],
        pos: i + 1,
      })),
    ];
  },
};

const bustap: PartDef = {
  type: 'bustap',
  name: 'Bus Tap',
  category: 'blocks',
  blurb: 'Listens to an address or data bus and splits its value into 8 logic bits.',
  keywords: ['probe', 'snoop', 'address decoder', 'bridge'],
  power: 0,
  guide: 'bustap',
  defaults: {},
  fields: [],
  size: fixed(4, 9),
  ports: () => [
    {
      id: 'BUS',
      kind: 'tap',
      width: 8,
      dir: 'in',
      side: 'left',
      pos: 1,
      doc: 'Connect to an address or data bus',
    },
    ...bitRow('B', 8, 'right', 'out', 'bit', 1, true),
  ],
};

// ------------------------------------------------------------------ tools

const junction: PartDef = {
  type: 'junction',
  name: 'Junction',
  category: 'tools',
  blurb: 'A solder dot where wires meet and branch.',
  keywords: ['split', 'branch', 'dot', 'join'],
  power: 0,
  guide: 'wires',
  defaults: {},
  fields: [],
  size: () => ({ w: 0, h: 0 }),
  ports: () => [{ id: 'J', kind: 'any', width: 0, dir: 'io', side: 'left', pos: 0 }],
};

const pin: PartDef = {
  type: 'pin',
  name: 'Chip Pin',
  category: 'tools',
  blurb: 'Marks an input or output of a custom chip you are designing.',
  keywords: ['custom chip', 'interface', 'input', 'output'],
  power: 0,
  guide: 'custom-chips',
  defaults: { kind: 'bit', width: 1, dir: 'in', label: 'IN' },
  fields: [
    { key: 'label', label: 'Pin name', type: 'text' },
    {
      key: 'kind',
      label: 'Signal',
      type: 'select',
      options: [
        { value: 'bit', label: 'Logic bit' },
        { value: 'bus', label: 'Logic bus' },
        { value: 'clk', label: 'Clock' },
        { value: 'addr', label: 'Address bus' },
        { value: 'data', label: 'Data bus' },
        { value: 'ctrl', label: 'Control bus' },
        { value: 'pwr', label: 'Power' },
      ],
      structural: true,
    },
    widthField(1, 8),
    {
      key: 'dir',
      label: 'Direction',
      type: 'select',
      options: [
        { value: 'in', label: 'Input' },
        { value: 'out', label: 'Output' },
        { value: 'io', label: 'Both' },
      ],
      structural: true,
    },
  ],
  size: fixed(3, 2),
  ports: (p) => {
    const kind = (p.kind as PortKind) ?? 'bit';
    const width =
      kind === 'addr' || kind === 'data'
        ? 8
        : kind === 'bus'
          ? num(p, 'width', 2)
          : kind === 'pwr' || kind === 'ctrl'
            ? 0
            : 1;
    const dir = (p.dir as PortDef['dir']) ?? 'in';
    // An input pin feeds the inside of the chip, so its port faces right (and vice versa).
    return [
      {
        id: 'P',
        label: String(p.label ?? ''),
        kind,
        width,
        dir: dir === 'in' ? 'out' : dir === 'out' ? 'in' : 'io',
        side: dir === 'out' ? 'left' : 'right',
        pos: 1,
      },
    ];
  },
};

export const PART_DEFS: Record<string, PartDef> = Object.fromEntries(
  [
    cpu,
    clock,
    psu,
    rom,
    ram,
    leds,
    sevenseg,
    terminal,
    display,
    keyboard,
    switches,
    sound,
    storage,
    timer,
    irq,
    cache,
    ...logicGates,
    toggle,
    button,
    lamp,
    constant,
    hexdigit,
    dff,
    tff,
    jkff,
    srlatch,
    register,
    mux,
    decoder,
    adder,
    counter,
    splitter,
    bustap,
    junction,
    pin,
  ].map((d) => [d.type, d]),
);

/** Synthesised definition for a custom chip instance. */
export function chipPartDef(def: ChipDef): PartDef {
  return {
    type: 'chip',
    name: def.name,
    category: 'custom',
    blurb: def.description ?? 'A custom chip.',
    power: 0,
    guide: 'custom-chips',
    defaults: { def: def.id },
    fields: [],
    chip: def,
    size: () => ({ w: def.w, h: def.h }),
    ports: () =>
      def.pins.map((p) => ({
        id: p.id,
        label: p.label,
        kind: p.kind,
        width: p.width,
        dir: p.dir,
        side: p.side,
        pos: p.pos,
      })),
  };
}

/** Look up the definition for a part instance (custom chips resolve through `chips`). */
export function defOf(
  part: Pick<PartInstance, 'type' | 'props'>,
  chips: ChipDef[] = [],
): PartDef | undefined {
  if (part.type === 'chip') {
    const def = chips.find((c) => c.id === part.props.def);
    return def ? chipPartDef(def) : undefined;
  }
  return PART_DEFS[part.type];
}

export function partProps(part: Pick<PartInstance, 'type' | 'props'>, chips: ChipDef[] = []): Props {
  const def = defOf(part, chips);
  return def ? { ...def.defaults, ...part.props } : part.props;
}

export function partPorts(part: Pick<PartInstance, 'type' | 'props'>, chips: ChipDef[] = []): PortDef[] {
  const def = defOf(part, chips);
  return def ? def.ports(partProps(part, chips)) : [];
}

export function partSize(
  part: Pick<PartInstance, 'type' | 'props'>,
  chips: ChipDef[] = [],
): { w: number; h: number } {
  const def = defOf(part, chips);
  return def ? def.size(partProps(part, chips)) : { w: 4, h: 4 };
}

/** Grid-cell anchor of a port (where wires attach). */
export function portAnchor(part: PartInstance, port: PortDef, chips: ChipDef[] = []): [number, number] {
  const { w, h } = partSize(part, chips);
  switch (port.side) {
    case 'left':
      return [part.x, part.y + port.pos];
    case 'right':
      return [part.x + w, part.y + port.pos];
    case 'top':
      return [part.x + port.pos, part.y];
    case 'bottom':
      return [part.x + port.pos, part.y + h];
  }
}

/** Bus devices: number of registers / bytes they occupy. */
export function busSize(type: string, props: Props): number {
  const def = PART_DEFS[type];
  if (def?.registers) return def.registers.length;
  if (type === 'ram' || type === 'rom' || type === 'cache')
    return Math.max(1, Math.min(256, num(props, 'size', 1)));
  return 0;
}

export const BUS_DEVICE_TYPES = new Set([
  'rom',
  'ram',
  'leds',
  'sevenseg',
  'terminal',
  'display',
  'keyboard',
  'switches',
  'sound',
  'storage',
  'timer',
  'irq',
  'cache',
]);
