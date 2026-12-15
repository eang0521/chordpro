import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import type { ArrangementEntry, KeyName, SongCredits } from '../types';
import type { BlockMap } from '../lib/arrangement';
import type { PlacedLine, SectionDisplayRow } from '../lib/chordChart';
import { capoShapeKey, chartSections, differingVersesText, flattenSections, isChordOnly, keyHeaderText, layoutLine, pageLabelText, songKeys, withShortLabels } from '../lib/chordChart';
import { generateWordDoc } from '../lib/wordDoc';
import { generatePdf } from '../lib/pdfDoc';
import { chartFilename, downloadBlob } from '../lib/download';
import { CHORD_FONT_OPTIONS, getChordFontOption, loadChordFont } from '../lib/chordFonts';
import { creditLines } from '../lib/credits';
import type { PageGeometry, PrintOptions } from '../lib/pageLayout';
import {
  CHORD_SIZE_PT,
  CREDIT_BOTTOM_TWIPS,
  KEY_SIZE_PT,
  LABEL_SIZE_PT,
  LYRIC_SIZE_PT,
  MARGIN_SIDE_PX,
  collapsesVerseChords,
  creditFooter,
  pageGeometry,
  labelColumnTwips,
  measureInFont,
  twipsToPreviewPx,
  MAX_LINE_SPACING,
  MIN_LINE_SPACING,
  clampLineSpacing,
  TITLE_KEY_GAP_PT,
  titleSizePt,
} from '../lib/pageLayout';
import { FIT_MAX_PAGES, PAGE_FIT_SLACK_PT, fitChartSpacing, layoutChartItems } from '../lib/chartLayout';
import { paginateByHeight } from '../lib/pagination';
import { KeyControl } from './KeyControl';
import { CapoSelect } from './CapoControls';
import { PrintOptionsControls } from './PrintOptionsControls';
import { withChorusOnce } from '../lib/setArrangement';
import { transposeKey } from '../lib/musicTheory';
import { useEscapeKey } from '../hooks/useEscapeKey';
import { usePdfOutput } from '../hooks/usePdfOutput';
import { MenuPanel, RowMenu } from './RowMenu';
import { songToChordPro } from '../lib/chordpro';
import { deriveFlatSyllables } from '../lib/arrangement';

// Matches the phone layout in App.css.

interface Props {
  title: string;
  songKey: KeyName;
  onSongKeyChange: (key: KeyName) => void;
  /** Offers the other kind of key (major or minor) too, for the song's own editor. Elsewhere the
   * key only transposes. */
  allowMinorSwitch?: boolean;
  blocks: BlockMap;
  arrangement: ArrangementEntry[];
  fontId: string;
  onFontIdChange: (id: string) => void;
  lineSpacing: number;
  onLineSpacingChange: (value: number) => void;
  /** Full or half sheet, and whether a half sheet collapses the verse chords. */
  printOptions: PrintOptions;
  onPrintOptionsChange: (value: PrintOptions) => void;
  credits: SongCredits;
  /** Closes the dialog. Not used when `inline`. */
  onClose?: () => void;
  /** Shown in the page itself rather than as a dialog, opening on the page layout. */
  inline?: boolean;
  /** Just the pages, as they print, with no controls (a set's charts). Implies `inline`. */
  pagesOnly?: boolean;
  /** A guitarist's capo: the chords are spelled as the shapes they play, and the header gives both
   * keys (see keyHeaderText). */
  capo?: number;
  /** Offers a capo picker beside the key, for a capo chart. */
  onCapoChange?: (capo: number) => void;
  /** Page or compact view, when the screen around the chart keeps track of it. */
  view?: 'page' | 'compact';
  onViewChange?: (view: 'page' | 'compact') => void;
  /** A third view beside Page and Compact (the song's ChordPro text, on its page). */
  otherView?: { label: string; onSelect: () => void };
}

