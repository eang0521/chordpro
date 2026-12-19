import { parseChordProText } from './chordproParser';
import { EMPTY_CREDITS } from './credits';

/** A public-domain hymn (John Newton, 1779; last verse John P. Rees, 1859), so the sample chart
 * is the real chart engine with nothing anyone owns. */
export const SAMPLE_CHORDPRO = `{title: Amazing Grace}
{key: G}
{lyricist: John Newton}
{start_of_verse: Verse 1}
A[G]mazing [G7]grace! How [C]sweet the [G]sound
That saved a wretch like [D]me!
I [G]once was [G7]lost, but [C]now am [G]found;
Was [Em]blind, but [D]now I [G]see.
{end_of_verse}
{start_of_verse: Verse 2}
'Twas [G]grace that [G7]taught my [C]heart to [G]fear,
And grace my fears re[D]lieved;
How [G]precious [G7]did that [C]grace ap[G]pear
The [Em]hour I [D]first be[G]lieved!
{end_of_verse}
{start_of_verse: Verse 3}
Through [G]many [G7]dangers, [C]toils and [G]snares,
I have already [D]come;
'Tis [G]grace hath [G7]brought me [C]safe thus [G]far,
And [Em]grace will [D]lead me [G]home.
{end_of_verse}
{start_of_verse: Verse 4}
When [G]we've been [G7]there ten [C]thousand [G]years,
Bright shining as the [D]sun,
We've [G]no less [G7]days to [C]sing God's [G]praise
Than [Em]when we'd [D]first be[G]gun.
{end_of_verse}`;

/** The sample hymn as the chart and the slides use it. */
export function sampleSong() {
  const parsed = parseChordProText(SAMPLE_CHORDPRO, 'Amazing Grace', 'G');
  return {
    key: parsed.key,
    blocks: Object.fromEntries(parsed.blocks.map((b) => [b.id, b])),
    arrangement: parsed.arrangement,
    credits: parsed.credits ?? EMPTY_CREDITS,
  };
}
