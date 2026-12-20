import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  SLIDE_CREDIT_PT,
  SLIDE_FONT_PT,
  SLIDE_TITLE_PT,
  madeSectionText,
  reflowText,
  sectionEdit,
  sectionEditState,
  sectionPreview,
  setSlides,
  slideFontSize,
  slideWarning,
  songSections,
  songSlides,
  type Slide,
  type SlideSong,
} from '../lib/slides';
import { SLIDE_STYLE_PRESETS, presetOf, useSlideStyle, useUploadedPicture, type SlideStyle } from '../hooks/useSlideStyle';
import { SLIDE_BACKGROUNDS, UPLOADED_IMAGE, backdropOf, builtInImage, shrinkPicture } from '../lib/slideBackgrounds';
import { MenuPanel } from './RowMenu';
import { shownSectionName } from '../lib/sectionNames';
import type { Block, SectionSlideEdit } from '../types';
import { trackAction } from '../lib/analytics';

/** Whether a color is light, to tell which way to shade a picture behind it. */
function isLight(hex: string): boolean {
  const n = parseInt(hex.slice(1), 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  return 0.299 * r + 0.587 * g + 0.114 * b > 150;
}

/**
 * One slide as the room sees it. Its words size themselves to the slide (container units), so the
 * same slide works as a thumbnail, a preview and the full screen. Lyrics are one size on every
 * slide (SLIDE_FONT_PT); the slides are made so their lines fit across at it.
 */
export function SlideView({
  slide,
  style,
  backdrop,
  black,
  fill,
}: {
  slide: Slide | undefined;
  style: SlideStyle;
  /** The picture behind the words (a CSS background-image), shown blurred. */
  backdrop?: string;
  black?: boolean;
  fill?: boolean;
}) {
  let content = null;
  if (slide && !black) {
    if (slide.kind === 'lyrics') {
      content = (
        <div className="slide-lyrics" style={{ fontSize: slideFontSize(SLIDE_FONT_PT) }}>
          {slide.lines.map((line, i) => (
            <div key={i}>{line}</div>
          ))}
        </div>
      );
    } else if (slide.kind === 'title') {
      content = (
        <div className="slide-title-block">
          <div className="slide-title" style={{ fontSize: slideFontSize(SLIDE_TITLE_PT) }}>
            {slide.title}
          </div>
          {slide.credits.map((line, i) => (
            <div key={i} className="slide-credit" style={{ fontSize: slideFontSize(SLIDE_CREDIT_PT) }}>
              {line}
            </div>
          ))}
        </div>
      );
    }
  }
  return (
    <div className={`slide ${fill ? 'slide-fill' : ''}`} style={black ? { backgroundColor: '#000' } : { backgroundColor: style.background, color: style.text }}>
      {!black && backdrop && (
        <>
          <div className="slide-backdrop" style={{ backgroundImage: backdrop }} />
          {/* Shaded toward the background, so the words read over any picture. */}
          <div className="slide-shade" style={{ background: isLight(style.text) ? 'rgba(0, 0, 0, 0.45)' : 'rgba(255, 255, 255, 0.5)' }} />
        </>
      )}
      {content}
    </div>
  );
}

/** What a slide is, in the operator's list. */
function slideCaption(slide: Slide): string {
  if (slide.kind === 'title') return 'Title';
  if (slide.kind === 'blank') return 'Blank';
  return slide.section || 'Lyrics';
}

/** Typing in a field (a color, the look menu) isn't moving the slides. */
function isTyping(target: EventTarget | null): boolean {
  return target instanceof HTMLElement && (target.isContentEditable || ['INPUT', 'SELECT', 'TEXTAREA'].includes(target.tagName));
}

interface Props {
  /** The set's or song's name, for the header. */
  title: string;
  /** The songs to present, in order. */
  songs: SlideSong[];
  /** Offers editing a song's slides (by its place in `songs`): the reflow text, or undefined to go
   * back to the slides made from its words. */
  onEditSong?: (song: number, text: string | undefined) => void;
  /** Offers editing the (one) song's slides section by section, on its own page: undefined to go
   * back to the slides made from the section's words. */
  onEditSection?: (blockId: string, edit: SectionSlideEdit | undefined) => void;
  onClose: () => void;
}

/**
 * Presents slides, the way ProPresenter or PowerPoint does: this control view (the slide showing,
 * the next one, and every slide to jump to), with the slides shown full screen in this tab or in a
 * window of their own to drag onto the projector's screen.
 */
export function SlidePresenter({ title, songs, onEditSong, onEditSection, onClose }: Props) {
  const canEdit = Boolean(onEditSong || onEditSection);
  const slides = useMemo(() => setSlides(songs), [songs]);
  const songTitles = songs.map((s) => s.title);
  // The song whose slides are being edited, by its place in `songs`.
  const [editing, setEditing] = useState<number | null>(null);
  const [style, setStyle] = useSlideStyle();
  const [uploaded, setUploaded] = useUploadedPicture();
  const backdrop = backdropOf(style.image, uploaded);
  const [pictureError, setPictureError] = useState(false);

  async function upload(file: File | undefined) {
    if (!file) return;
    try {
      setUploaded(await shrinkPicture(file));
      setPictureError(false);
      setStyle({ ...style, image: UPLOADED_IMAGE });
    } catch {
      setPictureError(true);
    }
  }
  const [index, setIndex] = useState(0);
  // Counted once each time the presenter opens, for the site's stats.
  useEffect(() => trackAction('present_slides'), []);
  const [black, setBlack] = useState(false);
  // Presenting in this tab (full screen where the browser allows it).
  const [inTab, setInTab] = useState(false);
  const audienceRef = useRef<HTMLDivElement>(null);
  // The audience window, and where its slide is drawn.
  const [popup, setPopup] = useState<{ win: Window; root: HTMLElement } | null>(null);
  const [popupBlocked, setPopupBlocked] = useState(false);

  // An edit that takes slides away can leave the one showing past the end.
  useEffect(() => {
    if (index > slides.length - 1) setIndex(Math.max(0, slides.length - 1));
  }, [index, slides.length]);

  const go = useCallback(
    (to: number) => {
      setIndex(Math.max(0, Math.min(slides.length - 1, to)));
      setBlack(false);
    },
    [slides.length],
  );
  const next = useCallback(() => {
    setBlack(false);
    setIndex((i) => Math.min(slides.length - 1, i + 1));
  }, [slides.length]);
  const prev = useCallback(() => {
    setBlack(false);
    setIndex((i) => Math.max(0, i - 1));
  }, []);

  const stopInTab = useCallback(() => {
    setInTab(false);
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
  }, []);

  // The keys a presenter (or a clicker, which sends Page Down and Page Up) uses.
  const onKey = useCallback(
    (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || isTyping(e.target)) return;
      // While editing, only Escape (back to presenting) and the audience window's keys count.
      if (editing !== null && e.view === window) {
        if (e.key === 'Escape') {
          e.preventDefault();
          setEditing(null);
        }
        return;
      }
      const handled = (fn: () => void) => {
        e.preventDefault();
        fn();
      };
      switch (e.key) {
        case 'ArrowRight':
        case 'ArrowDown':
        case 'PageDown':
        case ' ':
          return handled(next);
        case 'ArrowLeft':
        case 'ArrowUp':
        case 'PageUp':
          return handled(prev);
        case 'Home':
          return handled(() => go(0));
        case 'End':
          return handled(() => go(slides.length - 1));
        case 'b':
        case 'B':
        case '.':
          return handled(() => setBlack((b) => !b));
        case 'Escape':
          return handled(() => (inTab ? stopInTab() : onClose()));
      }
    },
    [next, prev, go, slides.length, inTab, stopInTab, onClose, editing],
  );

  useEffect(() => {
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onKey]);

  // The page behind stays put while the presenter covers it.
  useEffect(() => {
    const before = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = before;
    };
  }, []);

  // Leaving full screen (Escape, or the browser's own way out) ends presenting in this tab.
  useEffect(() => {
    const onChange = () => {
      if (!document.fullscreenElement) setInTab(false);
    };
    document.addEventListener('fullscreenchange', onChange);
    return () => document.removeEventListener('fullscreenchange', onChange);
  }, []);

  function presentInTab() {
    setInTab(true);
    // Phones that can't go full screen still get the slide over the whole page.
    void audienceRef.current?.requestFullscreen?.().catch(() => {});
  }

  /** Clicking the slide moves on; clicking its left third goes back. */
  function clickAudience(e: { clientX: number }, width: number) {
    if (e.clientX < width / 3) prev();
    else next();
  }

  function openAudienceWindow() {
    if (popup && !popup.win.closed) {
      popup.win.focus();
      return;
    }
    const win = window.open('', 'r4e-slides-audience', 'popup,width=960,height=540');
    if (!win) {
      setPopupBlocked(true);
      return;
    }
    setPopupBlocked(false);
    const doc = win.document;
    doc.title = `${title} · Slides`;
    doc.head.replaceChildren();
    // The page's own styles (and its fonts, found from this page's address).
    const base = doc.createElement('base');
    base.href = window.location.href;
    doc.head.append(base);
    document.querySelectorAll('style, link[rel="stylesheet"]').forEach((node) => doc.head.append(doc.importNode(node, true)));
    doc.body.replaceChildren();
    doc.body.className = 'slides-popup-body';
    const root = doc.createElement('div');
    root.className = 'slides-popup-root';
    doc.body.append(root);
    setPopup({ win, root });
  }

  // The audience window's own keys and clicks, and noticing when it's closed.
  useEffect(() => {
    if (!popup) return;
    const { win } = popup;
    const onClick = (e: MouseEvent) => clickAudience(e, win.innerWidth);
    const onDoubleClick = () => void win.document.documentElement.requestFullscreen?.().catch(() => {});
    win.addEventListener('keydown', onKey);
    win.document.addEventListener('click', onClick);
    win.document.addEventListener('dblclick', onDoubleClick);
    const timer = window.setInterval(() => win.closed && setPopup(null), 500);
    return () => {
      window.clearInterval(timer);
      if (win.closed) return;
      win.removeEventListener('keydown', onKey);
      win.document.removeEventListener('click', onClick);
      win.document.removeEventListener('dblclick', onDoubleClick);
    };
    // clickAudience only calls next and prev, which onKey already follows.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [popup, onKey]);

  // Closing the presenter closes its audience window too.
  const popupRef = useRef(popup);
  popupRef.current = popup;
  useEffect(() => () => popupRef.current?.win.close(), []);

  // Keeps the slide showing in view in the list.
  const listRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    listRef.current?.querySelector('[aria-current="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [index]);

  // The list, a group of slides for each song.
  const groups = useMemo(() => {
    const out: { song: number; items: { slide: Slide; at: number }[] }[] = [];
    slides.forEach((slide, at) => {
      const last = out[out.length - 1];
      if (last && last.song === slide.song) last.items.push({ slide, at });
      else out.push({ song: slide.song, items: [{ slide, at }] });
    });
    return out;
  }, [slides]);

  const current = slides[index];
  const preset = presetOf(style);

  return (
    <div className="slides-presenter" role="dialog" aria-modal="true" aria-label={`Slides: ${title}`}>
      <div className="slides-bar">
        <button className="secondary" onClick={onClose}>
          Close
        </button>
        <h2 className="slides-heading">{title}</h2>
        <span className="toolbar-spacer" />
        <MenuPanel text="Look" label="How the slides look">
          <label className="chart-line-spacing">
            <span>Style</span>
            <select
              className="chart-font-select"
              value={preset?.id ?? 'custom'}
              onChange={(e) => {
                const chosen = SLIDE_STYLE_PRESETS.find((p) => p.id === e.target.value);
                // The colors only: the picture stays.
                if (chosen) setStyle({ ...chosen.style, ...(style.image ? { image: style.image } : {}) });
              }}
            >
              {SLIDE_STYLE_PRESETS.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
              {!preset && <option value="custom">Custom</option>}
            </select>
          </label>
          <label className="chart-line-spacing slides-color">
            <span>Background</span>
            <input type="color" value={style.background} onChange={(e) => setStyle({ ...style, background: e.target.value })} />
          </label>
          <label className="chart-line-spacing">
            <span>Picture</span>
            <select
              className="chart-font-select"
              value={backdrop ? style.image : ''}
              onChange={(e) => {
                const value = e.target.value;
                const builtIn = SLIDE_BACKGROUNDS.find((b) => builtInImage(b.id) === value);
                const { image: _old, ...rest } = style;
                // A built-in picture brings the words' color that reads over it.
                setStyle(value ? { ...rest, image: value, ...(builtIn ? { text: builtIn.text } : {}) } : rest);
              }}
            >
              <option value="">None</option>
              {SLIDE_BACKGROUNDS.map((b) => (
                <option key={b.id} value={builtInImage(b.id)}>
                  {b.name}
                </option>
              ))}
              {uploaded && <option value={UPLOADED_IMAGE}>Your picture</option>}
            </select>
          </label>
          <label className="secondary slides-upload" title="A photo of your own, shown blurred behind the words. Kept in this browser">
            {uploaded ? 'Upload a different picture…' : 'Upload a picture…'}
            <input
              type="file"
              accept="image/*"
              onChange={(e) => {
                void upload(e.target.files?.[0]);
                e.target.value = '';
              }}
            />
          </label>
          {pictureError && <p className="hint library-error">Couldn&rsquo;t open that picture. Try a JPEG or PNG.</p>}
          <label className="chart-line-spacing slides-color">
            <span>Words</span>
            <input type="color" value={style.text} onChange={(e) => setStyle({ ...style, text: e.target.value })} />
          </label>
        </MenuPanel>
        <button className={`secondary ${black ? 'chart-toggle-active' : ''}`} aria-pressed={black} onClick={() => setBlack((b) => !b)} title="Black out the screen (B)">
          Black screen
        </button>
        <button
          className="secondary"
          onClick={openAudienceWindow}
          title="A window of its own for the slides: drag it onto the projector's screen and double-click it to fill the screen. This view stays here to run them"
        >
          {popup ? 'Audience window open' : 'Audience window'}
        </button>
        {canEdit && (
          <button
            className={`secondary ${editing !== null ? 'chart-toggle-active' : ''}`}
            aria-pressed={editing !== null}
            onClick={() => setEditing(editing !== null ? null : (current?.song ?? 0))}
            title={
              onEditSong
                ? 'Change the words and where each slide breaks, for this set'
                : 'Change the words and where each slide breaks, for every set this song is in'
            }
          >
            Edit slides
          </button>
        )}
        <button onClick={presentInTab} title="The slides full screen, here. Escape to come back">
          Present
        </button>
      </div>

      {popupBlocked && <p className="hint library-error slides-note">The browser blocked the audience window. Allow pop-ups for this site and try again.</p>}
      {popup && (
        <p className="hint slides-note">
          Drag the audience window onto the projector&rsquo;s screen and double-click it to fill the screen. Run the slides from here: &rarr; or
          space for next, &larr; back, B black screen.
        </p>
      )}

      {editing !== null && onEditSection && songs[0] ? (
        <SongSlideEditor song={songs[0]} onEdit={onEditSection} style={style} backdrop={backdrop} onDone={() => setEditing(null)} />
      ) : editing !== null && onEditSong && songs[editing] ? (
        <SlideEditor
          songs={songs}
          song={editing}
          onSong={setEditing}
          onEdit={onEditSong}
          style={style}
          backdrop={backdrop}
          onDone={() => setEditing(null)}
        />
      ) : (
      <>
      <div className="slides-stage">
        <div className="slides-now">
          <div className="slides-caption">
            Now: {current ? slideCaption(current) : ''}
            {black && ' (screen black)'}
          </div>
          <SlideView slide={current} style={style} backdrop={backdrop} black={black} />
        </div>
        <div className="slides-side">
          <div className="slides-caption">Next: {slides[index + 1] ? slideCaption(slides[index + 1]) : 'End'}</div>
          <SlideView slide={slides[index + 1]} style={style} backdrop={backdrop} />
          <div className="slides-step">
            <button className="secondary" disabled={index === 0} onClick={prev}>
              &larr; Back
            </button>
            <span className="slides-count">
              {index + 1} / {slides.length}
            </span>
            <button disabled={index >= slides.length - 1} onClick={next}>
              Next &rarr;
            </button>
          </div>
        </div>
      </div>

      <div className="slides-list" ref={listRef}>
        {groups.map((group) => (
          <section key={`${group.song}-${group.items[0].at}`} className="slides-group">
            {(songTitles.length > 1 || canEdit) && (
              <h3 className="slides-group-heading">
                {songTitles.length > 1 && (
                  <span>
                    {group.song + 1}. {songTitles[group.song]?.trim() || 'Untitled'}
                  </span>
                )}
                {songs[group.song]?.customSlides !== undefined && <span className="slides-edited">Edited slides</span>}
                {canEdit && (
                  <button className="link-button" onClick={() => setEditing(group.song)}>
                    Edit
                  </button>
                )}
              </h3>
            )}
            <div className="slides-grid">
              {group.items.map(({ slide, at }) => (
                <button key={slide.key} className={`slides-thumb ${at === index ? 'slides-thumb-current' : ''}`} aria-current={at === index} onClick={() => go(at)}>
                  <SlideView slide={slide} style={style} backdrop={backdrop} />
                  <span className="slides-thumb-caption">{slideCaption(slide)}</span>
                </button>
              ))}
            </div>
          </section>
        ))}
      </div>
      </>
      )}

      {/* The slide full screen in this tab, while presenting here. */}
      <div
        ref={audienceRef}
        className={`slides-audience ${inTab ? 'slides-audience-shown' : ''}`}
        onClick={(e) => clickAudience(e, e.currentTarget.clientWidth)}
      >
        {inTab && <SlideView slide={current} style={style} backdrop={backdrop} black={black} fill />}
      </div>

      {popup && !popup.win.closed && createPortal(<SlideView slide={current} style={style} backdrop={backdrop} black={black} fill />, popup.root)}
    </div>
  );
}

/**
 * Editing one song's slides as text, like ProPresenter's reflow editor: a blank line starts a new
 * slide and a section's name in brackets starts a new section, with the slides it makes beside it.
 * Each change shows on the screen straight away.
 */
function SlideEditor({
  songs,
  song,
  onSong,
  onEdit,
  style,
  backdrop,
  onDone,
}: {
  songs: SlideSong[];
  song: number;
  onSong: (song: number) => void;
  onEdit: (song: number, text: string | undefined) => void;
  style: SlideStyle;
  backdrop?: string;
  onDone: () => void;
}) {
  const current = songs[song];
  const made = useMemo(() => reflowText({ ...current, customSlides: undefined }), [current]);
  const edited = current.customSlides !== undefined;
  const text = current.customSlides ?? made;
  const slides = useMemo(() => songSlides(current, song).filter((s) => s.kind === 'lyrics'), [current, song]);

  return (
    <div className="slides-editor">
      <div className="slides-editor-bar">
        {songs.length > 1 ? (
          <select className="chart-font-select" aria-label="Song" value={song} onChange={(e) => onSong(Number(e.target.value))}>
            {songs.map((s, i) => (
              <option key={i} value={i}>
                {i + 1}. {s.title.trim() || 'Untitled'}
                {s.customSlides !== undefined ? ' (edited)' : ''}
              </option>
            ))}
          </select>
        ) : (
          <strong>{current.title.trim() || 'Untitled'}</strong>
        )}
        <span className="toolbar-spacer" />
        {edited && (
          <button className="secondary" onClick={() => onEdit(song, undefined)} title="Throw away this set's edits: the song's own slides, as they are now">
            Reset to the song&rsquo;s slides
          </button>
        )}
        <button onClick={onDone}>Done</button>
      </div>
      <p className="hint slides-editor-hint">
        A blank line starts a new slide; a name in brackets, like [Chorus], starts a section.
        {edited
          ? ' Edited for this set: later changes to the song’s words, arrangement or slides won’t show here until you reset it.'
          : ' Changes here are for this set only; edit slides on the song’s own page to change them in every set.'}
      </p>
      <div className="slides-editor-body">
        <textarea
          className="slides-editor-text"
          aria-label={`Slides for ${current.title.trim() || 'this song'}`}
          value={text}
          spellCheck={false}
          // Back to the slides made from its words when it's edited back to them.
          onChange={(e) => onEdit(song, e.target.value === made ? undefined : e.target.value)}
        />
        <div className="slides-editor-preview">
          {slides.length === 0 && <p className="hint">No slides: just the title, then a blank one.</p>}
          <div className="slides-grid">
            {slides.map((slide, i) => {
              const warning = slideWarning(slide);
              return (
                <div key={slide.key} className="slides-thumb">
                  <SlideView slide={slide} style={style} backdrop={backdrop} />
                  <span className={`slides-thumb-caption ${warning ? 'slides-warning' : ''}`}>
                    {i + 1}. {warning ?? slideCaption(slide)}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}

/**
 * Editing a song's slides on its own page, section by section: each section once, as text where a
 * blank line starts a new slide, with the slides it makes beside it. Every set the song is in uses
 * them, unless the set's slides were edited for it.
 */
function SongSlideEditor({
  song,
  onEdit,
  style,
  backdrop,
  onDone,
}: {
  song: SlideSong;
  onEdit: (blockId: string, edit: SectionSlideEdit | undefined) => void;
  style: SlideStyle;
  backdrop?: string;
  onDone: () => void;
}) {
  const sections = useMemo(() => songSections(song), [song]);
  const edits = song.sectionEdits;
  const anyEdited = sections.some((b) => sectionEditState(b, edits) === 'edited');

  return (
    <div className="slides-editor">
      <div className="slides-editor-bar">
        <strong>{song.title.trim() || 'Untitled'}</strong>
        <span className="toolbar-spacer" />
        {anyEdited && (
          <button
            className="secondary"
            onClick={() => sections.forEach((b) => edits?.[b.id] && onEdit(b.id, undefined))}
            title="Throw away every section's edits: the slides made from the song's words"
          >
            Reset all
          </button>
        )}
        <button onClick={onDone}>Done</button>
      </div>
      <p className="hint slides-editor-hint">
        A blank line starts a new slide. Each section is edited once and used every time it&rsquo;s sung, here and in every set (except a set whose
        slides were edited for it).
      </p>
      {sections.length === 0 && <p className="hint">No sections with words: just the title, then a blank slide.</p>}
      <div className="slides-sections">
        {sections.map((block) => (
          <SectionSlideEditor key={block.id} block={block} edits={edits} onEdit={onEdit} style={style} backdrop={backdrop} />
        ))}
      </div>
    </div>
  );
}

function SectionSlideEditor({
  block,
  edits,
  onEdit,
  style,
  backdrop,
}: {
  block: Block;
  edits: SlideSong['sectionEdits'];
  onEdit: (blockId: string, edit: SectionSlideEdit | undefined) => void;
  style: SlideStyle;
  backdrop?: string;
}) {
  const state = sectionEditState(block, edits);
  const made = useMemo(() => madeSectionText(block), [block]);
  const text = state === 'edited' && edits?.[block.id] ? edits[block.id].text : made;
  const slides = useMemo(() => sectionPreview(block, text), [block, text]);
  const name = shownSectionName(block.label) || 'Untitled section';

  return (
    <section className="slides-section">
      <h3 className="slides-group-heading">
        <span>{name}</span>
        {state === 'edited' && <span className="slides-edited">Edited</span>}
        {state === 'edited' && (
          <button className="link-button" onClick={() => onEdit(block.id, undefined)}>
            Reset
          </button>
        )}
      </h3>
      {state === 'stale' && (
        <p className="hint slides-warning">This section&rsquo;s words changed since its slides were edited, so they&rsquo;re back to the song&rsquo;s words.</p>
      )}
      <div className="slides-section-body">
        <textarea
          className="slides-editor-text slides-section-text"
          aria-label={`Slides for ${name}`}
          value={text}
          rows={Math.min(14, text.split('\n').length + 1)}
          spellCheck={false}
          onChange={(e) => onEdit(block.id, sectionEdit(block, e.target.value))}
        />
        <div className="slides-grid">
          {slides.map((slide, i) => {
            const warning = slideWarning(slide);
            return (
              <div key={slide.key} className="slides-thumb">
                <SlideView slide={slide} style={style} backdrop={backdrop} />
                <span className={`slides-thumb-caption ${warning ? 'slides-warning' : ''}`}>
                  {i + 1}. {warning ?? name}
                </span>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}

/**
 * A Slides button that opens the presenter for a song or a whole set. `songs` may be loaded only
 * when it's pressed (a set's songs, fetched fresh).
 */
export function SlidesButton({
  title,
  songs,
  disabled,
  onEditSong,
  onEditSection,
}: {
  title: string;
  songs: SlideSong[] | (() => Promise<SlideSong[]>);
  disabled?: boolean;
  /** Offers editing a song's slides, saving the reflow text (undefined: the slides made from its
   * words). */
  onEditSong?: (song: SlideSong, text: string | undefined) => void;
  /** Offers editing the song's slides section by section (a song on its own page). `songs` is
   * then shown as it changes, edits included. */
  onEditSection?: (blockId: string, edit: SectionSlideEdit | undefined) => void;
}) {
  const [open, setOpen] = useState<SlideSong[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);

  async function start() {
    if (Array.isArray(songs)) {
      setOpen(songs);
      return;
    }
    setLoading(true);
    setFailed(false);
    try {
      setOpen(await songs());
    } catch {
      setFailed(true);
    } finally {
      setLoading(false);
    }
  }

  function edit(at: number, text: string | undefined) {
    if (!open?.[at]) return;
    const { customSlides: _old, ...song } = open[at];
    const next = text === undefined ? song : { ...song, customSlides: text };
    setOpen(open.map((s, i) => (i === at ? next : s)));
    onEditSong?.(open[at], text);
  }

  return (
    <>
      <button className="secondary" disabled={disabled || loading} onClick={() => void start()} title={failed ? "Couldn't load the songs. Try again." : 'Show the words on a screen, slide by slide'}>
        {loading ? 'Loading…' : failed ? 'Slides (try again)' : 'Slides'}
      </button>
      {open &&
        createPortal(
          <SlidePresenter
            title={title}
            // A song given as it is (not loaded) is shown as it is now, so edits to it show.
            songs={Array.isArray(songs) ? songs : open}
            onEditSong={onEditSong ? edit : undefined}
            onEditSection={onEditSection}
            onClose={() => setOpen(null)}
          />,
          document.body,
        )}
    </>
  );
}
