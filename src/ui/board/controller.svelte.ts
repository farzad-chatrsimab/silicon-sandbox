/**
 * Everything the pointer and keyboard can do on the board: select, drag, rubber-band,
 * draw wires (with bends, branching off other wires), place parts from the drawer, pan,
 * zoom, pinch, and the editing shortcuts. A small state machine; all edits go through
 * commands so they can be undone.
 */
import { sfx } from '../../audio/sfx';
import { BOARD_FORMAT, defOf, type ChipDef, type PortKind, type Props } from '../../engine';
import { AddChipDefs, Batch, MoveItems, SetProps, UpdateNote, type Command } from '../state/commands';
import { getClip, setClip } from '../state/clipboard';
import { doc, NO_SELECTION, selectionOf, selectionSize, type Selection } from '../state/doc.svelte';
import {
  addNote,
  connect,
  copyItems,
  pasteItems,
  placePart,
  remove,
  snapToRoute,
  splitWire,
} from '../state/edits';
import { toast } from '../state/toast.svelte';
import { Camera, DEFAULT_ZOOM } from './camera';
import {
  BoardLayout,
  cellAt,
  contains,
  hitTest,
  intersects,
  itemsInRect,
  routeWire,
  type Hit,
  type PartLayout,
  type PortLayout,
  type Pt,
  type Rect,
} from './geometry';
import { minimapFrame, minimapRect, type Overlay, type WireLook } from './render';

/** Parts you can operate with a click (instead of only selecting them). */
export const INTERACTIVE = new Set(['toggle', 'button', 'switches', 'keyboard', 'clock']);
/** Interactive parts that act while the pointer is held down (push buttons). */
const MOMENTARY = new Set(['button', 'clock']);

const DRAG_THRESHOLD = 4;

type Mode =
  | { kind: 'idle' }
  | { kind: 'press'; screen: Pt; world: Pt; hit: Hit; shift: boolean; interacted: boolean }
  | { kind: 'pan'; last: Pt }
  | {
      kind: 'drag';
      start: Pt;
      parts: string[];
      notes: string[];
      dx: number;
      dy: number;
      preview: MoveItems | null;
    }
  | { kind: 'rubber'; start: Pt; end: Pt; add: boolean; base: Selection }
  | { kind: 'wire'; from: PortLayout; bends: Pt[]; cursor: Pt; sticky: boolean; moved: boolean }
  | {
      kind: 'place';
      type: string;
      props: Props;
      label?: string;
      at: Pt | null;
      dragging: boolean;
      moved: boolean;
      /** Chip designs from the library that the board doesn't have yet. */
      chips: ChipDef[];
    }
  | { kind: 'resize'; note: string; w: number; h: number; start: Pt }
  | { kind: 'minimap' }
  | { kind: 'pinch' };

export interface ControllerHooks {
  /** Something changed that needs a new frame. */
  invalidate?(): void;
  /** A click on an interactive part (toggle, button, switch bank…). Return true if handled. */
  interact?(part: PartLayout, at: Pt, down: boolean): boolean;
  /** Double-click on a part. */
  inspect?(partId: string): void;
  /** Double-click on a note. */
  editNote?(noteId: string): void;
  /** Enter on the board with something selected: move the keyboard into the Inspector. */
  focusInspector?(): void;
  /** Esc with nothing to cancel or deselect: go up a zoom level. Return true if it did. */
  back?(): boolean;
  /** The probe tool touched a wire (or a pin) at `at`: pin a readout to `part:port` there. */
  probe?(partId: string, port: string, at: Pt): void;
}

/** What a click does: select and wire (normal), pin probes to wires, or cut wires. */
export type Tool = 'select' | 'probe' | 'cut';

interface PointerInfo {
  x: number;
  y: number;
  type: string;
}

/** Which signals may meet on one wire (junctions take anything). */
function group(kind: PortKind): string {
  if (kind === 'bit' || kind === 'clk' || kind === 'bus') return 'logic';
  return kind;
}

export function compatible(a: PortLayout, b: PortLayout): boolean {
  const ga = group(a.def.kind);
  const gb = group(b.def.kind);
  if (ga === 'any' || gb === 'any') return true;
  if (ga === 'tap' || gb === 'tap')
    return ['addr', 'data', 'ctrl', 'tap'].includes(ga) && ['addr', 'data', 'ctrl', 'tap'].includes(gb);
  if (ga !== gb) return false;
  return ga !== 'logic' || a.def.width === b.def.width || a.def.kind === 'clk' || b.def.kind === 'clk';
}

function lookOfKind(kind: PortKind, width: number): WireLook {
  switch (kind) {
    case 'addr':
    case 'data':
    case 'ctrl':
    case 'pwr':
    case 'clk':
      return kind;
    case 'bus':
      return 'bus';
    case 'bit':
      return width > 1 ? 'bus' : 'bit';
    default:
      return 'unknown';
  }
}

export class BoardController {
  readonly camera = new Camera();
  /** CSS size of the canvas. */
  width = 0;
  height = 0;
  overlay = $state.raw<Overlay>({});
  cursor = $state('default');
  /** Tooltip for the thing under the pointer. */
  tip = $state<{ x: number; y: number; text: string } | null>(null);
  /** What the pointer is over, for the status bar. */
  status = $state('');
  /** True while a part from the drawer follows the pointer. */
  placing = $state(false);
  wiring = $state(false);
  /** The camera's zoom (CSS pixels per cell), as reactive state for the toolbar. */
  zoomLevel = $state(DEFAULT_ZOOM);
  /** The tool in hand (P probe, K cut; Esc goes back to select). */
  tool = $state<Tool>('select');
  /** Set by the canvas: draw a new frame soon. */
  onFrame: (() => void) | null = null;
  /** Fit the board to the view as soon as the canvas knows its size. */
  pendingFit = true;
  /** Items to show once the canvas has a size (set by `showWhenReady`). */
  private pendingShow: { parts: string[]; notes: string[] } | null = null;

  private mode: Mode = { kind: 'idle' };
  private pointers = new Map<number, PointerInfo>();
  private pinchStart: { dist: number; mid: Pt; zoom: number; cam: Pt } | null = null;
  private lastPointer: Pt | null = null;
  private tipTimer: ReturnType<typeof setTimeout> | null = null;
  private space = false;
  private lastClick = { time: 0, x: 0, y: 0 };
  private wheelAcc = 0;
  private canvas: HTMLElement | null = null;

