import type { IRunOptions, ISectionOptions, Paragraph } from 'docx';
import type { ArrangementEntry, KeyName, SongCredits } from '../types';
import type { BlockMap } from './arrangement';
import type { ContentsEntry } from './bookOptions';
import { PAGE_FIT_SLACK_PT, TITLE_LINE_PT, fitChartSpacing, layoutChartItems, layoutRow } from './chartLayout';
import { capoShapeKey, chartSections, continuedTitle, isChordOnly, keyHeaderText, lyricsOnlySections } from './chordChart';
import { fetchFontFile, getChordFontOption, loadChordFont } from './chordFonts';
import { contentsRows, qrParagraphs } from './docxContents';
import { embedFontStyles } from './docxFonts';
import { creditLines } from './credits';
import {
  CHORD_LINE_PT,
  CONTENT_WIDTH_TWIPS,
  CHORD_SIZE_PT,
  CREDIT_BOTTOM_TWIPS,
  CREDIT_LINE_PT,
  CREDIT_SIZE_PT,
  HEADER_TOP_TWIPS,
  KEY_SIZE_PT,
  LABEL_SIZE_PT,
  LYRIC_LINE_PT,
  LYRIC_SIZE_PT,
  MARGIN_SIDE_TWIPS,
  MARGIN_TOP_TWIPS,
  PAGE_HEIGHT_TWIPS,
  PAGE_WIDTH_TWIPS,
  SECTION_GAP_PT,
  TITLE_GAP_PT,
  creditFooter,
  labelColumnTwips,
  measureInFont,
  titleSizePt,
} from './pageLayout';
import { paginateByHeight } from './pagination';

const halfPt = (pt: number) => pt * 2; // docx run sizes are in half-points
const twips = (pt: number) => Math.round(pt * 20);
/** Builds a downloadable .docx chord chart laid out like a typical printed worship chart: "Key
 * of X" in the page header, a centered all-caps title, then each section with its label in a
 * left column on the first lyric line and italic chords tight above the bold lyrics.
 * `lineSpacing` scales every line height and gap (1.0 = normal), unless `fitToPage` picks the
 * spacing that fits the page, as the preview and PDF do. The writers and copyright go
 * in the footer of every page. */
export async function generateWordDoc(
  title: string,
  key: KeyName,
  blocks: BlockMap,
  arrangement: ArrangementEntry[],
  fontId: string,
  ownSpacing = 1,
  credits?: SongCredits,
  capo = 0,
  fitToPage = false,
): Promise<Blob> {
  return generateSongsWordDoc([{ title, key, blocks, arrangement, fontId, lineSpacing: ownSpacing, credits, capo, fitToPage }]);
}

/** One song for a Word chart (see generateWordDoc). */
export interface WordSong {
  title: string;
  key: KeyName;
  blocks: BlockMap;
  arrangement: ArrangementEntry[];
  fontId: string;
  lineSpacing?: number;
  credits?: SongCredits;
  capo?: number;
  fitToPage?: boolean;
  /** A lyric sheet: no chords and no key (see PdfSong.lyricsOnly). */
  lyricsOnly?: { sectionNames: boolean };
}

/** Several songs' charts in one .docx, as generateWordDoc lays each out: each starts a page of
 * its own, with its own key header, page numbers and credits, and `contents` before the first or
 * after the last. Every font used travels inside. */
export async function generateSongsWordDoc(songs: WordSong[], contents?: WordContents): Promise<Blob> {
  // Loaded on demand — the docx package is sizable and most sessions never export a Word doc.
  const docx = await import('docx');
  const built = await Promise.all(songs.map((song) => chartSection(docx, song)));
  const listed = contents && (await contentsSection(docx, contents));
  const fonts = new Map([...built, ...(listed ? [listed] : [])].map((b) => [b.font.wordFont, b]));
  const sections = built.map((b) => b.section);
  if (listed) sections.splice(contents.onBack ? sections.length : 0, 0, listed.section);
  const doc = new docx.Document({
    // docx types this as a Node Buffer, but only reads it as bytes, so a Uint8Array works.
    fonts: [...fonts.values()].flatMap((b) => (b.fontFiles ? [{ name: b.font.wordFont, data: b.fontFiles[0] as unknown as Buffer }] : [])),
    styles: { default: { document: { run: { font: built[0]?.font.wordFont } } } },
    sections,
  });
  let blob = await docx.Packer.toBlob(doc);
  for (const { font, fontFiles } of fonts.values()) {
    if (!fontFiles) continue;
    const [, bold, italic, boldItalic] = fontFiles;
    blob = await embedFontStyles(blob, font.wordFont, { Bold: bold, Italic: italic, BoldItalic: boldItalic });
  }
  return blob;
}

