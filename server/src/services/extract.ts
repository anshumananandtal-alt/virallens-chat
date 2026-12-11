import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';

export interface ExtractedPage {
  page: number;
  text: string;
}

export async function extractFile(buffer: Buffer, mimeType: string): Promise<ExtractedPage[]> {
  if (mimeType === 'text/plain') {
    const text = new TextDecoder('utf-8', { fatal: true }).decode(buffer).replace(/\r\n/g, '\n').trim();
    if (!text) throw new Error('The text file contains no extractable text.');
    return [{ page: 1, text }];
  }

  const pdf = await getDocument({ data: new Uint8Array(buffer), useSystemFonts: true }).promise;
  const pages: ExtractedPage[] = [];
  for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber += 1) {
    const page = await pdf.getPage(pageNumber);
    const content = await page.getTextContent();
    const text = content.items
      .filter((item): item is typeof item & { str: string } => 'str' in item)
      .map((item) => item.str)
      .join(' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (text) pages.push({ page: pageNumber, text });
  }
  if (pages.length === 0) throw new Error('No text could be extracted. Scanned PDFs require OCR, which is not enabled.');
  return pages;
}

export function chunkPages(pages: ExtractedPage[], maxCharacters = 4_000): Array<{
  content: string;
  pageStart: number;
  pageEnd: number;
}> {
  const chunks: Array<{ content: string; pageStart: number; pageEnd: number }> = [];
  let content = '';
  let pageStart = 0;
  let pageEnd = 0;

  for (const page of pages) {
    const paragraphs = page.text
      .split(/(?<=[.!?])\s+/)
      .flatMap((paragraph) => splitLongText(paragraph, maxCharacters));
    for (const paragraph of paragraphs) {
      const piece = paragraph.trim();
      if (!piece) continue;
      if (content && content.length + piece.length + 1 > maxCharacters) {
        chunks.push({ content, pageStart, pageEnd });
        content = '';
      }
      if (!content) pageStart = page.page;
      pageEnd = page.page;
      content = content ? `${content}\n${piece}` : piece;
    }
  }
  if (content) chunks.push({ content, pageStart, pageEnd });
  return chunks;
}

function splitLongText(text: string, maxCharacters: number): string[] {
  const pieces: string[] = [];
  let remainder = text.trim();
  while (remainder.length > maxCharacters) {
    let splitAt = remainder.lastIndexOf(' ', maxCharacters);
    if (splitAt < 1) splitAt = maxCharacters;
    pieces.push(remainder.slice(0, splitAt).trim());
    remainder = remainder.slice(splitAt).trim();
  }
  if (remainder) pieces.push(remainder);
  return pieces;
}