  constructor(private hooks: ControllerHooks) {}

  attach(el: HTMLElement): void {
    this.canvas = el;
  }

  get layout(): BoardLayout {
    return doc.layout;
  }

  private local(e: { clientX: number; clientY: number }): Pt {
    const r = this.canvas?.getBoundingClientRect();
    return { x: e.clientX - (r?.left ?? 0), y: e.clientY - (r?.top ?? 0) };
  }

  private world(p: Pt): Pt {
    return this.camera.toWorld(p.x, p.y);
  }

  /** Pick tolerance in cells: about 7 CSS pixels, at least 0.3 cells. */
  private get tolerance(): number {
    return Math.max(0.3, 7 / this.camera.zoom);
  }

  redraw(): void {
    if (this.zoomLevel !== this.camera.zoom) this.zoomLevel = this.camera.zoom;
    this.onFrame?.();
    this.hooks.invalidate?.();
  }

  private setOverlay(patch: Partial<Overlay>): void {
    this.overlay = { ...this.overlay, ...patch };
    this.redraw();
  }

  // ---------------------------------------------------------------- pointer

  pointerDown(e: PointerEvent): void {
    const p = this.local(e);
    this.pointers.set(e.pointerId, { x: p.x, y: p.y, type: e.pointerType });
    this.lastPointer = p;
    this.hideTip();

    if (this.pointers.size === 2) {
      this.startPinch();
      return;
    }
    if (this.pointers.size > 2) return;

    // The minimap jumps the view.
    const mini = minimapRect(this.width, this.height);
    if (this.miniVisible() && contains(mini, p)) {
      this.mode = { kind: 'minimap' };
      this.minimapJump(p);
      return;
    }

    const w = this.world(p);
    const m = this.mode;

    if (e.button === 1 || (e.button === 0 && this.space)) {
      this.mode = { kind: 'pan', last: p };
      this.cursor = 'grabbing';
      return;
    }
    if (e.button === 2) {
      if (m.kind === 'wire' || m.kind === 'place') this.cancel();
      return;
    }
    if (e.button !== 0) return;

    if (m.kind === 'place') {
      this.updateGhost(w);
      this.finishPlace(e.shiftKey);
      return;
    }
    if (m.kind === 'wire' && m.sticky) {
      this.stickyWireClick(w, p, e);
      return;
    }

    const hit = hitTest(this.layout, w, this.tolerance, this.camera.zoom >= 6);
    // Push buttons act while held; switches flip on click (so dragging one doesn't flip it).
    const interacted =
      hit.kind === 'part' &&
      !e.shiftKey &&
      MOMENTARY.has(hit.part.part.type) &&
      this.interact(hit.part, w, true);
    this.mode = { kind: 'press', screen: p, world: w, hit, shift: e.shiftKey, interacted };
  }

  pointerMove(e: PointerEvent): void {
    const p = this.local(e);
    const info = this.pointers.get(e.pointerId);
    if (info) {
      info.x = p.x;
      info.y = p.y;
    }
    this.lastPointer = p;
    if (this.mode.kind === 'pinch') {
      this.movePinch();
      return;
    }
    const w = this.world(p);
    const m = this.mode;
    switch (m.kind) {
      case 'idle':
        this.hover(w, p);
        return;
      case 'minimap':
        this.minimapJump(p);
        return;
      case 'pan':
        this.camera.panBy(p.x - m.last.x, p.y - m.last.y);
        m.last = p;
        this.redraw();
        return;
      case 'press':
        if (Math.hypot(p.x - m.screen.x, p.y - m.screen.y) >= DRAG_THRESHOLD) this.beginDrag(m, e);
        return;
      case 'drag':
        this.moveDrag(m, w);
        return;
      case 'rubber':
        m.end = w;
        this.updateRubber(m);
        return;
      case 'wire':
        m.cursor = w;
        m.moved = true;
        this.updateWirePreview(m);
        return;
      case 'place':
        m.moved = true;
        this.updateGhost(w);
        return;
      case 'resize': {
        const note = doc.target.notes.find((n) => n.id === m.note);
        if (!note) return;
        const nw = Math.max(4, Math.round(w.x - note.x));
        const nh = Math.max(2, Math.round(w.y - note.y));
        if (nw !== note.w || nh !== note.h)
          doc.run(new UpdateNote(note.id, { w: note.w, h: note.h }, { w: nw, h: nh }, 'Resize note'));
        this.redraw();
        return;
      }
    }
  }

  pointerUp(e: PointerEvent): void {
    this.pointers.delete(e.pointerId);
    const p = this.local(e);
    const w = this.world(p);
    const m = this.mode;
    if (m.kind === 'pinch') {
      if (this.pointers.size < 2) {
        this.pinchStart = null;
        this.mode = { kind: 'idle' };
      }
      return;
    }
    switch (m.kind) {
      case 'minimap':
        this.mode = { kind: 'idle' };
        return;
      case 'pan':
        this.mode = { kind: 'idle' };
        this.cursor = this.space ? 'grab' : 'default';
        return;
      case 'press':
        this.mode = { kind: 'idle' };
        this.click(m, e);
        return;
      case 'drag':
        this.endDrag(m);
        return;
      case 'rubber':
        this.mode = { kind: 'idle' };
        this.setOverlay({ rubber: null });
        return;
      case 'wire':
        if (!m.sticky) this.releaseWire(m, w, p);
        return;
      case 'place':
        if (m.dragging) {
          if (m.moved && this.inside(p)) this.finishPlace(false);
          else if (!m.moved)
            m.dragging = false; // a click on a drawer card: keep following
          else this.cancel();
        }
        return;
      case 'resize':
        doc.seal();
        this.mode = { kind: 'idle' };
        return;
    }
  }

  pointerLeave(): void {
    if (this.mode.kind === 'idle') {
      this.setOverlay({ hoverPart: null, hoverPort: null, hoverWire: null, hoverNote: null });
      this.hideTip();
    }
  }

  pointerCancel(e: PointerEvent): void {
    this.pointers.delete(e.pointerId);
    // Let go of a push button that was being held.
    if (this.mode.kind === 'press' && this.mode.interacted && this.mode.hit.kind === 'part')
      this.interact(this.mode.hit.part, this.mode.world, false);
    if (this.mode.kind === 'drag' && this.mode.preview) {
      this.mode.preview.revert(doc.target);
      doc.changed();
    }
    if (this.mode.kind !== 'place' && this.mode.kind !== 'wire') this.mode = { kind: 'idle' };
    this.setOverlay({ rubber: null });
  }

