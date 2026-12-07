import { describe, expect, it } from 'vitest';
import {
  caption,
  cloneBoard,
  TICKS_PER_SECOND,
  type Board,
  type CpuView,
  type RunnerEvent,
  type TerminalView,
} from '../../../src/engine';
import { SyncHost } from '../../../src/engine/session/host';
import { prebuiltComputer } from '../../../src/boards/prebuilt';

function setup(board: Board = prebuiltComputer()) {
  const events: RunnerEvent[] = [];
  const host = new SyncHost((e) => events.push(e), { autoTick: false, now: () => 0 });
  host.send({ type: 'board', board, version: 1 });
  const id = (type: string) => board.parts.find((p) => p.type === type)!.id;
  const frames = () => events.filter((e): e is Extract<RunnerEvent, { type: 'frame' }> => e.type === 'frame');
  const lastFrame = () => frames()[frames().length - 1]!;
  /** Merge all views sent so far (frames only carry what changed). */
  const view = <T>(partId: string): T => {
    let v: unknown;
    for (const f of frames()) if (f.frame.parts[partId]) v = f.frame.parts[partId];
    return v as T;
  };
  return { host, events, board, id, lastFrame, view, m: () => host.runner.machine! };
}

const text = (v: TerminalView) => String.fromCharCode(...v.text.slice(0, v.cols)).trimEnd();

describe('simulation runner', () => {
  it('sends a full frame when a board is loaded, paused at time 0', () => {
    const { lastFrame } = setup();
    const f = lastFrame();
    expect(f.full).toBe(true);
    expect(f.frame.time).toBe(0);
    expect(f.status.running).toBe(false);
    expect(Object.keys(f.frame.parts).length).toBeGreaterThan(5);
  });

  it('runs in step with real time and prints hello', () => {
    const { host, id, view, lastFrame } = setup();
    host.send({ type: 'run' });
    for (let i = 0; i < 70; i++) host.tick(16);
    const f = lastFrame();
    expect(f.status.running).toBe(true);
    expect(f.frame.time).toBeGreaterThanOrEqual(1.1 * TICKS_PER_SECOND);
    expect(f.frame.time).toBeLessThanOrEqual(1.13 * TICKS_PER_SECOND);
    expect(text(view<TerminalView>(id('terminal')))).toBe('HELLO, WORLD!');
    host.send({ type: 'pause' });
    expect(lastFrame().status.running).toBe(false);
  });

  it('runs faster or slower with the speed setting', () => {
    const { host, lastFrame } = setup();
    host.send({ type: 'speed', speed: 0.1 });
    host.send({ type: 'run' });
    host.tick(1000);
    expect(lastFrame().frame.time).toBe(0.1 * TICKS_PER_SECOND);
  });

  it('steps instructions and micro-steps, and steps back exactly', () => {
    const { host, m, id } = setup();
    const cpu = () => m().cpu(id('cpu'))!.view() as CpuView;
    host.send({ type: 'step', unit: 'instruction' });
    host.send({ type: 'step', unit: 'instruction' });
    const after2 = cpu();
    expect(after2.instructions).toBe(2);
    host.send({ type: 'step', unit: 'micro' });
    expect(cpu().cycles).toBe(after2.cycles + 1);
    const cap = caption(cpu())!;
    expect(cap.where).toMatch(/^Fetch/);
    expect(cap.text).toMatch(/MAR/);
    host.send({ type: 'stepBack' });
    expect(cpu().cycles).toBe(after2.cycles);
    expect(cpu().pc).toBe(after2.pc);
    host.send({ type: 'stepBack' });
    expect(cpu().instructions).toBe(1);
  });

  it('rewinds along the timeline and forgets the old future when resumed', () => {
    const { host, lastFrame } = setup();
    host.send({ type: 'run' });
    for (let i = 0; i < 40; i++) host.tick(16);
    host.send({ type: 'pause' });
    const tl = lastFrame().status.timeline;
    expect(tl.count).toBeGreaterThan(2);
    host.send({ type: 'seek', index: 1 });
    const back = lastFrame();
    expect(back.status.timeline.index).toBe(1);
    expect(back.frame.time).toBeLessThan(tl.end);
    host.send({ type: 'run' });
    host.tick(16);
    expect(lastFrame().status.timeline.count).toBeLessThanOrEqual(3);
    expect(lastFrame().status.timeline.index).toBe(-1);
  });

  it('keeps the same machine when parts only move or props change, and hot-swaps on rewiring', () => {
    const { host, board, m, id } = setup();
    host.send({ type: 'run' });
    for (let i = 0; i < 30; i++) host.tick(16);
    const first = m();
    const time = first.time;

    const moved = cloneBoard(board);
    moved.parts.find((p) => p.type === 'cpu')!.x += 3;
    moved.parts.find((p) => p.type === 'switches')!.props.value = 0x0f;
    host.send({ type: 'board', board: moved, version: 2 });
    expect(m()).toBe(first);

    const rewired = cloneBoard(moved);
    rewired.parts.push({ id: 'extra', type: 'not', x: 0, y: 60, props: {} });
    host.send({ type: 'board', board: rewired, version: 3 });
    expect(m()).not.toBe(first);
    expect(m().time).toBe(time);
    // The program keeps going from where it was: no second "HELLO".
    for (let i = 0; i < 30; i++) host.tick(16);
    const term = m().part(id('terminal'))!.view() as TerminalView;
    expect(text(term)).toBe('HELLO, WORLD!');
    expect(String.fromCharCode(...term.text.slice(term.cols, term.cols * 2)).trim()).toBe('');
  });

  it('applies live switch flips without rebuilding', () => {
    const { host, m, id } = setup();
    const before = m();
    host.send({ type: 'setProps', id: id('switches'), props: { value: 0x81 } });
    expect(m()).toBe(before);
    host.send({ type: 'run' });
    for (let i = 0; i < 70; i++) host.tick(16);
    expect((m().part(id('leds'))!.view() as { value: number }).value).toBe(0x81);
  });

  it('power cycling starts over with a fresh machine', () => {
    const { host, m, lastFrame } = setup();
    host.send({ type: 'run' });
    for (let i = 0; i < 10; i++) host.tick(16);
    const old = m();
    host.send({ type: 'powerCycle' });
    expect(m()).not.toBe(old);
    expect(lastFrame().frame.time).toBe(0);
    expect(lastFrame().status.running).toBe(false);
  });
});
