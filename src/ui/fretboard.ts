import {
  type Interval, type Note, type Tuning, type CagedShape, type TriadVoicing, type NpsPosition, type Voicing,
  SCALES, CHORDS, TUNINGS, scaleById, chordById, scaleNotes, chordNotes, chordSymbol,
  noteName, pc, fretPc, isStandard, parseTuning, cagedShapes, cagedChordShapes, inCagedBox, cagedBoxTest, CAGED_CHORDS, CAGED_CHORD_IDS, CAGED_ORDER, triadVoicings, threeNps,
  chordVoicings, voicingName, stringMidis, autoTab, openPosition, connectorRun, type ConnectorNote,
  INVERSION_NAMES, intervalLabel, intervalName, tuningLabel, MODES, parentMajor,
} from '../theory';
import { getState, setState, type State, type FretMode, type Pattern } from '../state';
import { h, s, select, segmented, disclosure, pageTitle } from './dom';
import { degreeClass, noteRow, rootPicker, playButton } from './controls';
import { playNote, playChord, playSequence, playProgression, scaleMidis, chordMidis } from '../audio';
import { setTrack, guideTrack } from '../metronome';
import { markPos } from './highlight';
import { scaleTabs, type TabPosition } from './scaletab';
import { chordChart } from './shapes';

type GuideNote = { midi: number; pos: string };

const TRIAD_IDS = ['maj', 'min', 'dim', 'aug', 'sus2', 'sus4'];
const INLAYS = [3, 5, 7, 9, 15, 17, 19, 21];
const DOUBLE_INLAYS = [12, 24];

/* ---------- Resolve state into something drawable ---------- */

interface Marked {
  note: Note;
  interval: Interval;
}

interface Resolved {
  title: string;
  /** Pitch class → spelled note + interval from the root. */
  marks: Map<number, Marked>;
  notes: Note[];
  intervals: Interval[];
  blurb: string;
  /** Triad quality for CAGED, if the selection has one. */
  cagedQuality?: 'major' | 'minor';
}

/** Major if it has a major 3rd, minor if a minor 3rd with a perfect 5th. Otherwise no CAGED. */
function qualityOf(intervals: Interval[]): 'major' | 'minor' | undefined {
  const has = (d: number, st: number) => intervals.some((i) => i.degree === d && i.semitones === st);
  if (has(3, 4) && has(5, 7)) return 'major';
  if (has(3, 3) && has(5, 7)) return 'minor';
  return undefined;
}

export function getTuning(st: State): { tuning: Tuning; error?: string } {
  if (st.tuningId !== 'custom') return { tuning: TUNINGS.find((t) => t.id === st.tuningId) ?? TUNINGS[0] };
  try {
    return { tuning: parseTuning(st.customTuning) };
  } catch (e) {
    return { tuning: TUNINGS[0], error: (e as Error).message };
  }
}

function resolve(st: State): Resolved {
  const build = (title: string, notes: Note[], intervals: Interval[], blurb: string): Resolved => {
    const marks = new Map<number, Marked>();
    notes.forEach((x, i) => {
      if (!marks.has(pc(x))) marks.set(pc(x), { note: x, interval: intervals[i] });
    });
    return { title, marks, notes, intervals, blurb, cagedQuality: qualityOf(intervals) };
  };

  if (st.fretMode === 'scale') {
    const scale = scaleById(st.scaleId);
    // Mode names are proper nouns (D Dorian); generic names are not (A minor pentatonic).
    const proper = scale.family === 'mode' && !scale.name.includes('(');
    const label = proper ? scale.name : scale.name[0].toLowerCase() + scale.name.slice(1);
    return build(`${noteName(st.root)} ${label}`, scaleNotes(st.root, scale), scale.formula, scale.blurb);
  }
  if (st.fretMode === 'chord' || st.fretMode === 'triads' || st.fretMode === 'caged') {
    const id = st.fretMode === 'triads' ? (TRIAD_IDS.includes(st.chordId) ? st.chordId : 'maj') : st.fretMode === 'caged' ? cagedChordId(st) : st.chordId;
    const chord = chordById(id);
    return build(`${chordSymbol(st.root, chord)} (${chord.name.toLowerCase()})`, chordNotes(st.root, chord), chord.formula, chord.blurb);
  }
  // Notes mode: just the chosen note, everywhere.
  return build(
    `Every ${noteName(st.root)} on the neck`,
    [st.root],
    [{ degree: 1, semitones: 0 }],
    'Learn where each note lives: find it on every string, then use octave shapes (two strings and two frets over, or three strings and three frets over) to jump between them.',
  );
}

/** Chord type shown in CAGED chords mode: the current chord if it has CAGED shapes, else major. */
export function cagedChordId(st: State): string {
  return CAGED_CHORD_IDS.includes(st.chordId) ? st.chordId : 'maj';
}

/** Chord views (Chord and CAGED chords) share grips, strumming and the CAGED overlay. */
const isChordView = (st: State) => st.fretMode === 'chord' || st.fretMode === 'caged';

/* ---------- Geometry ---------- */

interface Geo {
  width: number;
  height: number;
  x: (fret: number) => number;
  /** Centre of the space behind a fret (where you put your finger). */
  cx: (fret: number) => number;
  y: (string: number) => number;
  boardTop: number;
  boardBottom: number;
  nutX: number;
}

function geometry(stringCount: number, frets: number): Geo {
  const openW = 46;
  const nutX = 20 + openW;
  const pad = 22;
  const gap = 34;
  // Gently tapered frets: real guitars shrink by 2^(-1/12) per fret; we halve the taper for legibility.
  const widths: number[] = [];
  let w = 78;
  for (let f = 1; f <= frets; f++) {
    widths.push(w);
    w *= Math.pow(2, -1 / 24);
  }
  const xs = [nutX];
  widths.forEach((ww) => xs.push(xs[xs.length - 1] + ww));
  const boardTop = pad + 6;
  const boardBottom = boardTop + gap * (stringCount - 1) + 24;
  return {
    width: xs[xs.length - 1] + 24,
    height: boardBottom + 34,
    x: (f) => xs[f],
    cx: (f) => (f === 0 ? nutX - openW / 2 - 4 : (xs[f - 1] + xs[f]) / 2),
    // Highest string drawn at the top, like tab.
    y: (st) => boardTop + 12 + gap * (stringCount - 1 - st),
    boardTop,
    boardBottom,
    nutX,
  };
}

/* ---------- Drawing ---------- */