  /** Double-click: inspect a part, edit a note, or add a junction on a wire. */
  doubleClick(e: MouseEvent): void {
    const w = this.world(this.local(e));
    if (this.mode.kind !== 'idle') return;
    const hit = hitTest(this.layout, w, this.tolerance);
    if (hit.kind === 'part') this.hooks.inspect?.(hit.part.part.id);
    else if (hit.kind === 'note') this.hooks.editNote?.(hit.note.id);
    else if (hit.kind === 'wire') {
      const r = splitWire(doc.target, this.layout, hit.wire, hit.segment, hit.at);
      if (r) {
        doc.run(r.cmd);
        doc.selectIds({ parts: [r.junction] });
        sfx.play('connect');
      }
    }
  }

  wheel(e: WheelEvent): void {
    e.preventDefault();
    const p = this.local(e);
    const mouseWheel =
      e.deltaMode !== 0 || (Math.abs(e.deltaY) >= 40 && e.deltaX === 0 && Number.isInteger(e.deltaY));
    if (e.ctrlKey || e.metaKey || mouseWheel) {
      this.wheelAcc += e.deltaY * (e.deltaMode === 1 ? 33 : 1);
      const limit = e.ctrlKey && !mouseWheel ? 24 : 1;
      if (Math.abs(this.wheelAcc) >= limit) {
        this.camera.step(this.wheelAcc < 0 ? 1 : -1, p.x, p.y);
        this.wheelAcc = 0;
        this.redraw();
      }
    } else {
      this.camera.panBy(-e.deltaX, -e.deltaY);
      this.redraw();
    }
    if (this.mode.kind === 'place' || this.mode.kind === 'wire')
      this.pointerMove(e as unknown as PointerEvent);
  }

  // ---------------------------------------------------------------- hover

  private hover(w: Pt, p: Pt): void {
    const hit = hitTest(this.layout, w, this.tolerance, this.camera.zoom >= 6);
    const o = this.overlay;
    const hoverPort = hit.kind === 'port' ? hit.port : null;
    const hoverPart = hit.kind === 'part' ? hit.part.part.id : null;
    const hoverWire = hit.kind === 'wire' ? hit.wire.id : null;
    const hoverNote = hit.kind === 'note' ? hit.note.id : null;
    if (
      o.hoverPort !== hoverPort ||
      o.hoverPart !== hoverPart ||
      o.hoverWire !== hoverWire ||
      o.hoverNote !== hoverNote
    ) {
      this.setOverlay({ hoverPort, hoverPart, hoverWire, hoverNote });
      this.hideTip();
      if (this.tool === 'select') {
        const text = this.describe(hit);
        this.status = text;
        if (text && (hit.kind === 'port' || hit.kind === 'wire')) {
          this.tipTimer = setTimeout(() => (this.tip = { x: p.x, y: p.y, text }), 450);
        }
      }
    }
    if (this.tool !== 'select') {
      const target = hit.kind === 'wire' || (this.tool === 'probe' && hit.kind === 'port');
      this.cursor = this.space ? 'grab' : target ? 'crosshair' : 'default';
      return;
    }
    this.cursor = this.space
      ? 'grab'
      : hit.kind === 'port' || hit.kind === 'wire'
        ? 'crosshair'
        : hit.kind === 'note'
          ? hit.resize
            ? 'nwse-resize'
            : 'move'
          : hit.kind === 'part'
            ? INTERACTIVE.has(hit.part.part.type)
              ? 'pointer'
              : 'move'
            : 'default';
  }

  private describe(hit: Hit): string {
    switch (hit.kind) {
      case 'port': {
        const part = this.layout.parts.get(hit.port.partId);
        const name = part?.part.label || part?.def?.name || 'Part';
        const d = hit.port.def;
        if (part?.part.type === 'junction') return 'Junction: drag from here to branch the wire';
        return `${name} · ${d.label || d.id}${d.doc ? `: ${d.doc}` : ''}`;
      }
      case 'wire':
        return 'Wire · double-click to add a junction, or drag a wire onto it to branch';
      case 'part':
        return `${hit.part.part.label || hit.part.def?.name || hit.part.part.type}${INTERACTIVE.has(hit.part.part.type) ? ' · click to use it' : ''}`;
      case 'note':
        return 'Note · double-click to edit';
      default:
        return '';
    }
  }

  private hideTip(): void {
    if (this.tipTimer) clearTimeout(this.tipTimer);
    this.tipTimer = null;
    if (this.tip) this.tip = null;
  }

  // ---------------------------------------------------------------- click & drag

  private isSelected(hit: Hit): boolean {
    const s = doc.selection;
    if (hit.kind === 'part') return s.parts.has(hit.part.part.id);
    if (hit.kind === 'wire') return s.wires.has(hit.wire.id);
    if (hit.kind === 'note') return s.notes.has(hit.note.id);
    return false;
  }

  private interact(part: PartLayout, at: Pt, down: boolean): boolean {
    if (this.hooks.interact?.(part, at, down)) {
      this.redraw();
      return true;
    }
    // Without a running machine, toggles and switches still flip (their saved setting).
    if (!down) return false;
    const props = part.part.props;
    if (part.part.type === 'toggle') {
      doc.run(new SetProps(part.part.id, props, { ...props, on: !props.on }, 'Flip switch'));
      doc.seal();
      sfx.play('click');
      return true;
    }
    if (part.part.type === 'switches') {
      const bit = 7 - Math.floor(at.x - part.rect.x - 1);
      if (bit < 0 || bit > 7) return false;
      const v = typeof props.value === 'number' ? props.value : 0;
      doc.run(new SetProps(part.part.id, props, { ...props, value: v ^ (1 << bit) }, 'Flip switch'));
      doc.seal();
      sfx.play('click');
      return true;
    }
    return false;
  }

