import { describe, expect, it } from 'vitest';
import { href, parseHash } from '../../../src/ui/route';

describe('hash routing', () => {
  it('maps an empty hash to the start menu', () => {
    expect(parseHash('').name).toBe('menu');
    expect(parseHash('#').name).toBe('menu');
    expect(parseHash('#/').name).toBe('menu');
  });

  it('parses names, params and query strings', () => {
    const r = parseHash('#/guide/fetch-decode-execute');
    expect(r.name).toBe('guide');
    expect(r.params).toEqual(['fetch-decode-execute']);

    const s = parseHash('#/sandbox?build=abc%2Bdef&x=1');
    expect(s.name).toBe('sandbox');
    expect(s.query).toEqual({ build: 'abc+def', x: '1' });
  });

  it('tolerates missing slashes and bad encodings', () => {
    expect(parseHash('#sandbox').name).toBe('sandbox');
    expect(parseHash('#/guide/%E0%A4%A').params).toEqual(['%E0%A4%A']);
  });

  it('flags unknown routes', () => {
    expect(parseHash('#/nowhere').name).toBe('notfound');
  });

  it('builds hrefs that round-trip', () => {
    const h = href('sandbox', [], { new: 'empty' });
    expect(h).toBe('#/sandbox?new=empty');
    expect(parseHash(h).query.new).toBe('empty');
    expect(href('guide', ['clock'])).toBe('#/guide/clock');
    expect(href('menu')).toBe('#/');
  });
});
