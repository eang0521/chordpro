import type { Block } from '../types';

/**
 * How section names are shown: one casing everywhere, whatever was typed or pasted ("chorus",
 * "Pre-chorus"). 'upper' prints "CHORUS", "PRE-CHORUS", "VERSE 2", "CHORUS (2x)"; 'title' would
 * print "Chorus", "Pre-Chorus", "Verse 2".
 */
const SECTION_NAME_CASE: 'title' | 'upper' = 'upper';

/** "(slides only)" ending a section's name: a section sung only on the slides, such as a short
 * chorus before a repeat, left off the chart. */
export const SLIDES_ONLY_SUFFIX_RE = /\s*\(\s*slides?[\s-]*only\s*\)\s*$/i;

/** A section that's only on the slides, not the chart. */
export function isSlidesOnly(block: Pick<Block, 'label'>): boolean {
  return SLIDES_ONLY_SUFFIX_RE.test(block.label);
}

/** The name without its slides-only mark. */
export function withoutSlidesOnlyMark(label: string): string {
  return label.replace(SLIDES_ONLY_SUFFIX_RE, '').trim();
}

/** The name marked slides only, or not. */
export function withSlidesOnly(label: string, slidesOnly: boolean, fallback: string): string {
  const plain = withoutSlidesOnlyMark(label);
  return slidesOnly ? `${plain || fallback} (slides only)` : plain;
}

/** "pre-chorus 2", "CHORUS (2x)", "verse ii" in the one casing: "Pre-Chorus 2", "Chorus (2x)",
 * "Verse II". A repeat count's "x" stays lower case. */
export function casedSectionName(label: string): string {
  return label.replace(/[A-Za-z]+/g, (word, at: number, all: string) => {
    const before = all.slice(0, at).trimEnd().slice(-1);
    const after = all.slice(at + word.length).trimStart()[0] ?? '';
    // A repeat count: "2x", "x2", "2 x".
    if (/^x$/i.test(word) && (/\d/.test(before) || /\d/.test(after))) return 'x';
    if (SECTION_NAME_CASE === 'upper') return word.toUpperCase();
    // A Roman numeral after the name: "Verse II".
    if (at > 0 && /^[ivx]{1,4}$/i.test(word) && /\s/.test(all[at - 1])) return word.toUpperCase();
    return word[0].toUpperCase() + word.slice(1).toLowerCase();
  });
}

/** A section's name as the slides and lyrics show it: in the one casing, without the slides-only mark. */
export function shownSectionName(label: string): string {
  return casedSectionName(withoutSlidesOnlyMark(label));
}

// A repeat count in brackets: "(2x)", "(x4)", "(3 x)".
const REPEAT_COUNT_RE = /^\(\s*(?:\d+\s*[x×]|[x×]\s*\d+)\s*\)$/i;

/** A section's name as the chart prints it: in the one casing, with notes in brackets ("Chorus
 * (short)", "Bridge (optional)") left off, though not a repeat count ("Chorus (2x)"). */
export function chartSectionName(label: string): string {
  const kept = withoutSlidesOnlyMark(label)
    .replace(/\s*\([^()]*\)/g, (note) => (REPEAT_COUNT_RE.test(note.trim()) ? note : ''))
    .replace(/\s+/g, ' ')
    .trim();
  return casedSectionName(kept);
}
