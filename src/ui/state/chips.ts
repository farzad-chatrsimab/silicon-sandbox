/**
 * Custom chips in the editor: packaging a group of parts into a chip (with a pin for each
 * wire that leaves the group), unpacking a chip back into its parts, and finding which
 * other designs a design needs.
 *
 * Pure functions: they look at a board and return a plan or a command to run.
 */
import {
  boardIds,
  compileBoard,
  defOf,
  nextId,
  partProps,
  type Board,
  type ChipDef,
  type ChipPinDef,
  type PartInstance,
  type PortDef,
  type PortDir,
  type PortKind,
  type Side,
  type WireEnd,
  type WireInstance,
} from '../../engine';
import { BoardLayout } from '../board/geometry';
import { AddChipDefs, AddItems, Batch, RemoveItems, type Command } from './commands';

/** A pin the new chip will have. */
export interface PinPlan {
  label: string;
  kind: PortKind;
  width: number;
  dir: PortDir;
  side: Side;
  /** Ends inside the group the pin feeds (or is fed by). */
  inner: WireEnd[];
  /** Ends outside the group that get wired to the chip instead. */
  outer: WireEnd[];
  /** A `pin` part already inside the group that this pin uses. */
  pinPart?: string;
  /** Where along its side (smaller first). */
  order: number;
}

export interface ChipLookOptions {
  name: string;
  description?: string;
  color: number;
  icon: string[];
}

/** Parts that are only wiring (they never decide what kind a pin is). */
const WIRING = new Set(['junction', 'pin']);
const MAX_LABEL = 6;
/** Bit widths and kinds a chip pin can carry. */
const PIN_KINDS: PortKind[] = ['bit', 'bus', 'clk', 'addr', 'data', 'ctrl', 'pwr'];

const keyOf = (e: WireEnd) => `${e.part}:${e.port}`;
const sameEnd = (a: WireEnd, b: WireEnd) => a.part === b.part && a.port === b.port;

function portOf(board: Board, end: WireEnd): { part: PartInstance; port: PortDef } | null {
  const part = board.parts.find((p) => p.id === end.part);
  if (!part) return null;
  const def = defOf(part, board.chips);
  const port = def?.ports(partProps(part, board.chips)).find((q) => q.id === end.port);
  return port ? { part, port } : null;
}

/** A tidy pin name: `A`, `SUM`, `CLK`… */
function cleanLabel(s: string): string {
  return s
    .replace(/[^\w ]+/g, '')
    .trim()
    .toUpperCase()
    .slice(0, MAX_LABEL);
}

/**
 * Work out the pins a chip made from `partIds` would need: one for each net that has
 * wires leaving the group, plus one for each `pin` part inside it.
 */
