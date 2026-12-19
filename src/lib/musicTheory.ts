import type { Chord, KeyName, MajorKeyName, MinorKeyName, ScaleDegree, ScaleNote } from '../types';

/** Major keys around the circle of fifths. */
export const MAJOR_KEYS: MajorKeyName[] = ['C', 'G', 'D', 'A', 'E', 'B', 'F#', 'Db', 'Ab', 'Eb', 'Bb', 'F'];
/** Each major key's relative minor, in the same order. */
export const MINOR_KEYS: MinorKeyName[] = ['Am', 'Em', 'Bm', 'F#m', 'C#m', 'G#m', 'D#m', 'Bbm', 'Fm', 'Cm', 'Gm', 'Dm'];
/** Every key a song can be in. */
export const KEY_NAMES: KeyName[] = [...MAJOR_KEYS, ...MINOR_KEYS];

// The same keys in pitch order, for stepping up or down a half step at a time.
const CHROMATIC_MAJOR: MajorKeyName[] = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];
const CHROMATIC_MINOR: MinorKeyName[] = ['Cm', 'C#m', 'Dm', 'D#m', 'Em', 'Fm', 'F#m', 'Gm', 'G#m', 'Am', 'Bbm', 'Bm'];

export function isMinorKey(key: KeyName): key is MinorKeyName {
  return key.endsWith('m');
}

// The keys as a key picker lists them: in pitch order from Ab (Ab, A, Bb, B, C, ...), which is
// easier to find a key in than the circle of fifths.
const fromAb = <K extends KeyName>(keys: K[]) => [...keys.slice(8), ...keys.slice(0, 8)];
export const MAJOR_KEY_CHOICES: MajorKeyName[] = fromAb(CHROMATIC_MAJOR);
export const MINOR_KEY_CHOICES: MinorKeyName[] = fromAb(CHROMATIC_MINOR);

/** The keys of the same kind (major or minor) as this one, in a key picker's order (from Ab). */
export function keysLike(key: KeyName): KeyName[] {
  return isMinorKey(key) ? MINOR_KEY_CHOICES : MAJOR_KEY_CHOICES;
}

/** "G Major", "E Minor". */
export function keyLabel(key: KeyName): string {
  return isMinorKey(key) ? `${key.slice(0, -1)} Minor` : `${key} Major`;
}

/** The major key whose scale numbers a key's chords are counted from: itself, or for a minor
 * key its relative major (Em -> G). */
function relativeMajor(key: KeyName): MajorKeyName {
  return isMinorKey(key) ? MAJOR_KEYS[MINOR_KEYS.indexOf(key)] : key;
}

/** The key `semitones` half steps above (or, if negative, below) the given one, still major or
 * still minor. */
export function transposeKey(key: KeyName, semitones: number): KeyName {
  const keys: KeyName[] = isMinorKey(key) ? CHROMATIC_MINOR : CHROMATIC_MAJOR;
  const i = keys.indexOf(key);
  return keys[(((i + semitones) % 12) + 12) % 12];
}

/** Half steps up (0-11) from one key to another. Between a major and a minor key this counts
 * between their relative majors, so G to Em is 0: the chords are spelled the same. */
export function semitonesBetween(from: KeyName, to: KeyName): number {
  return (((CHROMATIC_MAJOR.indexOf(relativeMajor(to)) - CHROMATIC_MAJOR.indexOf(relativeMajor(from))) % 12) + 12) % 12;
}

/** `key`, as the same kind of key (major or minor) as `like`: a set saved with a song in G,
 * after the song was switched to E minor, plays it in Em. */
export function keyLike(like: KeyName, key: KeyName): KeyName {
  return isMinorKey(like) === isMinorKey(key) ? key : transposeKey(like, semitonesBetween(like, key));
}

/** Sorts keys by their tonic from C (C, Cm, Db, C#m, D, ...). */
export function keyRank(key: KeyName): number {
  return isMinorKey(key) ? CHROMATIC_MINOR.indexOf(key) + 0.5 : CHROMATIC_MAJOR.indexOf(key);
}