/** Sets the --line-spacing CSS custom property (not a typed React.CSSProperties key). */
function lineSpacingVar(value: number): Record<string, string> {
  return { '--line-spacing': String(value) };
}

/** How much smaller than usual a page draws its chords, section labels and key (a half sheet's
 * are; see PageGeometry), as CSS variables the chart's styles scale those by. */
function sizeVars(geometry: PageGeometry): Record<string, string> {
  return {
    '--chord-shrink': String(geometry.chordSizePt / CHORD_SIZE_PT),
    '--label-shrink': String(geometry.labelSizePt / LABEL_SIZE_PT),
    '--key-shrink': String(geometry.keySizePt / KEY_SIZE_PT),
  };
}

// The title header is its own item so it can be measured and paginated exactly like a
// section row — it only ever lands on page 1, but reusing the same measurement pass keeps the
// pagination math in one place instead of special-casing the first page's available height.
type PageItem = { kind: 'header' } | { kind: 'row'; display: SectionDisplayRow };

/** Chords sit at the same measured offsets the Word export uses for its tab stops, absolutely
 * positioned over unspread lyric text, so the preview matches the doc letter for letter. */
function renderLinePair(placed: PlacedLine, key: number): ReactNode {
  const { lyricLine, chords, indentPt } = placed;
  if (isChordOnly(placed)) {
    // A chord-only line (a turn, an intro...) takes the lyric line's place, in chord type.
    return (
      <div className="chart-line-row" key={key}>
        <div className="chart-chord-only">
          &nbsp;
          {chords.map((c, i) => (
            <span className="chart-chord-label" key={i} style={{ left: `${c.offsetPt / CHORD_SIZE_PT}em` }}>
              <span className="chart-chord-text">{c.label}</span>
            </span>
          ))}
        </div>
      </div>
    );
  }
  return (
    <div className="chart-line-row" key={key}>
      {chords.length > 0 && (
        <div className="chart-chord-line">
          &nbsp;
          {chords.map((c, i) => (
            // The label's own font is the chord size, so its em offset is in chord points.
            <span className="chart-chord-label" key={i} style={{ left: `${c.offsetPt / CHORD_SIZE_PT}em` }}>
              <span className="chart-chord-text">{c.label}</span>
            </span>
          ))}
        </div>
      )}
      {/* The lyrics' own font is the lyric size, so the indent in em is in lyric points. */}
      <div className="chart-syllable" style={indentPt ? { paddingLeft: `${indentPt / LYRIC_SIZE_PT}em` } : undefined}>
        {lyricLine || ' '}
      </div>
    </div>
  );
}

/** Renders one line-pair beside the section-label column, matching the Word doc: the label
 * (shown only on the section's first row) sits on the lyric line, below a spacer the height of
 * the chord line. The label column width is in em of the lyric size, so it matches the doc's
 * physical width in page mode (where 1em = the lyric point size) and scales with the compact view. */
function renderDisplayRow(display: SectionDisplayRow, labelColEm: number, fontFamily: string, contentWidthPx: number): ReactNode {
  const gapClass = `${display.isLastInSection ? 'chart-gap-section' : 'chart-gap-line'}${
    display.row?.gapBefore && !display.isFirstInSection ? ' chart-gap-before' : ''
  }`;
  // Laid out within the page width beside the label column, wrapping where the PDF and Word
  // export do (1pt = 1px here), so the pages measured for Fit to page match what prints.
  const lines = display.row
    ? layoutLine(display.row.tokens, measureInFont(fontFamily), contentWidthPx - labelColEm * LYRIC_SIZE_PT, display.row.repeat)
    : [];
  // Only lines with lyrics get a chord line above them; a chord-only line draws its chords on the
  // lyric line itself, so the label beside it needs no spacer.
  const first = lines[0];
  const hasChords = !!first && first.chords.length > 0 && !isChordOnly(first);
  return (
    <div className={`chart-section-row ${gapClass}`} key={display.key}>
      <div className="chart-label-col" style={{ width: `${labelColEm}em` }}>
        {display.isFirstInSection && display.section.label && (
          <>
            {hasChords && <div className="chart-chord-line">&nbsp;</div>}
            <div className="chart-syllable">
              <span className="chart-section-label">{display.section.label}</span>
            </div>
          </>
        )}
      </div>
      <div className="chart-content-col">{lines.length > 0 ? lines.map(renderLinePair) : <>&nbsp;</>}</div>
    </div>
  );
}

