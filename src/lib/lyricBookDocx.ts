import type { Paragraph as DocxParagraph } from 'docx';
import type { SetSongDocument } from './setStore';
import type { MadePdf } from '../hooks/usePdfOutput';
import type { LyricBookOptions } from './lyricBook';
import { bookContents, DEFAULT_BOOK_OPTIONS, inBookOrder, type BookOptions } from './bookOptions';
import { chartArrangement } from './chordChart';
import { fetchFontFile, getChordFontOption } from './chordFonts';
import { creditLines } from './credits';
import { embedFontStyles } from './docxFonts';
import { lyricSections } from './lyricsText';

const halfPt = (pt: number) => pt * 2; // docx run sizes are in half-points
const twips = (pt: number) => Math.round(pt * 20);

// Half-letter pages, as the printed lyric book has them.
const PAGE_W = twips(5.5 * 72);
const PAGE_H = twips(8.5 * 72);
const MARGIN_SIDE = twips(36);
const MARGIN_TOP = twips(40);
const CONTENT_W = PAGE_W - 2 * MARGIN_SIDE;
const COVER_NAME_SIZE = 36;
const TITLE_SIZE = 14;
const CREDIT_SIZE = 7.5;
const NAME_SIZE = 8.5;
const LYRIC_SIZE = 13;
const LYRIC_LINE = 16.5;
const SECTION_GAP = 12;
const SPLIT_GAP = 7;
const CONTENTS_SIZE = 13;
const GREY = '616161';

/** A data: URL's bytes. */
function bytesOf(dataUrl: string): Uint8Array {
  const binary = atob(dataUrl.slice(dataUrl.indexOf(',') + 1));
  return Uint8Array.from(binary, (c) => c.charCodeAt(0));
}

/**
 * A set's lyrics as a Word document on half-letter pages, to edit before printing: the cover (the
 * set's name, and its QR code with `qrUrl`), the contents, then each song on a page of its own,
 * numbered in the book's order, as the printed lyric book has them (section names, or choruses in
 * italics without them). Word sets the pages itself, so long songs simply run on. With
 * `contentsOnBack`, the contents come last.
 */
export async function makeLyricBookDocx(
  name: string,
  setSongs: SetSongDocument[],
  options: LyricBookOptions,
  book: BookOptions = DEFAULT_BOOK_OPTIONS,
  qrUrl?: string,
): Promise<MadePdf> {
  const docx = await import('docx');
  const { AlignmentType, Document, ImageRun, LineRuleType, Packer, Paragraph, Tab, TabStopType, TextRun, LeaderType } = docx;
  const songs = inBookOrder(setSongs, book);
  const title = name.trim() || 'Untitled set';
  const font = getChordFontOption('atkinson');
  const run = (text: string, size: number, extra: { bold?: boolean; italics?: boolean; color?: string } = {}) =>
    new TextRun({ text, size: halfPt(size), font: font.wordFont, ...extra });
  const line = (pt: number, beforePt = 0, afterPt = 0) => ({ line: twips(pt), lineRule: LineRuleType.EXACT, before: twips(beforePt), after: twips(afterPt) });

  // The cover: the set's name a third of the way down, and the QR code under it.
  const cover: DocxParagraph[] = [
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { before: twips(8.5 * 72 * 0.3) },
      children: [run(title, COVER_NAME_SIZE, { bold: true })],
    }),
  ];
  if (qrUrl) {
    const { default: QRCode } = await import('qrcode');
    const png = bytesOf(await QRCode.toDataURL(qrUrl, { errorCorrectionLevel: 'M', margin: 0, width: 384 }));
    cover.push(
      new Paragraph({ alignment: AlignmentType.CENTER, spacing: { before: twips(72) }, children: [run('Scan to open this set', 9, { color: GREY })] }),
      new Paragraph({ alignment: AlignmentType.CENTER, children: [new ImageRun({ type: 'png', data: png, transformation: { width: 128, height: 128 } })] }),
    );
  }

  const entries = bookContents(songs.map((s) => s.title), book);
  const contents: DocxParagraph[] = entries.length
    ? [
        new Paragraph({ pageBreakBefore: true, spacing: { after: twips(12) }, children: [run('Contents', 18, { bold: true })] }),
        ...entries.map(
          (entry) =>
            new Paragraph({
              spacing: line(19),
              tabStops: [{ type: TabStopType.RIGHT, position: CONTENT_W, leader: LeaderType.DOT }],
              children: [run(entry.title, CONTENTS_SIZE), new TextRun({ children: [new Tab(), String(entry.number)], bold: true, size: halfPt(CONTENTS_SIZE), font: font.wordFont })],
            }),
        ),
      ]
    : [];

  const body: DocxParagraph[] = [];
  songs.forEach((song, i) => {
    body.push(
      new Paragraph({
        pageBreakBefore: true,
        keepNext: true,
        spacing: { after: twips(2) },
        children: [run(`${i + 1}. ${song.title.trim() || 'Untitled'}`, TITLE_SIZE, { bold: true })],
      }),
    );
    for (const credit of creditLines(song.credits)) {
      body.push(new Paragraph({ keepNext: true, children: [run(credit, CREDIT_SIZE, { italics: true, color: GREY })] }));
    }
    // As the lyric book has them: each chorus and turn once unless the charts write them out, and
    // no slides-only sections.
    const sections = lyricSections(song.blocks, chartArrangement(song.blocks, song.arrangement), {
      sectionNames: options.sectionNames,
      repeats: song.chorusOnce === false,
    });
    sections.forEach((section, s) => {
      const italics = !options.sectionNames && section.type === 'chorus';
      let gap = s === 0 ? 6 : SECTION_GAP;
      if (section.name) {
        body.push(new Paragraph({ keepNext: true, spacing: line(12, gap), children: [run(section.name, NAME_SIZE, { bold: true, color: GREY })] }));
        gap = 0;
      }
      section.lines.forEach((text, l) => {
        if (!text) {
          gap = SPLIT_GAP;
          return;
        }
        const last = l === section.lines.length - 1;
        body.push(new Paragraph({ keepNext: !last, keepLines: true, spacing: line(LYRIC_LINE, gap), children: [run(text, LYRIC_SIZE, { italics })] }));
        gap = 0;
      });
    });
  });

  const fontFiles = font.files
    ? await Promise.all([font.files.regular, font.files.bold, font.files.italic, font.files.boldItalic].map(fetchFontFile))
    : null;
  const doc = new Document({
    title: `${title}: lyrics`,
    // docx types this as a Node Buffer, but only reads it as bytes, so a Uint8Array works.
    fonts: fontFiles ? [{ name: font.wordFont, data: fontFiles[0] as unknown as Buffer }] : [],
    styles: { default: { document: { run: { font: font.wordFont } } } },
    sections: [
      {
        properties: {
          page: {
            size: { width: PAGE_W, height: PAGE_H },
            margin: { top: MARGIN_TOP, bottom: MARGIN_TOP, left: MARGIN_SIDE, right: MARGIN_SIDE },
          },
        },
        children: book.contentsOnBack ? [...cover, ...body, ...contents] : [...cover, ...contents, ...body],
      },
    ],
  });
  let blob = await Packer.toBlob(doc);
  if (fontFiles) {
    const [, bold, italic, boldItalic] = fontFiles;
    blob = await embedFontStyles(blob, font.wordFont, { Bold: bold, Italic: italic, BoldItalic: boldItalic });
  }
  const safe = title.replace(/[\\/:*?"<>|]/g, '').replace(/\s+/g, ' ').trim() || 'Untitled set';
  return { blob, filename: `${safe} - lyric book.docx` };
}
