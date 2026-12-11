import { Router } from 'express';
import { pool } from '../db/pool.js';
import { requireAuth, requireSameOrigin } from '../middleware/auth.js';
import { env } from '../config/env.js';
import { embed, getOllamaClient, toVectorLiteral } from '../services/openai.js';
import { validatedCitationIds } from '../services/citations.js';
import type { PoolClient } from 'pg';
import {
  ABSTENTION_MESSAGE,
  buildChatUserPrompt,
  CHAT_SYSTEM_PROMPT
} from '../prompts/chat.js';
import {
  deleteChatQuery,
  getChatDetailsQuery,
  getOwnedChatQuery,
  insertAssistantMessageQuery,
  insertChatDocumentQuery,
  insertChatQuery,
  insertUserMessageQuery,
  listChatMessagesQuery,
  listChatsQuery,
  lockChatQuery,
  retrieveEvidenceQuery,
  selectChatDocumentsForSearchQuery,
  selectReadyDocumentsQuery,
  updateChatTitleQuery
} from './chatQueries.js';
import { createChatSchema, questionSchema, uuidSchema } from './chatSchemas.js';

export const chatsRouter = Router();
chatsRouter.use(requireAuth);

chatsRouter.get('/', async (req, res, next) => {
  try {
    const result = await pool.query(listChatsQuery, [req.userId]);
    res.json({ chats: result.rows });
  } catch (error) {
    next(error);
  }
});

chatsRouter.post('/', requireSameOrigin, async (req, res, next) => {
  const parsed = createChatSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Select one or more distinct documents.' });
    return;
  }
  if (new Set(parsed.data.documentIds).size !== parsed.data.documentIds.length) {
    res.status(400).json({ error: 'Select one or more distinct documents.' });
    return;
  }
  let client: PoolClient | undefined;
  try {
    client = await pool.connect();
    await client.query('BEGIN');
    const documents = await client.query(selectReadyDocumentsQuery, [req.userId, parsed.data.documentIds]);
    if (documents.rowCount !== parsed.data.documentIds.length) {
      await client.query('ROLLBACK');
      res.status(400).json({ error: 'All selected documents must be ready and belong to your account.' });
      return;
    }
    const created = await client.query(insertChatQuery, [req.userId]);
    for (const documentId of parsed.data.documentIds) {
      await client.query(insertChatDocumentQuery, [created.rows[0].id, documentId]);
    }
    await client.query('COMMIT');
    res.status(201).json({ chat: created.rows[0] });
  } catch (error) {
    await client?.query('ROLLBACK').catch(() => undefined);
    next(error);
  } finally {
    client?.release();
  }
});

chatsRouter.get('/:chatId', async (req, res, next) => {
  try {
    if (!uuidSchema.safeParse(req.params.chatId).success) {
      res.status(404).json({ error: 'Chat not found.' });
      return;
    }
    const result = await pool.query(getChatDetailsQuery, [req.params.chatId, req.userId]);
    if (!result.rowCount) {
      res.status(404).json({ error: 'Chat not found.' });
      return;
    }
    res.json({ chat: result.rows[0] });
  } catch (error) {
    next(error);
  }
});

chatsRouter.get('/:chatId/messages', async (req, res, next) => {
  try {
    if (!uuidSchema.safeParse(req.params.chatId).success) {
      res.status(404).json({ error: 'Chat not found.' });
      return;
    }
    const owned = await pool.query(getOwnedChatQuery, [req.params.chatId, req.userId]);
    if (!owned.rowCount) {
      res.status(404).json({ error: 'Chat not found.' });
      return;
    }
    const result = await pool.query(listChatMessagesQuery, [req.params.chatId]);
    res.json({ messages: result.rows });
  } catch (error) {
    next(error);
  }
});

chatsRouter.post('/:chatId/messages', requireSameOrigin, async (req, res, next) => {
  if (!uuidSchema.safeParse(req.params.chatId).success) {
    res.status(404).json({ error: 'Chat not found.' });
    return;
  }
  const parsed = questionSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'A question between 1 and 8,000 characters is required.' });
    return;
  }
  let client: PoolClient | undefined;
  try {
    client = await pool.connect();
    await client.query('BEGIN');
    const chat = await client.query(lockChatQuery, [req.params.chatId, req.userId]);
    if (!chat.rowCount) {
      await client.query('ROLLBACK');
      res.status(404).json({ error: 'Chat not found.' });
      return;
    }
    const selected = await client.query(selectChatDocumentsForSearchQuery, [req.params.chatId, req.userId]);
    if (!selected.rowCount) {
      await client.query('ROLLBACK');
      res.status(400).json({ error: 'This chat has no ready documents available for search.' });
      return;
    }
    const question = parsed.data.content;
    await client.query(insertUserMessageQuery, [req.params.chatId, question]);

    const [questionVector] = await embed([question]);
    if (!questionVector) throw new Error('Question embedding was not returned.');
    const retrieved = await client.query(retrieveEvidenceQuery, [
      toVectorLiteral(questionVector),
      req.userId,
      selected.rows.map((row) => row.id)
    ]);
    const evidence = retrieved.rows.filter((row) => Number(row.similarity) >= 0.2);
    let answer = ABSTENTION_MESSAGE;
    let sources: Array<Record<string, unknown>> = [];
    let insufficientEvidence = true;

    if (evidence.length) {
      const context = evidence.map((row) => ({
        chunkId: row.chunk_id,
        documentName: row.document_name,
        pages: `${row.page_start}-${row.page_end}`,
        content: row.content
      }));
      const response = await getOllamaClient().responses.create({
        model: env.OLLAMA_MODEL,
        input: [
          {
            role: 'system',
            content: CHAT_SYSTEM_PROMPT
          },
          {
            role: 'user',
            content: buildChatUserPrompt(question, context)
          }
        ],
        reasoning: { effort: 'low' },
        max_output_tokens: 1000,
        temperature: 0.1,
      });
      const generated = response.output_text.trim();
      const citedIds = validatedCitationIds(generated, evidence.map((row) => row.chunk_id));
      const cited = citedIds ? evidence.filter((row) => citedIds.includes(row.chunk_id)) : [];
      if (generated && citedIds) {
        answer = generated;
        insufficientEvidence = false;
        sources = cited.map((row) => ({
          chunkId: row.chunk_id,
          documentId: row.document_id,
          documentName: row.document_name,
          versionNumber: row.version_number,
          pageStart: row.page_start,
          pageEnd: row.page_end,
          excerpt: row.content
        }));
      }
    }

    const assistant = await client.query(insertAssistantMessageQuery, [
      req.params.chatId,
      answer,
      JSON.stringify(sources)
    ]);
    const title = chat.rows[0].title === 'New conversation' ? question.slice(0, 80) : chat.rows[0].title;
    await client.query(updateChatTitleQuery, [req.params.chatId, title]);
    await client.query('COMMIT');
    res.status(201).json({ message: assistant.rows[0], insufficientEvidence });
  } catch (error) {
    await client?.query('ROLLBACK').catch(() => undefined);
    next(error);
  } finally {
    client?.release();
  }
});

chatsRouter.delete('/:chatId', requireSameOrigin, async (req, res, next) => {
  try {
    if (!uuidSchema.safeParse(req.params.chatId).success) {
      res.status(404).json({ error: 'Chat not found.' });
      return;
    }
    const result = await pool.query(deleteChatQuery, [req.params.chatId, req.userId]);
    if (!result.rowCount) {
      res.status(404).json({ error: 'Chat not found.' });
      return;
    }
    res.status(204).end();
  } catch (error) {
    next(error);
  }
});
