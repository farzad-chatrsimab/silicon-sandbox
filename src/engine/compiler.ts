/**
 * The board compiler: turns what is drawn on the board into a machine description.
 *
 *   1. Custom chips are flattened (their insides become ordinary parts, ids `chip/part`).
 *   2. Wires and junctions are merged into *nets* (union-find over pins).
 *   3. Every net gets a kind (power, logic, address, data, control) and is type-checked.
 *   4. Each bus master (CPU, cache) gets an address decode table from the devices that
 *      share its address and control buses.
 *   5. Anything suspicious becomes a plain-language diagnostic.
 *
 * Compiling is pure and fast, so the editor re-runs it on every change (live validation).
 */
import type { Space } from './bus';
import { BUS_DEVICE_TYPES, busSize, chipPartDef, PART_DEFS, type PartDef } from './parts/defs';
import { propNum, propStr } from './runtime/base';
import type {
  Board,
  ChipDef,
  Diagnostic,
  PartInstance,
  PortDef,
  PortKind,
  Props,
  Severity,
  WireInstance,
} from './types';

export type NetKind = 'none' | 'pwr' | 'logic' | 'addr' | 'data' | 'ctrl' | 'invalid';

export interface CompiledPart {
  /** Flattened id: `part` on the board, `chip/part` inside a custom chip. */
  id: string;
  type: string;
  name: string;
  /** Properties merged with the part's defaults. */
  props: Props;
  ports: PortDef[];
  /** The board-level part this belongs to (itself, or the custom chip containing it). */
  top: string;
  def: PartDef;
}

export interface CompiledNet {
  index: number;
  kind: NetKind;
  /** Bits: 1–8 for logic, 8 for address/data, 0 otherwise. */
  width: number;
  /** `part:port` of every pin on the net (including chip pins and junctions). */
  ports: string[];
  /** Flattened ids of the wires that make up the net. */
  wires: string[];
}

export interface DecodeEntry {
  master: string;
  device: string;
  space: Space;
  base: number;
  size: number;
  dataNet: number;
  /** The device is an interrupt controller on this master's control bus. */
  irq: boolean;
}

export interface MasterInfo {
  id: string;
  addrNet: number;
  dataNet: number;
  ctrlNet: number;
}

export interface PowerNet {
  net: number;
  psus: string[];
  consumers: string[];
  load: number;
}

export interface CompiledBoard {
  parts: CompiledPart[];
  nets: CompiledNet[];
  /** `part:port` → net index (ports that are not wired are absent). */
  portNet: Record<string, number>;
  /** Wire id → net index. */
  wireNet: Record<string, number>;
  masters: MasterInfo[];
  decode: DecodeEntry[];
  power: PowerNet[];
  diagnostics: Diagnostic[];
  /** One wire in each loop of gates: the power-on nudge starts there (see `LogicSim.kick`). */
  loopSeeds: number[];
}

const MAX_CHIP_DEPTH = 8;
/** Inputs that work fine when left unwired. */
const OPTIONAL_INPUTS = new Set(['CLR', 'EN', 'CI', 'LD']);

const KIND_NAMES: Record<PortKind, string> = {
  pwr: 'power',
  clk: 'clock',
  bit: 'logic bit',
  bus: 'logic bus',
  addr: 'address bus',
  data: 'data bus',
  ctrl: 'control bus',
  tap: 'bus tap',
  any: 'junction',
};

type Group = 'pwr' | 'logic' | 'addr' | 'data' | 'ctrl' | 'tap';

function groupOf(kind: PortKind): Group | null {
  switch (kind) {
    case 'pwr':
      return 'pwr';
    case 'clk':
    case 'bit':
    case 'bus':
      return 'logic';
    case 'addr':
      return 'addr';
    case 'data':
      return 'data';
    case 'ctrl':
      return 'ctrl';
    case 'tap':
      return 'tap';
    default:
      return null;
  }
}

interface FlatPart {
  id: string;
  type: string;
  props: Props;
  name: string;
  top: string;
  ports: PortDef[];
  def: PartDef;
  /** Simulated (not a junction, chip pin or chip outline). */
  runtime: boolean;
}