  private click(m: Extract<Mode, { kind: 'press' }>, e: PointerEvent): void {
    const hit = m.hit;
    // Detect double-clicks ourselves too (touch screens don't send dblclick).
    const now = performance.now();
    const dbl =
      now - this.lastClick.time < 350 &&
      Math.hypot(m.screen.x - this.lastClick.x, m.screen.y - this.lastClick.y) < 6;
    this.lastClick = { time: now, x: m.screen.x, y: m.screen.y };
    if (this.tool !== 'select' && this.useTool(hit, m.world)) return;
    if (m.interacted && hit.kind === 'part') {
      this.interact(hit.part, m.world, false);
      doc.selectIds({ parts: [hit.part.part.id] });
      return;
    }
    switch (hit.kind) {
      case 'port':
        this.startWire(hit.port, m.world, true);
        return;
      case 'part': {
        const id = hit.part.part.id;
        if (m.shift) {
          const s = doc.selection;
          const parts = new Set(s.parts);
          if (parts.has(id)) parts.delete(id);
          else parts.add(id);
          doc.select({ ...s, parts });
        } else {
          if (INTERACTIVE.has(hit.part.part.type) && !MOMENTARY.has(hit.part.part.type))
            this.interact(hit.part, m.world, true);
          doc.selectIds({ parts: [id] });
        }
        sfx.play('select');
        if (dbl && e.pointerType !== 'mouse') this.hooks.inspect?.(id);
        return;
      }
      case 'wire':
        if (m.shift) {
          const s = doc.selection;
          const wires = new Set(s.wires);
          if (wires.has(hit.wire.id)) wires.delete(hit.wire.id);
          else wires.add(hit.wire.id);
          doc.select({ ...s, wires });
        } else doc.selectIds({ wires: [hit.wire.id] });
        return;
      case 'note':
        if (m.shift) {
          const s = doc.selection;
          const notes = new Set(s.notes);
          if (notes.has(hit.note.id)) notes.delete(hit.note.id);
          else notes.add(hit.note.id);
          doc.select({ ...s, notes });
        } else doc.selectIds({ notes: [hit.note.id] });
        if (dbl) this.hooks.editNote?.(hit.note.id);
        return;
      default:
        if (!m.shift) doc.clearSelection();
    }
  }

  /** The probe or the scissors touched something. Returns true if it did anything. */
  private useTool(hit: Hit, at: Pt): boolean {
    if (this.tool === 'probe') {
      if (hit.kind === 'wire') {
        const route = doc.layout.route(hit.wire);
        const spot = route && route.length > hit.segment + 1 ? snapToRoute(route, hit.segment, at) : at;
        this.hooks.probe?.(hit.wire.a.part, hit.wire.a.port, spot);
        return true;
      }
      if (hit.kind === 'port') {
        this.hooks.probe?.(hit.port.partId, hit.port.def.id, hit.port.tip);
        return true;
      }
      return false;
    }
    if (this.tool === 'cut' && hit.kind === 'wire') {
      const cmd = remove(doc.target, { wires: [hit.wire.id] });
      if (!cmd) return false;
      doc.run(Object.assign(cmd, { label: 'Cut a wire' }));
      doc.seal();
      sfx.play('snip');
      this.status = 'Snip! The wire is cut. Undo (Ctrl+Z) joins it again.';
      return true;
    }
    return false;
  }

  setTool(tool: Tool): void {
    if (this.mode.kind === 'place' || this.mode.kind === 'wire') this.cancel();
    this.tool = this.tool === tool ? 'select' : tool;
    this.cursor = this.tool === 'select' ? 'default' : 'crosshair';
    this.status =
      this.tool === 'probe'
        ? 'Probe: click a wire or a pin to pin a live readout to it. Esc when done.'
        : this.tool === 'cut'
          ? 'Scissors: click a wire to cut it, even while the machine runs. Esc when done.'
          : '';
  }

  private beginDrag(m: Extract<Mode, { kind: 'press' }>, e: PointerEvent): void {
    const hit = m.hit;
    if (m.interacted && hit.kind === 'part') this.interact(hit.part, m.world, false);
    if (hit.kind === 'port') {
      this.startWire(hit.port, m.world, false);
      return;
    }
    if (hit.kind === 'note' && hit.resize && doc.selection.notes.has(hit.note.id)) {
      this.mode = { kind: 'resize', note: hit.note.id, w: hit.note.w, h: hit.note.h, start: m.world };
      return;
    }
    if (hit.kind === 'part' || hit.kind === 'note') {
      if (!this.isSelected(hit)) {
        if (hit.kind === 'part')
          doc.selectIds(
            m.shift
              ? { ...ids(doc.selection), parts: [...doc.selection.parts, hit.part.part.id] }
              : { parts: [hit.part.part.id] },
          );
        else
          doc.selectIds(
            m.shift
              ? { ...ids(doc.selection), notes: [...doc.selection.notes, hit.note.id] }
              : { notes: [hit.note.id] },
          );
      }
      const s = doc.selection;
      this.mode = {
        kind: 'drag',
        start: m.world,
        parts: [...s.parts],
        notes: [...s.notes],
        dx: 0,
        dy: 0,
        preview: null,
      };
      this.cursor = 'grabbing';
      return;
    }
    if (e.pointerType === 'touch') {
      this.mode = { kind: 'pan', last: this.local(e) };
      return;
    }
    this.mode = {
      kind: 'rubber',
      start: m.world,
      end: m.world,
      add: m.shift,
      base: m.shift ? doc.selection : NO_SELECTION,
    };
  }

  private moveDrag(m: Extract<Mode, { kind: 'drag' }>, w: Pt): void {
    const dx = Math.round(w.x - m.start.x);
    const dy = Math.round(w.y - m.start.y);
    if (dx === m.dx && dy === m.dy) return;
    // Preview the move on the real board (outside the undo history) so wires follow.
    m.preview?.revert(doc.target);
    m.preview = dx || dy ? new MoveItems(doc.target, m.parts, m.notes, dx, dy) : null;
    m.preview?.apply(doc.target);
    m.dx = dx;
    m.dy = dy;
    doc.version++;
    this.redraw();
  }

  private endDrag(m: Extract<Mode, { kind: 'drag' }>): void {
    this.mode = { kind: 'idle' };
    this.cursor = 'move';
    m.preview?.revert(doc.target);
    if (m.dx || m.dy) {
      doc.run(new MoveItems(doc.target, m.parts, m.notes, m.dx, m.dy));
      doc.seal();
      sfx.play('place');
    } else {
      doc.version++;
    }
    this.redraw();
  }