/** How the title line is set: its fitted size, its line's height and the gap below (all in pt),
 * and the key when it goes at the end of the title line (a half sheet). */
interface TitleStyle {
  sizePt: number;
  linePt: number;
  gapPt: number;
  keySizePt: number;
  keyText: string | null;
}

/** The title at its fitted size, in a line box that stays the usual height, as in the PDF and
 * Word export, with the key after it on a half sheet. */
function renderTitle(title: string, { sizePt, linePt, gapPt, keySizePt, keyText }: TitleStyle): ReactNode {
  const style = { fontSize: `${sizePt / LYRIC_SIZE_PT}em`, lineHeight: linePt / sizePt, marginBottom: `${gapPt / sizePt}em` };
  return (
    <div className="chart-doc-title" key="header" style={style}>
      {title || 'Untitled'}
      {keyText && (
        <span className="chart-title-key" style={{ fontSize: `${keySizePt / sizePt}em`, marginLeft: `${TITLE_KEY_GAP_PT / keySizePt}em` }}>
          {keyText}
        </span>
      )}
    </div>
  );
}

function renderPageItem(item: PageItem, title: string, titleStyle: TitleStyle, labelColEm: number, fontFamily: string, contentWidthPx: number): ReactNode {
  return item.kind === 'header' ? renderTitle(title, titleStyle) : renderDisplayRow(item.display, labelColEm, fontFamily, contentWidthPx);
}

