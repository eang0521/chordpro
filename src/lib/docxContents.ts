// The parts of a set's Word documents that aren't songs: its contents and its QR code, shared by
// the lyric book and the charts.
import type { Paragraph } from 'docx';
import type { ContentsEntry } from './bookOptions';

const halfPt = (pt: number) => pt * 2; // docx run sizes are in half-points
const twips = (pt: number) => Math.round(pt * 20);
const CONTENTS_SIZE = 13;
const CONTENTS_ROW = 19;
const GREY = '616161';

/** A data: URL's bytes. */
function bytesOf(dataUrl: string): Uint8Array {
  const binary = atob(dataUrl.slice(dataUrl.indexOf(',') + 1));
  return Uint8Array.from(binary, (c) => c.charCodeAt(0));
}

/** Each song in the contents: its title, dots, and its number at the right of `widthTwips`. */
export function contentsRows(docx: typeof import('docx'), entries: ContentsEntry[], widthTwips: number, wordFont: string): Paragraph[] {
  const { LeaderType, LineRuleType, Paragraph, Tab, TabStopType, TextRun } = docx;
  return entries.map(
    (entry) =>
      new Paragraph({
        spacing: { line: twips(CONTENTS_ROW), lineRule: LineRuleType.EXACT, before: 0, after: 0 },
        tabStops: [{ type: TabStopType.RIGHT, position: widthTwips, leader: LeaderType.DOT }],
        children: [
          new TextRun({ text: entry.title, size: halfPt(CONTENTS_SIZE), font: wordFont }),
          new TextRun({ children: [new Tab(), String(entry.number)], bold: true, size: halfPt(CONTENTS_SIZE), font: wordFont }),
        ],
      }),
  );
}

/** The share link's QR code, centered under a line saying what it's for, `beforePt` below what's
 * above it. */
export async function qrParagraphs(docx: typeof import('docx'), url: string, wordFont: string, beforePt: number): Promise<Paragraph[]> {
  const { AlignmentType, ImageRun, Paragraph, TextRun } = docx;
  const { default: QRCode } = await import('qrcode');
  const png = bytesOf(await QRCode.toDataURL(url, { errorCorrectionLevel: 'M', margin: 0, width: 384 }));
  return [
    new Paragraph({
      alignment: AlignmentType.CENTER,
      keepNext: true,
      spacing: { before: twips(beforePt) },
      children: [new TextRun({ text: 'Scan to open this set', size: halfPt(9), color: GREY, font: wordFont })],
    }),
    new Paragraph({ alignment: AlignmentType.CENTER, children: [new ImageRun({ type: 'png', data: png, transformation: { width: 128, height: 128 } })] }),
  ];
}
