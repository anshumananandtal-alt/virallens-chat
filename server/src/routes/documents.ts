import { Router } from 'express';
import multer from 'multer';
import { rm } from 'node:fs/promises';
import path from 'node:path';
import { z } from 'zod';
import type { PoolClient } from 'pg';
import { env } from '../config/env.js';
import { pool } from '../db/pool.js';
import { ingestNewDocument, ingestNewVersion } from '../services/ingestion.js';
import { requireAuth, requireSameOrigin } from '../middleware/auth.js';

export const documentsRouter = Router();
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: env.MAX_UPLOAD_MB * 1024 * 1024, files: 1 }
});
const idSchema = z.string().uuid();

documentsRouter.use(requireAuth);

documentsRouter.get('/', async (req, res, next) => {
  try {
    const result = await pool.query(
      `SELECT d.id, d.name, d.status, d.created_at, d.updated_at,
              v.version_number, v.size_bytes, v.mime_type
       FROM documents d LEFT JOIN document_versions v ON v.id = d.active_version_id
       WHERE d.user_id = $1 AND d.status <> 'DELETING'
       ORDER BY d.updated_at DESC`,
      [req.userId]
    );
    res.json({ documents: result.rows });
  } catch (error) {
    next(error);
  }
});

documentsRouter.post('/', requireSameOrigin, upload.single('file'), async (req, res, next) => {
  try {
    const file = req.file;
    if (!file) {
      res.status(400).json({ error: 'Upload a PDF or TXT file in the file field.' });
      return;
    }
    validateFile(file, res);
    if (res.headersSent) return;
    const documentId = await ingestNewDocument(req.userId!, {
      originalname: file.originalname,
      mimetype: normalizedMime(file),
      size: file.size,
      buffer: file.buffer
    });
    const result = await pool.query(
      `SELECT id, name, status, active_version_id FROM documents WHERE id = $1 AND user_id = $2`,
      [documentId, req.userId]
    );
    res.status(201).json({ document: result.rows[0] });
  } catch (error) {
    next(error);
  }
});

documentsRouter.get('/:documentId', async (req, res, next) => {
  try {
    if (!idSchema.safeParse(req.params.documentId).success) {
      res.status(404).json({ error: 'Document not found.' });
      return;
    }
    const document = await pool.query(
      `SELECT id, name, status, active_version_id, created_at, updated_at
       FROM documents WHERE id = $1 AND user_id = $2 AND status <> 'DELETING'`,
      [req.params.documentId, req.userId]
    );
    if (!document.rowCount) {
      res.status(404).json({ error: 'Document not found.' });
      return;
    }
    const versions = await pool.query(
      `SELECT id, version_number, mime_type, size_bytes, status, created_at
       FROM document_versions WHERE document_id = $1 ORDER BY version_number DESC`,
      [req.params.documentId]
    );
    res.json({ document: document.rows[0], versions: versions.rows });
  } catch (error) {
    next(error);
  }
});

documentsRouter.post('/:documentId/versions', requireSameOrigin, upload.single('file'), async (req, res, next) => {
  try {
    if (!idSchema.safeParse(req.params.documentId).success) {
      res.status(404).json({ error: 'Document not found.' });
      return;
    }
    const file = req.file;
    if (!file) {
      res.status(400).json({ error: 'Upload a PDF or TXT file in the file field.' });
      return;
    }
    validateFile(file, res);
    if (res.headersSent) return;
    await ingestNewVersion(req.userId!, req.params.documentId, {
      originalname: file.originalname,
      mimetype: normalizedMime(file),
      size: file.size,
      buffer: file.buffer
    });
    res.status(201).json({ message: 'Document version indexed successfully.' });
  } catch (error) {
    next(error);
  }
});

documentsRouter.delete('/:documentId', requireSameOrigin, async (req, res, next) => {
  let client: PoolClient | undefined;
  try {
    client = await pool.connect();
    if (!idSchema.safeParse(req.params.documentId).success) {
      res.status(404).json({ error: 'Document not found.' });
      return;
    }
    const owned = await client.query(
      `UPDATE documents SET status = 'DELETING', updated_at = now()
       WHERE id = $1 AND user_id = $2 RETURNING id`,
      [req.params.documentId, req.userId]
    );
    if (!owned.rowCount) {
      res.status(404).json({ error: 'Document not found.' });
      return;
    }
    const files = await client.query(
      `SELECT storage_key FROM document_versions WHERE document_id = $1`,
      [req.params.documentId]
    );
    try {
      await Promise.all(files.rows.map((row) => rm(path.join(env.UPLOAD_DIR, row.storage_key), { force: true })));
    } catch (error) {
      res.status(503).json({ error: 'Document cleanup is pending; retry deletion later.' });
      return;
    }
    const affectedChats = await client.query(
      `SELECT chat_id FROM chat_documents WHERE document_id = $1`,
      [req.params.documentId]
    );
    await client.query('BEGIN');
    if (affectedChats.rowCount) {
      await client.query(`DELETE FROM messages WHERE chat_id = ANY($1::uuid[])`, [
        affectedChats.rows.map((row) => row.chat_id)
      ]);
    }
    await client.query(`DELETE FROM chat_documents WHERE document_id = $1`, [req.params.documentId]);
    await client.query(`DELETE FROM document_chunks WHERE document_id = $1`, [req.params.documentId]);
    await client.query(`UPDATE documents SET active_version_id = NULL WHERE id = $1`, [req.params.documentId]);
    await client.query(`DELETE FROM document_versions WHERE document_id = $1`, [req.params.documentId]);
    await client.query(`DELETE FROM documents WHERE id = $1 AND user_id = $2`, [req.params.documentId, req.userId]);
    await client.query('COMMIT');
    res.status(204).end();
  } catch (error) {
    await client?.query('ROLLBACK').catch(() => undefined);
    next(error);
  } finally {
    client?.release();
  }
});

function normalizedMime(file: Express.Multer.File): string {
  const extension = path.extname(file.originalname).toLowerCase();
  return extension === '.pdf' ? 'application/pdf' : 'text/plain';
}

function validateFile(file: Express.Multer.File, res: import('express').Response): void {
  const extension = path.extname(file.originalname).toLowerCase();
  if (!['.pdf', '.txt'].includes(extension)) {
    res.status(415).json({ error: 'Only PDF and TXT documents are supported.' });
    return;
  }
  if (extension === '.pdf' && file.buffer.subarray(0, 5).toString('ascii') !== '%PDF-') {
    res.status(400).json({ error: 'The uploaded file is not a valid PDF.' });
    return;
  }
  if (extension === '.txt') {
    try {
      new TextDecoder('utf-8', { fatal: true }).decode(file.buffer);
    } catch {
      res.status(400).json({ error: 'TXT files must use valid UTF-8 encoding.' });
    }
  }
}
