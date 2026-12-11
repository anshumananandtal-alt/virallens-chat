import dotenv from 'dotenv';
import { z } from 'zod';

dotenv.config();
dotenv.config({ path: '../.env' });

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(8080),
  DATABASE_URL: z.string().min(1),
  JWT_SECRET: z.string().min(32, 'JWT_SECRET must be at least 32 characters'),
  OLLAMA_KEY: z.string().default('ollama'),
  OLLAMA_BASE_URL: z.string().url().default('http://localhost:11434/v1'),
  OLLAMA_MODEL: z.string().default('gpt-oss'),
  OLLAMA_EMBEDDING_MODEL: z.string().default('qwen3-embedding:4b'),
  UPLOAD_DIR: z.string().default('./private-uploads'),
  MAX_UPLOAD_MB: z.coerce.number().positive().default(20),
  CLIENT_ORIGIN: z.string().url().default('http://localhost:3000')
});

export const env = schema.parse(process.env);
