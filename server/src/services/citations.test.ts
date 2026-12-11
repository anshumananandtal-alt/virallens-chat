import { describe, expect, it } from 'vitest';
import { validatedCitationIds } from './citations.js';

const retrievedId = 'c8c20bd8-08c6-44d8-9d53-280154bf22c5';

describe('validatedCitationIds', () => {
  it('accepts citations only when every referenced chunk was retrieved', () => {
    expect(validatedCitationIds(`Supported claim [${retrievedId}]`, [retrievedId])).toEqual([retrievedId]);
    expect(validatedCitationIds(`Claim [${retrievedId}] and fake [${'a'.repeat(8)}-0000-0000-0000-000000000000]`, [retrievedId])).toBeNull();
  });

  it('rejects missing or malformed citations', () => {
    expect(validatedCitationIds('An uncited answer', [retrievedId])).toBeNull();
    expect(validatedCitationIds('Claim [unknown source]', [retrievedId])).toBeNull();
  });

  it('accepts a retrieved chunk id when the model uses non-ASCII citation brackets', () => {
    expect(validatedCitationIds(`Supported claim ã${retrievedId}ã`, [retrievedId])).toEqual([retrievedId]);
  });

  it('rejects an unavailable UUID even when it is not inside square brackets', () => {
    const unavailableId = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
    expect(validatedCitationIds(`Unsupported claim ã${unavailableId}ã`, [retrievedId])).toBeNull();
  });
});
