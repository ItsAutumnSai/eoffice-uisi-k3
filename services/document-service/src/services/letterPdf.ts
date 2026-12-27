// The official PDF of a letter: the same UISI paper layout as the web page (LetterPaper.vue),
// drawn from the stored body. It ends with an empty signature field that signPdf fills in.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import PDFDocument from 'pdfkit';
import { DEFAULT_BYTE_RANGE_PLACEHOLDER } from '@signpdf/utils';
import { config } from '@eoffice/shared/config.ts';
import { unprocessable } from '@eoffice/shared/errors.ts';
import type { LetterBlock, LetterDoc, LetterInline } from '@eoffice/shared/letterContent.ts';

export interface PrintedLetter {
  title: string;
  letter_title: string | null;
  form_code: string | null;
  category_name: string;
  archive_number: string;
  division_name: string;
  recipient_division_name: string | null;
  attachment: string | null;
  submitted_at: Date;
  signer_name: string;
  content: LetterDoc;
}

const ASSETS = path.resolve(import.meta.dirname, '../../assets');
const FONTS = {
  regular: 'LiberationSerif-Regular.ttf', bold: 'LiberationSerif-Bold.ttf',
  italic: 'LiberationSerif-Italic.ttf', boldItalic: 'LiberationSerif-BoldItalic.ttf',
};
const CITY = 'Gresik';
const SIZE = 12;
const MARGIN = 64;
const GAP = 6;
const INDENT = 24;
/** Room for the signature with its certificates, in bytes. */
const SIGNATURE_LENGTH = 16_384;

const logo = readFileSync(path.join(ASSETS, 'logo-uisi.svg'), 'utf8');
const LOGO_PATHS = [...logo.matchAll(/<path d="([^"]+)" fill="([^"]+)"/g)].map((m) => ({ d: m[1]!, fill: m[2]! }));
const LOGO_BOX = { x: 200, y: 180, width: 1300 };

const longDate = (d: Date) =>
  new Intl.DateTimeFormat('id-ID', { day: '2-digit', month: 'long', year: 'numeric', timeZone: config.timeZone }).format(d);

/** Like HTML: runs of white space are one space. Zero-width characters print nothing. */
const clean = (text: string) => text.normalize('NFC').replace(/[\u200B-\u200D\u2060\uFE0E\uFE0F\uFEFF]/g, '').replace(/[ \t\r\n\f\v]+/g, ' ');

function roman(n: number): string {
  const units: [number, string][] = [[1000, 'm'], [900, 'cm'], [500, 'd'], [400, 'cd'], [100, 'c'], [90, 'xc'],
    [50, 'l'], [40, 'xl'], [10, 'x'], [9, 'ix'], [5, 'v'], [4, 'iv'], [1, 'i']];
  let out = '';
  for (const [value, digits] of units) for (; n >= value; n -= value) out += digits;
  return out;
}
function letters(n: number): string {
  let out = '';
  for (; n > 0; n = Math.floor((n - 1) / 26)) out = String.fromCharCode(97 + ((n - 1) % 26)) + out;
  return out;
}
/** The marker of a numbered item; `type` is the HTML <ol type>. */
function itemNumber(n: number, type: string | null | undefined): string {
  switch (type) {
    case 'a': return letters(n);
    case 'A': return letters(n).toUpperCase();
    case 'i': return roman(n);
    case 'I': return roman(n).toUpperCase();
    default: return String(n);
  }
}

