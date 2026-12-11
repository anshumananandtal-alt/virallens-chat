import OpenAI from 'openai';
import { env } from '../config/env.js';

const embeddingDimensions = 1536;

export function getOllamaClient(): OpenAI {
  return new OpenAI({
    apiKey: env.OLLAMA_KEY,
    baseURL: env.OLLAMA_BASE_URL,
    timeout: 180_000,   // 3 minutes
    maxRetries: 2,
  });
}

export async function embed(texts: string[]): Promise<number[][]> {
  const client = getOllamaClient();
  const result: number[][] = [];
  for (let start = 0; start < texts.length; start += 64) {
    const batch = texts.slice(start, start + 64);
    const response = await client.embeddings.create({
      model: env.OLLAMA_EMBEDDING_MODEL,
      input: batch,
      dimensions: embeddingDimensions
    });
    result.push(...response.data.sort((a, b) => a.index - b.index).map((item) => item.embedding));
  }
  return result;
}

export function toVectorLiteral(values: number[]): string {
  return `[${values.join(',')}]`;
}
