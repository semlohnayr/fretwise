/**
 * The intervals from unison to octave: names, how each one sounds, a
 * well-known tune that starts with it (titles only), and its inversion.
 */
import { type Interval, iv } from '../theory/intervals';

export type Consonance = 'perfect' | 'imperfect' | 'dissonant';

export interface IntervalInfo {
  interval: Interval;
  /** Short name: P4, m3, TT... */
  short: string;
  /** Also known as, for intervals with two common names. */
  aka?: string;
  consonance: Consonance;
  /** How it sounds and what it does, in a sentence or two. */
  character: string;
  /** A tune that opens with this interval, going up. */
  tune?: string;
  /** Short name of the interval that completes it to an octave. */
  inversion: string;
}

export const INTERVAL_GUIDE: IntervalInfo[] = [
  { interval: iv(1, 0), short: 'P1', consonance: 'perfect', character: 'The same note twice. Two strings in unison is how you check tuning: any wobble means they are not quite together.', inversion: 'P8' },
  { interval: iv(2, 1), short: 'm2', aka: 'half step', consonance: 'dissonant', character: 'The smallest step, and the most tense. Played together the notes grind; one after the other they creep, like a horror-film shark.', tune: 'Jaws (theme)', inversion: 'M7' },
  { interval: iv(2, 2), short: 'M2', aka: 'whole step', consonance: 'dissonant', character: 'The everyday step that scales are built from. Melodies walk in whole steps; together the two notes sound open but unsettled.', tune: 'Happy Birthday', inversion: 'm7' },
  { interval: iv(3, 3), short: 'm3', consonance: 'imperfect', character: 'Dark and soft: the 3rd of every minor chord. It is what makes minor sound sad.', tune: 'Greensleeves', inversion: 'M6' },
  { interval: iv(3, 4), short: 'M3', consonance: 'imperfect', character: 'Bright and settled: the 3rd of every major chord. It is what makes major sound happy.', tune: 'When the Saints Go Marching In', inversion: 'm6' },
  { interval: iv(4, 5), short: 'P4', consonance: 'perfect', character: 'Open and strong, with a pull back down to the 3rd. Guitar strings are mostly tuned a 4th apart.', tune: 'Here Comes the Bride', inversion: 'P5' },
  { interval: iv(4, 6), short: 'TT', aka: 'tritone, ♯4 or ♭5', consonance: 'dissonant', character: 'Exactly half an octave, and the least stable sound there is. It sits inside every dominant 7th chord, which is why V7 pulls so hard toward I.', tune: 'The Simpsons (theme)', inversion: 'TT' },
  { interval: iv(5, 7), short: 'P5', consonance: 'perfect', character: 'Hollow, solid and stable: the power chord, and the bass player’s other note after the root. Neither major nor minor.', tune: 'Twinkle, Twinkle, Little Star', inversion: 'P4' },
  { interval: iv(6, 8), short: 'm6', consonance: 'imperfect', character: 'Bittersweet and yearning. It leans down a half step onto the 5th.', tune: 'The Entertainer (the leap after the pickup)', inversion: 'M3' },
  { interval: iv(6, 9), short: 'M6', consonance: 'imperfect', character: 'Sweet and warm. Add it to a major chord for the 6th-chord sound of western swing and old country.', tune: 'My Bonnie Lies over the Ocean', inversion: 'm3' },
  { interval: iv(7, 10), short: 'm7', consonance: 'dissonant', character: 'Bluesy and unresolved: the 7 in a dominant 7th chord. It wants to fall a half step.', tune: 'Somewhere (West Side Story)', inversion: 'M2' },
  { interval: iv(7, 11), short: 'M7', consonance: 'dissonant', character: 'Dreamy when it rings with the root, tense as a melody: it leans hard up to the octave a half step away.', tune: 'Take On Me (chorus)', inversion: 'm2' },
  { interval: iv(8, 12), short: 'P8', aka: 'octave', consonance: 'perfect', character: 'The same note, higher. The two blend so well they sound like one note; that is why notes an octave apart share a name.', tune: 'Somewhere Over the Rainbow', inversion: 'P1' },
];

export const CONSONANCE_LABEL: Record<Consonance, string> = {
  perfect: 'Perfect consonance',
  imperfect: 'Imperfect consonance',
  dissonant: 'Dissonance',
};

/** Semitone gaps between neighbouring strings in standard tuning, low to high. */
const STANDARD_GAPS = [5, 5, 5, 4, 5];

export interface NeckShape {
  /** Strings up from the lower note (0 = same string). */
  strings: number;
  /** Frets to move along the neck from the lower note (negative = toward the nut). */
  frets: number;
  /** Lower strings this applies to (0 = low E). */
  from: number[];
}

/**
 * How an interval looks on a standard-tuned neck: for each number of strings
 * up, how many frets to move. The move changes by a fret when the pair of
 * notes crosses the G-to-B gap (a major 3rd instead of a 4th). Only reachable
 * shapes (within four frets either way) are kept.
 */
export function neckShapes(semitones: number): NeckShape[] {
  if (semitones === 0) return [];
  const out: NeckShape[] = [];
  for (let k = 0; k <= 3; k++) {
    const groups = new Map<number, number[]>();
    for (let s = 0; s + k <= 5; s++) {
      const gap = STANDARD_GAPS.slice(s, s + k).reduce((a, b) => a + b, 0);
      const frets = semitones - gap;
      if (k > 0 && Math.abs(frets) > 4) continue;
      if (k === 0 && semitones === 0) continue;
      groups.set(frets, [...(groups.get(frets) ?? []), s]);
    }
    for (const [frets, from] of [...groups.entries()].sort((a, b) => b[1].length - a[1].length)) out.push({ strings: k, frets, from });
  }
  return out;
}
