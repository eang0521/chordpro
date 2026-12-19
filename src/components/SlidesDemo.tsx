import { useMemo, useState } from 'react';
import { SlideView } from './SlidePresenter';
import { useDemoClock } from '../hooks/useDemoClock';
import { parseReflow, reflowText, songSlides, type Slide, type SlideSong } from '../lib/slides';
import { SLIDE_BACKGROUNDS } from '../lib/slideBackgrounds';
import { sampleSong } from '../lib/sampleSong';
import { lyricLines } from '../lib/lyricsText';

/**
 * The home page's walk through the slides: made from the chart by themselves, one reshaped in the
 * reflow editor, then presented. The slides are the real ones (lib/slides.ts and SlideView) made
 * from the sample hymn; only the clicks and keys are acted out. Every frame is worked out from one
 * clock, which runs only while the demo is on screen (see useDemoClock).
 */

const T = {
  thumbsStart: 900,
  thumbStep: 420,
  toReflow: 7600,
  caretAt: 9000,
  split: 10600,
  toPresent: 15600,
  advance: [17200, 18800, 20400, 22000],
  look: 19600,
  blackStart: 23600,
  blackEnd: 25000,
  end: 27000,
};
const SCENES = ['Made for you', 'Reflow editor', 'Present'];
/** Slides shown in the first scene, before a tile counting the rest; and in the presenter's strip. */
const MADE_SHOWN = 5;
const STRIP_SHOWN = 6;
const STYLE = { background: '#000000', text: '#ffffff' };
const LOOKS = [SLIDE_BACKGROUNDS[0], SLIDE_BACKGROUNDS[1]]; // Dawn, then Ocean

function sceneAt(t: number): number {
  if (t < T.toReflow) return 0;
  if (t < T.toPresent) return 1;
  return 2;
}

function Thumb({ slide, backdrop, caption, current }: { slide: Slide; backdrop?: string; caption: string; current?: boolean }) {
  return (
    <div className={`sdemo-thumb ${current ? 'sdemo-thumb-current' : ''}`}>
      <SlideView slide={slide} style={STYLE} backdrop={backdrop} />
      <span className="sdemo-thumb-caption">{caption}</span>
    </div>
  );
}

const captionOf = (slide: Slide) => (slide.kind === 'title' ? 'Title' : slide.kind === 'blank' ? 'Blank' : slide.section || 'Lyrics');