  private updateRubber(m: Extract<Mode, { kind: 'rubber' }>): void {
    const r = rectFrom(m.start, m.end);
    const found = itemsInRect(this.layout, r);
    const base = m.base;
    doc.select({
      parts: new Set([...base.parts, ...found.parts]),
      wires: new Set([...base.wires, ...found.wires]),
      notes: new Set([...base.notes, ...found.notes]),
    });
    this.setOverlay({ rubber: r });
  }

  // ---------------------------------------------------------------- wires

  /**
   * A wire being made without a mouse: started from a pin in the Inspector, finished by
   * picking a pin of another part there. Its first pin stays marked on the board.
   */
  keyWire = $state<{ part: string; port: string; name: string } | null>(null);

  private portLayout(part: string, port: string): PortLayout | null {
    return this.layout.parts.get(part)?.ports.find((q) => q.def.id === port) ?? null;
  }

  beginKeyWire(part: string, port: string, name: string): void {
    const at = this.portLayout(part, port);
    if (!at) return;
    this.keyWire = { part, port, name };
    this.status = `Wiring from ${name}: pick another part (click it, or [ and ]), press Enter, then choose a pin. Esc cancels.`;
    this.redraw();
    sfx.play('select');
    // Back to the board, where [ and ] pick the other part.
    this.canvas?.focus();
  }

  /** Where the keyboard wire's first pin is now (null when it isn't on the level shown). */
  keyWireAnchor(): PortLayout | null {
    return this.keyWire ? this.portLayout(this.keyWire.part, this.keyWire.port) : null;
  }

  /** Connect the keyboard wire's first pin to this one. Returns true if a wire was made. */
  finishKeyWire(part: string, port: string): boolean {
    const from = this.keyWire;
    if (!from) return false;
    const a = this.portLayout(from.part, from.port);
    const b = this.portLayout(part, port);
    if (!a || !b) {
      // The first pin's part went away (deleted, or the view moved into a chip).
      this.cancelKeyWire();
      return false;
    }
    const r = connect(doc.target, { part: from.part, port: from.port }, { part, port });
    if (!r) {
      toast(
        from.part === part && from.port === port
          ? 'A wire needs two different pins.'
          : 'Those two pins are already connected.',
        'info',
      );
      return false;
    }
    doc.run(r.cmd);
    doc.seal();
    if (!compatible(a, b))
      toast(
        'Those pins carry different kinds of signal. The board will explain what goes wrong.',
        'warn',
        5000,
      );
    sfx.play('connect');
    this.endKeyWire();
    return true;
  }

  cancelKeyWire(): void {
    if (!this.keyWire) return;
    this.endKeyWire();
    sfx.play('undo');
  }

  private endKeyWire(): void {
    this.keyWire = null;
    if (this.mode.kind === 'idle') this.status = '';
    this.redraw();
  }

  private startWire(from: PortLayout, cursor: Pt, sticky: boolean): void {
    this.mode = { kind: 'wire', from, bends: [], cursor, sticky, moved: false };
    this.wiring = true;
    this.cursor = 'crosshair';
    this.updateWirePreview(this.mode);
    if (sticky)
      this.status = 'Drawing a wire: click a pin to finish, click the board to add a bend, Esc to cancel';
  }

  private wireTarget(w: Pt, from: PortLayout): Hit {
    const hit = hitTest(this.layout, w, this.tolerance);
    if (hit.kind === 'port' && hit.port.key === from.key) return { kind: 'none' };
    if (hit.kind === 'part' && hit.part.part.type === 'junction')
      return { kind: 'port', port: hit.part.ports[0]! };
    return hit;
  }

  private updateWirePreview(m: Extract<Mode, { kind: 'wire' }>): void {
    const target = this.wireTarget(m.cursor, m.from);
    let end: PortLayout;
    let ok = true;
    if (target.kind === 'port') {
      end = target.port;
      ok = compatible(m.from, target.port);
    } else {
      const c =
        target.kind === 'wire'
          ? target.at
          : { x: Math.floor(m.cursor.x) + 0.5, y: Math.floor(m.cursor.y) + 0.5 };
      end = { key: '', partId: '', def: m.from.def, tip: c, base: c, normal: { x: 0, y: 0 } };
    }
    const path = m.bends.map((b) => [Math.floor(b.x), Math.floor(b.y)] as [number, number]);
    const points = routeWire(m.from, end, path, this.layout.wireStyle);
    this.setOverlay({
      wire: { points, look: lookOfKind(m.from.def.kind, m.from.def.width), ok },
      hoverPort: target.kind === 'port' ? target.port : null,
      hoverWire: target.kind === 'wire' ? target.wire.id : null,
    });
  }

  private finishWire(m: Extract<Mode, { kind: 'wire' }>, target: Hit): boolean {
    const path = m.bends.map((b) => [Math.floor(b.x), Math.floor(b.y)] as [number, number]);
    const from = { part: m.from.partId, port: m.from.def.id };
    if (target.kind === 'port') {
      const r = connect(doc.target, from, { part: target.port.partId, port: target.port.def.id }, path);
      if (!r) {
        toast('Those two pins are already connected.', 'info');
        return false;
      }
      doc.run(r.cmd);
      doc.seal();
      if (!compatible(m.from, target.port))
        toast(
          'Those pins carry different kinds of signal. The board will explain what goes wrong.',
          'warn',
          5000,
        );
      sfx.play('connect');
      return true;
    }
    if (target.kind === 'wire') {
      const r = splitWire(doc.target, this.layout, target.wire, target.segment, target.at, from, path);
      if (!r) return false;
      doc.run(r.cmd);
      doc.seal();
      sfx.play('connect');
      return true;
    }
    return false;
  }

  private releaseWire(m: Extract<Mode, { kind: 'wire' }>, w: Pt, p: Pt): void {
    const target = this.wireTarget(w, m.from);
    if (!m.moved || Math.hypot(w.x - m.from.tip.x, w.y - m.from.tip.y) < 0.7) {
      // A click on a pin: keep drawing, click by click.
      m.sticky = true;
      this.status = 'Drawing a wire: click a pin to finish, click the board to add a bend, Esc to cancel';
      return;
    }
    if (this.finishWire(m, target)) this.endWireMode();
    else if (target.kind === 'none' && this.inside(p)) {
      // Dropped on empty board: carry on from here, click by click.
      m.sticky = true;
      m.bends.push({ x: Math.floor(w.x) + 0.5, y: Math.floor(w.y) + 0.5 });
      this.updateWirePreview(m);
    } else this.endWireMode();
  }