/** Contents to go with several songs' charts in Word. */
export interface WordContents {
  /** The set's name, heading them. */
  name: string;
  entries: ContentsEntry[];
  onBack: boolean;
  /** The share link, for its QR code under them. */
  qrUrl?: string;
}

/** The bundled font's files, which travel inside the document so it looks right on computers
 * without the font. */
const wordFontFiles = async ({ files }: ReturnType<typeof getChordFontOption>) =>
  files ? Promise.all([files.regular, files.bold, files.italic, files.boldItalic].map(fetchFontFile)) : null;

/** A set's contents as a section of a Word document, with the font files it needs. */
async function contentsSection(docx: typeof import('docx'), { name, entries, qrUrl }: WordContents) {
  const { Paragraph, TextRun } = docx;
  const font = getChordFontOption('atkinson');
  const section: ISectionOptions = {
    properties: {
      page: {
        size: { width: PAGE_WIDTH_TWIPS, height: PAGE_HEIGHT_TWIPS },
        margin: { top: MARGIN_SIDE_TWIPS, bottom: MARGIN_SIDE_TWIPS, left: MARGIN_SIDE_TWIPS, right: MARGIN_SIDE_TWIPS },
      },
    },
    // Its own empty header and footer: Word would otherwise carry on the last song's.
    headers: { default: new docx.Header({ children: [new Paragraph({})] }) },
    footers: { default: new docx.Footer({ children: [new Paragraph({})] }) },
    children: [
      new Paragraph({ spacing: { after: twips(14) }, children: [new TextRun({ text: name, bold: true, size: halfPt(22), font: font.wordFont })] }),
      ...contentsRows(docx, entries, CONTENT_WIDTH_TWIPS, font.wordFont),
      ...(qrUrl ? await qrParagraphs(docx, qrUrl, font.wordFont, 36) : []),
    ],
  };
  return { section, font, fontFiles: await wordFontFiles(font) };
}