export function SlidesDemo() {
  const [paused, setPaused] = useState(false);
  const { ref, t: clock, reducedMotion } = useDemoClock<HTMLElement>(T.end, paused);
  // With reduced motion, the slides being presented.
  const t = reducedMotion ? T.advance[1] + 400 : clock;
  const scene = sceneAt(t);

  const song = useMemo<SlideSong>(() => ({ title: 'Amazing Grace', ...sampleSong() }), []);
  const made = useMemo(() => songSlides(song), [song]);
  // The reflow text, and the same with verse 1's first slide break moved up a line, so "That
  // saved a wretch like me" opens the second slide. (The text starts "[Verse 1]", then the first
  // line of words split in two, then the third line and the blank line after it.)
  const { text, edited, caretLine } = useMemo(() => {
    const original = reflowText(song);
    const lines = original.split('\n');
    const blank = lines.indexOf('');
    const moved = blank > 2 ? [...lines.slice(0, blank - 1), '', lines[blank - 1], ...lines.slice(blank + 1)] : lines;
    return { text: original, edited: moved.join('\n'), caretLine: blank - 2 };
  }, [song]);

  const split = t >= T.split;
  const reflow = split ? edited : text;
  const reflowSlides = useMemo(() => parseReflow(reflow), [reflow]);
  const presented = useMemo<Slide[]>(
    () => [made[0], ...parseReflow(edited), { kind: 'blank', key: 'blank', song: 0 }],
    [made, edited],
  );

  // Scene 3: which slide is up, the picture behind the words, and the screen blacked out.
  const index = T.advance.filter((at) => t >= at).length;
  const look = t >= T.look ? LOOKS[1] : LOOKS[0];
  const black = t >= T.blackStart && t < T.blackEnd;
  const keyShown =
    T.advance.some((at) => t >= at - 250 && t < at + 150) ? '→' : t >= T.blackStart - 250 && t < T.blackStart + 400 ? 'B' : t >= T.blackEnd - 250 && t < T.blackEnd + 150 ? 'B' : null;
  const choosingLook = t >= T.look - 700 && t < T.look + 300;

  const editorLines = reflow.split('\n').slice(0, 13);
  const stripStart = Math.max(0, Math.min(index - 1, presented.length - STRIP_SHOWN));

  return (
    <figure className="slides-demo" ref={ref} aria-label="Slides made from a chart, edited in the reflow editor, then presented">
      <div className="demo-window" aria-hidden="true">
        <ol className="demo-steps">
          {SCENES.map((label, i) => (
            <li key={label} className={i === scene ? 'active' : i < scene ? 'done' : undefined}>
              <span className="step-number">{i + 1}</span> {label}
            </li>
          ))}
        </ol>

        <div className="demo-stage sdemo-stage">
          {scene === 0 && (
            <div className="demo-pane sdemo-made" key="made">
              <div className="sdemo-made-head">
                <h3>Ready the moment the chart is</h3>
                <p className="demo-hint">No one retypes the words. Every verse and chorus comes in the order you sing them, and a whole set&rsquo;s slides come together at once.</p>
              </div>
              <div className="sdemo-made-body">
                <div className="sdemo-chart">
                  <div className="demo-paper-title">AMAZING GRACE</div>
                  {song.arrangement.slice(0, 2).map((id) => {
                    const block = typeof id === 'string' ? song.blocks[id] : undefined;
                    if (!block) return null;
                    return (
                      <div key={block.id} className="sdemo-chart-section">
                        <div className="demo-section-label">{block.label}</div>
                        {lyricLines(block).map((line) => (
                          <div key={line}>{line}</div>
                        ))}
                      </div>
                    );
                  })}
                  <div className="sdemo-chart-more">Verses 3 and 4&hellip;</div>
                </div>
                <span className="sdemo-arrow">&rarr;</span>
                <div className="sdemo-grid">
                  {made.slice(0, MADE_SHOWN).map((slide, i) =>
                    t >= T.thumbsStart + i * T.thumbStep ? (
                      <div className="sdemo-pop" key={slide.key}>
                        <Thumb slide={slide} caption={captionOf(slide)} />
                      </div>
                    ) : (
                      <div className="sdemo-thumb-placeholder" key={slide.key} />
                    ),
                  )}
                  {made.length > MADE_SHOWN &&
                    (t >= T.thumbsStart + MADE_SHOWN * T.thumbStep ? (
                      <div className="sdemo-pop sdemo-more" key="more">
                        +{made.length - MADE_SHOWN} more
                      </div>
                    ) : (
                      <div className="sdemo-thumb-placeholder" key="more" />
                    ))}
                </div>
              </div>
            </div>
          )}

          {scene === 1 && (
            <div className="demo-pane" key="reflow">
              <div className="sdemo-reflow-head">
                <h3>Reshape any slide as text</h3>
                {split && <span className="sdemo-edited">Edited slides</span>}
              </div>
              <p className="demo-hint">Move a line break and the slides follow as you type. Edit a song&rsquo;s slides once, and every set it&rsquo;s in uses them.</p>
              <div className="sdemo-reflow">
                <div className="demo-input sdemo-reflow-text demo-focused">
                  {editorLines.map((line, i) => (
                    <div key={i} className={/^\[.*\]$/.test(line) ? 'sdemo-reflow-section' : undefined}>
                      {line || '\u00a0'}
                      {/* The caret where the line break goes, after verse 1's second line. */}
                      {t >= T.caretAt && i === (split ? caretLine + 1 : caretLine) && <span className="demo-caret" />}
                    </div>
                  ))}
                </div>
                <div className="sdemo-reflow-preview">
                  {reflowSlides.slice(0, 4).map((slide) => (
                    // Keyed by the lines, so a slide that changes pops in afresh.
                    <div className="sdemo-pop" key={slide.lines.join('|')}>
                      <Thumb slide={slide} caption={captionOf(slide)} />
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {scene === 2 && (
            <div className="demo-pane" key="present">
              <div className="sdemo-present-bar">
                <h3>Run them from the browser</h3>
                <span className={`demo-input demo-select sdemo-look ${choosingLook ? 'demo-focused' : ''}`}>Look: {look.name}</span>
                <span className={`demo-button demo-button-outline ${black ? 'sdemo-black-on' : ''}`}>Black</span>
                <span className="demo-button">Present</span>
              </div>
              <div className="sdemo-present">
                <div className="sdemo-now">
                  <span className="sdemo-caption">Now: {captionOf(presented[index])}</span>
                  <SlideView slide={presented[index]} style={STYLE} backdrop={look.css} black={black} />
                  {keyShown && (
                    <kbd className="sdemo-keypress" key={keyShown + index}>
                      {keyShown}
                    </kbd>
                  )}
                </div>
                <div className="sdemo-side">
                  <span className="sdemo-caption">Next: {presented[index + 1] ? captionOf(presented[index + 1]) : 'End'}</span>
                  {presented[index + 1] && <SlideView slide={presented[index + 1]} style={STYLE} backdrop={look.css} />}
                </div>
              </div>
              <div className="sdemo-strip">
                {presented.slice(stripStart, stripStart + STRIP_SHOWN).map((slide, i) => (
                  <Thumb key={slide.key} slide={slide} backdrop={look.css} caption={captionOf(slide)} current={stripStart + i === index} />
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
      {!reducedMotion && (
        <button className="secondary demo-pause" onClick={() => setPaused((p) => !p)} aria-label={paused ? 'Play the demo' : 'Pause the demo'}>
          {paused ? 'Play' : 'Pause'}
        </button>
      )}
    </figure>
  );
}
