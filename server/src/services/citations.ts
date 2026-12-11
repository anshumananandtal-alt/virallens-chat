const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const uuidGlobalPattern = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;

export function validatedCitationIds(answer: string, availableIds: string[]): string[] | null {
  const references = [...answer.matchAll(/\[([^\]]+)\]/g)].map((match) => match[1]?.trim() ?? '');
  if (references.some((reference) => !uuidPattern.test(reference))) return null;

  const available = new Set(availableIds.map((id) => id.toLowerCase()));
  const ids = [
    ...new Set(
      [...answer.matchAll(uuidGlobalPattern)]
        .map((match) => match[0]?.toLowerCase() ?? '')
        .filter(Boolean)
    )
  ];
  return ids.length && ids.every((id) => available.has(id)) ? ids : null;
}
