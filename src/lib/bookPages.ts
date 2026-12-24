// Drawing shared by a set's booklets (their cover and contents) and the contents pages that go with
// charts printed on loose sheets.
import type { PDFPage } from 'pdf-lib';
import type { ContentsEntry } from './bookOptions';
import { wrap } from './lyricWrap';
import { embedFonts, type PdfDocument, type PdfLib, type PdfStyle } from './pdfDoc';

const CONTENTS_SIZE = 13;
export const CONTENTS_ROW = 19;
// The share link's QR code, with a line above it.
const QR_SIZE = 96;
const QR_CAPTION_SIZE = 9;
const QR_CAPTION_LINE = 14;
export const QR_HEIGHT = QR_SIZE + QR_CAPTION_LINE;
/** Left clear above the QR code. */
export const QR_GAP = 16;

/** What the book pages are drawn with: its font, and drawing and measuring text in it. */
export async function bookPen(pdfLib: PdfLib, doc: PdfDocument) {
  const { default: fontkit } = await import('@pdf-lib/fontkit');
  doc.registerFontkit(fontkit);
  const fonts = await embedFonts(doc, 'atkinson');
  const supported = new Set(fonts[''].getCharacterSet());
  const clean = (text: string) =>
    [...text.replace(/[‘’]/g, "'").replace(/[“”]/g, '"')].map((c) => (supported.has(c.codePointAt(0)!) ? c : '?')).join('');
  const black = pdfLib.rgb(0.1, 0.1, 0.1);
  const grey = pdfLib.rgb(0.38, 0.38, 0.38);
  const draw = (page: PDFPage, text: string, x: number, baseline: number, size: number, style: PdfStyle, color = black) =>
    page.drawText(clean(text), { x, y: page.getHeight() - baseline, size, font: fonts[style], color });
  const width = (text: string, size: number, style: PdfStyle) => fonts[style].widthOfTextAtSize(clean(text), size);
  const baselineIn = (top: number, h: number, size: number) => top + (h - size) / 2 + size * 0.8;
  return { fonts, clean, draw, width, baselineIn, grey };
}

export type BookPen = Awaited<ReturnType<typeof bookPen>>;

/** One line of the contents, `top` down the page: a song's title, dots, and its number. */
export function drawContentsRow({ draw, width, baselineIn, grey }: BookPen, page: PDFPage, entry: ContentsEntry, top: number, marginSide: number) {
  const number = String(entry.number);
  const numberX = page.getWidth() - marginSide - width(number, CONTENTS_SIZE, 'bold');
  let label = entry.title;
  while (label.length > 4 && width(label, CONTENTS_SIZE, '') > numberX - marginSide - 16) label = `${label.slice(0, -2)}…`;
  const baseline = baselineIn(top, CONTENTS_ROW, CONTENTS_SIZE);
  draw(page, label, marginSide, baseline, CONTENTS_SIZE, '');
  // Dots from the title to its number.
  const dotsFrom = marginSide + width(label, CONTENTS_SIZE, '') + 6;
  const dotsTo = numberX - 6;
  let dots = '.';
  while (width(`${dots} .`, CONTENTS_SIZE, '') <= dotsTo - dotsFrom) dots += ' .';
  if (width(dots, CONTENTS_SIZE, '') <= dotsTo - dotsFrom) draw(page, dots, dotsTo - width(dots, CONTENTS_SIZE, ''), baseline, CONTENTS_SIZE, '', grey);
  draw(page, number, numberX, baseline, CONTENTS_SIZE, 'bold');
}

/** The share link's QR code and the line above it, centered, `top` down the page. */
export async function drawQrWithCaption(pdfLib: PdfLib, { draw, width, baselineIn, grey }: BookPen, page: PDFPage, url: string, top: number) {
  const caption = 'Scan to open this set';
  draw(page, caption, (page.getWidth() - width(caption, QR_CAPTION_SIZE, '')) / 2, baselineIn(top, QR_CAPTION_LINE, QR_CAPTION_SIZE), QR_CAPTION_SIZE, '', grey);
  await drawQr(pdfLib, page, url, (page.getWidth() - QR_SIZE) / 2, top + QR_CAPTION_LINE, QR_SIZE);
}

/** `url` as a QR code `size` points square, its top left corner `top` down the page from its
 * top: black squares drawn on the page itself, so it prints sharp. No quiet zone of its own:
 * the page around it is blank. */
async function drawQr(pdfLib: PdfLib, page: PDFPage, url: string, x: number, top: number, size: number) {
  const { default: QRCode } = await import('qrcode');
  const { modules } = QRCode.create(url, { errorCorrectionLevel: 'M' });
  const n = modules.size;
  const cell = size / n;
  const color = pdfLib.rgb(0, 0, 0);
  const pageH = page.getHeight();
  for (let row = 0; row < n; row++) {
    // Each run of dark squares in a row as one rectangle.
    for (let col = 0; col < n; ) {
      if (!modules.get(row, col)) {
        col++;
        continue;
      }
      const start = col;
      while (col < n && modules.get(row, col)) col++;
      page.drawRectangle({ x: x + start * cell, y: pageH - top - (row + 1) * cell, width: (col - start) * cell, height: cell, color });
    }
  }
}

const SHEET_MARGIN = 40;
const SHEET_NAME_SIZE = 22;
const SHEET_NAME_LINE = 27;
const SHEET_NAME_GAP = 14;

/**
 * The contents of a set printed on loose sheets, on as many pages as it takes: the set's name, then
 * each song and its number. With `qrUrl`, its QR code goes at the foot of the first page. `addPage`
 * makes each page where it belongs in the document. Returns how many pages it took.
 */
export async function drawContentsPages(
  pdfLib: PdfLib,
  doc: PdfDocument,
  addPage: () => PDFPage,
  name: string,
  contents: ContentsEntry[],
  qrUrl?: string,
): Promise<number> {
  const pen = await bookPen(pdfLib, doc);
  let page = addPage();
  let count = 1;
  let top = SHEET_MARGIN;
  for (const line of wrap(name, page.getWidth() - 2 * SHEET_MARGIN, (t) => pen.width(t, SHEET_NAME_SIZE, 'bold'))) {
    pen.draw(page, line, SHEET_MARGIN, pen.baselineIn(top, SHEET_NAME_LINE, SHEET_NAME_SIZE), SHEET_NAME_SIZE, 'bold');
    top += SHEET_NAME_LINE;
  }
  top += SHEET_NAME_GAP;
  let bottom = page.getHeight() - SHEET_MARGIN;
  if (qrUrl) {
    await drawQrWithCaption(pdfLib, pen, page, qrUrl, bottom - QR_HEIGHT);
    bottom -= QR_HEIGHT + QR_GAP;
  }
  for (const entry of contents) {
    if (top + CONTENTS_ROW > bottom) {
      page = addPage();
      count++;
      top = SHEET_MARGIN;
      bottom = page.getHeight() - SHEET_MARGIN;
    }
    drawContentsRow(pen, page, entry, top, SHEET_MARGIN);
    top += CONTENTS_ROW;
  }
  return count;
}
