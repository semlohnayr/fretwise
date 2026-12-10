/**
 * Intervals: what each distance between two notes sounds like, how it is
 * named, and where it sits on the neck.
 */
import { type Interval, TUNINGS, noteName, pc, transpose, intervalName, fretPc } from '../theory';
import { INTERVAL_GUIDE, CONSONANCE_LABEL, neckShapes, type IntervalInfo, type NeckShape } from '../content/intervals';
import { type State, getState, setState } from '../state';
import { h, pageTitle, disclosure } from './dom';
import { rootPicker, playButton, degreeClass } from './controls';
import { neckSvg, phoneLayout, uprightNeck, type NeckMark } from './fretboard';
import { playNote, playChord, playSequence } from '../audio';

const STRING_NAMES = ['low E', 'A', 'D', 'G', 'B', 'high E'];

const selected = (st: State): IntervalInfo => INTERVAL_GUIDE.find((x) => x.interval.semitones === st.intervalSemis) ?? INTERVAL_GUIDE[7];

/** The root in a comfortable middle register (C3 to B3), and the interval above it. */
const pair = (st: State, i: Interval): [number, number] => {
  const low = 48 + pc(st.root);
  return [low, low + i.semitones];
};

function card(st: State, info: IntervalInfo, on: boolean): HTMLElement {
  const top = transpose(st.root, info.interval);
  return h(
    'li',
    {},
    h(
      'button',
      {
        type: 'button',
        class: `interval-card ${degreeClass(info.interval)} ${on ? 'on' : ''}`,
        'aria-pressed': String(on),
        'aria-label': `${intervalName(info.interval)}, ${info.interval.semitones} half steps, ${noteName(st.root)} to ${noteName(top)}`,
        onclick: () => {
          const [a, b] = pair(st, info.interval);
          playSequence([a, b], 0.45);
          setState({ intervalSemis: info.interval.semitones });
        },
      },
      h('b', {}, info.short),
      h('span', { class: 'interval-name' }, intervalName(info.interval)),
      h('small', {}, `${noteName(st.root)} → ${noteName(top)}`),
    ),
  );
}

/** "One string up, 1 fret back" in plain words. */
function shapeText(s: NeckShape): string {
  const where = s.strings === 0 ? 'Same string' : s.strings === 1 ? 'One string up' : `${['', '', 'Two', 'Three'][s.strings]} strings up`;
  const move = s.frets === 0 ? 'same fret' : `${Math.abs(s.frets)} ${Math.abs(s.frets) === 1 ? 'fret' : 'frets'} ${s.frets > 0 ? 'up the neck' : 'back toward the nut'}`;
  return `${where}, ${move}`;
}

function shapeFrom(s: NeckShape, all: number[]): string {
  if (s.from.length === all.length) return '';
  const names = s.from.map((i) => STRING_NAMES[i]);
  return ` (from the ${names.length > 1 ? names.slice(0, -1).join(', ') + ' or ' + names[names.length - 1] : names[0]} string)`;
}

function neck(st: State, info: IntervalInfo): HTMLElement {
  const tn = TUNINGS[0];
  const frets = 12;
  const rootPc = pc(st.root);
  const topPc = (rootPc + info.interval.semitones) % 12;
  const marks: NeckMark[] = [];
  tn.strings.forEach((_, s) => {
    for (let f = 0; f <= frets; f++) {
      const p = fretPc(tn, s, f);
      if (p === rootPc) marks.push({ string: s, fret: f, cls: 'deg-1 root', label: 'R' });
      else if (p === topPc) marks.push({ string: s, fret: f, cls: degreeClass(info.interval), label: info.short });
    }
  });
  const svg = neckSvg(tn, frets, marks);
  svg.setAttribute('aria-label', `Every ${noteName(st.root)} (R) and ${noteName(transpose(st.root, info.interval))} (${info.short}) on the neck`);
  const opens = [40, 45, 50, 55, 59, 64];
  svg.querySelectorAll<SVGGElement>('.dot').forEach((el) => {
    const [s, f] = el.dataset.pos!.split(':').map(Number);
    el.addEventListener('click', () => playNote(opens[s] + f));
  });
  return phoneLayout()
    ? h('div', { class: 'neck-scroll upright-wrap' }, uprightNeck(svg))
    : h('div', { class: 'neck-scroll', tabindex: '0', 'aria-label': 'Neck, scroll horizontally' }, svg);
}

function detail(st: State, info: IntervalInfo): HTMLElement {
  const i = info.interval;
  const top = transpose(st.root, i);
  const [a, b] = pair(st, i);
  const shapes = neckShapes(i.semitones);
  const all = [0, 1, 2, 3, 4, 5];
  const inv = INTERVAL_GUIDE.find((x) => x.short === info.inversion)!;
  const name = intervalName(i);
  return h(
    'section',
    { class: 'interval-detail' },
    h('div', { class: 'h3-row' },
      h('h3', {}, `${name} `, h('small', {}, `${info.short}${info.aka ? `, ${info.aka}` : ''}`)),
      playButton('Up', () => playSequence([a, b], 0.5)),
      playButton('Down', () => playSequence([b, a], 0.5)),
      playButton('Together', () => playChord([a, b], 0, 0))),
    h('p', { class: 'interval-facts' },
      h('span', {}, `${i.semitones} half steps (${i.semitones} frets on one string)`),
      h('span', {}, `${noteName(st.root)} up to ${noteName(top)}`),
      h('span', { class: `consonance ${info.consonance}` }, CONSONANCE_LABEL[info.consonance])),
    h('p', {}, info.character),
    info.tune ? h('p', { class: 'hint' }, `Hear it: the first two notes of “${info.tune}”.`) : null,
    i.semitones > 0 && i.semitones < 12
      ? h('p', { class: 'hint' },
          `Turned upside down it becomes a ${intervalName(inv.interval).toLowerCase()} (${inv.short}): ${noteName(top)} up to ${noteName(st.root)}. `,
          `The two always add up to an octave: ${i.semitones} + ${12 - i.semitones} = 12 half steps.`)
      : null,
    h('h4', {}, 'On the neck'),
    shapes.length
      ? h('ul', { class: 'interval-shapes' }, ...shapes.map((s) => h('li', {}, shapeText(s), shapeFrom(s, s.strings === 0 ? all : all.slice(0, 6 - s.strings)))))
      : h('p', { class: 'hint' }, 'The same note in the same place.'),
    neck(st, info),
    h('p', { class: 'hint' }, `Every ${noteName(st.root)} is marked R and every ${noteName(top)} ${info.short}. Tap any dot to hear it.`),
  );
}