interface FlatWire {
  id: string;
  a: string;
  b: string;
  top: string;
}

const hx = (v: number) => '0x' + (v & 0xff).toString(16).toUpperCase().padStart(2, '0');

export function compileBoard(board: Board): CompiledBoard {
  const diagnostics: Diagnostic[] = [];
  const diag = (
    code: string,
    severity: Severity,
    title: string,
    detail: string,
    parts: string[] = [],
    fix?: string,
    wires: string[] = [],
  ) => {
    diagnostics.push({
      code,
      severity,
      title,
      detail,
      fix,
      parts: [...new Set(parts)],
      wires: wires.length ? [...new Set(wires)] : undefined,
    });
  };

  // ---------------------------------------------------------------- 1. flatten
  const flat: FlatPart[] = [];
  const byId = new Map<string, FlatPart>();
  const wires: FlatWire[] = [];
  const links: [string, string][] = [];
  const chips = new Map<string, ChipDef>(board.chips.map((c) => [c.id, c]));

  const walk = (
    parts: PartInstance[],
    ws: WireInstance[],
    prefix: string,
    chipName: string,
    top: string | null,
    stack: string[],
  ) => {
    for (const p of parts) {
      const id = prefix + p.id;
      const owner = top ?? p.id;
      if (p.type === 'chip') {
        const defId = String(p.props.def ?? '');
        const def = chips.get(defId);
        if (!def) {
          diag(
            'missing-chip',
            'error',
            'Unknown custom chip',
            `The chip "${p.label ?? p.id}" uses a design that isn't in this board or your library, so it is empty.`,
            [owner],
            'Delete it, or import the board that contains its design.',
          );
          continue;
        }
        const pd = chipPartDef(def);
        const name = (chipName ? chipName + ' › ' : '') + (p.label || def.name);
        const outline: FlatPart = {
          id,
          type: 'chip',
          props: p.props,
          name,
          top: owner,
          ports: pd.ports({}),
          def: pd,
          runtime: false,
        };
        flat.push(outline);
        byId.set(id, outline);
        if (stack.includes(def.id)) {
          diag(
            'recursive-chip',
            'error',
            'A chip contains itself',
            `"${def.name}" has a copy of itself inside (maybe through another chip). That would be infinitely big, so its insides are ignored.`,
            [owner],
          );
          continue;
        }
        if (stack.length >= MAX_CHIP_DEPTH) {
          diag(
            'chip-too-deep',
            'error',
            'Chips nested too deeply',
            `Chips can contain chips up to ${MAX_CHIP_DEPTH} levels deep.`,
            [owner],
          );
          continue;
        }
        walk(def.parts, def.wires, id + '/', name, owner, [...stack, def.id]);
        for (const pin of def.pins) links.push([`${id}:${pin.id}`, `${id}/${pin.inner}:P`]);
        continue;
      }
      const def = PART_DEFS[p.type];
      if (!def) {
        diag(
          'unknown-part',
          'error',
          'Unknown part',
          `"${p.type}" isn't a part this version knows, so it was left out.`,
          [owner],
        );
        continue;
      }
      const props = { ...def.defaults, ...p.props };
      const fp: FlatPart = {
        id,
        type: p.type,
        props,
        name: (chipName ? chipName + ' › ' : '') + (p.label || def.name),
        top: owner,
        ports: def.ports(props),
        def,
        runtime: p.type !== 'junction' && p.type !== 'pin',
      };
      flat.push(fp);
      byId.set(id, fp);
    }
    for (const w of ws)
      wires.push({
        id: prefix + w.id,
        a: `${prefix}${w.a.part}:${w.a.port}`,
        b: `${prefix}${w.b.part}:${w.b.port}`,
        top: top ?? w.id,
      });
  };
  walk(board.parts, board.wires, '', '', null, []);

  const portDef = (key: string): { part: FlatPart; port: PortDef } | null => {
    const i = key.lastIndexOf(':');
    const part = byId.get(key.slice(0, i));
    if (!part) return null;
    const port = part.ports.find((q) => q.id === key.slice(i + 1));
    return port ? { part, port } : null;
  };
  const describe = (key: string): string => {
    const pd = portDef(key);
    if (!pd) return key;
    return `${pd.part.name}'s ${pd.port.label || pd.port.id}`;
  };

  // ---------------------------------------------------------------- 2. union-find
  const index = new Map<string, number>();
  const parent: number[] = [];
  const node = (key: string): number => {
    let i = index.get(key);
    if (i === undefined) {
      i = parent.length;
      index.set(key, i);
      parent.push(i);
    }
    return i;
  };
  const find = (i: number): number => {
    while (parent[i] !== i) {
      parent[i] = parent[parent[i]!]!;
      i = parent[i]!;
    }
    return i;
  };
  const union = (a: number, b: number) => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent[rb] = ra;
  };

  const goodWires: FlatWire[] = [];
  for (const w of wires) {
    const a = portDef(w.a);
    const b = portDef(w.b);
    if (!a || !b) {
      diag(
        'dangling-wire',
        'warning',
        'A wire is connected to nothing',
        `One end of a wire points at a pin that doesn't exist (${!a ? w.a : w.b}). It was ignored.`,
        [],
        'Delete the wire and draw it again.',
        [w.top],
      );
      continue;
    }
    if (w.a === w.b) continue;
    union(node(w.a), node(w.b));
    goodWires.push(w);
  }
  for (const [a, b] of links) {
    if (portDef(a) && portDef(b)) union(node(a), node(b));
  }

  // ---------------------------------------------------------------- 3. nets
  const rootNet = new Map<number, number>();
  const nets: CompiledNet[] = [];
  const netOf = (key: string): number => {
    const i = index.get(key);
    if (i === undefined) return -1;
    return rootNet.get(find(i)) ?? -1;
  };
  for (const w of goodWires) {
    const r = find(index.get(w.a)!);
    let n = rootNet.get(r);
    if (n === undefined) {
      n = nets.length;
      rootNet.set(r, n);
      nets.push({ index: n, kind: 'none', width: 0, ports: [], wires: [] });
    }
    nets[n]!.wires.push(w.id);
  }
  const portNet: Record<string, number> = {};
  for (const [key, i] of index) {
    const n = rootNet.get(find(i));
    if (n === undefined) continue;
    portNet[key] = n;
    nets[n]!.ports.push(key);
  }
  const wireNet: Record<string, number> = {};
  for (const n of nets) for (const w of n.wires) wireNet[w] = n.index;

  // Kinds and widths.
  for (const net of nets) {
    const groups = new Map<Group, string>();
    const widths = new Map<number, string>();
    for (const key of net.ports) {
      const pd = portDef(key);
      if (!pd) continue;
      const g = groupOf(pd.port.kind);
      if (!g) continue;
      if (!groups.has(g)) groups.set(g, key);
      if (g === 'logic' && !widths.has(pd.port.width)) widths.set(pd.port.width, key);
    }
    const tap = groups.get('tap');
    groups.delete('tap');
    const topWires = net.wires.filter((w) => !w.includes('/'));
    const topParts = net.ports.map((k) => portDef(k)?.part.top ?? '').filter(Boolean);
    if (groups.size === 0) {
      net.kind = 'none';
    } else if (groups.size > 1) {
      net.kind = 'invalid';
      const [[g1, k1], [g2, k2]] = [...groups.entries()] as [Group, string][];
      diag(
        'wire-mismatch',
        'error',
        `Wrong kind of connection: ${KIND_NAMES[portDef(k1)!.port.kind]} to ${KIND_NAMES[portDef(k2)!.port.kind]}`,
        `${describe(k1)} is wired to ${describe(k2)}. ${mismatchReason(g1!, g2!)}`,
        topParts,
        'Connect pins of the same kind: the wire colour shows what a pin carries.',
        topWires,
      );
    } else {
      const g = [...groups.keys()][0]!;
      if (g === 'logic') {
        if (widths.size > 1) {
          net.kind = 'invalid';
          const [[w1, k1], [w2, k2]] = [...widths.entries()] as [number, string][];
          diag(
            'width-mismatch',
            'error',
            `A ${w1}-bit pin is wired to a ${w2}-bit pin`,
            `${describe(k1)} carries ${w1} bit${w1 > 1 ? 's' : ''} but ${describe(k2)} carries ${w2}. Every pin on one wire must be the same width.`,
            topParts,
            'Use a Splitter to break a bus into single bits, or to join bits into a bus.',
            topWires,
          );
        } else {
          net.kind = 'logic';
          net.width = [...widths.keys()][0] ?? 1;
        }
      } else if (tap && g !== 'addr' && g !== 'data') {
        net.kind = 'invalid';
        diag(
          'tap-mismatch',
          'error',
          'A Bus Tap can only listen to an address or data bus',
          `${describe(tap)} is wired to a ${g === 'pwr' ? 'power' : 'control'} line.`,
          topParts,
          'Connect the tap to an ADDR or DATA bus.',
          topWires,
        );
      } else {
        net.kind = g as NetKind;
        net.width = g === 'addr' || g === 'data' ? 8 : 0;
      }
    }
  }

  // Logic net drivers.
  for (const net of nets) {
    if (net.kind !== 'logic') continue;
    const drivers: string[] = [];
    const inputs: string[] = [];
    for (const key of net.ports) {
      const pd = portDef(key);
      if (!pd || !pd.part.runtime) continue;
      if (pd.port.dir === 'out') drivers.push(key);
      else if (pd.port.dir === 'in') inputs.push(key);
      else drivers.push(key);
    }
    const topWires = net.wires.filter((w) => !w.includes('/'));
    const parts = net.ports.map((k) => portDef(k)?.part.top ?? '').filter(Boolean);
    if (drivers.length > 1) {
      diag(
        'multi-driver',
        'warning',
        'Two outputs are wired together',
        `${drivers.slice(0, 3).map(describe).join(' and ')} all drive the same wire. Whenever they disagree that's a short circuit, and the wire reads as unknown (?).`,
        parts,
        'Give each output its own wire, and combine signals with a gate instead.',
        topWires,
      );
    } else if (drivers.length === 0 && inputs.length > 0) {
      diag(
        'undriven',
        'info',
        'Nothing drives this wire',
        `${inputs.slice(0, 3).map(describe).join(' and ')} ${inputs.length > 1 ? 'are all inputs' : 'is an input'}, and no output is connected, so the wire floats (shown as ?).`,
        parts,
        'Connect an output (a switch, a gate, a constant…) to it.',
        topWires,
      );
    }
  }

  const net = (part: string, port: string): number => {
    const n = netOf(`${part}:${port}`);
    return n >= 0 && nets[n]!.kind !== 'invalid' && nets[n]!.kind !== 'none' ? n : -1;
  };
  const rawNet = (part: string, port: string): number => netOf(`${part}:${port}`);

  // ---------------------------------------------------------------- 4. parts
  const parts: CompiledPart[] = flat
    .filter((p) => p.runtime)
    .map((p) => ({
      id: p.id,
      type: p.type,
      name: p.name,
      props: p.props,
      ports: p.ports,
      top: p.top,
      def: p.def,
    }));

  // Unwired inputs of logic parts.
  for (const p of parts) {
    if (p.def.category !== 'logic' && p.def.category !== 'blocks') continue;
    const missing = p.ports.filter(
      (q) => q.dir === 'in' && !OPTIONAL_INPUTS.has(q.id) && rawNet(p.id, q.id) < 0 && q.kind !== 'tap',
    );
    if (p.type === 'splitter' && p.props.mode === 'join') continue;
    if (missing.length && missing.length < 9) {
      diag(
        'input-unwired',
        'info',
        `${p.name} has unconnected input${missing.length > 1 ? 's' : ''}`,
        `${missing.map((q) => q.label || q.id).join(', ')} ${missing.length > 1 ? 'are' : 'is'} not wired, so ${missing.length > 1 ? 'they float' : 'it floats'}: neither 0 nor 1 (shown as ?).`,
        [p.top],
        "Wire a switch, a constant or another part's output to it.",
      );
    }
    if (p.type === 'bustap' && rawNet(p.id, 'BUS') < 0) {
      diag(
        'tap-unwired',
        'info',
        'Bus Tap is not listening to anything',
        'Wire its BUS pin to an address or data bus.',
        [p.top],
      );
    }
  }

  // ---------------------------------------------------------------- 5. power
  const power: PowerNet[] = [];
  const powerByNet = new Map<number, PowerNet>();
  for (const p of parts) {
    if (p.type !== 'psu') continue;
    const n = net(p.id, 'PWR');
    if (n < 0) continue;
    let pn = powerByNet.get(n);
    if (!pn) {
      pn = { net: n, psus: [], consumers: [], load: 0 };
      powerByNet.set(n, pn);
      power.push(pn);
    }
    pn.psus.push(p.id);
  }
  for (const p of parts) {
    if (!p.def.power) continue;
    const n = net(p.id, 'PWR');
    const pn = n >= 0 ? powerByNet.get(n) : undefined;
    if (pn) {
      pn.consumers.push(p.id);
      pn.load += p.def.power;
    } else {
      diag(
        'no-power',
        'warning',
        `${p.name} has no power`,
        n < 0
          ? `${p.name} needs electricity to work, but its + pin isn't wired to a Power Supply. Unpowered chips are dead: they don't answer the bus.`
          : `${p.name}'s + pin is wired to other parts' power pins, but no Power Supply feeds that wire.`,
        [p.top],
        "Wire its + pin to a Power Supply's OUT pin.",
      );
    }
  }
  for (const pn of power) {
    const cap = pn.psus.reduce(
      (s, id) => s + propNum(parts.find((p) => p.id === id)!.props, 'capacity', 25),
      0,
    );
    if (pn.load > cap) {
      diag(
        'overload',
        pn.load > cap * 1.5 ? 'error' : 'warning',
        'Power supply overloaded',
        `The parts on this power line need ${pn.load} units but the supply gives ${cap}. ${
          pn.load > cap * 1.5
            ? 'That is so much that its overload protection will switch it off.'
            : 'The voltage will sag (a brownout) and bits will flip at random.'
        }`,
        [...pn.psus, ...pn.consumers].map((id) => parts.find((p) => p.id === id)!.top),
        'Use a bigger supply (Capacity), add a second supply on the same line, or remove parts.',
      );
    }
  }

  // ---------------------------------------------------------------- 6. clocks
  for (const p of parts) {
    if (p.type === 'cpu' && rawNet(p.id, 'CLK') < 0) {
      diag(
        'no-clock',
        'warning',
        `${p.name} has no clock`,
        `Without a clock ${p.name} never takes a step: every micro-step happens on a rising clock edge.`,
        [p.top],
        "Wire a Clock's OUT pin to the CPU's CLK pin.",
      );
    }
    if (p.type === 'timer' && rawNet(p.id, 'CLK') < 0) {
      diag(
        'timer-no-clock',
        'info',
        `${p.name} has nothing to count`,
        'The timer counts rising edges on its CLK pin, which is not wired.',
        [p.top],
        "Wire a Clock's OUT to the timer's CLK.",
      );
    }
  }

  // ---------------------------------------------------------------- 7. buses
  const masters: MasterInfo[] = [];
  for (const p of parts) {
    if (p.type === 'cpu')
      masters.push({ id: p.id, addrNet: net(p.id, 'A'), dataNet: net(p.id, 'D'), ctrlNet: net(p.id, 'C') });
    if (p.type === 'cache')
      masters.push({
        id: p.id,
        addrNet: net(p.id, 'A2'),
        dataNet: net(p.id, 'D2'),
        ctrlNet: net(p.id, 'C2'),
      });
  }
  const masterName = (id: string) => parts.find((p) => p.id === id)?.name ?? id;

  // Two masters sharing an address bus.
  for (let i = 0; i < masters.length; i++) {
    for (let j = i + 1; j < masters.length; j++) {
      const a = masters[i]!;
      const b = masters[j]!;
      if (a.addrNet >= 0 && a.addrNet === b.addrNet) {
        diag(
          'shared-bus',
          'warning',
          'Two bus masters share one bus',
          `${masterName(a.id)} and ${masterName(b.id)} both drive the same address bus. Real buses need an arbiter to take turns; here their requests will interleave unpredictably.`,
          [a.id, b.id].map((id) => parts.find((p) => p.id === id)!.top),
        );
      }
    }
  }

  const decode: DecodeEntry[] = [];
  const devices = parts.filter((p) => BUS_DEVICE_TYPES.has(p.type));
  for (const d of devices) {
    const a = net(d.id, 'A');
    const dn = net(d.id, 'D');
    const c = net(d.id, 'C');
    const base = propNum(d.props, 'base', 0, 0, 255);
    const size = busSize(d.type, d.props);
    const space: Space =
      d.type === 'cache' ? 'mem' : propStr(d.props, 'space', 'mem') === 'io' ? 'io' : 'mem';
    const wired = [a, dn, c].filter((n) => n >= 0).length;
    if (wired === 0) {
      diag(
        'device-unplugged',
        'info',
        `${d.name} isn't connected to a bus`,
        `${d.name} can only be reached through its A (address), D (data) and C (control) pins, and none of them are wired.`,
        [d.top],
        "Wire A, D and C to the CPU's ADDR, DATA and CTRL buses.",
      );
    } else if (wired < 3) {
      const missing = [a < 0 && 'A (address)', dn < 0 && 'D (data)', c < 0 && 'C (control)'].filter(Boolean);
      diag(
        'device-partly-wired',
        'warning',
        `${d.name} is only partly connected`,
        `Its ${missing.join(' and ')} pin${missing.length > 1 ? 's are' : ' is'} not wired. A device needs all three buses: the address says where, control says read or write, and data carries the byte.`,
        [d.top],
      );
    }
    if (base + size > 256) {
      diag(
        'range-overflow',
        'warning',
        `${d.name} runs past the end of the address space`,
        `It starts at ${hx(base)} and is ${size} bytes long, but addresses stop at 0xFF, so its last ${base + size - 256} byte(s) can never be reached.`,
        [d.top],
        'Lower its base address or its size.',
      );
    }
    let reached = false;
    for (const m of masters) {
      if (m.id === d.id) continue;
      const onAddr = a >= 0 && a === m.addrNet;
      const onCtrl = c >= 0 && c === m.ctrlNet;
      if (onAddr && onCtrl) {
        reached = true;
        decode.push({
          master: m.id,
          device: d.id,
          space,
          base,
          size: Math.min(size, 256 - base),
          dataNet: dn,
          irq: d.type === 'irq',
        });
        if (dn !== m.dataNet) {
          diag(
            'data-mismatch',
            'warning',
            `${d.name} is on a different data bus`,
            `${d.name} shares ${masterName(m.id)}'s address and control buses, but its D pin ${dn < 0 ? 'is not wired' : 'is on another wire'}. ${masterName(m.id)} will never receive its answers.`,
            [d.top, m.id],
            `Wire ${d.name}'s D pin to ${masterName(m.id)}'s data bus.`,
          );
        }
      } else if (onAddr !== onCtrl && (a >= 0 || c >= 0)) {
        diag(
          onAddr ? 'no-ctrl' : 'no-addr',
          'warning',
          `${d.name} hears only half of ${masterName(m.id)}'s requests`,
          onAddr
            ? `${d.name} sees the addresses on ${masterName(m.id)}'s address bus, but not the read/write strobes on its control bus, so it never knows when to answer.`
            : `${d.name} sees ${masterName(m.id)}'s read/write strobes, but not the addresses, so it can't tell which byte is wanted.`,
          [d.top, m.id],
          onAddr ? "Wire its C pin to the CPU's CTRL bus." : "Wire its A pin to the CPU's ADDR bus.",
        );
      }
    }
    if (!reached && (a >= 0 || c >= 0) && masters.length > 0 && wired === 3) {
      diag(
        'no-master',
        'info',
        `No CPU can reach ${d.name}`,
        `${d.name} is on a bus, but no CPU (or cache) drives that bus.`,
        [d.top],
      );
    }
  }

  // Cache loops would make a read go round in circles forever.
  const cacheIds = new Set(parts.filter((p) => p.type === 'cache').map((p) => p.id));
  const reaches = (from: string, target: string, seen = new Set<string>()): boolean => {
    if (from === target) return true;
    if (seen.has(from)) return false;
    seen.add(from);
    return decode.some((e) => e.master === from && cacheIds.has(e.device) && reaches(e.device, target, seen));
  };
  for (let i = decode.length - 1; i >= 0; i--) {
    const e = decode[i]!;
    if (cacheIds.has(e.master) && cacheIds.has(e.device) && reaches(e.device, e.master)) {
      decode.splice(i, 1);
      diag(
        'cache-loop',
        'error',
        'Caches wired in a loop',
        `${masterName(e.device)} sits on ${masterName(e.master)}'s slow bus and the other way round, so a miss would go round in circles. That connection is ignored.`,
        [e.master, e.device].map((id) => parts.find((p) => p.id === id)!.top),
      );
    }
  }

  // Address map checks per master.
  for (const m of masters) {
    for (const space of ['mem', 'io'] as Space[]) {
      const entries = decode.filter((e) => e.master === m.id && e.space === space);
      for (let i = 0; i < entries.length; i++) {
        for (let j = i + 1; j < entries.length; j++) {
          const p = entries[i]!;
          const q = entries[j]!;
          const lo = Math.max(p.base, q.base);
          const hi = Math.min(p.base + p.size, q.base + q.size) - 1;
          if (lo > hi) continue;
          const range = lo === hi ? hx(lo) : `${hx(lo)}–${hx(hi)}`;
          diag(
            'address-overlap',
            'warning',
            `${masterName(p.device)} and ${masterName(q.device)} overlap`,
            `Both answer ${space === 'io' ? 'port' : 'address'}${lo === hi ? '' : 'es'} ${range}. When ${masterName(m.id)} reads there, both drive the data bus at once: a bus conflict.`,
            [p.device, q.device].map((id) => parts.find((x) => x.id === id)!.top),
            'Change the base address of one of them (Inspector → Base address).',
          );
        }
      }
    }
    const cpu = parts.find((p) => p.id === m.id && p.type === 'cpu');
    if (cpu && m.addrNet >= 0 && m.ctrlNet >= 0) {
      const mem = decode.filter((e) => e.master === m.id && e.space === 'mem');
      const at = (addr: number) => mem.filter((e) => addr >= e.base && addr < e.base + e.size);
      const reset = propNum(cpu.props, 'resetPc', 0, 0, 255);
      if (at(reset).length === 0) {
        diag(
          'no-program',
          'warning',
          `Nothing at ${cpu.name}'s start address`,
          `After power-on ${cpu.name} fetches its first instruction from ${hx(reset)}, but no memory answers there, so it will read 0xFF from a floating bus.`,
          [cpu.top],
          'Put a ROM (with a program) at that address.',
        );
      }
      const top = propNum(cpu.props, 'stackTop', 0xf0, 0, 255);
      const slot = (top - 1) & 0xff;
      const under = at(slot).map((e) => parts.find((p) => p.id === e.device)!);
      if (!under.some((p) => p.type === 'ram' || p.type === 'cache')) {
        diag(
          'stack-nowhere',
          'info',
          `${cpu.name}'s stack has no RAM`,
          `The stack starts just below ${hx(top)}, but ${under.length ? `${under[0]!.name} lives there, not RAM` : 'no RAM answers there'}. PUSH, CALL and interrupts will lose their data.`,
          [cpu.top],
          'Put RAM under the stack, or change the CPU\'s "Stack top".',
        );
      }
    }
  }

  // ---------------------------------------------------------------- 8. CPU wiring
  for (const p of parts) {
    if (p.type !== 'cpu') continue;
    const missing = ['A', 'D', 'C'].filter((port) => rawNet(p.id, port) < 0);
    if (missing.length === 3) {
      diag(
        'cpu-unplugged',
        'warning',
        `${p.name} isn't connected to anything`,
        `${p.name} reaches memory and devices through its ADDR, DATA and CTRL buses, and none are wired. It will read 0xFF forever.`,
        [p.top],
        'Wire ADDR, DATA and CTRL to the matching pins of ROM, RAM and the other devices.',
      );
    }
  }

  return {
    parts,
    nets,
    portNet,
    wireNet,
    masters,
    decode,
    power,
    diagnostics,
    loopSeeds: findLoopSeeds(parts, portNet),
  };
}