export function ChordChartView({
  title,
  songKey,
  onSongKeyChange,
  allowMinorSwitch,
  blocks: songBlocks,
  arrangement: songArrangement,
  fontId,
  onFontIdChange,
  lineSpacing,
  onLineSpacingChange,
  printOptions,
  onPrintOptionsChange,
  credits,
  onClose,
  inline: inlineProp = false,
  pagesOnly = false,
  capo = 0,
  onCapoChange,
  view,
  onViewChange,
  otherView,
}: Props) {
  const inline = inlineProp || pagesOnly;
  const [generating, setGenerating] = useState(false);
  const [ownPageMode, setOwnPageMode] = useState(inline);
  const pageMode = view ? view === 'page' : ownPageMode;
  const setPageMode = (page: boolean) => (onViewChange ? onViewChange(page ? 'page' : 'compact') : setOwnPageMode(page));
  useEscapeKey(inline ? null : (onClose ?? null));
  // Unless "Repeat choruses and turns" is on, later ones are cues (or left out) on the chart and
  // in its downloads; the ChordPro text is still the whole song.
  const { blocks, arrangement } = useMemo(
    () => (!printOptions.repeatAll ? withChorusOnce(songBlocks, songArrangement) : { blocks: songBlocks, arrangement: songArrangement }),
    [printOptions.repeatAll, songBlocks, songArrangement],
  );
  const shapeKey = capoShapeKey(songKey, capo);
  const collapse = collapsesVerseChords(printOptions);
  const collapsed = useMemo(() => chartSections(blocks, arrangement, shapeKey, collapse), [blocks, arrangement, shapeKey, collapse]);
  // Verses whose chords don't match the first verse's, which collapsing hides all the same.
  const collapseWarning = differingVersesText(collapsed);
  // A half sheet is laid out larger than it prints, then shrunk, and set more compactly (see
  // pageGeometry): shorter labels, a smaller title with the key after it, smaller credits.
  const geometry = pageGeometry(printOptions.paper);
  const sections = useMemo(
    () => (geometry.shortLabels ? withShortLabels(collapsed.sections) : collapsed.sections),
    [collapsed, geometry.shortLabels],
  );
  const pageWidthPx = twipsToPreviewPx(geometry.widthTwips);
  const pageHeightPx = twipsToPreviewPx(geometry.heightTwips);
  const contentWidthPx = twipsToPreviewPx(geometry.contentWidthTwips);
  const displayRows = useMemo(() => flattenSections(sections), [sections]);
  const keyHeader = keyHeaderText(sections, shapeKey, capo);
  // The keys the song is played in (not the capo shapes), for the file names.
  const playedKeys = songKeys(sections, shapeKey).map((k) => transposeKey(k, capo));
  const pageItems = useMemo<PageItem[]>(
    () => [{ kind: 'header' }, ...displayRows.map((display) => ({ kind: 'row' as const, display }))],
    [displayRows],
  );
  const font = getChordFontOption(fontId);
  // Chord positions are measured on a canvas, which uses a fallback font until a bundled font
  // has loaded — so re-measure (and re-render) once it's in.
  const [fontLoads, setFontLoads] = useState(0);
  useEffect(() => {
    let cancelled = false;
    loadChordFont(font)
      .then(() => !cancelled && setFontLoads((n) => n + 1))
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [font]);
  const labelColEm = useMemo(() => {
    const labels = [...new Set(displayRows.map((d) => d.section.label))];
    return labelColumnTwips(labels, measureInFont(font.wordFont), geometry.minLabelColumnTwips) / 20 / LYRIC_SIZE_PT;
    // fontLoads: the same font measures differently once it has actually loaded.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [displayRows, font.wordFont, fontLoads, geometry.minLabelColumnTwips]);
  // The credits footer, and the page height left for the song above it.
  const footer = useMemo(
    () => creditFooter(creditLines(credits), measureInFont(font.wordFont), geometry),
    // fontLoads: as above, measure again once the font has loaded.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [credits, font.wordFont, fontLoads, geometry],
  );
  // Long titles shrink to fit on one line, measured as the PDF and Word export measure them.
  // On a half sheet the key ends the title line, so the title leaves room for it.
  const titleKey = geometry.keyOnTitleLine ? keyHeader : null;
  const titleSize = useMemo(
    () => {
      const measure = measureInFont(font.wordFont);
      return titleSizePt(title, measure, geometry, titleKey ? TITLE_KEY_GAP_PT + measure(titleKey, geometry.keySizePt, 'italic') : 0);
    },
    // fontLoads: as above, measure again once the font has loaded.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [title, font.wordFont, fontLoads, geometry, titleKey],
  );
  const titleStyle = useMemo<TitleStyle>(
    () => ({ sizePt: titleSize, linePt: geometry.titleLinePt, gapPt: geometry.titleGapPt, keySizePt: geometry.keySizePt, keyText: titleKey }),
    [titleSize, geometry, titleKey],
  );
  const marginTopPx = twipsToPreviewPx(geometry.marginTopTwips);
  const headerTopPx = twipsToPreviewPx(geometry.headerTopTwips);
  const marginBottomPx = twipsToPreviewPx(footer.marginBottomTwips);
  const contentHeightPx = pageHeightPx - marginTopPx - marginBottomPx;

  // Fit to page: the roomiest line spacing that fits the song on 1 page (or 2 if it must), worked
  // out as the PDF and Word export work it out, so all three agree. Otherwise the song's own.
  const fit = useMemo(
    () => {
      if (!printOptions.fitToPage) return null;
      const measure = measureInFont(font.wordFont);
      const lyricWidth = contentWidthPx - labelColEm * LYRIC_SIZE_PT;
      const atOne = layoutChartItems(sections, measure, measure, lyricWidth, 1, geometry.titleLinePt + geometry.titleGapPt);
      return fitChartSpacing(atOne.items, atOne.groups, contentHeightPx);
    },
    // fontLoads: as above, measure again once the font has loaded.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [printOptions.fitToPage, sections, font.wordFont, fontLoads, contentWidthPx, labelColEm, geometry, contentHeightPx],
  );
  const spacing = fit ? fit.spacing : lineSpacing;
  const fitMessage = !fit
    ? null
    : fit.pages
      ? `Fits on ${fit.pages} ${fit.pages === 1 ? 'page' : 'pages'} at ${fit.spacing.toFixed(2)} spacing`
      : `Too long for ${FIT_MAX_PAGES} pages even at the tightest spacing`;

  // Measure each page item's real rendered height (in a hidden, page-content-width container) so
  // we can greedily pack them into US-Letter pages, matching the margins the Word export uses.
  const itemRefs = useRef<Array<HTMLDivElement | null>>([]);
  const [pages, setPages] = useState<number[][]>([]);

  // On a screen narrower than a page (a phone), the pages are shrunk to fit its width, like a PDF
  // viewer, rather than being cut off.
  const pagesRef = useRef<HTMLDivElement | null>(null);
  const [pageScale, setPageScale] = useState(1);
  useLayoutEffect(() => {
    const el = pagesRef.current;
    if (!el) return;
    // A pixel spare: a scaled page a fraction of a pixel too wide would bring up a scrollbar.
    const fit = () => setPageScale(Math.min(1, (el.clientWidth - 1) / pageWidthPx));
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(el);
    return () => observer.disconnect();
  }, [pageMode, pageWidthPx]);

  // Page items grouped by song section (the title on its own), so a section is never split
  // across pages.
  const groups = useMemo(() => {
    const result: number[][] = [];
    pageItems.forEach((item, i) => {
      const prev = pageItems[i - 1];
      const sameSection = item.kind === 'row' && prev?.kind === 'row' && prev.display.section === item.display.section;
      if (sameSection) result[result.length - 1].push(i);
      else result.push([i]);
    });
    return result;
  }, [pageItems]);

  function measureHeights(): number[] {
    // getBoundingClientRect().height excludes margins (and adjacent margins can collapse), so
    // measure top-to-top distance between consecutive items instead — that's the browser's
    // actual resolved spacing, which top/bottom padding on an item alone wouldn't capture.
    const tops = pageItems.map((_, i) => itemRefs.current[i]?.getBoundingClientRect().top ?? 0);
    return pageItems.map((_, i) => {
      if (i + 1 < pageItems.length) return tops[i + 1] - tops[i];
      return itemRefs.current[i]?.getBoundingClientRect().height ?? 0;
    });
  }

  useLayoutEffect(() => {
    // The same room per page as the PDF and Word export allow, so a section that only just fits
    // (or only just doesn't) breaks onto the same page here as it does there.
    setPages(paginateByHeight(measureHeights(), groups, contentHeightPx + PAGE_FIT_SLACK_PT));
    // measureHeights only reads the DOM rendered from these.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pageItems, groups, font.cssFont, spacing, fontLoads, contentHeightPx, contentWidthPx, titleStyle]);

  async function downloadDocx() {
    setGenerating(true);
    try {
      const blob = await generateWordDoc(title, songKey, blocks, arrangement, fontId, lineSpacing, credits, capo, printOptions.fitToPage);
      downloadBlob(blob, chartFilename(title, playedKeys, 'docx'));
    } finally {
      setGenerating(false);
    }
  }

  function downloadChordPro() {
    const text = songToChordPro({ title, key: songKey, syllables: deriveFlatSyllables(songBlocks, songArrangement), credits });
    downloadBlob(new Blob([text], { type: 'text/plain' }), chartFilename(title, playedKeys, 'cho'));
  }

  const pdf = usePdfOutput(async () => ({
    blob: await generatePdf(title, songKey, blocks, arrangement, fontId, lineSpacing, credits, capo, printOptions),
    filename: chartFilename(title, playedKeys, 'pdf'),
  }));

  const panel = (
    <div
      className={inline ? 'chart-inline' : `arrangement-panel chart-panel ${pageMode ? 'chart-panel-wide' : ''}`}
      onClick={(e) => e.stopPropagation()}
    >
      {!pagesOnly && (
        <div className="arrangement-panel-header">
          <h2>
            {title || 'Untitled'} <span className="chart-key">({songKey}{capo ? `, capo ${capo}` : ''})</span>
          </h2>
          {/* One row: the key, how it's shown, and printing; downloads and page setup drop down. */}
          <div className="chart-panel-actions">
            <KeyControl songKey={songKey} onChange={onSongKeyChange} allowMinorSwitch={allowMinorSwitch} />
            {onCapoChange && <CapoSelect capo={capo} keys={playedKeys} onChange={onCapoChange} />}
            <span className="capo-switch" role="group" aria-label="Chart view">
              <button className={`secondary ${pageMode ? 'chart-toggle-active' : ''}`} aria-pressed={pageMode} onClick={() => setPageMode(true)}>
                Page
              </button>
              <button className={`secondary ${pageMode ? '' : 'chart-toggle-active'}`} aria-pressed={!pageMode} onClick={() => setPageMode(false)}>
                Compact
              </button>
              {otherView && (
                <button className="secondary" aria-pressed={false} onClick={otherView.onSelect}>
                  {otherView.label}
                </button>
              )}
            </span>
            <button disabled={pdf.busy !== null} onClick={pdf.print}>
              {pdf.busy === 'print' ? 'Getting it ready…' : 'Print'}
            </button>
            <RowMenu
              text={pdf.busy === 'download' ? 'Making PDF…' : generating ? 'Making Word file…' : 'Download'}
              label="Download the chart"
              disabled={pdf.busy !== null || generating}
              items={[
                { label: 'PDF', onSelect: () => void pdf.download() },
                {
                  label: printOptions.paper === 'half' ? 'Word (.docx, full sheet)' : 'Word (.docx)',
                  onSelect: () => void downloadDocx(),
                },
                { label: 'ChordPro (.cho)', onSelect: downloadChordPro },
              ]}
            />
            <MenuPanel text="Layout" label="Font, paper and line spacing">
              <label className="menu-panel-field">
                <span>Font</span>
                <select className="chart-font-select" value={fontId} onChange={(e) => onFontIdChange(e.target.value)}>
                  {CHORD_FONT_OPTIONS.map((opt) => (
                    <option key={opt.id} value={opt.id}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </label>
              <PrintOptionsControls value={printOptions} onChange={onPrintOptionsChange} />
              {/* The song's own spacing, when it isn't fitted to the page. */}
              {!printOptions.fitToPage && (
                <label className="chart-line-spacing">
                  <span>Line spacing</span>
                  <input
                    type="number"
                    min={MIN_LINE_SPACING}
                    max={MAX_LINE_SPACING}
                    step={0.05}
                    value={lineSpacing}
                    onChange={(e) => {
                      const v = Number(e.target.value);
                      if (!Number.isNaN(v)) onLineSpacingChange(clampLineSpacing(v));
                    }}
                  />
                </label>
              )}
              {fitMessage && <p className="hint chart-fit-message">{fitMessage}</p>}
            </MenuPanel>
            {!inline && (
              <button className="secondary chart-done" onClick={onClose}>
                Done
              </button>
            )}
          </div>
        </div>
      )}

      {pdf.error && !pagesOnly && <p className="hint library-error">{pdf.error}</p>}
      {/* Fitting that failed is worth seeing without opening Layout. */}
      {fit && !fit.pages && !pagesOnly && <p className="hint chart-fit-message warning">{fitMessage}</p>}
      {collapseWarning && (
        <p className="hint chart-collapse-warning" role="alert">
          {/* A set shows several songs' charts, so it says which song. */}
          {pagesOnly ? `${title || 'Untitled'}: ${collapseWarning}` : collapseWarning}
        </p>
      )}

      {displayRows.length === 0 && <p className="hint">Nothing to show yet &mdash; split some lyrics into syllables first.</p>}

      {/* Hidden measurement pass: same width as a page's printable area, so wrapping (and
          therefore each item's true height) matches what page mode will actually show. */}
      <div
        className="chart-measure"
        style={{ fontFamily: font.cssFont, fontSize: LYRIC_SIZE_PT, width: contentWidthPx, ...lineSpacingVar(spacing), ...sizeVars(geometry) }}
      >
        {pageItems.map((item, i) => (
          <div key={i} ref={(el) => { itemRefs.current[i] = el; }}>
            {renderPageItem(item, title, titleStyle, labelColEm, font.wordFont, contentWidthPx)}
          </div>
        ))}
      </div>

      {pageMode ? (
        <div className="chart-pages" ref={pagesRef}>
          {pages.map((indices, pageIndex) => (
            // Takes the shrunk page's size, since a CSS scale leaves the page's layout box full size.
            <div className="chart-page-frame" style={{ width: pageWidthPx * pageScale, height: pageHeightPx * pageScale }} key={pageIndex}>
              <div
                className="chart-page"
                style={{
                  width: pageWidthPx,
                  height: pageHeightPx,
                  ...(pageScale < 1 ? { transform: `scale(${pageScale})`, transformOrigin: 'top left' } : {}),
                }}
              >
                <div
                  className="chart-page-content"
                  style={{
                    fontFamily: font.cssFont,
                    fontSize: LYRIC_SIZE_PT,
                    padding: `${marginTopPx}px ${MARGIN_SIDE_PX}px ${marginBottomPx}px`,
                    ...lineSpacingVar(spacing),
                    ...sizeVars(geometry),
                  }}
                >
                  {/* Only the first page has the key, like the Word and PDF exports; a multi-page
                      chart labels every page at the top right, level with it. */}
                  {pageIndex === 0 && !titleKey && (
                    <div className="chart-page-header" style={{ top: headerTopPx, left: MARGIN_SIDE_PX }}>
                      {keyHeader}
                    </div>
                  )}
                  {pages.length > 1 && (
                    <div className="chart-page-header" style={{ top: headerTopPx, right: MARGIN_SIDE_PX }}>
                      {pageLabelText(title, pageIndex, pages.length)}
                    </div>
                  )}
                  {/* Until it's re-paginated, a chart that just lost rows can have page breaks
                      for rows it no longer has. */}
                  {indices.filter((i) => i < pageItems.length).map((i) => (
                    <div key={i}>{renderPageItem(pageItems[i], title, titleStyle, labelColEm, font.wordFont, contentWidthPx)}</div>
                  ))}
                </div>
                {footer.lines.length > 0 && (
                  // Wrapped exactly where the Word doc and PDF wrap it, so the line count (and
                  // so the room left for the song) matches.
                  <div
                    className="chart-page-credits"
                    style={{
                      fontFamily: font.cssFont,
                      fontSize: geometry.creditSizePt,
                      lineHeight: `${geometry.creditLinePt}px`,
                      bottom: twipsToPreviewPx(CREDIT_BOTTOM_TWIPS),
                      left: MARGIN_SIDE_PX,
                      right: MARGIN_SIDE_PX,
                    }}
                  >
                    {footer.lines.map((line, i) => (
                      <div key={i}>{line}</div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="chord-chart" style={{ fontFamily: font.cssFont, ...lineSpacingVar(spacing), ...sizeVars(geometry) }}>
          <div className="chart-page-header">{keyHeader}</div>
          {/* The key has its own line above in compact view. */}
          {renderTitle(title, { ...titleStyle, keyText: null })}
          {displayRows.map((display) => renderDisplayRow(display, labelColEm, font.wordFont, contentWidthPx))}
          {footer.lines.length > 0 && (
            <div className="chart-compact-credits">
              {creditLines(credits).map((line) => (
                <div key={line}>{line}</div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );

  if (inline) return panel;
  return (
    <div className="arrangement-overlay" onClick={onClose}>
      {panel}
    </div>
  );
}