export function planPins(board: Board, partIds: Iterable<string>): PinPlan[] {
  const sel = new Set(partIds);
  const compiled = compileBoard(board);
  const layout = new BoardLayout(board, 'auto');
  const bounds = groupBounds(board, sel);
  const cx = bounds ? bounds.x + bounds.w / 2 : 0;

  // Explicit pin parts inside the group, by the net they sit on.
  const byNet = new Map<string, PinPlan>();
  const pins: PinPlan[] = [];
  for (const p of board.parts) {
    if (!sel.has(p.id) || p.type !== 'pin') continue;
    const props = partProps(p, board.chips);
    const dir = props.dir === 'out' ? 'out' : props.dir === 'io' ? 'io' : 'in';
    const kind = PIN_KINDS.includes(props.kind as PortKind) ? (props.kind as PortKind) : 'bit';
    const port = defOf(p, board.chips)?.ports(props)[0];
    const plan: PinPlan = {
      label: cleanLabel(String(props.label ?? '')) || (dir === 'out' ? 'OUT' : 'IN'),
      kind,
      width: port?.width ?? 1,
      dir,
      side: dir === 'out' ? 'right' : kind === 'pwr' ? 'top' : 'left',
      inner: [],
      outer: [],
      pinPart: p.id,
      order: p.y * 1000 + p.x,
    };
    pins.push(plan);
    const net = compiled.portNet[`${p.id}:P`];
    if (net !== undefined) byNet.set(`n${net}`, plan);
  }

  // Every wire with one end inside the group and one outside.
  for (const w of board.wires) {
    const aIn = sel.has(w.a.part);
    if (aIn === sel.has(w.b.part)) continue;
    const inner = aIn ? w.a : w.b;
    const outer = aIn ? w.b : w.a;
    const net = compiled.portNet[keyOf(inner)];
    const key = net === undefined ? `k${keyOf(inner)}` : `n${net}`;
    let plan = byNet.get(key);
    if (!plan) {
      plan = newPin(board, compiled.nets[net ?? -1]?.ports ?? [keyOf(inner)], sel, inner, outer, layout, cx);
      byNet.set(key, plan);
      pins.push(plan);
    }
    if (plan.pinPart) {
      // Already a pin part inside: wire the outside straight to the chip.
    } else if (!plan.inner.some((e) => sameEnd(e, inner))) plan.inner.push({ ...inner });
    if (!plan.outer.some((e) => sameEnd(e, outer))) plan.outer.push({ ...outer });
  }

  // Names: unique, and short enough to draw.
  const used = new Set<string>();
  const counters = { in: 0, out: 0, io: 0 };
  for (const p of pins) {
    let label = p.label;
    if (!label || used.has(label)) {
      const base = p.dir === 'out' ? 'OUT' : p.dir === 'io' ? 'IO' : 'IN';
      do label = `${base}${++counters[p.dir]}`;
      while (used.has(label));
    }
    used.add(label);
    p.label = label;
  }
  pins.sort((a, b) => a.order - b.order);
  return pins;
}

/** A pin for a net that crosses the edge of the group. */
function newPin(
  board: Board,
  netPorts: string[],
  sel: Set<string>,
  inner: WireEnd,
  outer: WireEnd,
  layout: BoardLayout,
  cx: number,
): PinPlan {
  // What the inside of the group does with this net decides the pin's kind and direction.
  const insidePorts: PortDef[] = [];
  for (const key of netPorts) {
    const [part, port] = key.split(':') as [string, string];
    if (!sel.has(part)) continue;
    const p = board.parts.find((q) => q.id === part);
    if (!p || WIRING.has(p.type)) continue;
    const found = portOf(board, { part, port });
    if (found) insidePorts.push(found.port);
  }
  const outside = portOf(board, outer)?.port;
  const typed = insidePorts.find((q) => PIN_KINDS.includes(q.kind)) ?? outside;
  const kind: PortKind = typed && PIN_KINDS.includes(typed.kind) ? typed.kind : 'bit';
  const width = Math.max(1, ...insidePorts.map((q) => q.width), outside?.width ?? 1);
  const dir: PortDir =
    kind === 'pwr'
      ? 'in'
      : insidePorts.some((q) => q.dir === 'out')
        ? 'out'
        : insidePorts.some((q) => q.dir === 'io')
          ? 'io'
          : 'in';
  const tip = layout.port(outer.part, outer.port)?.tip ?? layout.port(inner.part, inner.port)?.tip;
  const side: Side =
    kind === 'pwr'
      ? 'top'
      : dir === 'in'
        ? 'left'
        : dir === 'out'
          ? 'right'
          : tip && tip.x < cx
            ? 'left'
            : 'right';
  // Name it after a labelled part outside (a switch called "A"), else after the pin inside.
  const outerPart = board.parts.find((p) => p.id === outer.part);
  const innerPort = portOf(board, inner)?.port;
  const label =
    cleanLabel(outerPart?.label ?? '') ||
    (kind === 'pwr' ? 'PWR' : kind === 'clk' ? 'CLK' : cleanLabel(innerPort?.label ?? innerPort?.id ?? ''));
  return {
    label,
    kind,
    width: kind === 'addr' || kind === 'data' ? 8 : kind === 'pwr' || kind === 'ctrl' ? 0 : width,
    dir,
    side,
    inner: [],
    outer: [],
    order: tip ? (side === 'top' ? tip.x : tip.y) : 0,
  };
}