  private stickyWireClick(w: Pt, p: Pt, e: PointerEvent): void {
    const m = this.mode;
    if (m.kind !== 'wire') return;
    const target = this.wireTarget(w, m.from);
    if (target.kind === 'port' || target.kind === 'wire') {
      if (this.finishWire(m, target)) this.endWireMode();
      return;
    }
    const now = performance.now();
    const dbl =
      now - this.lastClick.time < 350 && Math.hypot(p.x - this.lastClick.x, p.y - this.lastClick.y) < 6;
    this.lastClick = { time: now, x: p.x, y: p.y };
    const cell = { x: Math.floor(w.x) + 0.5, y: Math.floor(w.y) + 0.5 };
    if (dbl || e.detail >= 2) {
      // Double-click on empty board: end the wire in a new junction.
      m.bends.pop();
      const j = placePart(doc.target, 'junction', Math.floor(w.x), Math.floor(w.y));
      doc.run(j.cmd);
      const junction = this.layout.port(j.id, 'J');
      if (junction) this.finishWire(m, { kind: 'port', port: junction });
      this.endWireMode();
      return;
    }
    const last = m.bends[m.bends.length - 1];
    if (!last || last.x !== cell.x || last.y !== cell.y) m.bends.push(cell);
    this.updateWirePreview(m);
  }

  private endWireMode(): void {
    this.mode = { kind: 'idle' };
    this.wiring = false;
    this.status = '';
    this.setOverlay({ wire: null, hoverPort: null, hoverWire: null });
  }

  // ---------------------------------------------------------------- placing

  /** Start placing a part (from the drawer). `drag` = the pointer is held down. */
  beginPlace(type: string, props: Props = {}, label?: string, drag = false, chips: ChipDef[] = []): void {
    this.cancel();
    this.mode = { kind: 'place', type, props, label, at: null, dragging: drag, moved: false, chips };
    this.placing = true;
    this.cursor = 'copy';
    this.status = 'Click the board to place it (hold Shift to place several). Esc cancels.';
  }

  /** The drawer forwards pointer moves while dragging a card over the board. */
  placeMove(e: PointerEvent): void {
    const m = this.mode;
    if (m.kind !== 'place') return;
    const p = this.local(e);
    m.moved = true;
    if (this.inside(p)) this.updateGhost(this.world(p));
    else this.setOverlay({ ghost: null });
  }

  /** The drawer forwards the pointer release. */
  placeUp(e: PointerEvent): void {
    const m = this.mode;
    if (m.kind !== 'place' || !m.dragging) return;
    const p = this.local(e);
    if (m.moved && this.inside(p)) {
      this.updateGhost(this.world(p));
      this.finishPlace(false);
    } else if (!m.moved) m.dragging = false;
    else this.cancel();
  }

  /** Chip designs a part being placed can use: the board's, and any it brings along. */
  private placeChips(extra: ChipDef[] = []): ChipDef[] {
    const own = doc.target.chips;
    const more = extra.filter((c) => !own.some((o) => o.id === c.id));
    return more.length ? [...own, ...more] : own;
  }

  /** The command that places a part, adding any chip designs it needs first. */
  private withChips(cmd: Command, extra: ChipDef[]): Command {
    const missing = extra.filter((c) => !doc.target.chips.some((o) => o.id === c.id));
    return missing.length ? new Batch(cmd.label, [new AddChipDefs(cmd.label, missing), cmd]) : cmd;
  }

  private ghostLayout(
    type: string,
    props: Props,
    x: number,
    y: number,
    label?: string,
    extra: ChipDef[] = [],
  ): PartLayout | null {
    const part = { id: '__ghost__', type, x, y, props, ...(label ? { label } : {}) };
    const layout = new BoardLayout(
      {
        format: BOARD_FORMAT,
        version: 1,
        name: '',
        parts: [part],
        wires: [],
        notes: [],
        chips: this.placeChips(extra),
      },
      this.layout.wireStyle,
    );
    return layout.parts.get('__ghost__') ?? null;
  }

  private updateGhost(w: Pt): void {
    const m = this.mode;
    if (m.kind !== 'place') return;
    const def = defOf({ type: m.type, props: m.props }, this.placeChips(m.chips));
    const size = def ? def.size({ ...def.defaults, ...m.props }) : { w: 1, h: 1 };
    const x = Math.round(w.x - size.w / 2);
    const y = Math.round(w.y - size.h / 2);
    m.at = { x, y };
    const pl = this.ghostLayout(m.type, m.props, x, y, m.label, m.chips);
    if (!pl) return;
    this.setOverlay({ ghost: { pl, ok: this.free(pl.rect) } });
  }

  /** No other part under this rectangle. */
  private free(r: Rect): boolean {
    if (r.w === 0) return true;
    for (const p of this.layout.parts.values()) {
      if (p.part.type === 'junction') continue;
      if (intersects(r, p.rect)) return false;
    }
    return true;
  }

  private finishPlace(keep: boolean): void {
    const m = this.mode;
    if (m.kind !== 'place' || !m.at) return;
    const ghost = this.overlay.ghost;
    if (ghost && !ghost.ok) {
      sfx.play('error');
      this.status = "There's already a part there. Find an empty spot.";
      return;
    }
    const { cmd, id } = placePart(doc.target, m.type, m.at.x, m.at.y, m.props, m.label);
    doc.run(this.withChips(cmd, m.chips));
    doc.seal();
    doc.selectIds({ parts: [id] });
    sfx.play('place');
    if (keep) {
      m.dragging = false;
      this.updateGhost({ x: m.at.x + 0.5, y: m.at.y + 0.5 });
      return;
    }
    this.mode = { kind: 'idle' };
    this.placing = false;
    this.cursor = 'move';
    this.status = '';
    this.setOverlay({ ghost: null });
  }

  /** Place a part at the middle of the view (keyboard users, Enter in the drawer). */
  placeAtCenter(type: string, props: Props = {}, label?: string, chips: ChipDef[] = []): string | null {
    const c = this.camera.toWorld(this.width / 2, this.height / 2);
    const def = defOf({ type, props }, this.placeChips(chips));
    const size = def ? def.size({ ...def.defaults, ...props }) : { w: 1, h: 1 };
    let x = Math.round(c.x - size.w / 2);
    let y = Math.round(c.y - size.h / 2);
    // Step right until there is room.
    for (let i = 0; i < 40; i++) {
      const pl = this.ghostLayout(type, props, x, y, undefined, chips);
      if (pl && this.free(pl.rect)) break;
      x += 2;
      if (i % 10 === 9) {
        x -= 20;
        y += size.h + 1;
      }
    }
    const { cmd, id } = placePart(doc.target, type, x, y, props, label);
    doc.run(this.withChips(cmd, chips));
    doc.seal();
    doc.selectIds({ parts: [id] });
    sfx.play('place');
    this.redraw();
    return id;
  }