function drawBoard(g: Geo, tn: Tuning, frets: number): SVGElement {
  const board = s('g', { class: 'board' });
  board.append(
    s('rect', { x: g.nutX, y: g.boardTop, width: g.x(frets) - g.nutX + 6, height: g.boardBottom - g.boardTop, class: 'wood', rx: 3 }),
  );
  const midY = (g.boardTop + g.boardBottom) / 2;
  for (const f of INLAYS.filter((f) => f <= frets)) board.append(s('circle', { cx: g.cx(f), cy: midY, r: 7, class: 'inlay' }));
  for (const f of DOUBLE_INLAYS.filter((f) => f <= frets)) {
    const off = (g.boardBottom - g.boardTop) / 4;
    board.append(s('circle', { cx: g.cx(f), cy: midY - off, r: 7, class: 'inlay' }));
    board.append(s('circle', { cx: g.cx(f), cy: midY + off, r: 7, class: 'inlay' }));
  }
  board.append(s('rect', { x: g.nutX - 6, y: g.boardTop - 2, width: 8, height: g.boardBottom - g.boardTop + 4, class: 'nut', rx: 2 }));
  for (let f = 1; f <= frets; f++) board.append(s('line', { x1: g.x(f), x2: g.x(f), y1: g.boardTop, y2: g.boardBottom, class: 'fret' }));
  tn.strings.forEach((open, i) => {
    // Lower strings are thicker.
    const width = 1 + (1.8 * (tn.strings.length - 1 - i)) / Math.max(1, tn.strings.length - 1);
    board.append(s('line', { x1: g.nutX - 46, x2: g.x(frets) + 6, y1: g.y(i), y2: g.y(i), class: `string ${i < tn.strings.length / 2 ? 'wound' : ''}`, 'stroke-width': width.toFixed(2) }));
    board.append(s('text', { x: 10, y: g.y(i) + 4, class: 'open-name' }, noteName(open)));
  });
  for (let f = 1; f <= frets; f++) {
    if ([...INLAYS, ...DOUBLE_INLAYS].includes(f) || f === 1) board.append(s('text', { x: g.cx(f), y: g.boardBottom + 20, class: 'fret-num' }, String(f)));
  }
  return board;
}

function dot(g: Geo, string: number, fret: number, m: Marked, st: State, extra = '', midi?: number): SVGElement {
  const label = st.labels === 'names' ? noteName(m.note) : st.labels === 'intervals' ? intervalLabel(m.interval) : '';
  const el = s(
    'g',
    { class: `dot ${degreeClass(m.interval)} ${m.interval.degree === 1 ? 'root' : ''} ${extra}`, transform: `translate(${g.cx(fret)} ${g.y(string)})`, 'data-pos': `${string}:${fret}` },
    s('circle', { r: 13 }),
    label ? s('text', { y: 4.5, class: label.length > 2 ? 'small' : '' }, label) : null,
  );
  el.append(s('title', {}, `${noteName(m.note)}, ${intervalName(m.interval)} (string ${string + 1} from the bottom, fret ${fret})`));
  if (midi !== undefined) el.addEventListener('click', () => playNote(midi));
  return el;
}

const CAGED_CLASS: Record<string, string> = { C: 'cg-c', A: 'cg-a', G: 'cg-g', E: 'cg-e', D: 'cg-d' };

function drawCaged(g: Geo, shapes: CagedShape[], focus: string): SVGElement {
  const layer = s('g', { class: 'caged-layer' });
  shapes.forEach((sh, i) => {
    if (focus !== 'all' && focus !== sh.name) return;
    const [lo, hi] = sh.window;
    const x0 = lo === 0 ? g.nutX - 44 : g.x(lo - 1) + 2;
    const x1 = g.x(hi) - 2;
    // Alternate band heights so overlapping neighbors stay readable.
    const inset = focus === 'all' ? (i % 2 ? 6 : 0) : 0;
    layer.append(
      s('rect', { x: x0, y: g.boardTop - 18 + inset, width: x1 - x0, height: g.boardBottom - g.boardTop + 36 - inset * 2, rx: 8, class: `caged-band ${CAGED_CLASS[sh.name]}` }),
      s('text', { x: (x0 + x1) / 2, y: g.boardTop - 6 + inset, class: `caged-label ${CAGED_CLASS[sh.name]}` }, `${sh.name} shape`),
    );
  });
  return layer;
}

/** The parent major of a mode (D Dorian → C), so its CAGED boxes hold every note. Other scales use the default. */
function scaleParentPc(st: State): number | undefined {
  return MODES.some((m) => m.id === st.scaleId) ? pc(parentMajor(st.root, st.scaleId)) : undefined;
}

/* ---------- Connector scales ---------- */

interface Connector {
  /** Every CAGED box up the neck, as movable fingerings (no open strings). */
  boxes: CagedShape[];
  from: number;
  span: 2 | 3;
  chain: CagedShape[];
  shifts: number[];
  run: ConnectorNote[];
}

const SHIFT_STRINGS = [1, 2, 3, 4];

/** The connector run the controls describe, or null when CAGED can't apply. */
function connector(st: State, tn: Tuning, r: Resolved): Connector | null {
  if (!isStandard(tn) || !r.cagedQuality) return null;
  const parent = scaleParentPc(st);
  const boxes = cagedShapes(st.root, r.cagedQuality, st.frets, parent).map((b) => ({ ...b, open: undefined, window: [b.minFret, b.maxFret] as [number, number] }));
  const span = st.connectSpan;
  if (boxes.length < span) return null;
  const from = Math.max(0, Math.min(st.connectFrom, boxes.length - span));
  const chain = boxes.slice(from, from + span);
  const shifts = span === 2 ? [SHIFT_STRINGS.includes(st.connectShift) ? st.connectShift : 2] : [1, 3];
  const test = cagedBoxTest(tn, pc(st.root), r.intervals, r.cagedQuality, parent);
  return { boxes, from, span, chain, shifts, run: connectorRun(tn, chain, shifts, r.notes.map(pc), test) };
}

const chainName = (chain: CagedShape[]) => `${chain.map((b) => b.name).join(' → ')} shape`;

/** An arrow for each shift: on the shift string, from the last note of one position to the first of the next. */
function drawConnector(g: Geo, run: ConnectorNote[]): SVGElement {
  const layer = s('g', { class: 'connect-layer' },
    s('defs', {}, s('marker', { id: 'connect-arrow', viewBox: '0 0 10 10', refX: '8', refY: '5', markerWidth: '5', markerHeight: '5', orient: 'auto-start-reverse' },
      s('path', { d: 'M0 0 L10 5 L0 10 z', class: 'connect-arrowhead' }))));
  run.forEach((n, i) => {
    const prev = run[i - 1];
    if (!prev || prev.string !== n.string || prev.box === n.box) return;
    const y = g.y(n.string) - 19;
    const x1 = g.cx(prev.fret);
    const x2 = g.cx(n.fret);
    layer.append(
      s('path', { d: `M${x1} ${y + 6} Q${(x1 + x2) / 2} ${y - 8} ${x2} ${y + 6}`, class: 'connect-slide', 'marker-end': 'url(#connect-arrow)' }),
      s('text', { x: (x1 + x2) / 2, y: y - 6, class: 'connect-label' }, 'shift'),
    );
  });
  return layer;
}

let boxTest: (sh: CagedShape, string: number, fret: number) => boolean = inCagedBox;