/** One song's chart as a section of a Word document, with the font files it needs. */
async function chartSection(docx: typeof import('docx'), song: WordSong) {
  const { title, key, blocks, arrangement, fontId, credits } = song;
  const ownSpacing = song.lineSpacing ?? 1;
  const capo = song.capo ?? 0;
  const fitToPage = !!song.fitToPage;
  const { AlignmentType, Footer, Header, LineRuleType, PageNumber, Paragraph, Tab, TabStopType, TextRun } = docx;
  const font = getChordFontOption(fontId);
  await loadChordFont(font); // measuring chord positions needs the real font loaded
  // With a capo, the chords are spelled as the shapes the guitarist plays.
  const shapeKey = capoShapeKey(key, capo);
  const lyricsOnly = song.lyricsOnly;
  const charted = chartSections(blocks, arrangement, shapeKey).sections;
  const sections = lyricsOnly ? lyricsOnlySections(charted, lyricsOnly.sectionNames) : charted;
  const measure = measureInFont(font.wordFont);
  const labelCol = lyricsOnly && !lyricsOnly.sectionNames ? 0 : labelColumnTwips(sections.map((s) => s.label), measure);
  const lyricWidthPt = (CONTENT_WIDTH_TWIPS - labelCol) / 20;
  const footer = creditFooter(creditLines(credits), measure);
  // Word paginates the doc itself, but it breaks where the preview does (sections are kept
  // together), so the preview's page count says whether the chart needs page labels at all.
  const contentHeightPt = (PAGE_HEIGHT_TWIPS - MARGIN_TOP_TWIPS - footer.marginBottomTwips) / 20;
  const atOne = fitToPage ? layoutChartItems(sections, measure, measure, lyricWidthPt, 1, undefined, !!lyricsOnly) : null;
  const lineSpacing = atOne ? fitChartSpacing(atOne.items, atOne.groups, contentHeightPt).spacing : ownSpacing;
  const { items, groups } = layoutChartItems(sections, measure, measure, lyricWidthPt, lineSpacing, undefined, !!lyricsOnly);
  const multiPage = paginateByHeight(items.map((item) => item.height), groups, contentHeightPt + PAGE_FIT_SLACK_PT).length > 1;

  const exactLine = (pt: number, afterPt = 0, beforePt = 0) => ({
    before: twips(beforePt * lineSpacing),
    after: twips(afterPt * lineSpacing),
    line: twips(pt * lineSpacing),
    lineRule: LineRuleType.EXACT,
  });
  const labelRun = (label: string) =>
    new TextRun({ text: label, bold: true, size: halfPt(LABEL_SIZE_PT), font: font.wordFont });
  // A lyric sheet's lyrics are plain, and without section names a chorus is in italics (as the PDF).
  const lyricRun = (text: string, chorus = false) =>
    new TextRun({ text: text || ' ', bold: !lyricsOnly, italics: chorus, size: halfPt(LYRIC_SIZE_PT), font: font.wordFont });
  const italicChorus = !!lyricsOnly && !lyricsOnly.sectionNames;

  const body: Paragraph[] = [
    new Paragraph({
      alignment: AlignmentType.CENTER,
      // A shrunken long title keeps the usual line height, like the preview and PDF.
      spacing: { after: twips(TITLE_GAP_PT), line: twips(TITLE_LINE_PT), lineRule: LineRuleType.EXACT },
      keepNext: true,
      children: [
        new TextRun({ text: title || 'Untitled', bold: true, allCaps: true, size: halfPt(titleSizePt(title, measure)), font: font.wordFont }),
      ],
    }),
  ];

  sections.forEach((section) => {
    if (section.lineRows.length === 0) {
      if (section.label) body.push(new Paragraph({ spacing: exactLine(LYRIC_LINE_PT, SECTION_GAP_PT), keepNext: true, children: [labelRun(section.label)] }));
      return;
    }
    // Each row laid out within the page width, wrapping exactly where the preview and PDF do.
    // A row's first piece carries the space for a blank line splitting the section (not on the
    // section's first row).
    const pieces = section.lineRows.flatMap((row, r) =>
      layoutRow(row, measure, measure, lyricWidthPt, !!lyricsOnly).map((placed, j) => ({
        placed,
        gapBefore: j === 0 && r > 0 && row.gapBefore ? SECTION_GAP_PT : 0,
      })),
    );
    pieces.forEach(({ placed, gapBefore }, i) => {
      const { lyricLine, chords, indentPt } = placed;
      const isLast = i === pieces.length - 1;
      const withLabel = i === 0 && section.label;
      // Word measures tab stops from the left margin, so offset by the label column.
      const chordTabStops = chords.map((c) => ({ type: TabStopType.LEFT, position: labelCol + twips(c.offsetPt) }));
      const chordRuns = chords.map(
        (c) => new TextRun({ children: [new Tab(), c.label], italics: true, size: halfPt(CHORD_SIZE_PT), font: font.wordFont }),
      );

      if (isChordOnly(placed)) {
        // A chord-only line (a turn, an intro...) takes the lyric line's place: one line, with
        // the label (which is narrower than its column) followed by tabs to each chord.
        body.push(
          new Paragraph({
            spacing: exactLine(LYRIC_LINE_PT, isLast ? SECTION_GAP_PT : 0, gapBefore),
            keepNext: !isLast,
            keepLines: true,
            tabStops: chordTabStops,
            children: withLabel ? [labelRun(section.label), ...chordRuns] : chordRuns,
          }),
        );
        return;
      }

      if (chords.length > 0) {
        body.push(
          new Paragraph({
            spacing: exactLine(CHORD_LINE_PT, 0, gapBefore),
            // Every line of a section keeps with the next one, so Word never splits a section
            // across pages (matching the preview's pagination).
            keepNext: true,
            keepLines: true,
            tabStops: chordTabStops,
            children: chordRuns,
          }),
        );
      }
      body.push(
        new Paragraph({
          // The gap goes above the chord line when there is one, otherwise above the lyrics.
          spacing: exactLine(LYRIC_LINE_PT, isLast ? SECTION_GAP_PT : 0, chords.length > 0 ? 0 : gapBefore),
          keepNext: !isLast,
          keepLines: true,
          // Hanging indent: the label sits at the margin on the first line, and the lyrics (plus
          // any wrapped continuation) start at the label column.
          indent: withLabel ? { left: labelCol, hanging: labelCol } : { left: labelCol },
          // Indented lyrics (after a chord before the first word) start at a tab stop that far in.
          tabStops: [
            { type: TabStopType.LEFT, position: labelCol },
            ...(indentPt ? [{ type: TabStopType.LEFT, position: labelCol + twips(indentPt) }] : []),
          ],
          children: [
            ...(withLabel ? [labelRun(section.label), new TextRun({ children: [new Tab()] })] : []),
            ...(indentPt ? [new TextRun({ children: [new Tab()] })] : []),
            lyricRun(lyricLine, italicChorus && section.type === 'chorus'),
          ],
        }),
      );
    });
  });

  // One paragraph per line, broken where the preview breaks them, so Word reserves the same room.
  // With no credits, one empty line short enough to stay inside the usual bottom margin.
  const creditsFooter = () =>
    new Footer({
      children: (footer.lines.length > 0 ? footer.lines : ['']).map(
        (line) =>
          new Paragraph({
            alignment: AlignmentType.CENTER,
            spacing: { before: 0, after: 0, line: twips(CREDIT_LINE_PT), lineRule: LineRuleType.EXACT },
            children: [new TextRun({ text: line, size: halfPt(CREDIT_SIZE_PT), font: font.wordFont })],
          }),
      ),
    });

  // The page label sits right-aligned on the key header's line: "p. 1 of 3", then
  // "Song Name, p. 2 of 3" on later pages (Word fills in the page numbers).
  const pageLabelTab = [{ type: TabStopType.RIGHT, position: CONTENT_WIDTH_TWIPS }];
  // Counted within the song, so each song in a set's document has its own.
  const pageNumber = ['p. ', PageNumber.CURRENT, ' of ', PageNumber.TOTAL_PAGES_IN_SECTION];
  const headerRun = (children: NonNullable<IRunOptions['children']>) =>
    new TextRun({ children, italics: true, size: halfPt(KEY_SIZE_PT), font: font.wordFont });

  const fontFiles = await wordFontFiles(font);

  const section: ISectionOptions = {
        properties: {
          // A separate first-page header, so the key header shows on page 1 only.
          titlePage: true,
          page: {
            pageNumbers: { start: 1 },
            size: { width: PAGE_WIDTH_TWIPS, height: PAGE_HEIGHT_TWIPS },
            margin: {
              top: MARGIN_TOP_TWIPS,
              bottom: footer.marginBottomTwips,
              left: MARGIN_SIDE_TWIPS,
              right: MARGIN_SIDE_TWIPS,
              header: HEADER_TOP_TWIPS,
              footer: CREDIT_BOTTOM_TWIPS,
            },
          },
        },
        headers: {
          first: new Header({
            children: [
              new Paragraph({
                tabStops: pageLabelTab,
                children: [...(lyricsOnly ? [] : [headerRun([keyHeaderText(sections, shapeKey, capo)])]), ...(multiPage ? [headerRun([new Tab(), ...pageNumber])] : [])],
              }),
            ],
          }),
          default: new Header({
            children: [
              new Paragraph({
                tabStops: pageLabelTab,
                children: multiPage ? [headerRun([new Tab(), `${continuedTitle(title)}, `, ...pageNumber])] : [],
              }),
            ],
          }),
        },
        // The same footer on the first page and the rest (the first page has its own header).
        footers: { first: creditsFooter(), default: creditsFooter() },
        children: body,
  };
  return { section, font, fontFiles };
}