  // ---------------------------------------------------------------- keyboard

  /** Returns true if the key was handled. */
  keyDown(e: KeyboardEvent): boolean {
    const mod = e.ctrlKey || e.metaKey;
    const key = e.key;
    if (key === ' ' && !mod) {
      if (!this.space) {
        this.space = true;
        this.cursor = 'grab';
      }
      return true;
    }
    if (key === 'Escape') {
      if (this.mode.kind !== 'idle') this.cancel();
      else if (this.keyWire) this.cancelKeyWire();
      else if (this.tool !== 'select') this.setTool('select');
      else if (selectionSize(doc.selection)) doc.clearSelection();
      else return this.hooks.back?.() ?? false;
      return true;
    }
    if (mod) {
      switch (key.toLowerCase()) {
        case 'a':
          this.selectAll();
          return true;
        case 'c':
          return this.copy();
        case 'x':
          if (this.copy()) this.deleteSelection('Cut');
          return true;
        case 'v':
          this.paste();
          return true;
        case 'd':
          this.duplicate();
          return true;
      }
      return false;
    }
    switch (key) {
      case 'Enter':
        if (!selectionSize(doc.selection)) return false;
        this.hooks.focusInspector?.();
        return true;
      case 'Delete':
      case 'Backspace':
        this.deleteSelection();
        return true;
      case 'ArrowLeft':
      case 'ArrowRight':
      case 'ArrowUp':
      case 'ArrowDown': {
        const step = e.shiftKey ? 4 : 1;
        const dx = key === 'ArrowLeft' ? -step : key === 'ArrowRight' ? step : 0;
        const dy = key === 'ArrowUp' ? -step : key === 'ArrowDown' ? step : 0;
        const s = doc.selection;
        if (s.parts.size || s.notes.size) {
          doc.run(new MoveItems(doc.target, [...s.parts], [...s.notes], dx, dy, 'Nudge'));
        } else {
          this.camera.panBy(-dx * 3 * this.camera.zoom, -dy * 3 * this.camera.zoom);
        }
        this.redraw();
        return true;
      }
      case '+':
      case '=':
        this.zoom(1);
        return true;
      case '-':
      case '_':
        this.zoom(-1);
        return true;
      case '0':
      case 'f':
      case 'F':
        this.fit();
        return true;
      case 'n':
      case 'N':
        this.addNoteAtCenter();
        return true;
      case 'p':
      case 'P':
        this.setTool('probe');
        return true;
      case 'k':
      case 'K':
        this.setTool('cut');
        return true;
      case '[':
      case ']':
        this.cycle(key === ']' ? 1 : -1);
        return true;
    }
    return false;
  }

  /** Select the next/previous part (keyboard users can visit every part this way). */
  cycle(dir: 1 | -1): void {
    const parts = doc.target.parts.filter((p) => p.type !== 'junction');
    if (!parts.length) return;
    const current = doc.selectedPart;
    const i = current ? parts.findIndex((p) => p.id === current) : -1;
    const next = parts[(i + dir + parts.length) % parts.length]!;
    doc.selectIds({ parts: [next.id] });
    this.focusParts([next.id]);
    sfx.play('select');
  }

  keyUp(e: KeyboardEvent): void {
    if (e.key === ' ') {
      this.space = false;
      if (this.mode.kind === 'idle') this.cursor = 'default';
    }
  }

  /** Stop whatever is in progress. */
  cancel(): void {
    const m = this.mode;
    if (m.kind === 'drag' && m.preview) {
      m.preview.revert(doc.target);
      doc.version++;
    }
    this.mode = { kind: 'idle' };
    this.placing = false;
    this.wiring = false;
    this.status = '';
    this.cursor = 'default';
    this.setOverlay({ ghost: null, wire: null, rubber: null, hoverPort: null });
  }

  // ---------------------------------------------------------------- commands

  zoom(dir: 1 | -1): void {
    this.camera.step(dir, this.width / 2, this.height / 2);
    this.redraw();
  }

  fit(): void {
    this.camera.fit(this.layout.bounds(), this.width, this.height);
    this.redraw();
  }

  /**
   * Zoom to a group of parts and notes (something just added, like a Field Guide setup)
   * and flash it. Waits for the canvas if it isn't on screen yet.
   */
  showWhenReady(ids: { parts: string[]; notes: string[] }): void {
    if (this.width > 0 && this.height > 0 && !this.pendingFit) this.showGroup(ids);
    else this.pendingShow = ids;
  }

  /** The canvas is ready (and fitted): show anything that was waiting for it. */
  flushFocus(): void {
    const ids = this.pendingShow;
    this.pendingShow = null;
    if (ids) this.showGroup(ids);
  }

  private showGroup(ids: { parts: string[]; notes: string[] }): void {
    const notes = new Set(ids.notes);
    const rects: Rect[] = [
      ...ids.parts.map((id) => this.layout.parts.get(id)?.rect).filter((r): r is Rect => !!r),
      ...doc.target.notes.filter((n) => notes.has(n.id)),
    ];
    if (!rects.length) return;
    const x0 = Math.min(...rects.map((r) => r.x));
    const y0 = Math.min(...rects.map((r) => r.y));
    const x1 = Math.max(...rects.map((r) => r.x + r.w));
    const y1 = Math.max(...rects.map((r) => r.y + r.h));
    this.camera.fit({ x: x0, y: y0, w: x1 - x0, h: y1 - y0 }, this.width, this.height, 3, DEFAULT_ZOOM);
    this.setOverlay({ flash: { ids: new Set(ids.parts), until: performance.now() + 1500 } });
    this.redraw();
  }

