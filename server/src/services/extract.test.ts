import { describe, expect, it } from 'vitest';
import { chunkPages } from './extract.js';

describe('chunkPages', () => {
  it('retains the page range when adjacent pages are grouped', () => {
    const chunks = chunkPages([
      { page: 1, text: 'First page has one sentence.' },
      { page: 2, text: 'Second page has another sentence.' }
    ]);

    expect(chunks).toHaveLength(1);
    expect(chunks[0]).toMatchObject({ pageStart: 1, pageEnd: 2 });
    expect(chunks[0]?.content).toContain('Second page');
  });

  it('splits large content without losing page metadata', () => {
    const chunks = chunkPages(
      [{ page: 4, text: `${'First sentence. '.repeat(5)}${'Second sentence. '.repeat(5)}` }],
      60
    );

    expect(chunks.length).toBeGreaterThan(1);
    expect(chunks.every((chunk) => chunk.pageStart === 4 && chunk.pageEnd === 4)).toBe(true);
    expect(chunks.every((chunk) => chunk.content.length <= 60)).toBe(true);
    expect(chunks.map((chunk) => chunk.content).join(' ')).toContain('Second sentence');
  });

  it('bounds a single long sentence that has no natural punctuation boundary', () => {
    const chunks = chunkPages([{ page: 7, text: 'word '.repeat(30) }], 24);

    expect(chunks.length).toBeGreaterThan(1);
    expect(chunks.every((chunk) => chunk.content.length <= 24)).toBe(true);
    expect(chunks.every((chunk) => chunk.pageStart === 7 && chunk.pageEnd === 7)).toBe(true);
  });
});
