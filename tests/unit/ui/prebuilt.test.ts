import { describe, expect, it } from 'vitest';
import { compileBoard, Machine, type Leds, type Terminal } from '../../../src/engine';
import { prebuiltComputer } from '../../../src/boards/prebuilt';

describe('prebuilt computer', () => {
  it('compiles without problems', () => {
    const c = compileBoard(prebuiltComputer());
    expect(c.diagnostics.filter((d) => d.severity !== 'info')).toEqual([]);
  });

  it('says hello, echoes keys and mirrors the switches', () => {
    const board = prebuiltComputer();
    const m = new Machine(compileBoard(board));
    const id = (type: string) => board.parts.find((p) => p.type === type)!.id;
    m.runSeconds(1);
    const term = m.part<Terminal>(id('terminal'))!;
    expect(term.lines()[0]).toBe('HELLO, WORLD!');
    m.setProps(id('switches'), { value: 0x81 });
    m.pressKey('A'.charCodeAt(0));
    m.runSeconds(0.2);
    expect(term.lines()[1]).toBe('A');
    expect(m.part<Leds>(id('leds'))!.value).toBe(0x81);
    expect(m.diagnostics.filter((d) => d.severity !== 'info')).toEqual([]);
  });
});
