import {
  assemble,
  BoardBuilder,
  compileBoard,
  Cpu,
  encodeHex,
  Machine,
  type Board,
  type Props,
} from '../../../src/engine';

export interface ComputerIds {
  psu: string;
  clock: string;
  cpu: string;
  rom: string;
  ram: string;
  leds: string;
  switches: string;
  keyboard: string;
  sevenseg: string;
  terminal: string;
  display: string;
  timer: string;
  irq: string;
  sound: string;
}

export interface ComputerOptions {
  hz?: number;
  rom?: Props;
  ram?: Props;
  cpu?: Props;
  psu?: Props;
  /** Extra wiring after the standard computer is built. */
  extra?: (b: BoardBuilder, ids: ComputerIds) => void;
  /** Leave these parts out. */
  without?: (keyof ComputerIds)[];
}

/** Assemble a program, failing the test with readable errors if it doesn't assemble. */
export function program(source: string): string {
  const r = assemble(source);
  if (!r.ok) throw new Error(r.diagnostics.map((d) => `line ${d.line}: ${d.message}`).join('\n'));
  return encodeHex(r.image);
}

/** The standard SS-8 computer with every device on the buses. */
export function computerBoard(
  source: string,
  opts: ComputerOptions = {},
): { board: Board; ids: ComputerIds } {
  const b = new BoardBuilder('Test computer');
  const skip = new Set(opts.without ?? []);
  const ids = {} as ComputerIds;
  ids.psu = b.part('psu', 0, 0, { capacity: 40, ...opts.psu });
  ids.clock = b.part('clock', 0, 6, { hz: opts.hz ?? 1_000_000 });
  ids.cpu = b.part('cpu', 8, 0, { ...opts.cpu });
  if (!skip.has('rom')) ids.rom = b.part('rom', 24, 0, { data: source ? program(source) : '', ...opts.rom });
  if (!skip.has('ram')) ids.ram = b.part('ram', 34, 0, { ...opts.ram });
  const devices: [keyof ComputerIds, string, Props][] = [
    ['leds', 'leds', {}],
    ['switches', 'switches', {}],
    ['keyboard', 'keyboard', {}],
    ['sevenseg', 'sevenseg', {}],
    ['terminal', 'terminal', {}],
    ['display', 'display', {}],
    ['timer', 'timer', {}],
    ['irq', 'irq', {}],
    ['sound', 'sound', {}],
  ];
  let x = 44;
  for (const [key, type, props] of devices) {
    if (skip.has(key)) continue;
    ids[key] = b.part(type, x, 0, props);
    x += 16;
  }
  const memories = (['rom', 'ram'] as const).filter((k) => !skip.has(k)).map((k) => ids[k]);
  const busDevices = [...memories, ...devices.filter(([k]) => !skip.has(k)).map(([k]) => ids[k])];
  b.wire(ids.clock, 'CLK', ids.cpu, 'CLK');
  b.power(ids.psu, [ids.clock, ids.cpu, ...busDevices]);
  b.buses(ids.cpu, busDevices);
  opts.extra?.(b, ids);
  return { board: b.build(), ids };
}

export function computer(
  source: string,
  opts: ComputerOptions = {},
): { m: Machine; ids: ComputerIds; cpu: Cpu } {
  const { board, ids } = computerBoard(source, opts);
  const m = new Machine(compileBoard(board));
  return { m, ids, cpu: m.cpu(ids.cpu)! };
}

/** Run until the CPU halts (or a time limit in simulated seconds). */
export function runToHalt(m: Machine, cpu: Cpu, maxSeconds = 1): void {
  const slice = 100_000; // 100 µs
  for (let t = 0; t < maxSeconds * 1e9; t += slice) {
    m.runFor(slice);
    if (cpu.halted) return;
  }
  throw new Error(`CPU did not halt within ${maxSeconds}s (PC=${cpu.pc.toString(16)})`);
}

export function codes(m: Machine): string[] {
  return m.diagnostics.map((d) => d.code);
}