function inWindow(sh: CagedShape, string: number, fret: number): boolean {
  return boxTest(sh, string, fret);
}

function drawTriads(g: Geo, voicings: TriadVoicing[], r: Resolved, st: State, opens: number[]): SVGElement {
  const layer = s('g', { class: 'triads' });
  const marks = [...r.marks.values()];
  for (const v of voicings) {
    const pts = v.strings.map((str, i) => `${g.cx(v.frets[i])},${g.y(str)}`).join(' ');
    const line = s('polyline', { points: pts, class: `triad-line inv-${v.inversion}` });
    // Clicking the connecting line strums that triad.
    line.addEventListener('click', () => playChord(v.strings.map((str, i) => opens[str] + v.frets[i])));
    layer.append(line);
  }
  for (const v of voicings) {
    v.strings.forEach((str, i) => layer.append(dot(g, str, v.frets[i], marks[v.tones[i]], st, '', opens[str] + v.frets[i])));
  }
  return layer;
}

function drawNps(g: Geo, pos: NpsPosition): SVGElement {
  const lo = pos.minFret;
  const hi = pos.maxFret;
  const x0 = lo === 0 ? g.nutX - 44 : g.x(lo - 1) + 2;
  const x1 = g.x(hi) - 2;
  return s(
    'g',
    { class: 'caged-layer' },
    s('rect', { x: x0, y: g.boardTop - 18, width: x1 - x0, height: g.boardBottom - g.boardTop + 36, rx: 8, class: 'caged-band nps-band' }),
    s('text', { x: (x0 + x1) / 2, y: g.boardTop - 6, class: 'caged-label' }, `Position ${pos.number}`),
  );
}

/* ---------- Chord diagrams ---------- */

export function chordDiagram(v: Voicing, intervals: Interval[], strings: number): SVGElement {
  const fretted = v.frets.filter((f): f is number => f !== null && f > 0);
  const maxF = fretted.length ? Math.max(...fretted) : 0;
  const start = maxF <= 5 ? 1 : v.baseFret;
  const rows = 5;
  const gap = 15;
  const left = 20;
  const top = 24;
  const w = left + gap * (strings - 1) + 18;
  const hgt = top + rows * 18 + 10;
  const x = (i: number) => left + gap * i;
  const y = (f: number) => top + (f - start + 0.5) * 18;
  const svg = s('svg', { viewBox: `0 0 ${w} ${hgt}`, width: w, height: hgt, class: 'diagram', 'aria-hidden': 'true' });
  for (let r = 0; r <= rows; r++) svg.append(s('line', { x1: x(0), x2: x(strings - 1), y1: top + r * 18, y2: top + r * 18, class: r === 0 && start === 1 ? 'dg-nut' : 'dg-fret' }));
  for (let i = 0; i < strings; i++) svg.append(s('line', { x1: x(i), x2: x(i), y1: top, y2: top + rows * 18, class: 'dg-string' }));
  if (start > 1) svg.append(s('text', { x: 2, y: y(start) + 4, class: 'dg-base' }, `${start}`));
  if (v.barre) svg.append(s('rect', { x: x(v.barre.from) - 6, y: y(v.barre.fret) - 6, width: x(v.barre.to) - x(v.barre.from) + 12, height: 12, rx: 6, class: 'dg-barre' }));
  v.frets.forEach((f, i) => {
    if (f === null) svg.append(s('text', { x: x(i), y: top - 8, class: 'dg-mark' }, '×'));
    else if (f === 0) svg.append(s('circle', { cx: x(i), cy: top - 11, r: 4, class: 'dg-open' }));
    else {
      const iv = intervals[v.tones[i]!];
      svg.append(s('g', { class: `dg-dot ${degreeClass(iv)}` }, s('circle', { cx: x(i), cy: y(f), r: 6.5 })));
    }
  });
  return svg;
}

/* ---------- Controls ---------- */

