import { useState } from 'react';
import type { KeyName } from '../types';
import { ChordChartView } from './ChordChartView';
import { parseChordProText } from '../lib/chordproParser';
import { DEFAULT_PRINT_OPTIONS, type PrintOptions } from '../lib/pageLayout';
import { DEFAULT_CHORD_FONT_ID } from '../lib/chordFonts';
import { EMPTY_CREDITS } from '../lib/credits';

/** A public-domain hymn (John Newton, 1779; last verse John P. Rees, 1859), so the sample chart
 * is the real chart engine with nothing anyone owns. */
const SAMPLE_CHORDPRO = `{title: Amazing Grace}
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

function sampleSong() {
  const parsed = parseChordProText(SAMPLE_CHORDPRO, 'Amazing Grace', 'G');
  return {
    key: parsed.key,
    blocks: Object.fromEntries(parsed.blocks.map((b) => [b.id, b])),
    arrangement: parsed.arrangement,
    credits: parsed.credits ?? EMPTY_CREDITS,
  };
}

const STEPS = [
  {
    title: 'Paste the lyrics',
    body: 'Type or paste a song, one line per line. Verse, Chorus, Bridge and Intro headings are picked up on their own, or paste a ChordPro chart you already have.',
  },
  {
    title: 'Check the syllables',
    body: 'Every word is split into the syllables you sing. Words that are often sung another way (eve·ry, hea·ven) are flagged, and your fixes are remembered for the next song.',
  },
  {
    title: 'Tap in the chords',
    body: 'Move through the song with Space and press 1–7 to place the chords of the key. Type any chord (Asus, F#m/C#, 1/3), add chord slots for intros and turns, and copy chords from one verse to the rest.',
  },
  {
    title: 'Print and share',
    body: 'Get a clean chart on a full or half sheet, fitted to one page. Download a PDF, a Word document or ChordPro text, in any key.',
  },
];

const FEATURES = [
  {
    title: 'Any key, in one click',
    body: 'Transpose the whole chart to any major or minor key. Chords are stored by scale degree, so every chord moves together and is spelled right for the new key.',
  },
  {
    title: 'Capo charts for guitarists',
    body: 'Pick a capo and the chart shows the shapes to play, with both keys in the header, without changing the song for anyone else.',
  },
  {
    title: 'Pages that print well',
    body: 'Letter or half sheets, two half sheets to a page to cut, fit-to-page line spacing, and verse chords written once when space is tight.',
  },
  {
    title: 'PDF, Word and ChordPro',
    body: 'Print straight from the browser or download the chart as a PDF or an editable .docx. The ChordPro text is always there to copy or hand-edit.',
  },
  {
    title: 'Sets for Sunday',
    body: 'Put songs in order, each in the key you’ll play it, then print the whole set double-sided like a book, or share it with the band by link.',
  },
  {
    title: 'Lyric books and slides',
    body: 'Print a set as a numbered lyric book with its contents, or get the lyrics alone to paste into your presentation slides.',
  },
  {
    title: 'Arrange by dragging',
    body: 'Drag sections into the order you sing them. Repeated choruses can be written once, and a quick tag can be added at the end.',
  },
  {
    title: 'Versions of a song',
    body: 'Keep an acoustic version, a youth version and a full-band version of the same song, side by side, each with its own key and arrangement.',
  },
  {
    title: 'A shared song library',
    body: 'Browse the public songs, open any of them in any key, and copy one into your own library to make it yours.',
  },
];

const FAQ = [
  {
    q: 'Is R4E ChordPro free?',
    a: 'Yes. Making, printing and downloading chord charts is free, and you can start without an account.',
  },
  {
    q: 'Do I need an account?',
    a: 'No. Signed out, your song is saved in this browser as you work. An account keeps a library of songs you can open on any device, and lets you build sets and share them.',
  },
  {
    q: 'What is ChordPro?',
    a: 'ChordPro is a plain-text format for songs with chords, where each chord is written in square brackets just before the syllable it falls on, like A[G]mazing. Most chord chart apps can read it. R4E ChordPro writes it for you, and can import charts you already have in it.',
  },
  {
    q: 'Can I print on half sheets?',
    a: 'Yes. Charts print on letter paper or half sheets, two to a landscape page if you like, and the line spacing is chosen to fit the song on one page.',
  },
  {
    q: 'Does it work with Nashville numbers?',
    a: 'Chords are placed by scale degree (the 1–7 keys), and you can type number chords such as 5sus or 1/3, which become the right chords in whatever key the song is in.',
  },
];

interface Props {
  /** The title of a song already being written in this browser, signed out, to come back to. */
  draftTitle: string | null;
  onStart: () => void;
  onBrowse: (() => void) | null;
  onSignIn: (() => void) | null;
}

/** The start for a visitor who isn't signed in: what the site does, with a live chart to try. */
export function Landing({ draftTitle, onStart, onBrowse, onSignIn }: Props) {
  const [song, setSong] = useState(sampleSong);
  const [fontId, setFontId] = useState<string>(DEFAULT_CHORD_FONT_ID);
  const [lineSpacing, setLineSpacing] = useState(1);
  const [printOptions, setPrintOptions] = useState<PrintOptions>(DEFAULT_PRINT_OPTIONS);
  const [capo, setCapo] = useState(0);

  // Chords are stored by scale degree, so a new key is all transposing takes. (The demo offers
  // major keys only, where nothing needs respelling.)
  const changeKey = (to: KeyName) => setSong((prev) => ({ ...prev, key: to }));

  const startLabel = draftTitle !== null ? 'Continue your song' : 'Make a chord chart';

  return (
    <main className="landing">
      <section className="landing-hero" aria-labelledby="landing-title">
        <p className="landing-eyebrow">Free chord chart maker for worship teams</p>
        <h1 id="landing-title">Turn lyrics into clean, printable chord charts</h1>
        <p className="landing-lede">
          Paste the words, tap the chords in as you sing through the song, and print a chart the whole band can read,
          in any key. No account needed to start.
        </p>
        <div className="landing-ctas">
          <button className="landing-cta" onClick={onStart}>
            {startLabel}
          </button>
          {onBrowse && (
            <button className="secondary landing-cta" onClick={onBrowse}>
              Browse public songs
            </button>
          )}
        </div>
        {draftTitle !== null && (
          <p className="hint landing-draft">
            &ldquo;{draftTitle || 'Untitled'}&rdquo; is still saved in this browser.
          </p>
        )}
      </section>

      <section aria-labelledby="landing-watch-title">
        <div className="landing-section-head">
          <h2 id="landing-watch-title">Watch a song come together</h2>
          <p className="hint">
            A title, a key and two verses pasted in, the syllables checked, chords tapped in with the number keys, and a
            finished chart moved from G to A.
          </p>
        </div>
        <figure className="landing-recording">
          <img
            src={`${import.meta.env.BASE_URL}demo/add-a-song.webp`}
            width={720}
            height={623}
            alt="Adding Amazing Grace in R4E ChordPro: typing the title and lyrics, reviewing the syllables, tapping chords onto each line, then transposing the printed chart from G to A."
          />
        </figure>
      </section>

      <section className="landing-demo" aria-labelledby="landing-demo-title">
        <div className="landing-section-head">
          <h2 id="landing-demo-title">Try it on a real chart</h2>
          <p className="hint">
            This is the chart the app makes. Change the key, pick a capo or switch to a half sheet, then print it or
            download it.
          </p>
        </div>
        <div className="panel landing-demo-panel">
          <ChordChartView
            inline
            title="Amazing Grace"
            songKey={song.key}
            onSongKeyChange={changeKey}
            blocks={song.blocks}
            arrangement={song.arrangement}
            fontId={fontId}
            onFontIdChange={setFontId}
            lineSpacing={lineSpacing}
            onLineSpacingChange={setLineSpacing}
            printOptions={printOptions}
            onPrintOptionsChange={setPrintOptions}
            credits={song.credits}
            capo={capo}
            onCapoChange={setCapo}
          />
        </div>
      </section>

      <section aria-labelledby="landing-how-title">
        <div className="landing-section-head">
          <h2 id="landing-how-title">From lyrics to chart in four steps</h2>
        </div>
        <ol className="landing-steps">
          {STEPS.map((s, i) => (
            <li key={s.title} className="panel">
              <span className="step-number">{i + 1}</span>
              <h3>{s.title}</h3>
              <p>{s.body}</p>
            </li>
          ))}
        </ol>
      </section>

      <section aria-labelledby="landing-features-title">
        <div className="landing-section-head">
          <h2 id="landing-features-title">Everything the band needs for Sunday</h2>
        </div>
        <ul className="landing-features">
          {FEATURES.map((f) => (
            <li key={f.title}>
              <h3>{f.title}</h3>
              <p>{f.body}</p>
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="landing-faq-title">
        <div className="landing-section-head">
          <h2 id="landing-faq-title">Questions</h2>
        </div>
        <div className="landing-faq">
          {FAQ.map((item) => (
            <details key={item.q}>
              <summary>{item.q}</summary>
              <p>{item.a}</p>
            </details>
          ))}
        </div>
      </section>

      <section className="panel landing-closing" aria-labelledby="landing-closing-title">
        <h2 id="landing-closing-title">Write your first chart now</h2>
        <p className="hint">It takes a few minutes, and your song is saved in this browser while you work.</p>
        <div className="landing-ctas">
          <button className="landing-cta" onClick={onStart}>
            {startLabel}
          </button>
          {onSignIn && (
            <button className="secondary landing-cta" onClick={onSignIn}>
              Sign in or create an account
            </button>
          )}
        </div>
      </section>

      <footer className="landing-footer hint">
        R4E ChordPro &middot; Rehearsing for Eternity
      </footer>
    </main>
  );
}