/** The cells a group of parts covers. */
function groupBounds(board: Board, sel: Set<string>): { x: number; y: number; w: number; h: number } | null {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const p of board.parts) {
    if (!sel.has(p.id)) continue;
    const def = defOf(p, board.chips);
    const size = def?.size(partProps(p, board.chips)) ?? { w: 1, h: 1 };
    x0 = Math.min(x0, p.x);
    y0 = Math.min(y0, p.y);
    x1 = Math.max(x1, p.x + size.w);
    y1 = Math.max(y1, p.y + size.h);
  }
  return x0 === Infinity ? null : { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

/** A new chip id nobody else uses (designs travel between boards, so it is random). */
export function newChipId(taken: Iterable<string> = []): string {
  const used = new Set(taken);
  for (;;) {
    const bytes = new Uint8Array(5);
    if (typeof crypto !== 'undefined' && crypto.getRandomValues) crypto.getRandomValues(bytes);
    else for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
    const id = 'chip-' + [...bytes].map((b) => b.toString(36).padStart(2, '0')).join('');
    if (!used.has(id)) return id;
  }
}

/** Chip size and pin positions for a list of pins. */
export function chipOutline(
  name: string,
  pins: Pick<PinPlan, 'side'>[],
): { w: number; h: number; pos: number[] } {
  const count = { left: 0, right: 0, top: 0, bottom: 0 };
  const pos = pins.map((p) => 1 + 2 * count[p.side]++);
  const tall = Math.max(count.left, count.right);
  const wide = Math.max(count.top, count.bottom);
  // The name is drawn in 4-pixel letters with a margin: 8 pixels to a cell.
  const nameCells = Math.ceil((Math.min(name.length, 14) * 4 + 14) / 8);
  return {
    w: Math.min(20, Math.max(4, 2 * wide + 1, nameCells)),
    h: Math.min(40, Math.max(3, 2 * tall + 1)),
    pos,
  };
}

/**
 * Package parts `partIds` into a new custom chip: the parts move inside it, a chip takes
 * their place, and every wire that left the group now goes to one of the chip's pins.
 */
export function packageParts(
  board: Board,
  partIds: string[],
  pins: PinPlan[],
  look: ChipLookOptions,
  chipId = newChipId(board.chips.map((c) => c.id)),
): { cmd: Command; def: ChipDef; instance: string } | null {
  const sel = new Set(partIds);
  const bounds = groupBounds(board, sel);
  if (!bounds) return null;
  const parts = board.parts.filter((p) => sel.has(p.id));
  const innerWires = board.wires.filter((w) => sel.has(w.a.part) && sel.has(w.b.part));

  // Inside the chip: the parts keep their arrangement, with room on the left for input pins.
  const pinsLeft = pins.filter((p) => !p.pinPart && p.side !== 'right');
  const pinsRight = pins.filter((p) => !p.pinPart && p.side === 'right');
  const dx = 6 - bounds.x;
  const dy = 2 - bounds.y;
  const innerIds = new Set(parts.map((p) => p.id));
  const innerParts: PartInstance[] = parts.map((p) => ({
    ...p,
    x: p.x + dx,
    y: p.y + dy,
    props: { ...p.props },
  }));
  const wires: WireInstance[] = innerWires.map((w) => ({
    ...w,
    a: { ...w.a },
    b: { ...w.b },
    ...(w.path ? { path: w.path.map(([x, y]) => [x + dx, y + dy] as [number, number]) } : {}),
  }));
  const wireIds = new Set(wires.map((w) => w.id));
  const take = (pool: Set<string>, prefix: string) => {
    const id = nextId(pool, prefix);
    pool.add(id);
    return id;
  };

  const chipPins: ChipPinDef[] = [];
  const outline = chipOutline(look.name, pins);
  const portIds = new Set<string>();
  pins.forEach((pin, i) => {
    let inner = pin.pinPart;
    if (!inner) {
      // A new pin part at the edge of the circuit, wired to everything the pin feeds.
      inner = take(innerIds, 'pin');
      const column = pin.side === 'right' ? pinsRight : pinsLeft;
      const row = column.indexOf(pin);
      innerParts.push({
        id: inner,
        type: 'pin',
        x: pin.side === 'right' ? 6 + bounds.w + 3 : 0,
        y: 2 + row * 3,
        props: {
          label: pin.label,
          kind: pin.kind,
          dir: pin.dir,
          ...(pin.kind === 'bus' ? { width: pin.width } : {}),
        },
      });
      for (const end of pin.inner)
        wires.push({ id: take(wireIds, 'w'), a: { part: inner, port: 'P' }, b: { ...end } });
    }
    // Port ids: the label when it is a usable name, otherwise P1, P2…
    let id = /^[A-Z][A-Z0-9_]{0,11}$/.test(pin.label) ? pin.label : `P${i + 1}`;
    while (portIds.has(id)) id = `${id}_`;
    portIds.add(id);
    chipPins.push({
      id,
      label: pin.label,
      kind: pin.kind,
      width: pin.width,
      dir: pin.dir,
      side: pin.side,
      pos: outline.pos[i]!,
      inner,
    });
  });

  const def: ChipDef = {
    id: chipId,
    name: look.name.trim() || 'My chip',
    ...(look.description?.trim() ? { description: look.description.trim() } : {}),
    color: look.color,
    icon: look.icon,
    w: outline.w,
    h: outline.h,
    pins: chipPins,
    parts: innerParts,
    wires,
  };

  // On the board: the chip where the group was, wired to everything outside.
  const pool = new Set(boardIds(board));
  const instance: PartInstance = {
    id: take(pool, 'p'),
    type: 'chip',
    x: bounds.x,
    y: bounds.y,
    props: { def: chipId },
  };
  const outerWires: WireInstance[] = [];
  pins.forEach((pin, i) => {
    for (const end of pin.outer)
      outerWires.push({
        id: take(pool, 'w'),
        a: { part: instance.id, port: chipPins[i]!.id },
        b: { ...end },
      });
  });

  const label = `Make chip “${def.name}”`;
  const cmd = new Batch(label, [
    new AddChipDefs(label, [def]),
    new RemoveItems(label, board, { parts: partIds }),
    new AddItems(label, { parts: [instance], wires: outerWires, notes: [] }),
  ]);
  return { cmd, def, instance: instance.id };
}

/**
 * Unpack a chip on the board back into its parts: the reverse of packaging. Its pins
 * disappear and the wires that went to them are joined up with the wires outside.
 */
export function unpackChip(board: Board, partId: string): { cmd: Command; parts: string[] } | null {
  const chip = board.parts.find((p) => p.id === partId && p.type === 'chip');
  const def = chip ? board.chips.find((c) => c.id === chip.props.def) : undefined;
  if (!chip || !def) return null;
  const pool = new Set(boardIds(board));
  const take = (prefix: string) => {
    const id = nextId(pool, prefix);
    pool.add(id);
    return id;
  };
  const pinParts = new Set(def.pins.map((p) => p.inner));
  const minX = Math.min(...def.parts.filter((p) => !pinParts.has(p.id)).map((p) => p.x));
  const minY = Math.min(...def.parts.filter((p) => !pinParts.has(p.id)).map((p) => p.y));
  const dx = chip.x - (Number.isFinite(minX) ? minX : 0);
  const dy = chip.y - (Number.isFinite(minY) ? minY : 0);

  const ids = new Map<string, string>();
  const parts: PartInstance[] = [];
  for (const p of def.parts) {
    if (pinParts.has(p.id)) continue;
    const id = take('p');
    ids.set(p.id, id);
    parts.push({ ...p, id, x: p.x + dx, y: p.y + dy, props: { ...p.props } });
  }
  const wires: WireInstance[] = [];
  // Wires between ordinary parts inside.
  for (const w of def.wires) {
    const a = ids.get(w.a.part);
    const b = ids.get(w.b.part);
    if (!a || !b) continue;
    wires.push({
      id: take('w'),
      a: { part: a, port: w.a.port },
      b: { part: b, port: w.b.port },
      ...(w.path ? { path: w.path.map(([x, y]) => [x + dx, y + dy] as [number, number]) } : {}),
    });
  }
  // Each pin: join what it fed inside with what was wired to it outside.
  for (const pin of def.pins) {
    const inside: WireEnd[] = [];
    for (const w of def.wires) {
      const other = w.a.part === pin.inner ? w.b : w.b.part === pin.inner ? w.a : null;
      const id = other ? ids.get(other.part) : undefined;
      if (other && id) inside.push({ part: id, port: other.port });
    }
    const outside: WireEnd[] = [];
    for (const w of board.wires) {
      if (w.a.part === chip.id && w.a.port === pin.id) outside.push({ ...w.b });
      else if (w.b.part === chip.id && w.b.port === pin.id) outside.push({ ...w.a });
    }
    for (const o of outside) for (const i of inside) wires.push({ id: take('w'), a: { ...o }, b: { ...i } });
  }

  const label = `Unpack “${def.name}”`;
  const cmd = new Batch(label, [
    new RemoveItems(label, board, { parts: [chip.id] }),
    new AddItems(label, { parts, wires, notes: [] }),
  ]);
  return { cmd, parts: parts.map((p) => p.id) };
}

/** A design plus every design nested inside it (deepest last), looked up in `defs`. */
export function chipClosure(id: string, defs: readonly ChipDef[]): ChipDef[] {
  const out: ChipDef[] = [];
  const seen = new Set<string>();
  const visit = (cid: string) => {
    if (seen.has(cid)) return;
    seen.add(cid);
    const def = defs.find((d) => d.id === cid);
    if (!def) return;
    out.push(def);
    for (const p of def.parts) if (p.type === 'chip') visit(String(p.props.def ?? ''));
  };
  visit(id);
  return out;
}

/** The first copy of a design on the board (its flattened id), to show live values inside. */
export function findInstance(board: Board, chipId: string): string | null {
  const byId = new Map(board.chips.map((c) => [c.id, c]));
  const walk = (parts: PartInstance[], prefix: string, depth: number): string | null => {
    if (depth > 8) return null;
    for (const p of parts) {
      if (p.type !== 'chip') continue;
      const id = String(p.props.def ?? '');
      if (id === chipId) return prefix + p.id;
      const def = byId.get(id);
      const inner = def ? walk(def.parts, `${prefix}${p.id}/`, depth + 1) : null;
      if (inner) return inner;
    }
    return null;
  };
  return walk(board.parts, '', 0);
}

/** How many chips on the board (including inside other chips) use a design. */
export function countInstances(board: Board, chipId: string): number {
  const byId = new Map(board.chips.map((c) => [c.id, c]));
  const count = (parts: PartInstance[], depth: number): number => {
    if (depth > 8) return 0;
    let n = 0;
    for (const p of parts) {
      if (p.type !== 'chip') continue;
      const id = String(p.props.def ?? '');
      if (id === chipId) n++;
      const def = byId.get(id);
      if (def) n += count(def.parts, depth + 1);
    }
    return n;
  };
  return count(board.parts, 0);
}

/** What a chip pin part inside a design says about its pin. */
function pinFromPart(
  part: PartInstance,
  chips: ChipDef[],
): Pick<ChipPinDef, 'label' | 'kind' | 'width' | 'dir'> {
  const props = partProps(part, chips);
  const dir: PortDir = props.dir === 'out' ? 'out' : props.dir === 'io' ? 'io' : 'in';
  const kind = PIN_KINDS.includes(props.kind as PortKind) ? (props.kind as PortKind) : 'bit';
  const port = defOf(part, chips)?.ports(props)[0];
  return {
    label: cleanLabel(String(props.label ?? '')) || (dir === 'out' ? 'OUT' : 'IN'),
    kind,
    width: port?.width ?? 1,
    dir,
  };
}

/** A pin id: its label when that is a usable name, otherwise P1, P2… */
function pinId(label: string, index: number, taken: Set<string>): string {
  let id = /^[A-Z][A-Z0-9_]{0,11}$/.test(label) ? label : `P${index + 1}`;
  while (taken.has(id)) id = `${id}_`;
  taken.add(id);
  return id;
}

const pinShape = (pins: ChipPinDef[]) =>
  JSON.stringify(pins.map((p) => [p.id, p.label, p.kind, p.width, p.dir, p.side, p.inner]));

/**
 * A design's pins brought up to date with the chip pin parts inside it, after they were
 * added, removed or changed by editing the inside. Null when nothing changed.
 */
export function syncPins(def: ChipDef, chips: ChipDef[] = []): ChipDef | null {
  const pinParts = def.parts.filter((p) => p.type === 'pin');
  const known = new Set(def.pins.map((p) => p.inner));
  const taken = new Set<string>();
  const pins: ChipPinDef[] = [];
  for (const pin of def.pins) {
    const part = pinParts.find((p) => p.id === pin.inner);
    if (!part) continue;
    taken.add(pin.id);
    pins.push({ ...pin, ...pinFromPart(part, chips) });
  }
  for (const part of pinParts) {
    if (known.has(part.id)) continue;
    const info = pinFromPart(part, chips);
    const side: Side = info.kind === 'pwr' ? 'top' : info.dir === 'out' ? 'right' : 'left';
    pins.push({ id: pinId(info.label, pins.length, taken), ...info, side, pos: 0, inner: part.id });
  }
  if (pinShape(pins) === pinShape(def.pins)) return null;
  const outline = chipOutline(def.name, pins);
  pins.forEach((p, i) => (p.pos = outline.pos[i]!));
  return { ...def, w: outline.w, h: outline.h, pins };
}

/** A pin as the chip dialog edits it. */
export interface PinEdit {
  id: string;
  label: string;
  side: Side;
}

/**
 * A design with a new look: name, description, colour, icon, and pins renamed, moved to
 * other sides or put in another order (wires stay connected: pin ids never change).
 */
export function relookChip(def: ChipDef, look: ChipLookOptions, edits: PinEdit[]): ChipDef {
  const byId = new Map(def.pins.map((p) => [p.id, p]));
  const pins: ChipPinDef[] = [];
  for (const e of edits) {
    const pin = byId.get(e.id);
    if (!pin) continue;
    byId.delete(e.id);
    pins.push({ ...pin, label: cleanLabel(e.label) || pin.label, side: e.side });
  }
  for (const pin of byId.values()) pins.push({ ...pin });
  const name = look.name.trim().slice(0, 40) || def.name;
  const outline = chipOutline(name, pins);
  pins.forEach((p, i) => (p.pos = outline.pos[i]!));
  // The pin parts inside carry the same names.
  const labels = new Map(pins.map((p) => [p.inner, p.label]));
  const parts = def.parts.map((p) =>
    p.type === 'pin' && labels.has(p.id) ? { ...p, props: { ...p.props, label: labels.get(p.id)! } } : p,
  );
  const description = look.description?.trim().slice(0, 400);
  const next: ChipDef = {
    id: def.id,
    name,
    ...(description ? { description } : {}),
    color: look.color,
    icon: [...look.icon],
    w: outline.w,
    h: outline.h,
    pins,
    parts,
    wires: def.wires,
  };
  if (def.notes?.length) next.notes = def.notes;
  return next;
}

/** A throwaway design that only shows what a chip would look like (the dialog preview). */
export function previewChip(
  look: ChipLookOptions,
  pins: Pick<ChipPinDef, 'label' | 'kind' | 'width' | 'dir' | 'side'>[],
): ChipDef {
  const name = look.name.trim() || 'My chip';
  const outline = chipOutline(name, pins);
  return {
    id: 'chip-preview',
    name,
    color: look.color,
    icon: look.icon,
    w: outline.w,
    h: outline.h,
    pins: pins.map((p, i) => ({
      id: `P${i + 1}`,
      label: p.label,
      kind: p.kind,
      width: p.width,
      dir: p.dir,
      side: p.side,
      pos: outline.pos[i]!,
      inner: '',
    })),
    parts: [],
    wires: [],
  };
}

/** A name for a new chip that no design on the board has yet. */
export function suggestChipName(chips: readonly ChipDef[]): string {
  const names = new Set(chips.map((c) => c.name.toLowerCase()));
  for (let n = 1; ; n++) {
    const name = `Chip ${n}`;
    if (!names.has(name.toLowerCase())) return name;
  }
}