export function renderIntervals(root: HTMLElement, st: State = getState()): void {
  const info = selected(st);
  const prose = (...ps: (string | HTMLElement)[]) => [h('div', { class: 'prose' }, ...ps.map((p) => (typeof p === 'string' ? h('p', {}, p) : p)))];
  root.replaceChildren(
    pageTitle('Intervals', 'The distance between two notes: how each one sounds, what it is called, and where it sits on the neck.'),
    h('div', { class: 'controls' }, h('div', { class: 'control-row' }, rootPicker(st.root, (r) => setState({ root: r }), 'From'))),
    h('ol', { class: 'interval-grid', 'aria-label': 'Intervals from unison to octave' }, ...INTERVAL_GUIDE.map((x) => card(st, x, x === info))),
    detail(st, info),
    h('div', { class: 'h3-row interval-practice' },
      h('button', { type: 'button', class: 'chip', onclick: () => setState({ view: 'practice', quiz: 'fret-interval' }) }, 'Quiz: intervals on the neck'),
      h('button', { type: 'button', class: 'chip', onclick: () => setState({ view: 'practice', quiz: 'ear-interval' }) }, 'Quiz: intervals by ear')),
    h(
      'section',
      { class: 'explainer' },
      h('h2', {}, 'Understanding intervals'),
      disclosure('iv-count', 'Counting an interval', '', prose(
        'An interval has a number and a quality. The number counts letter names, including both ends: G to B is a 3rd (G, A, B), G to D a 5th (G, A, B, C, D).',
        'The quality says exactly how big it is in half steps. G to B is a major 3rd (4 half steps); G to B♭ is a minor 3rd (3). Same letters, different size, different sound.',
        'That is why the names matter: B♭ and A♯ are the same fret, but from G, B♭ is a minor 3rd and A♯ an augmented 2nd. Chords and scales are spelled by their intervals, so the letters tell you what job a note is doing.',
      ), 'info'),
      disclosure('iv-quality', 'Major, minor and perfect', '', prose(
        '2nds, 3rds, 6ths and 7ths come in two sizes: major (as in the major scale) and minor (a half step smaller).',
        'Unisons, 4ths, 5ths and octaves are called perfect. They have one natural size, and they sound so stable they work in both major and minor keys.',
        'Stretch a perfect or major interval by a half step and it is augmented; shrink a perfect or minor one and it is diminished. The tritone, six half steps, is both: an augmented 4th or a diminished 5th, depending on the spelling.',
      ), 'info'),
      disclosure('iv-consonance', 'Consonance and dissonance', '', prose(
        'Perfect intervals (unison, 4th, 5th, octave) blend almost into one sound. 3rds and 6ths are sweet and full: imperfect consonances, the backbone of harmony. 2nds, 7ths and the tritone clash and want to move.',
        'Dissonance is not a mistake; it is energy. A dominant 7th chord pulls to the next chord because of the tritone inside it, and a melody note a step away from a chord tone creates the tension that its resolution releases.',
      ), 'info'),
      disclosure('iv-chords', 'Intervals build chords', '', prose(
        'Every chord is a stack of intervals above a root. A major chord is a major 3rd plus a minor 3rd (root, 3, 5); a minor chord flips them (minor 3rd, then major 3rd).',
        'Add a minor 7th above the root and you have a dominant 7th; a major 7th, a major 7th chord. The 3rd decides major or minor, and the 7th adds color.',
        h('p', {}, h('button', { type: 'button', class: 'chip', onclick: () => setState({ view: 'fretboard', fretMode: 'chord', chordId: '7', pattern: 'none' }) }, 'See a 7th chord’s intervals on the Fretboard')),
      ), 'info'),
      disclosure('iv-compound', 'Beyond the octave', '', prose(
        'Intervals bigger than an octave are compound: a 9th is a 2nd plus an octave, an 11th a 4th plus an octave, a 13th a 6th plus an octave.',
        'They sound like their smaller versions, only more spread out. Chord names use them (9, 11, 13) when the note sits above the 7th.',
      ), 'info'),
      disclosure('iv-gb', 'Why the G and B strings are different', '', prose(
        'In standard tuning each string is a 4th (five frets) above the one below, except the B string, which is a major 3rd (four frets) above the G.',
        'So any interval shape that crosses from the G string to the B string moves one fret further up the neck. That one rule explains why scale and chord shapes bend on the top two strings.',
      ), 'info'),
    ),
  );
}
