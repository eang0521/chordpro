import { useEffect, useRef, useState } from 'react';

/**
 * The home page's walk through adding a song: the lyrics typed in, split into syllables, chords
 * tapped on with the number keys, and the finished chart moved to another key. Drawn here (not
 * recorded), so it plays smoothly, stays sharp, follows the color theme and costs a few KB. Every
 * frame is worked out from one clock, which only runs while the demo is on screen.
 */

// Verse 1 of Amazing Grace (John Newton, 1779, public domain). Words are split by spaces,
// syllables by "-", and [n] before a syllable puts the chord of scale degree n on it.
const VERSE = [
  'A-[1]ma-zing grace! How [4]sweet the [1]sound',
  'That saved a wretch like [5]me!',
  'I [1]once was lost, but [4]now am [1]found;',
  'Was [6]blind, but [5]now I [1]see.',
];

interface Syllable {
  text: string;
  degree: number | null;
  /** Position in the whole verse, for the chord cursor. */
  index: number;
}
type Word = Syllable[];

const LINES: Word[][] = (() => {
  let index = 0;
  return VERSE.map((line) =>
    line.split(' ').map((word) =>
      word.split('-').map((part) => {
        const m = /^\[(\d)\](.*)$/.exec(part);
        return { text: m ? m[2] : part, degree: m ? Number(m[1]) : null, index: index++ };
      }),
    ),
  );
})();
const WORDS = LINES.flat();
const SYLLABLE_COUNT = WORDS.flat().length;
const LYRICS_TEXT = ['Verse 1', ...LINES.map((line) => line.map((w) => w.map((s) => s.text).join('')).join(' '))].join('\n');
const TITLE = 'Amazing Grace';

const PALETTES = {
  G: ['G', 'Am', 'Bm', 'C', 'D', 'Em', 'F#dim'],
  A: ['A', 'Bm', 'C#m', 'D', 'E', 'F#m', 'G#dim'],
} as const;
type DemoKey = keyof typeof PALETTES;

// The timeline, in milliseconds from the start of each loop.
const T = {
  titleStart: 500,
  titleEnd: 1300,
  lyricsStart: 1500,
  lyricsEnd: 5600,
  toSyllables: 6600,
  wordsStart: 6800,
  wordStep: 55,
  toChords: 9600,
  tapStart: 10200,
  tapStep: 240,
  toExport: 17600,
  transpose: 20600,
  end: 24600,
};
/** How long before moving on the step's button shows as pressed. */
const PRESS_MS = 450;
const STEPS = ['Lyrics', 'Syllables', 'Chords', 'Export'];

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
const progress = (t: number, start: number, end: number) => clamp01((t - start) / (end - start));

function stepAt(t: number): number {
  if (t < T.toSyllables) return 0;
  if (t < T.toChords) return 1;
  if (t < T.toExport) return 2;
  return 3;
}