function controls(st: State, tn: Tuning, tuningError: string | undefined, r: Resolved): HTMLElement {
  const standard = isStandard(tn);
  const modeOpts: { value: FretMode; label: string }[] = [
    { value: 'scale', label: 'Scale' },
    { value: 'chord', label: 'Chord' },
    { value: 'triads', label: 'Triads' },
    { value: 'notes', label: 'Find a note' },
  ];
  const chordish = isChordView(st);
  const hasShapes = chordish ? !!CAGED_CHORDS[st.chordId] : !!r.cagedQuality;
  const cagedOk = standard && hasShapes && (st.fretMode === 'scale' || chordish);
  const cagedTitle = !standard ? 'CAGED is defined for standard tuning' : !hasShapes ? (chordish ? 'No CAGED shapes for this chord type' : 'CAGED needs a major or minor sound') : undefined;
  const cagedId = cagedChordId(st);
  const available = CAGED_CHORDS[cagedId] ?? {};
  const npsOk = st.fretMode === 'scale' && r.notes.length === 7;
  const pattern = effectivePattern(st, tn, r);
  const patternOpts: { value: Pattern; label: string; disabled?: boolean; title?: string }[] = [
    { value: 'none', label: 'None' },
    { value: 'caged', label: 'CAGED', disabled: !cagedOk, title: cagedTitle },
  ];
  if (st.fretMode === 'scale') patternOpts.push({ value: '3nps', label: '3 per string', disabled: !npsOk, title: npsOk ? undefined : 'Needs a seven-note scale' });
  if (st.fretMode === 'scale') patternOpts.push({ value: 'connect', label: 'Connect', disabled: !cagedOk, title: cagedOk ? 'Run the scale across neighboring CAGED positions' : cagedTitle });
  const conn = pattern === 'connect' ? connector(st, tn, r) : null;
  const stringSets = Array.from({ length: Math.max(0, tn.strings.length - 2) }, (_, i) => i);
  const num = (i: number) => tn.strings.length - i; // string numbers, 1 = highest

  const tuningName = st.tuningId === 'custom' ? `custom tuning (${tuningLabel(tn)})` : (TUNINGS.find((t) => t.id === st.tuningId)?.name ?? 'Standard').replace(/ \(.*\)$/, '').toLowerCase().replace(/^standard$/, 'standard tuning');
  const labelName = { intervals: 'interval labels', names: 'note-name labels', none: 'no labels' }[st.labels];

  return h(
    'div',
    { class: 'controls' },
    h('div', { class: 'control-row' }, rootPicker(st.root, (root) => setState({ root }))),
    h(
      'div',
      { class: 'control-row' },
      // "CAGED chords" is Chord with the CAGED pattern.
      segmented('Show', st.fretMode === 'caged' ? 'chord' : st.fretMode, modeOpts, (fretMode) =>
        setState(fretMode === 'chord' && st.pattern === 'caged' && CAGED_CHORD_IDS.includes(st.chordId) ? { fretMode: 'caged' } : { fretMode })),
      st.fretMode === 'scale'
        ? select('Scale', st.scaleId, SCALES.map((x) => ({ value: x.id, label: x.name, group: { mode: 'Modes', minor: 'Minor scales', pentatonic: 'Pentatonic', blues: 'Blues' }[x.family] })), (scaleId) => setState({ scaleId }))
        : null,
      chordish
        ? select('Chord', st.chordId, CHORDS.map((c) => ({ value: c.id, label: `${c.name} (${noteName(st.root)}${c.symbol})` })), (chordId) =>
            setState(st.fretMode === 'caged' && !CAGED_CHORD_IDS.includes(chordId) ? { chordId, fretMode: 'chord', pattern: 'none' } : { chordId, caged: 'all' }))
        : null,
      st.fretMode === 'caged' && standard && st.chordView === 'neck'
        ? segmented('Shape', st.caged in available || st.caged === 'all' ? st.caged : 'all', (['all', ...CAGED_ORDER] as const).map((v) => ({
            value: v,
            label: v === 'all' ? 'All' : v,
            disabled: v !== 'all' && !(v in available),
            title: v !== 'all' && !(v in available) ? `No common ${v} shape for this chord` : undefined,
          })), (caged) => setState({ caged }))
        : null,
      st.fretMode === 'triads'
        ? select('Triad', TRIAD_IDS.includes(st.chordId) ? st.chordId : 'maj', CHORDS.filter((c) => TRIAD_IDS.includes(c.id)).map((c) => ({ value: c.id, label: c.name })), (chordId) => setState({ chordId }))
        : null,
      st.fretMode === 'triads'
        ? segmented('Strings', String(Math.min(st.triadSet, stringSets.length - 1)), stringSets.map((i) => ({ value: String(i), label: `${num(i)}-${num(i + 1)}-${num(i + 2)}` })), (v) => setState({ triadSet: Number(v) }))
        : null,
      st.fretMode === 'scale' || chordish
        ? segmented('Pattern', pattern, patternOpts, (p) =>
            setState(chordish ? { fretMode: p === 'caged' ? 'caged' : 'chord', pattern: p, caged: 'all', voicing: null } : { pattern: p, voicing: null }))
        : null,
      st.fretMode === 'scale'
        ? segmented('View', st.scaleView, [{ value: 'neck', label: 'Neck' }, { value: 'tab', label: 'Tab' }], (scaleView) => setState({ scaleView }))
        : null,
      st.fretMode === 'caged'
        ? segmented('View', st.chordView, [{ value: 'neck', label: 'Neck' }, { value: 'chart', label: 'Chart of every shape' }], (chordView) => setState({ chordView }))
        : null,
      pattern === 'caged' && st.fretMode !== 'caged'
        ? segmented('Shape', st.caged, (['all', 'C', 'A', 'G', 'E', 'D'] as const).map((v) => ({ value: v, label: v === 'all' ? 'All' : v })), (caged) => setState({ caged }))
        : null,
      conn
        ? select('Positions', String(conn.from), conn.boxes.slice(0, conn.boxes.length - conn.span + 1).map((_, i) => {
            const chain = conn.boxes.slice(i, i + conn.span);
            return { value: String(i), label: `${chainName(chain)} (frets ${chain[0].minFret}–${chain[chain.length - 1].maxFret})` };
          }), (v) => setState({ connectFrom: Number(v) }))
        : null,
      conn
        ? segmented('Span', String(conn.span), [{ value: '2', label: '2 positions' }, { value: '3', label: '3 positions' }], (v) => setState({ connectSpan: Number(v) as 2 | 3 }))
        : null,
      conn && conn.span === 2
        ? segmented('Shift on', String(conn.shifts[0]), SHIFT_STRINGS.map((i) => ({ value: String(i), label: `${noteName(tn.strings[i])} string` })), (v) => setState({ connectShift: Number(v) }))
        : null,
      pattern === '3nps'
        ? segmented('Position', String(st.npsPosition), [1, 2, 3, 4, 5, 6, 7].map((p) => ({ value: String(p), label: String(p) })), (v) => setState({ npsPosition: Number(v) }))
        : null,
    ),
    disclosure('fret-settings', 'Neck settings', `${tuningName[0].toUpperCase()}${tuningName.slice(1)}, ${st.frets} frets, ${labelName}`, [
      h(
        'div',
        { class: 'control-row' },
        select('Tuning', st.tuningId, [...TUNINGS.map((t) => ({ value: t.id, label: t.name })), { value: 'custom', label: 'Custom…' }], (tuningId) => setState({ tuningId })),
        st.tuningId === 'custom'
          ? h(
              'label',
              { class: 'field' },
              h('span', {}, 'Strings, lowest first'),
              h('input', {
                type: 'text',
                value: st.customTuning,
                spellcheck: 'false',
                'aria-invalid': tuningError ? 'true' : 'false',
                onchange: (e: Event) => setState({ customTuning: (e.target as HTMLInputElement).value }),
              }),
              tuningError ? h('em', { class: 'error' }, tuningError) : null,
            )
          : null,
        select('Frets', String(st.frets), [12, 15, 17, 22, 24].map((f) => ({ value: String(f), label: String(f) })), (v) => setState({ frets: Number(v) })),
        segmented('Labels', st.labels, [{ value: 'intervals', label: 'Intervals' }, { value: 'names', label: 'Notes' }, { value: 'none', label: 'None' }], (labels) => setState({ labels })),
      ),
    ]),
    tuningError ? h('p', { class: 'error' }, `Custom tuning: ${tuningError}. Showing standard tuning instead.`) : null,
  );
}

/* ---------- Info panel ---------- */