/** Logic parts whose outputs follow their inputs directly, with nothing stored inside. */
const COMBINATIONAL = new Set([
  'and',
  'or',
  'not',
  'nand',
  'nor',
  'xor',
  'mux',
  'decoder',
  'adder',
  'splitter',
]);

/**
 * Feedback loops made only of gates (a NOT gate wired to itself, a ring oscillator, a latch
 * built from two NOR gates). Returns one wire per loop, using Tarjan's strongly-connected
 * components without recursion so huge boards can't overflow the stack.
 */
function findLoopSeeds(parts: CompiledPart[], portNet: Record<string, number>): number[] {
  const nodes = parts.filter((p) => COMBINATIONAL.has(p.type));
  const readers = new Map<number, number[]>();
  nodes.forEach((p, i) => {
    for (const port of p.ports) {
      const n = portNet[`${p.id}:${port.id}`];
      if (port.dir !== 'in' || n === undefined) continue;
      const list = readers.get(n);
      if (list) list.push(i);
      else readers.set(n, [i]);
    }
  });
  const outNets = nodes.map((p) =>
    p.ports
      .filter((port) => port.dir === 'out')
      .flatMap((port) => {
        const n = portNet[`${p.id}:${port.id}`];
        return n === undefined ? [] : [n];
      }),
  );
  const next = outNets.map((nets) => [...new Set(nets.flatMap((n) => readers.get(n) ?? []))]);

  const index = new Array<number>(nodes.length).fill(-1);
  const low = new Array<number>(nodes.length).fill(0);
  const onStack = new Array<boolean>(nodes.length).fill(false);
  const stack: number[] = [];
  const seeds: number[] = [];
  let counter = 0;
  for (let root = 0; root < nodes.length; root++) {
    if (index[root] !== -1) continue;
    const work: [number, number][] = [[root, 0]];
    index[root] = low[root] = counter++;
    stack.push(root);
    onStack[root] = true;
    while (work.length) {
      const frame = work[work.length - 1]!;
      const [v, i] = frame;
      if (i < next[v]!.length) {
        frame[1]++;
        const w = next[v]![i]!;
        if (index[w] === -1) {
          index[w] = low[w] = counter++;
          stack.push(w);
          onStack[w] = true;
          work.push([w, 0]);
        } else if (onStack[w]) {
          low[v] = Math.min(low[v]!, index[w]!);
        }
        continue;
      }
      work.pop();
      if (work.length) {
        const parent = work[work.length - 1]![0];
        low[parent] = Math.min(low[parent]!, low[v]!);
      }
      if (low[v] !== index[v]) continue;
      const members: number[] = [];
      let w: number;
      do {
        w = stack.pop()!;
        onStack[w] = false;
        members.push(w);
      } while (w !== v);
      const inLoop = new Set(members);
      if (members.length === 1 && !next[v]!.includes(v)) continue;
      // The first part (board order) in the loop, and its first output that stays in the loop.
      const first = Math.min(...members);
      const seed = outNets[first]!.find((n) => (readers.get(n) ?? []).some((r) => inLoop.has(r)));
      if (seed !== undefined) seeds.push(seed);
    }
  }
  return seeds.sort((a, b) => a - b);
}

function mismatchReason(a: Group, b: Group): string {
  const s = new Set([a, b]);
  if (s.has('pwr')) return 'Power pins only connect to other power pins: a power line is not a signal.';
  if (s.has('addr') && s.has('data')) {
    return 'Addresses and data travel on separate buses: the address says where, the data says what.';
  }
  if (s.has('logic')) {
    return 'Logic wires carry single bits between gates, while the system buses are 8-bit highways run by the CPU. Use a Bus Tap to look at a bus from logic.';
  }
  if (s.has('ctrl'))
    return 'The control bus carries the read and write strobes, and only connects to other C pins.';
  return 'These pins carry different kinds of signals.';
}