export async function renderLetterPdf(letter: PrintedLetter, { signedAt = new Date() } = {}): Promise<Buffer> {
  const pdf = new PDFDocument({
    size: 'A4', margin: MARGIN, lang: 'id',
    info: { Title: `${letter.archive_number} ${letter.title}`, Author: 'Universitas Internasional Semen Indonesia', CreationDate: signedAt },
  });
  const chunks: Buffer[] = [];
  const done = new Promise<Buffer>((resolve, reject) => {
    pdf.on('data', (c: Buffer) => chunks.push(c));
    pdf.on('end', () => resolve(Buffer.concat(chunks)));
    pdf.on('error', reject);
  });
  for (const [name, file] of Object.entries(FONTS)) pdf.registerFont(name, path.join(ASSETS, 'fonts', file));

  // A character the font lacks would print as an empty box in an official letter: refuse it.
  const print = (text: string) => {
    const { font } = (pdf as unknown as { _font: { font: { hasGlyphForCodePoint(c: number): boolean } } })._font;
    for (const char of text) {
      if (!font.hasGlyphForCodePoint(char.codePointAt(0)!)) {
        throw unprocessable(`Surat tidak dapat disahkan karena memuat karakter yang tidak dapat dicetak pada PDF: "${char}". Kembalikan surat untuk revisi.`);
      }
    }
    return text;
  };
  const left = MARGIN;
  const width = pdf.page.width - 2 * MARGIN;
  const bottom = () => pdf.page.height - MARGIN;
  const keepTogether = (height: number) => { if (pdf.y + height > bottom()) pdf.addPage(); };
  const lineHeight = () => pdf.currentLineHeight(true);

  function inline(nodes: LetterInline[] = [], x: number, w: number, heading = false) {
    const lines: Extract<LetterInline, { type: 'text' }>[][] = [[]];
    for (const node of nodes) {
      if (node.type === 'hardBreak') lines.push([]);
      else lines.at(-1)!.push(node);
    }
    for (const line of lines) {
      const runs = line.map((run) => ({ text: clean(run.text), marks: new Set((run.marks ?? []).map((m) => m.type)) })).filter((r) => r.text);
      pdf.font('regular').fontSize(SIZE);
      keepTogether(lineHeight());
      if (!runs.length) {
        pdf.y += lineHeight();
        continue;
      }
      runs.forEach(({ text, marks }, i) => {
        const bold = heading || marks.has('bold');
        pdf.font(bold ? (marks.has('italic') ? 'boldItalic' : 'bold') : marks.has('italic') ? 'italic' : 'regular').fontSize(heading ? SIZE + 2 : SIZE);
        const options = { width: w, underline: marks.has('underline'), continued: i < runs.length - 1 };
        if (i === 0) pdf.text(print(text), x, pdf.y, options);
        else pdf.text(print(text), options);
      });
    }
  }

  function blocks(nodes: LetterBlock[], x: number, w: number, depth = 0) {
    for (const node of nodes) {
      if (node.type === 'paragraph') {
        inline(node.content, x, w);
        pdf.y += GAP;
      } else if (node.type === 'heading') {
        inline(node.content, x, w, true);
        pdf.y += GAP;
      } else if (node.type === 'blockquote') {
        blocks(node.content, x + INDENT, w - INDENT, depth);
      } else {
        node.content.forEach((item, i) => {
          pdf.font('regular').fontSize(SIZE);
          keepTogether(lineHeight());
          const marker = node.type === 'orderedList'
            ? `${itemNumber((node.attrs?.start ?? 1) + i, node.attrs?.type)}.`
            : ['•', '◦', '▪'][Math.min(depth, 2)]!;
          const y = pdf.y;
          pdf.text(print(marker), x, y, { width: INDENT - 6, align: 'right', lineBreak: false });
          pdf.y = y;
          blocks(item.content, x + INDENT, w - INDENT, depth + 1);
        });
      }
    }
  }

  // Kop surat.
  if (letter.form_code) {
    pdf.font('bold').fontSize(8);
    const code = print(clean(letter.form_code));
    const w = pdf.widthOfString(code) + 16;
    pdf.rect(left + width - w, 24, w, 16).lineWidth(0.75).stroke('#111');
    pdf.fillColor('#111').text(code, left + width - w, 28.5, { width: w, align: 'center', lineBreak: false });
  }
  const logoSize = 50;
  pdf.save().translate(left, MARGIN - 14).scale(logoSize / LOGO_BOX.width).translate(-LOGO_BOX.x, -LOGO_BOX.y);
  for (const { d, fill } of LOGO_PATHS) pdf.path(d).fill(fill);
  pdf.restore();
  pdf.fillColor('#111').font('regular').fontSize(9.5)
    .text('YAYASAN SEMEN INDONESIA/SEMEN INDONESIA FOUNDATION', left + logoSize + 14, MARGIN - 4, { width: width - logoSize - 14 });
  pdf.font('bold').fontSize(13).text('UNIVERSITAS INTERNASIONAL SEMEN INDONESIA', { width: width - logoSize - 14 });
  const rule = MARGIN + logoSize - 6;
  pdf.moveTo(left, rule).lineTo(left + width, rule).lineWidth(2.25).stroke('#111');

  pdf.y = rule + 20;
  pdf.font('bold').fontSize(13)
    .text(print(clean(letter.letter_title || letter.category_name).toUpperCase()), left, pdf.y, { width, align: 'center', underline: true });
  pdf.font('regular').fontSize(SIZE).text(print(`Nomor: ${letter.archive_number}`), left, pdf.y + 2, { width, align: 'center' });
  pdf.y += 16;

  for (const [label, value] of [
    ['Yang terhormat', letter.recipient_division_name ? `Kepala ${letter.recipient_division_name}` : '—'],
    ['Dari', `Kepala ${letter.division_name}`],
    ['Lampiran', letter.attachment || '-'],
    ['Perihal', letter.title],
  ] as const) {
    const y = pdf.y;
    pdf.text(label, left, y, { width: 95 }).text(':', left + 95, y, { width: 10 });
    pdf.text(print(clean(value)), left + 107, y, { width: width - 107 });
  }
  pdf.y += 16;

  blocks(letter.content.content, left, width);

  // Signature block, never split over two pages.
  const signX = left + width * 0.5;
  const signWidth = width * 0.5;
  pdf.y += 14;
  keepTogether(110);
  pdf.font('regular').fontSize(SIZE).text(`${CITY}, ${longDate(letter.submitted_at)}`, signX, pdf.y, { width: signWidth });
  pdf.font('italic').fontSize(9)
    .text(`Ditandatangani secara elektronik\npada ${longDate(signedAt)}`, signX, pdf.y + 18, { width: signWidth });
  pdf.font('bold').fontSize(SIZE).text(print(clean(letter.signer_name)), signX, pdf.y + 18, { width: signWidth });

  addSignatureField(pdf, { name: letter.signer_name, reason: `Pengesahan surat ${letter.archive_number}`, signedAt });
  pdf.end();
  return done;
}

