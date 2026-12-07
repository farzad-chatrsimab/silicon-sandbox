import { describe, expect, it } from 'vitest';
import { compileBoard, createMachine, type BusEvent } from '../../../src/engine';
import { prebuiltComputer } from '../../../src/boards/prebuilt';
import { BoardLayout } from '../../../src/ui/board/geometry';
import { findPath, PacketAnimator } from '../../../src/ui/board/packets';

function setup() {
  const board = prebuiltComputer();
  const compiled = compileBoard(board);
  const layout = new BoardLayout(board, 'auto');
  const m = createMachine(board);
  const id = (type: string) => board.parts.find((p) => p.type === type)!.id;
  /** Run one instruction and collect the bus traffic it made. */
  const traffic = (): BusEvent[] => {
    m.frame(false);
    m.step();
    return m.frame(false).events;
  };
  return { board, compiled, layout, m, id, traffic };
}

describe('bus packets', () => {
  it('records where each address goes, not just who sent it', () => {
    const { id, traffic } = setup();
    const events = traffic();
    // Loading MAR puts the address on the bus first; the read then selects a device.
    const addr = events.find((e) => e.kind === 'addr' && e.to);
    const data = events.find((e) => e.kind === 'data');
    expect(addr).toBeDefined();
    expect(addr!.from).toBe(id('cpu'));
    // The first instruction is fetched from ROM: the address goes to it, the byte comes back.
    expect(addr!.to).toBe(id('rom'));
    expect(data!.from).toBe(id('rom'));
    expect(data!.to).toBe(id('cpu'));
  });

  it('finds the path along the wires between two parts of a bus', () => {
    const { compiled, layout, id, traffic } = setup();
    const data = traffic().find((e) => e.kind === 'data')!;
    const path = findPath(data.net, data.from, data.to, layout, compiled)!;
    expect(path.length).toBeGreaterThanOrEqual(2);
    // It starts at a pin of the ROM and ends at a pin of the CPU.
    const tips = (part: string) => [...layout.parts.get(part)!.ports.map((p) => p.tip)];
    expect(tips(id('rom'))).toContainEqual(path[0]);
    expect(tips(id('cpu'))).toContainEqual(path[path.length - 1]);
    // Every step is horizontal or vertical, like the wires.
    for (let i = 1; i < path.length; i++)
      expect(path[i]!.x === path[i - 1]!.x || path[i]!.y === path[i - 1]!.y).toBe(true);
  });

  it('animates packets over time and forgets finished ones', () => {
    const { compiled, layout, traffic } = setup();
    const events = traffic();
    const a = new PacketAnimator();
    a.push(events, layout, compiled, 1000, false);
    expect(a.active).toBe(true);
    const early = a.frame(1000);
    expect(early.length).toBeGreaterThan(0);
    expect(early[0]!.t).toBe(0);
    const data = early.find((p) => p.label);
    expect(data?.label).toMatch(/^[0-9A-F]{2}$/);
    const mid = a.frame(1260);
    expect(mid.some((p) => p.t > 0 && p.t < 1)).toBe(true);
    expect(a.frame(5000)).toEqual([]);
    expect(a.active).toBe(false);
  });

  it('takes only the newest few packets from a flood of traffic', () => {
    const { compiled, layout, m } = setup();
    m.runFor(50_000_000); // 50 ms of a 1 kHz CPU: dozens of bus cycles
    const events = m.frame(false).events;
    expect(events.length).toBeGreaterThan(20);
    const a = new PacketAnimator();
    a.push(events, layout, compiled, 0, true);
    a.push(events, layout, compiled, 10, true);
    a.push(events, layout, compiled, 20, true);
    a.push(events, layout, compiled, 30, true);
    expect(a.frame(400).length + a.frame(400).length).toBeLessThanOrEqual(48);
    expect(a.frame(200).length).toBeLessThanOrEqual(24);
  });
});
