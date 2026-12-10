import { describe, it, expect } from 'vitest';
import { INTERVAL_GUIDE, neckShapes } from '../src/content/intervals';
import { intervalName, transpose, n, noteName, pc, TUNINGS, fretPc } from '../src/theory';

describe('interval guide', () => {
  it('covers unison to octave in half-step order, each with a proper name', () => {
    expect(INTERVAL_GUIDE.map((x) => x.interval.semitones)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
    for (const x of INTERVAL_GUIDE) expect(intervalName(x.interval)).not.toMatch(/^[♭♯]?\d+$/);
  });

  it('inversions pair up to an octave', () => {
    for (const x of INTERVAL_GUIDE) {
      const inv = INTERVAL_GUIDE.find((y) => y.short === x.inversion)!;
      expect(x.interval.semitones + inv.interval.semitones).toBe(12);
    }
  });

  it('spells the upper note from the key', () => {
    const g = n('G');
    expect(INTERVAL_GUIDE.map((x) => noteName(transpose(g, x.interval))).join(' ')).toBe('G A♭ A B♭ B C C♯ D E♭ E F F♯ G');
  });
});

describe('interval shapes on the neck', () => {
  const tn = TUNINGS[0];
  it('every shape lands on the interval, from every string it lists', () => {
    for (let semis = 1; semis <= 12; semis++) {
      for (const shape of neckShapes(semis)) {
        for (const s of shape.from) {
          const f = 5;
          const top = fretPc(tn, s + shape.strings, f + shape.frets);
          expect(top).toBe((fretPc(tn, s, f) + semis) % 12);
        }
      }
    }
  });

  it('a major 3rd is one string up and a fret back, or the same fret across G to B', () => {
    const m3 = neckShapes(4).filter((x) => x.strings === 1);
    expect(m3).toEqual([{ strings: 1, frets: -1, from: [0, 1, 2, 4] }, { strings: 1, frets: 0, from: [3] }]);
  });

  it('unison has no shape to learn', () => {
    expect(neckShapes(0)).toEqual([]);
    expect(pc(n('C'))).toBe(0);
  });
});