/** Reads a key name as written ("D", "Bb", "C#", "d", "Em", "F# minor"), matching it to the
 * app's spelling of that key (C# is Db, Ebm is D#m), or null if it isn't a key. */
export function keyFromName(name: string): KeyName | null {
  const match = /^\s*([A-Ga-g][#b♯♭]*)\s*(m|min|minor|maj|major)?\s*$/i.exec(name);
  if (!match) return null;
  const note = match[1].charAt(0).toUpperCase() + match[1].slice(1).replace(/♯/g, '#').replace(/♭/g, 'b');
  const parsed = parseNoteName(note);
  if (!parsed) return null;
  const pitch = ((parsed.pitch % 12) + 12) % 12;
  const minor = !!match[2] && /^m(in(or)?)?$/i.test(match[2]) && match[2] !== 'M';
  return minor ? CHROMATIC_MINOR[pitch] : CHROMATIC_MAJOR[pitch];
}

const LETTERS = ['C', 'D', 'E', 'F', 'G', 'A', 'B'];
// Semitone steps of the major scale from the tonic — which is also the pitch of each natural
// letter above C, so this one table serves both purposes.
const MAJOR_SCALE_STEPS = [0, 2, 4, 5, 7, 9, 11];

// Diatonic triad suffix per scale degree (1-indexed via degree - 1).
const DIATONIC_SUFFIX = ['', 'm', 'm', '', '', 'm', 'dim'];

const ALL_DEGREES: ScaleDegree[] = [1, 2, 3, 4, 5, 6, 7];

/** Maps any integer to -6..5, so a pitch difference reads as the smallest number of sharps/flats. */
function wrapSemitones(n: number): number {
  return ((((n + 6) % 12) + 12) % 12) - 6;
}

function parseNoteName(name: string): { letter: number; pitch: number } | null {
  const match = /^([A-Ga-g])([#b]*)$/.exec(name);
  if (!match) return null;
  const letter = LETTERS.indexOf(match[1].toUpperCase());
  const accidental = [...match[2]].reduce((sum, c) => sum + (c === '#' ? 1 : -1), 0);
  return { letter, pitch: MAJOR_SCALE_STEPS[letter] + accidental };
}

function tonicOf(key: KeyName) {
  return parseNoteName(relativeMajor(key))!;
}

/** A minor key's scale number n is its relative major's number n + 5 (1 in Em is 6 in G); the
 * notes of natural minor and its relative major are the same, so sharps and flats carry over. */
function fromKeyDegree(key: KeyName, degree: ScaleDegree): ScaleDegree {
  return (isMinorKey(key) ? ((degree + 4) % 7) + 1 : degree) as ScaleDegree;
}

/** Spells a key-relative note as a letter name, e.g. degree 3 in D -> "F#", flat 7 in C -> "Bb". */
export function spellNote(key: KeyName, note: ScaleNote): string {
  const tonic = tonicOf(key);
  const letter = (tonic.letter + note.degree - 1) % 7;
  const pitch = tonic.pitch + MAJOR_SCALE_STEPS[note.degree - 1] + note.accidental;
  const offset = wrapSemitones(pitch - MAJOR_SCALE_STEPS[letter]);
  return LETTERS[letter] + (offset > 0 ? '#'.repeat(offset) : 'b'.repeat(-offset));
}

/** Inverse of `spellNote`: which scale degree (plus sharp/flat) a letter name is in the given key. */
function noteFromName(key: KeyName, name: string): ScaleNote | null {
  const parsed = parseNoteName(name);
  if (!parsed) return null;
  const tonic = tonicOf(key);
  const degree = (((parsed.letter - tonic.letter) % 7) + 7) % 7 + 1;
  const diatonicPitch = tonic.pitch + MAJOR_SCALE_STEPS[degree - 1];
  return { degree: degree as ScaleDegree, accidental: wrapSemitones(parsed.pitch - diatonicPitch) };
}

// In a minor key, a typed number counts along its own (natural minor) scale. Many charts write
// minor-key numbers against the major scale instead (b3, b6, b7), so a flat on those three
// means the same note as the plain number: in A minor, "b7" and "7" are both G.
const MINOR_FLAT_DEGREES = [3, 6, 7];

function noteFromNumber(key: KeyName, accidental: string, degree: string): ScaleNote {
  const n = Number(degree) as ScaleDegree;
  let shift = accidental === '#' ? 1 : accidental === 'b' ? -1 : 0;
  if (isMinorKey(key) && shift === -1 && MINOR_FLAT_DEGREES.includes(n)) shift = 0;
  return { degree: fromKeyDegree(key, n), accidental: shift };
}

/** The plain triad on a scale degree — what pressing 1-7 places. In a major key 2, 3 and 6 are
 * minor and 7 diminished; in a minor key the numbers count from its own tonic (1, 4 and 5 minor;
 * 2 diminished). */
export function diatonicChord(degree: ScaleDegree, key?: KeyName): Chord {
  const d = key ? fromKeyDegree(key, degree) : degree;
  return { root: { degree: d, accidental: 0 }, suffix: DIATONIC_SUFFIX[d - 1] };
}

export function formatChord(key: KeyName, chord: Chord): string {
  const bass = chord.bass ? `/${spellNote(key, chord.bass)}` : '';
  return spellNote(key, chord.root) + chord.suffix + bass;
}

/**
 * Reads a typed chord symbol, either as letters ("Asus", "D2", "F#m/C#") or as Nashville-style
 * numbers ("5sus", "1/3", "b7", "6m7"), which in a minor key count from its own tonic. A bare number with no suffix follows the 1-7 keys (so "6"
 * is the minor six); anything else is taken literally. Numbers are checked first, so "b7" means
 * the flat-seven chord rather than B7. Returns null if the text isn't a chord.
 */
export function parseChord(key: KeyName, text: string): Chord | null {
  const trimmed = text.trim().replace(/♯/g, '#').replace(/♭/g, 'b');

  const numeric = /^([#b]?)([1-7])([^/]*)(?:\/([#b]?)([1-7]))?$/.exec(trimmed);
  if (numeric) {
    const [, acc, degree, suffix, bassAcc, bassDegree] = numeric;
    const root = noteFromNumber(key, acc, degree);
    const chord: Chord =
      suffix === '' && root.accidental === 0 ? diatonicChord(Number(degree) as ScaleDegree, key) : { root, suffix };
    if (bassDegree) chord.bass = noteFromNumber(key, bassAcc, bassDegree);
    return chord;
  }

  const lettered = /^([A-Ga-g][#b]*)([^/]*)(?:\/([A-Ga-g][#b]*))?$/.exec(trimmed);
  if (!lettered) return null;
  const [, rootName, suffix, bassName] = lettered;
  const root = noteFromName(key, rootName);
  if (!root) return null;
  const chord: Chord = { root, suffix };
  if (bassName) {
    const bass = noteFromName(key, bassName);
    if (!bass) return null;
    chord.bass = bass;
  }
  return chord;
}

export function chordsEqual(a: Chord, b: Chord): boolean {
  const sameNote = (x?: ScaleNote, y?: ScaleNote) =>
    x === y || (!!x && !!y && x.degree === y.degree && x.accidental === y.accidental);
  return sameNote(a.root, b.root) && a.suffix === b.suffix && sameNote(a.bass, b.bass);
}

/** True if one of the 1-7 keys already produces this chord, so it doesn't need a palette slot. */
export function isDiatonicChord(chord: Chord): boolean {
  return ALL_DEGREES.some((d) => chordsEqual(chord, diatonicChord(d)));
}

/** The same chord, as letters, re-stored for another key: for switching a song between major
 * and minor without changing any chord (G in a G major song stays G in G minor). */
export function respellChord(chord: Chord, from: KeyName, to: KeyName): Chord {
  if (relativeMajor(from) === relativeMajor(to)) return chord;
  const bass = chord.bass ? `/${spellNote(from, chord.bass)}` : '';
  const text = spellNote(from, chord.root) + bass;
  const parsed = parseChord(to, text);
  if (!parsed) return chord;
  return { ...parsed, suffix: chord.suffix };
}
