import { z } from 'zod';

export const uuidSchema = z.string().uuid();

export const createChatSchema = z.object({
  documentIds: z.array(uuidSchema).min(1).max(20)
});

export const questionSchema = z.object({
  content: z.string().trim().min(1).max(8_000)
});