function info(st: State, r: Resolved, voicings: TriadVoicing[], cagedActive: boolean, shapes: CagedShape[], nps: NpsPosition | undefined, play: HTMLElement | null, conn: Connector | null = null): HTMLElement {
  const explain: HTMLElement[] = [];
  if (conn) {
    const shiftNames = conn.shifts.map((i) => `${noteName(getTuning(st).tuning.strings[i])} string`).join(' and then the ');
    explain.push(
      h('p', {}, `A connector scale links neighboring CAGED positions into one run, so you travel up the neck instead of staying in a box. This one starts in the ${conn.chain[0].name} shape, slides up on the ${shiftNames}, and finishes in the ${conn.chain[conn.chain.length - 1].name} shape. The line on the neck shows the order.`),
      h('p', {}, 'Practice the shift on its own first: play the two notes either side of it slowly, sliding with the same finger, until the move is smooth. Then play the whole run up and down with the metronome. Try each shift string: shifting low gives a long run in the upper position, shifting high keeps you in the lower one.'),
      h('p', {}, 'Learn each pair of neighbors and the five positions join into a single map of the neck, which is what lets long solos and fiddle-tune variations move freely between positions.'),
    );
  }
  if (st.fretMode === 'triads') {
    explain.push(
      h('p', {}, 'A triad on three adjacent strings can start on any of its three notes. With the root on the lowest string it is in root position; with the 3rd on the bottom it is in 1st inversion; with the 5th on the bottom, 2nd inversion. Climb the neck and the three shapes repeat in that cycle.'),
      h('p', {}, 'These small grips are how mandolin and guitar players comp up the neck and how a lead part can outline the chord changes.'),
    );
  }
  if (cagedActive) {
    const order = firstOfEachShape(shapes).map((x) => x.name).join(' → ');
    explain.push(
      h('p', {}, `CAGED links the five open chord shapes (C, A, G, E and D) into a chain that covers the whole neck. Moved up to ${noteName(st.root)}, they run ${order} from the nut upward, each sharing notes with the next. The same chain works for 7ths, 6ths and other chords: each is a small change to the major or minor shape it grows from.`),
      h('p', {}, st.fretMode === 'scale'
        ? 'Each colored box is one scale position built around a chord shape. Learn the chord shape first, then the scale notes that surround it.'
        : 'Ringed notes are the chord grip itself. The other chord tones in the box are there to find alternative voicings.'),
    );
  }
  if (nps) {
    explain.push(
      h('p', {}, `Three notes on every string, starting from scale degree ${nps.number} on the lowest string. Seven positions, one per scale degree, tile the whole neck and overlap with their neighbors.`),
      h('p', {}, 'The even three-note groups make these patterns ideal for alternate picking and speed work: every string gets the same down-up-down (or up-down-up) motion.'),
    );
  }
  const topic = st.fretMode === 'triads' ? 'triad inversions' : conn ? 'connector scales' : cagedActive ? 'CAGED' : nps ? 'three notes per string' : '';
  const counts = [0, 1, 2].map((inv) => voicings.filter((v) => v.inversion === inv).length);

  return h(
    'div',
    { class: 'fret-info' },
    h('div', { class: 'title-row' }, h('h2', {}, r.title), play),
    st.fretMode !== 'notes' ? noteRow(r.notes, r.intervals) : null,
    h('p', { class: 'prose' }, r.blurb),
    st.fretMode === 'triads'
      ? h('ul', { class: 'legend' }, ...[0, 1, 2].map((inv) => h('li', { class: `inv-${inv}` }, h('i', {}), `${INVERSION_NAMES[inv]} (${counts[inv]})`)))
      : null,
    explain.length ? disclosure(`fret-explain-${topic}`, `How ${topic} works`, '', [h('div', { class: 'prose' }, ...explain)], 'info') : null,
  );
}

/** Color key for the dots, with the one thing to know about using the neck. */
function neckFoot(st: State): HTMLElement {
  return h(
    'div',
    { class: 'neck-foot' },
    st.fretMode === 'notes'
      ? h('span', {})
      : h('ul', { class: 'legend degrees', 'aria-label': 'Dot colors' },
        ...['1', '2', '3', '4', '5', '6', '7'].map((d) => h('li', { class: `deg-${d}` }, h('i', {}), d === '1' ? 'Root' : `${d}${d === '2' ? 'nd' : d === '3' ? 'rd' : 'th'}`))),
    h('span', { class: 'hint' }, st.fretMode === 'triads' ? 'Tap a note to hear it, or a line to strum the triad.' : 'Tap a note to hear it.'),
  );
}

/* ---------- Render ---------- */