function usePrefersReducedMotion(): boolean {
  const [reduced, setReduced] = useState(() => window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  useEffect(() => {
    const query = window.matchMedia('(prefers-reduced-motion: reduce)');
    const sync = () => setReduced(query.matches);
    query.addEventListener('change', sync);
    return () => query.removeEventListener('change', sync);
  }, []);
  return reduced;
}

/** Milliseconds into the loop, advancing only while `running`. */
function useLoopClock(running: boolean): number {
  const [t, setT] = useState(0);
  const offset = useRef(0);
  useEffect(() => {
    if (!running) return;
    let frame = 0;
    const started = performance.now() - offset.current;
    const tick = (now: number) => {
      const next = (now - started) % T.end;
      offset.current = next;
      setT(next);
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [running]);
  return t;
}

function ChordLines({ songKey, chordShown, cursor }: { songKey: DemoKey; chordShown: (s: Syllable) => boolean; cursor: number | null }) {
  const palette = PALETTES[songKey];
  return (
    <div className="demo-verse">
      <div className="demo-section-label">Verse 1</div>
      <div className="demo-verse-lines">
        {LINES.map((line, i) => (
          <div className="demo-line" key={i}>
            {line.map((word, w) => (
              <span className="demo-word" key={w}>
                {word.map((s) => (
                  <span key={s.index} className={`demo-syl ${cursor === s.index ? 'demo-syl-current' : ''}`}>
                    {s.degree !== null && chordShown(s) && (
                      // Keyed by the key, so a transposed chord fades in afresh.
                      <span className="demo-chord" key={songKey}>
                        {palette[s.degree - 1]}
                      </span>
                    )}
                    {s.text}
                  </span>
                ))}
              </span>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

export function AddSongDemo() {
  const reducedMotion = usePrefersReducedMotion();
  const [paused, setPaused] = useState(false);
  const [onScreen, setOnScreen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const observer = new IntersectionObserver(([entry]) => setOnScreen(entry.isIntersecting), { threshold: 0.2 });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const clock = useLoopClock(onScreen && !paused && !reducedMotion);
  // With reduced motion, just the finished chart.
  const t = reducedMotion ? T.toExport + 1000 : clock;
  const step = stepAt(t);
  const pressing = (at: number) => t >= at - PRESS_MS && t < at;

  // Step 1: the title, then the lyrics, typed out.
  const titleTyped = TITLE.slice(0, Math.round(progress(t, T.titleStart, T.titleEnd) * TITLE.length));
  const lyricsTyped = LYRICS_TEXT.slice(0, Math.round(progress(t, T.lyricsStart, T.lyricsEnd) * LYRICS_TEXT.length));
  const typingTitle = t >= T.titleStart && t < T.lyricsStart;
  const typingLyrics = t >= T.lyricsStart && step === 0;

  // Step 3: the cursor moves a syllable at a time, and each chord lands halfway through its turn.
  const tapIndex = Math.floor((t - T.tapStart) / T.tapStep);
  const cursor = step === 2 && tapIndex >= 0 && tapIndex < SYLLABLE_COUNT ? tapIndex : null;
  const inTurn = (t - T.tapStart) % T.tapStep;
  const chordPlaced = (s: Syllable) => t >= T.tapStart + s.index * T.tapStep + T.tapStep / 2;
  const currentSyllable = cursor !== null ? WORDS.flat()[cursor] : null;
  const pressedDegree = currentSyllable?.degree != null && inTurn >= T.tapStep / 2 ? currentSyllable.degree : null;

  // Step 4: the chart, then moved from G to A.
  const songKey: DemoKey = t >= T.transpose ? 'A' : 'G';
  const choosingKey = t >= T.transpose - 700 && t < T.transpose + 300;

  return (
    <figure className="add-song-demo" ref={ref} aria-label="How adding a song works, step by step">
      <div className="demo-window" aria-hidden="true">
        <ol className="demo-steps">
          {STEPS.map((label, i) => (
            <li key={label} className={i === step ? 'active' : i < step ? 'done' : undefined}>
              <span className="step-number">{i + 1}</span> {label}
            </li>
          ))}
        </ol>

        <div className="demo-stage">
          {step === 0 && (
            <div className="demo-pane" key="lyrics">
              <h3>1. Song &amp; lyrics</h3>
              <div className="demo-fields">
                <div className="demo-field">
                  <span className="demo-label">Title</span>
                  <div className={`demo-input ${typingTitle ? 'demo-focused' : ''}`}>
                    {titleTyped}
                    {typingTitle && <span className="demo-caret" />}
                  </div>
                </div>
                <div className="demo-field demo-field-key">
                  <span className="demo-label">Key</span>
                  <div className="demo-input demo-select">G Major</div>
                </div>
              </div>
              <span className="demo-label">Lyrics</span>
              <div className={`demo-input demo-textarea ${typingLyrics ? 'demo-focused' : ''}`}>
                {lyricsTyped}
                {typingLyrics && <span className="demo-caret" />}
              </div>
              <div className="demo-actions">
                <span className={`demo-button ${pressing(T.toSyllables) ? 'demo-pressed' : ''}`}>Split into syllables &rarr;</span>
              </div>
            </div>
          )}

          {step === 1 && (
            <div className="demo-pane" key="syllables">
              <h3>2. Review syllables</h3>
              <p className="demo-hint">Each word is split into the syllables you sing. Click a word to fix a break.</p>
              <div className="demo-verse demo-chips">
                <div className="demo-section-label">Verse 1</div>
                {LINES.map((line, i) => (
                  <div className="demo-chip-line" key={i}>
                    {line.map((word) => {
                      const first = word[0].index;
                      const order = WORDS.findIndex((w) => w[0].index === first);
                      const shown = t >= T.wordsStart + order * T.wordStep;
                      return (
                        <span key={first} className={`demo-chip ${shown ? 'demo-chip-in' : ''}`}>
                          {word.map((s) => s.text).join('·')}
                        </span>
                      );
                    })}
                  </div>
                ))}
              </div>
              <div className="demo-actions">
                <span className={`demo-button ${pressing(T.toChords) ? 'demo-pressed' : ''}`}>Continue to chords &rarr;</span>
              </div>
            </div>
          )}

          {step === 2 && (
            <div className="demo-pane" key="chords">
              <h3>3. Place chords</h3>
              <p className="demo-hint">
                <kbd>Space</kbd> moves to the next syllable, <kbd>1</kbd>&ndash;<kbd>7</kbd> places a chord.
              </p>
              <div className="demo-palette">
                {PALETTES.G.map((chord, i) => (
                  <span key={chord} className={`demo-key ${pressedDegree === i + 1 ? 'demo-key-pressed' : ''}`}>
                    <span className="demo-key-number">{i + 1}</span> {chord}
                  </span>
                ))}
              </div>
              <ChordLines songKey="G" chordShown={chordPlaced} cursor={cursor} />
              <div className="demo-actions">
                <span className={`demo-button ${pressing(T.toExport) ? 'demo-pressed' : ''}`}>Continue to export &rarr;</span>
              </div>
            </div>
          )}

          {step === 3 && (
            <div className="demo-pane" key="export">
              <div className="demo-export-bar">
                <h3>4. Print &amp; share</h3>
                <span className="demo-label">Key</span>
                <span className={`demo-input demo-select demo-key-select ${choosingKey ? 'demo-focused' : ''}`} key={songKey}>
                  {songKey} Major
                </span>
                <span className="demo-button">Print</span>
                <span className="demo-button demo-button-outline">Download</span>
              </div>
              <div className="demo-paper">
                <div className="demo-paper-key">Key of {songKey}</div>
                <div className="demo-paper-title">AMAZING GRACE</div>
                <ChordLines songKey={songKey} chordShown={() => true} cursor={null} />
                <div className="demo-paper-credits">Words by John Newton</div>
              </div>
            </div>
          )}
        </div>
      </div>
      {!reducedMotion && (
        <button
          className="secondary demo-pause"
          onClick={() => setPaused((p) => !p)}
          aria-label={paused ? 'Play the demo' : 'Pause the demo'}
        >
          {paused ? 'Play' : 'Pause'}
        </button>
      )}
    </figure>
  );
}