/** The parts of pdfkit's document that its types leave out. */
interface PdfInternals {
  ref(data: object): { data: Record<string, unknown>; end(): void };
  page: { dictionary: unknown; annotations: unknown[] };
  _root: { data: Record<string, unknown> };
}

// An (invisible) signature field with room for the signature. It is a certification signature
// that permits no changes (DocMDP, P 1): readers report any later edit as invalid.
function addSignatureField(doc: PDFKit.PDFDocument, { name, reason, signedAt }: { name: string; reason: string; signedAt: Date }) {
  const pdf = doc as unknown as PdfInternals;
  /* eslint-disable no-new-wrappers -- pdfkit writes String objects as text and plain strings as names */
  const signature = pdf.ref({
    Type: 'Sig',
    Filter: 'Adobe.PPKLite',
    SubFilter: 'adbe.pkcs7.detached',
    ByteRange: [0, DEFAULT_BYTE_RANGE_PLACEHOLDER, DEFAULT_BYTE_RANGE_PLACEHOLDER, DEFAULT_BYTE_RANGE_PLACEHOLDER],
    Contents: Buffer.alloc(SIGNATURE_LENGTH),
    Name: new String(name),
    Reason: new String(reason),
    Location: new String(CITY),
    M: signedAt,
    Reference: [{
      Type: 'SigRef', TransformMethod: 'DocMDP', TransformParams: { Type: 'TransformParams', P: 1, V: '1.2' },
    }],
  });
  const widget = pdf.ref({
    Type: 'Annot', Subtype: 'Widget', FT: 'Sig', Rect: [0, 0, 0, 0], F: 132,
    T: new String('Pengesahan'), V: signature, P: pdf.page.dictionary,
  });
  pdf.page.annotations.push(widget);
  doc.initForm(); // pdfkit writes the form itself when the document ends
  Object.assign((pdf._root.data.AcroForm as { data: object }).data, { Fields: [widget], SigFlags: 3, NeedAppearances: false });
  pdf._root.data.Perms = { DocMDP: signature };
  signature.end();
  widget.end();
}