export function renderFretboard(root: HTMLElement, state: State = getState()): void {
  // Chord with the CAGED pattern is the CAGED chords view (older links and plans ask for it that way).
  const st = state.fretMode === 'chord' && state.pattern === 'caged' && CAGED_CHORD_IDS.includes(state.chordId) ? { ...state, fretMode: 'caged' as const } : state;
  const { tuning: tn, error } = getTuning(st);
  const r = resolve(st);
  const g = geometry(tn.strings.length, st.frets);

  const opens = stringMidis(tn);
  const pattern = effectivePattern(st, tn, r);
  const cagedActive = pattern === 'caged';
  const shapes = !cagedActive
    ? []
    : isChordView(st)
      ? cagedChordShapes(st.root, st.fretMode === 'caged' ? cagedChordId(st) : st.chordId, st.frets)
      : cagedShapes(st.root, r.cagedQuality!, st.frets, scaleParentPc(st));
  const focusShapes = cagedActive && st.caged !== 'all' ? shapes.filter((x) => x.name === st.caged) : [];
  boxTest = cagedActive && !isChordView(st) && r.cagedQuality
    ? cagedBoxTest(tn, pc(st.root), r.intervals, r.cagedQuality, scaleParentPc(st))
    : inCagedBox;
  const conn = pattern === 'connect' ? connector(st, tn, r) : null;
  const connSet = new Set(conn?.run.map((n) => `${n.string}:${n.fret}`) ?? []);
  const npsAll = pattern === '3nps' ? threeNps(tn, pc(st.root), r.intervals.map((i) => i.semitones), st.frets) : [];
  const nps = npsAll.find((p) => p.number === st.npsPosition);
  const npsSet = new Set<string>();
  nps?.frets.forEach((fs, str) => fs.forEach((f) => npsSet.add(`${str}:${f}`)));

  // Chord voicings (chord mode only).
  const library = st.fretMode === 'chord' ? chordVoicings(tn, r.notes.map(pc), { maxFret: Math.min(st.frets, 17) }) : [];
  const chosen = library.find((v) => voicingName(v) === st.voicing);

  const svg = s('svg', { viewBox: `0 0 ${g.width} ${g.height}`, width: g.width, height: g.height, class: 'fretboard', role: 'img', 'aria-label': `${r.title} on the fretboard` });
  svg.append(drawBoard(g, tn, st.frets));
  if (cagedActive) svg.append(drawCaged(g, shapes, st.caged));
  if (nps) svg.append(drawNps(g, nps));
  if (conn) svg.append(drawCaged(g, conn.chain, 'all'), drawConnector(g, conn.run));

  let voicings: TriadVoicing[] = [];
  if (st.fretMode === 'triads') {
    const set = Math.min(st.triadSet, tn.strings.length - 3);
    voicings = triadVoicings(tn, r.notes.map(pc), [set, set + 1, set + 2], st.frets);
    svg.append(drawTriads(g, voicings, r, st, opens));
  } else {
    const dots = s('g', { class: 'dots' });
    // Grip frets for ringed chord tones when a single CAGED shape is focused.
    const grip = new Set<string>();
    if (isChordView(st)) focusShapes.forEach((sh) => sh.frets.forEach((f, i) => f !== null && grip.add(`${i}:${f}`)));
    const chosenSet = new Set<string>();
    chosen?.frets.forEach((f, i) => f !== null && chosenSet.add(`${i}:${f}`));
    tn.strings.forEach((_, str) => {
      for (let f = 0; f <= st.frets; f++) {
        const m = r.marks.get(fretPc(tn, str, f));
        if (!m) continue;
        const key = `${str}:${f}`;
        let extra = '';
        if (chosen) extra = chosenSet.has(key) ? 'grip' : 'faded';
        else {
          if (focusShapes.length) extra = focusShapes.some((sh) => inWindow(sh, str, f)) ? '' : 'faded';
          if (nps) extra = npsSet.has(key) ? '' : 'faded';
          if (conn) extra = connSet.has(key) ? '' : 'faded';
          if (grip.has(key)) extra += ' grip';
        }
        dots.append(dot(g, str, f, m, st, extra, opens[str] + f));
      }
    });
    svg.append(dots);
  }

  // Play-along notes for the metronome: the highlighted scale position, low to high.
  let guide: GuideNote[] | null = null;
  let guideLabel = '';
  if (st.fretMode === 'scale' && conn) {
    guide = conn.run.map((n) => ({ midi: n.midi, pos: `${n.string}:${n.fret}` }));
    guideLabel = `${r.title}, ${chainName(conn.chain)}`;
  } else if (st.fretMode === 'scale' && nps) {
    guide = nps.frets.flatMap((fs, str) => fs.map((f) => ({ midi: opens[str] + f, pos: `${str}:${f}` })));
    guideLabel = `${r.title}, position ${nps.number}`;
  } else if (st.fretMode === 'scale' && focusShapes.length === 1) {
    const sh = focusShapes[0];
    const seen = new Set<number>();
    const notes: GuideNote[] = [];
    tn.strings.forEach((_, str) => {
      for (let f = sh.window[0]; f <= sh.window[1]; f++) {
        if (!inWindow(sh, str, f)) continue;
        const midi = opens[str] + f;
        if (r.marks.has(fretPc(tn, str, f)) && !seen.has(midi)) {
          seen.add(midi);
          notes.push({ midi, pos: `${str}:${f}` });
        }
      }
    });
    guide = notes.sort((a, b) => a.midi - b.midi);
    guideLabel = `${r.title}, ${sh.name} shape`;
  }
  setTrack(guide && guide.length ? guideTrack(guide, guideLabel, markPos) : null);

  // Tab view: each position written out (it sets its own play-along).
  const tabView = st.fretMode === 'scale' && st.scaleView === 'tab';
  const chartView = st.fretMode === 'caged' && st.chordView === 'chart';
  const tabs = tabView ? tabPositions(st, tn, r, opens, pattern, shapes, focusShapes, npsAll, nps, conn) : null;

  // What the play button plays depends on what is highlighted.
  const semis = r.intervals.map((i) => i.semitones);
  let play: HTMLElement | null = null;
  if (st.fretMode === 'scale') {
    const focused = conn
      ? conn.run.map((n) => n.midi)
      : nps
      ? nps.frets.flatMap((fs, str) => fs.map((f) => opens[str] + f))
      : focusShapes.length
        ? positionsIn(tn, r, opens, st.frets, (str, f) => focusShapes.some((sh) => inWindow(sh, str, f)))
        : null;
    play = playButton(conn ? 'Play this run' : focused ? 'Play this position' : 'Play scale', () => {
      const run = focused ?? scaleMidis(pc(st.root), semis);
      playSequence([...run, ...[...run].reverse().slice(1)], 0.22);
    });
  } else if (st.fretMode === 'caged' && cagedActive && !focusShapes.length) {
    const firsts = firstOfEachShape(shapes);
    play = playButton(`Play all ${firsts.length}`, () =>
      playProgression(firsts.map((sh) => sh.frets.flatMap((f, i) => (f === null ? [] : [opens[i] + f]))), 1.1),
    );
  } else if (isChordView(st)) {
    const grip = chosen ?? (focusShapes[0] ? { frets: focusShapes[0].frets } : library[0]);
    play = playButton('Strum', () =>
      playChord(grip ? grip.frets.flatMap((f, i) => (f === null ? [] : [opens[i] + f])) : chordMidis(pc(st.root), semis)),
    );
  } else if (st.fretMode === 'triads') {
    play = playButton('Play every inversion', () =>
      playProgression(voicings.map((v) => v.strings.map((str, i) => opens[str] + v.frets[i])), 0.7),
    );
  }

  root.replaceChildren(
    pageTitle('Fretboard', 'Scales, chords, triads and CAGED shapes on the neck. Tap any note to hear it.'),
    controls(st, tn, error, r),
    ...(chartView ? [chordChart()] : tabView
      ? [scaleTabs(tabs!.positions, tn.strings.map((x) => noteName(x)), r.title, tabs!.hint, phoneLayout())]
      : [
          phoneLayout()
            ? h('div', { class: 'neck-scroll upright-wrap' }, uprightNeck(svg))
            : h('div', { class: 'neck-scroll', tabindex: '0', 'aria-label': 'Fretboard, scroll horizontally' }, svg),
          neckFoot(st),
        ]),
    ...(chartView ? [] : [info(st, r, voicings, cagedActive, shapes, nps, play, conn)]),
    ...(st.fretMode === 'chord' ? [voicingLibrary(r, tn, library, chosen, opens)] : []),
    ...(st.fretMode === 'caged' && !chartView ? [cagedSection(st, r, tn, shapes, opens)] : []),
  );
}

/* ---------- CAGED chords ---------- */

/** What each chord type's CAGED shapes are, in one line. */
const CAGED_TYPE_NOTES: Record<string, string> = {
  maj: 'The five open major chords (C, A, G, E and D), moved up the neck with a barre or the index finger standing in for the nut.',
  min: 'The major shapes with each 3rd lowered a half step. The G and C minor shapes are awkward; most players use the E, A and D forms.',
  '7': 'Each major shape with one note moved to the ♭7, a whole step below the root. The E and A forms are the workhorse barre 7ths of blues and bluegrass.',
  maj7: 'Each major shape with one note moved to the 7th, a half step below the root. Lush and open; the A and D forms are the most used.',
  m7: 'The minor shapes with one note moved to the ♭7. There is no common G form; the E and A barre forms cover most music.',
  '6': 'The major shapes plus the 6th. A sweet, vintage sound for western swing and old-time endings.',
  m6: 'Minor triad plus a major 6th: the Dorian sound. Common in the E, A and D forms.',
  sus4: 'The 3rd replaced by the 4th, usually resolving back down to the major shape you started from.',
  sus2: 'The 3rd replaced by the 2nd. Open and ringing; no common E form.',
  add9: 'The major shape with the 9th added on top or in the middle. The C form is the familiar Cadd9.',
  '9': 'A dominant 7th with the 9th added. Only two shapes are in common use: the C form (the classic funk "9 chord") and the E form.',
  m7b5: 'Half-diminished: the ii chord of a minor key. Played in the A, E and D forms, usually without the outer strings.',
  dim7: 'Stacked minor 3rds, so every shape repeats every three frets. The A, E and D forms cover the whole neck.',
};

/** Lowest instance of each shape, in neck order: the CAGED cycle as you climb the neck. */
function firstOfEachShape(shapes: CagedShape[]): CagedShape[] {
  const seen = new Set<string>();
  return shapes.filter((sh) => (seen.has(sh.name) ? false : (seen.add(sh.name), true)));
}

