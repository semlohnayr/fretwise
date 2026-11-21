/**
 * Scales as tab: each scale position written out up and back down, with
 * pick directions, playable on its own or with the metronome.
 */
import { type TabPos, alternatePicks } from '../theory';
import { h } from './dom';
import { tabSvg, type TabNote } from './tab';
import { playButton } from './controls';
import { playSequence, playNoteAt } from '../audio';
import * as metro from '../metronome';
import { setOpen as openMetronome } from './metronome';
import { markNow } from './highlight';

export interface TabPosition {
  /** Heading, e.g. "E shape". */
  title: string;
  /** Fret range, for the subheading. */
  frets: [number, number];
  /** Notes in the position, one per pitch, low to high. */
  notes: (TabPos & { midi: number })[];
  /** Beats per note: 1/2 for eighths, 1/3 for triplets (three per string). */
  step: number;
}

/** Up from the lowest note to the highest and back down. */
export const upAndDown = <T>(notes: T[]): T[] => [...notes, ...notes.slice(0, -1).reverse()];

/**
 * A metronome track that plays the position up and down at the tab's own
 * rhythm and lights each tab note as it sounds. The loop skips the final
 * low note so the bottom isn't played twice in a row.
 */
function tabTrack(p: TabPosition, key: number, label: string): metro.Track {
  const seq = upAndDown(p.notes);
  const loop = seq.slice(0, -1);
  return {
    label,
    schedule(from, to, time) {
      for (let k = Math.ceil(from / p.step - 1e-9); k * p.step < to - 1e-9; k++) {
        if (k < 0) continue;
        const i = k % loop.length;
        const t = time(k * p.step);
        playNoteAt(loop[i].midi, t, 0.7);
        metro.at(t, () => markNow(`.scale-tab[data-k="${key}"] .tab-note[data-i="${i}"]`));
      }
    },
  };
}

function line(p: TabPosition, key: number, stringNames: string[], label: string, narrow: boolean): HTMLElement {
  const seq = upAndDown(p.notes);
  const picks = alternatePicks(seq.map((n, i) => ({ onset: i * p.step, string: n.string })));
  const notes: TabNote[] = seq.map((n, i) => ({ onset: i * p.step, dur: p.step, pos: { string: n.string, fret: n.fret }, pick: picks[i] }));
  const length = Math.max(4, Math.ceil((seq.length * p.step) / 4) * 4);
  const [lo, hi] = p.frets;
  const where = lo === 0 ? `open position to fret ${hi}` : `frets ${lo}–${hi}`;
  return h(
    'section',
    { class: 'scale-tab', 'data-k': String(key) },
    h('div', { class: 'scale-tab-head' },
      h('h4', {}, p.title, h('small', {}, where)),
      playButton('Play', () => playSequence(seq.map((n) => n.midi), p.step === 0.5 ? 0.2 : 0.16), 'small'),
      h('button', {
        type: 'button',
        class: 'chip',
        onclick: () => {
          metro.setTrack(tabTrack(p, key, `${label}, ${p.title.toLowerCase()}`));
          openMetronome(true);
          if (!metro.isRunning()) metro.start();
        },
      }, 'Play along')),
    h('div', { class: 'tab-scroll' }, tabSvg(notes, { stringNames, beatsPerBar: 4, length, barsPerLine: narrow ? 2 : 4 })),
  );
}

/**
 * The tab view: one line per position. With a single position, the
 * metronome's play-along follows it without pressing anything.
 */
export function scaleTabs(positions: TabPosition[], stringNames: string[], label: string, hint: string, narrow: boolean): HTMLElement {
  if (positions.length === 1) metro.setTrack(tabTrack(positions[0], 0, label));
  return h(
    'div',
    { class: 'scale-tabs' },
    h('p', { class: 'hint' }, hint),
    ...positions.map((p, k) => line(p, k, stringNames, label, narrow)),
    positions.length
      ? null
      : h('p', { class: 'hint' }, 'Nothing fits on the neck with these settings. Add frets in Neck settings.'),
  );
}