  /** Centre the view on some parts and flash them (e.g. from the problems list). */
  focusParts(ids: string[]): void {
    const rects = ids.map((id) => this.layout.parts.get(id)?.rect).filter((r): r is Rect => !!r);
    if (!rects.length) return;
    const x0 = Math.min(...rects.map((r) => r.x));
    const y0 = Math.min(...rects.map((r) => r.y));
    const x1 = Math.max(...rects.map((r) => r.x + r.w));
    const y1 = Math.max(...rects.map((r) => r.y + r.h));
    const view = this.camera.viewRect(this.width, this.height);
    if (x1 - x0 > view.w * 0.8 || y1 - y0 > view.h * 0.8)
      this.camera.fit({ x: x0, y: y0, w: x1 - x0, h: y1 - y0 }, this.width, this.height);
    else this.camera.centerOn({ x: (x0 + x1) / 2, y: (y0 + y1) / 2 }, this.width, this.height);
    this.setOverlay({ flash: { ids: new Set(ids), until: performance.now() + 1500 } });
  }

  selectAll(): void {
    const b = doc.target;
    doc.selectIds({
      parts: b.parts.map((p) => p.id),
      wires: b.wires.map((w) => w.id),
      notes: b.notes.map((n) => n.id),
    });
  }

  deleteSelection(label = 'Delete'): void {
    const s = doc.selection;
    if (!selectionSize(s)) return;
    const cmd = remove(doc.target, ids(s));
    if (!cmd) return;
    const onlyWires = !s.parts.size && !s.notes.size;
    doc.run(label === 'Delete' ? cmd : Object.assign(cmd, { label }));
    doc.seal();
    doc.clearSelection();
    sfx.play(onlyWires ? 'disconnect' : 'remove');
  }

  copy(): boolean {
    const clip = copyItems(doc.target, ids(doc.selection));
    if (!clip) return false;
    setClip(clip);
    toast(`Copied ${clip.items.parts.length + clip.items.notes.length} item(s)`, 'info', 1500);
    return true;
  }

  paste(): void {
    const clip = getClip();
    if (!clip) {
      toast('Nothing to paste: copy some parts first.', 'info');
      return;
    }
    const xs = [...clip.items.parts.map((p) => p.x), ...clip.items.notes.map((n) => n.x)];
    const ys = [...clip.items.parts.map((p) => p.y), ...clip.items.notes.map((n) => n.y)];
    const target =
      this.lastPointer && this.inside(this.lastPointer)
        ? cellAt(this.world(this.lastPointer))
        : cellAt(this.camera.toWorld(this.width / 2, this.height / 2));
    if (this.wouldContainItself(clip.chips)) return;
    const r = pasteItems(doc.target, clip, target.x - Math.min(...xs), target.y - Math.min(...ys));
    if (!r) return;
    doc.run(r.cmd);
    doc.seal();
    doc.selectIds(r.ids);
    sfx.play('place');
  }

  /** Inside a chip, a copy of that chip (or of a chip holding it) would make it infinitely big. */
  private wouldContainItself(chips: readonly ChipDef[]): boolean {
    const inside = new Set(doc.scope.map((s) => s.chip));
    const hit = chips.find((c) => inside.has(c.id));
    if (hit) toast(`“${hit.name}” can’t go inside itself.`, 'warn');
    return !!hit;
  }

  duplicate(): void {
    const clip = copyItems(doc.target, ids(doc.selection));
    if (!clip) return;
    const r = pasteItems(doc.target, clip, 2, 2);
    if (!r) return;
    doc.run(r.cmd);
    doc.seal();
    doc.selectIds(r.ids);
    sfx.play('place');
  }

  addNoteAtCenter(): void {
    const c = cellAt(this.camera.toWorld(this.width / 2, this.height / 2));
    const { cmd, id } = addNote(doc.target, c.x - 6, c.y - 2);
    doc.run(cmd);
    doc.seal();
    doc.selectIds({ notes: [id] });
    this.hooks.editNote?.(id);
  }

  // ---------------------------------------------------------------- touch

  private startPinch(): void {
    const m = this.mode;
    if (m.kind === 'drag' && m.preview) {
      m.preview.revert(doc.target);
      doc.version++;
    }
    if (m.kind === 'wire' || m.kind === 'place') return;
    const [a, b] = [...this.pointers.values()];
    if (!a || !b) return;
    this.mode = { kind: 'pinch' };
    this.pinchStart = {
      dist: Math.hypot(a.x - b.x, a.y - b.y),
      mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
      zoom: this.camera.zoom,
      cam: { x: this.camera.x, y: this.camera.y },
    };
  }

  private movePinch(): void {
    const s = this.pinchStart;
    const [a, b] = [...this.pointers.values()];
    if (!s || !a || !b) return;
    const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    const ratio = Math.hypot(a.x - b.x, a.y - b.y) / Math.max(1, s.dist);
    // Restore the camera from the pinch start, then apply zoom and pan.
    this.camera.x = s.cam.x;
    this.camera.y = s.cam.y;
    this.camera.zoom = s.zoom;
    const steps = [4, 6, 8, 10, 12, 16, 20, 24, 32, 40, 48, 64];
    const want = s.zoom * ratio;
    let best = steps[0]!;
    for (const z of steps) if (Math.abs(z - want) < Math.abs(best - want)) best = z;
    this.camera.zoomAt(best, s.mid.x, s.mid.y);
    this.camera.panBy(mid.x - s.mid.x, mid.y - s.mid.y);
    this.redraw();
  }

  // ---------------------------------------------------------------- minimap

  private miniVisible(): boolean {
    return this.overlayMinimap && doc.target.parts.length > 0;
  }

  /** Set by the canvas from the settings. */
  overlayMinimap = true;

  private minimapJump(p: Pt): void {
    const f = minimapFrame(this.layout, this.camera, this.width, this.height);
    if (!f) return;
    const wx = f.world.x + (p.x - f.rect.x - 4) / f.scale;
    const wy = f.world.y + (p.y - f.rect.y - 4) / f.scale;
    this.camera.centerOn({ x: wx, y: wy }, this.width, this.height);
    this.redraw();
  }

  private inside(p: Pt): boolean {
    return p.x >= 0 && p.y >= 0 && p.x <= this.width && p.y <= this.height;
  }
}

function rectFrom(a: Pt, b: Pt): Rect {
  return { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(a.x - b.x), h: Math.abs(a.y - b.y) };
}

function ids(s: Selection): { parts: string[]; wires: string[]; notes: string[] } {
  return { parts: [...s.parts], wires: [...s.wires], notes: [...s.notes] };
}

/** Exported for tests. */
export const _internal = { rectFrom, selectionOf };