/** A CAGED shape as a chord-diagram voicing (with a barre where the index finger covers several strings). */
function shapeVoicing(tn: Tuning, sh: CagedShape, tonePcs: number[]): Voicing {
  const tones = sh.frets.map((f, s) => (f === null ? null : tonePcs.indexOf(fretPc(tn, s, f))));
  const fretted = sh.frets.filter((f): f is number => f !== null && f > 0);
  const minF = fretted.length ? Math.min(...fretted) : 0;
  const atMin = sh.frets.map((f, i) => (f === minF && minF > 0 ? i : -1)).filter((i) => i >= 0);
  let barre: Voicing['barre'];
  if (atMin.length >= 2 && !sh.frets.slice(atMin[0], atMin[atMin.length - 1] + 1).some((f) => f === 0)) {
    barre = { fret: minF, from: atMin[0], to: atMin[atMin.length - 1] };
  }
  return { frets: sh.frets, tones, baseFret: Math.max(1, minF), barre, fingers: fretted.length, omitsFifth: false };
}

function cagedSection(st: State, r: Resolved, tn: Tuning, shapes: CagedShape[], opens: number[]): HTMLElement {
  if (!isStandard(tn)) {
    return h('section', { class: 'voicings' }, h('p', { class: 'error' }, 'CAGED shapes are built on standard tuning. Switch Neck settings back to standard tuning to see them.'));
  }
  const id = cagedChordId(st);
  const chord = chordById(id);
  const firsts = firstOfEachShape(shapes);
  const tonePcs = r.notes.map(pc);
  const missing = CAGED_ORDER.filter((name) => !(name in (CAGED_CHORDS[id] ?? {})));
  return h(
    'section',
    { class: 'voicings caged-chords' },
    h('div', { class: 'h3-row' },
      h('h3', {}, `The ${firsts.length} ${chordSymbol(st.root, chord)} shapes, low to high`)),
    h('p', { class: 'hint' }, CAGED_TYPE_NOTES[id] ?? '', missing.length ? ` No common ${missing.join(' or ')} form.` : ''),
    h(
      'ol',
      { class: 'voicing-grid' },
      ...firsts.map((sh) => {
        const v = shapeVoicing(tn, sh, tonePcs);
        const on = st.caged === sh.name;
        return h('li', {},
          h('button', {
            type: 'button',
            class: on ? 'on' : '',
            'aria-pressed': String(on),
            'aria-label': `${sh.name} shape at fret ${sh.minFret}, ${voicingName(v)}`,
            onclick: () => {
              playChord(sh.frets.flatMap((f, i) => (f === null ? [] : [opens[i] + f])));
              setState({ caged: on ? 'all' : sh.name });
            },
          },
          h('span', { class: 'shape-name' }, `${sh.name} shape`),
          chordDiagram(v, r.intervals, tn.strings.length),
          h('span', { class: 'tab' }, voicingName(v)),
          h('small', {}, sh.minFret === 0 ? 'Open position' : `Fret ${sh.minFret}`)));
      }),
    ),
    h('p', { class: 'hint' }, 'Tap a shape to hear it and light it up on the neck; tap it again to see all of them.'),
  );
}

/* ---------- Scales as tab ---------- */

/**
 * The positions to write out as tab, following the Pattern setting: the
 * chosen CAGED box or 3-per-string position, or all of them. With no
 * pattern: every CAGED box in standard tuning, else every 3-per-string
 * position for a seven-note scale, else two octaves up from the lowest root.
 */
function tabPositions(
  st: State, tn: Tuning, r: Resolved, opens: number[], pattern: Pattern,
  shapes: CagedShape[], focusShapes: CagedShape[], npsAll: NpsPosition[], nps: NpsPosition | undefined, conn: Connector | null,
): { positions: TabPosition[]; hint: string } {
  const semis = r.intervals.map((i) => i.semitones);
  if (conn) {
    return {
      positions: [{ title: chainName(conn.chain), frets: [conn.chain[0].minFret, conn.chain[conn.chain.length - 1].maxFret], notes: conn.run, step: 0.5 }],
      hint: `The run climbs from one position into the next and back down. Where the fret numbers jump on one string, that is the shift: slide the finger rather than lifting it.`,
    };
  }
  const fromNps = (ps: NpsPosition[]): TabPosition[] =>
    ps.map((p) => ({
      title: `Position ${p.number}`,
      frets: [p.minFret, p.maxFret],
      notes: p.frets.flatMap((fs, str) => fs.map((f) => ({ string: str, fret: f, midi: opens[str] + f }))),
      step: 1 / 3,
    }));
  if (pattern === '3nps') {
    return { positions: fromNps(nps ? [nps] : npsAll), hint: 'Three notes on every string, written as triplets so each string takes one beat. Pick strictly alternate: down-up-down, up-down-up.' };
  }
  // Open position leads the list, unless one CAGED box is chosen.
  const op = pattern === 'caged' && focusShapes.length ? null : openPosition(tn, r.notes.map(pc));
  const open: TabPosition[] = op
    ? [{ title: 'Open position', frets: [0, Math.max(...op.map((x) => x.fret))], notes: op, step: 0.5 }]
    : [];
  const openHint = op ? ' Open position uses the open strings wherever the scale has them; the CAGED shapes stay fretted so they move to any key.' : '';
  const cagedOk = isStandard(tn) && !!r.cagedQuality;
  if (pattern === 'caged' || cagedOk) {
    const boxes = pattern === 'caged' ? (focusShapes.length ? focusShapes : shapes) : cagedShapes(st.root, r.cagedQuality!, st.frets, scaleParentPc(st));
    const test = cagedBoxTest(tn, pc(st.root), r.intervals, r.cagedQuality!, scaleParentPc(st));
    const positions = boxes.map((full) => {
      // In tab the box is the movable fingering: no open strings, even near the nut.
      const sh: CagedShape = { ...full, open: undefined, window: [full.minFret, full.maxFret] };
      const seen = new Set<number>();
      const notes: TabPosition['notes'] = [];
      // Strings low to high, so where a pitch sits on two strings the lower string keeps it and the run stays in position.
      tn.strings.forEach((_, str) => {
        for (let f = Math.max(0, sh.window[0]); f <= sh.window[1]; f++) {
          const midi = opens[str] + f;
          if (test(sh, str, f) && r.marks.has(fretPc(tn, str, f)) && !seen.has(midi)) {
            seen.add(midi);
            notes.push({ string: str, fret: f, midi });
          }
        }
      });
      notes.sort((a, b) => a.midi - b.midi);
      return { title: `${sh.name} shape`, frets: [sh.window[0], sh.window[1]] as [number, number], notes, step: 0.5 };
    });
    return {
      positions: [...open, ...positions],
      hint: `${pattern === 'caged' && focusShapes.length ? 'This CAGED position' : 'Each position, low on the neck to high'}, from the lowest note to the highest and back, in eighth notes with alternate picking.${openHint}`,
    };
  }
  if (r.notes.length === 7) {
    return { positions: [...open, ...fromNps(threeNps(tn, pc(st.root), semis, st.frets))], hint: `Each 3-per-string position, written as triplets so each string takes one beat.${openHint}` };
  }
  // Two octaves from the lowest root, fingered to stay in one area of the neck.
  const low = opens[0] + ((pc(st.root) - (opens[0] % 12)) + 12) % 12;
  const run: number[] = [];
  for (let o = 0; o < 2; o++) semis.forEach((x) => run.push(low + 12 * o + x));
  run.push(low + 24);
  const tab = autoTab(tn, run, { style: 'position', position: Math.max(1, low - opens[0]), maxFret: st.frets });
  const notes = run.flatMap((midi, i) => (tab[i] ? [{ ...tab[i]!, midi }] : []));
  const frets = notes.map((n) => n.fret);
  return {
    positions: [...open, ...(notes.length ? [{ title: 'Two octaves', frets: [Math.min(...frets), Math.max(...frets)] as [number, number], notes, step: 0.5 }] : [])],
    hint: `Two octaves up from the lowest root and back, in eighth notes with alternate picking.${openHint}`,
  };
}

/** Pattern actually in effect: falls back to none when the selection can't use it. */
function effectivePattern(st: State, tn: Tuning, r: Resolved): Pattern {
  if (st.fretMode === 'caged') return isStandard(tn) ? 'caged' : 'none';
  if (st.fretMode !== 'scale' && st.fretMode !== 'chord') return 'none';
  if (st.pattern === 'caged') {
    const has = st.fretMode === 'chord' ? !!CAGED_CHORDS[st.chordId] : !!r.cagedQuality;
    return isStandard(tn) && has ? 'caged' : 'none';
  }
  if (st.pattern === '3nps') return st.fretMode === 'scale' && r.notes.length === 7 ? '3nps' : 'none';
  if (st.pattern === 'connect') return st.fretMode === 'scale' && isStandard(tn) && !!r.cagedQuality ? 'connect' : 'none';
  return 'none';
}

/** Pitches of all marked notes inside a fret window, low to high, without repeats. */
function positionsIn(tn: Tuning, r: Resolved, opens: number[], frets: number, inside: (string: number, f: number) => boolean): number[] {
  const out = new Set<number>();
  tn.strings.forEach((_, str) => {
    for (let f = 0; f <= frets; f++) if (inside(str, f) && r.marks.has(fretPc(tn, str, f))) out.add(opens[str] + f);
  });
  return [...out].sort((a, b) => a - b);
}

function voicingLibrary(r: Resolved, tn: Tuning, library: Voicing[], chosen: Voicing | undefined, opens: number[]): HTMLElement {
  if (!library.length) {
    return h('section', { class: 'voicings' }, h('h3', {}, 'Voicings'), h('p', { class: 'hint' }, 'No playable root-position shapes in this tuning. Try another tuning or a simpler chord.'));
  }
  return h(
    'section',
    { class: 'voicings' },
    h('div', { class: 'h3-row' },
      h('h3', {}, `Voicings (${library.length})`),
      chosen ? h('button', { type: 'button', class: 'chip', onclick: () => setState({ voicing: null }) }, 'Show all chord tones') : null),
    h('p', { class: 'hint' }, 'Root in the bass. Tap one to hear it and see it on the neck.'),
    h(
      'ol',
      { class: 'voicing-grid' },
      ...library.map((v) => {
        const name = voicingName(v);
        const on = chosen && voicingName(chosen) === name;
        return h(
          'li',
          {},
          h(
            'button',
            {
              type: 'button',
              class: on ? 'on' : '',
              'aria-pressed': String(!!on),
              'aria-label': `${name}${v.omitsFifth ? ', no 5th' : ''}`,
              onclick: () => {
                playChord(v.frets.flatMap((f, i) => (f === null ? [] : [opens[i] + f])));
                setState({ voicing: name, pattern: 'none' });
              },
            },
            chordDiagram(v, r.intervals, tn.strings.length),
            h('span', { class: 'tab' }, name),
            v.omitsFifth ? h('small', {}, 'no 5th') : null,
          ),
        );
      }),
    ),
  );
}

export interface NeckMark {
  string: number;
  fret: number;
  cls: string;
  label?: string;
}

/** Phones get an upright neck: nut at the top, low string on the left, like a chord diagram. */
export const phoneLayout = (): boolean => typeof matchMedia !== 'undefined' && matchMedia('(max-width: 600px)').matches;

/**
 * Turn a horizontal neck upright. Everything is rotated a quarter turn
 * clockwise; dots and labels are turned back so their text stays level.
 */
export function uprightNeck(svg: SVGElement): SVGElement {
  const [, , w, hgt] = (svg.getAttribute('viewBox') ?? '0 0 0 0').split(' ').map(Number);
  const turn = s('g', { transform: `translate(${hgt} 0) rotate(90)` });
  turn.append(...[...svg.childNodes]);
  svg.append(turn);
  svg.setAttribute('viewBox', `0 0 ${hgt} ${w}`);
  svg.setAttribute('width', String(hgt));
  svg.setAttribute('height', String(w));
  svg.classList.add('upright');
  svg.querySelectorAll<SVGGElement>('g.dot').forEach((d) => d.setAttribute('transform', `${d.getAttribute('transform') ?? ''} rotate(-90)`));
  svg.querySelectorAll<SVGTextElement>('text.open-name, text.fret-num').forEach((el) => {
    const x = Number(el.getAttribute('x'));
    const y = Number(el.getAttribute('y')) - 4;
    el.setAttribute('y', String(y));
    el.setAttribute('transform', `rotate(-90 ${x} ${y})`);
    el.setAttribute('dominant-baseline', 'central');
  });
  return svg;
}

/** A plain neck with arbitrary marks, used by the practice quizzes. */
export function neckSvg(tn: Tuning, frets: number, marks: NeckMark[], capo = 0): SVGElement {
  const g = geometry(tn.strings.length, frets);
  const svg = s('svg', { viewBox: `0 0 ${g.width} ${g.height}`, width: g.width, height: g.height, class: 'fretboard', role: 'img', 'aria-label': 'Fretboard' });
  svg.append(drawBoard(g, tn, frets));
  if (capo > 0) {
    // The capo sits just behind its fret wire.
    svg.append(s('rect', { x: g.x(capo) - 9, y: g.boardTop - 6, width: 10, height: g.boardBottom - g.boardTop + 12, rx: 4, class: 'capo-bar' }));
  }
  for (const m of marks) {
    svg.append(
      s('g', { class: `dot ${m.cls}`, transform: `translate(${g.cx(m.fret)} ${g.y(m.string)})`, 'data-pos': `${m.string}:${m.fret}` },
        s('circle', { r: 13 }),
        m.label ? s('text', { y: 4.5, class: m.label.length > 2 ? 'small' : '' }, m.label) : null),
    );
  }
  return svg;
}
