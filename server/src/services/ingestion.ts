import { createHash, randomUUID } from 'node:crypto';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { PoolClient } from 'pg';
import { env } from '../config/env.js';
import { pool } from '../db/pool.js';
import { chunkPages, extractFile } from './extract.js';
import { embed, toVectorLiteral } from './openai.js';

export interface UploadedFile {
  originalname: string;
  mimetype: string;
  size: number;
  buffer: Buffer;
}

export async function ingestNewDocument(userId: string, file: UploadedFile): Promise<string> {
  const documentId = randomUUID();
  const versionId = randomUUID();
  const storageKey = `${randomUUID()}${file.mimetype === 'application/pdf' ? '.pdf' : '.txt'}`;
  await mkdir(env.UPLOAD_DIR, { recursive: true });
  await writeFile(path.join(env.UPLOAD_DIR, storageKey), file.buffer, { flag: 'wx', mode: 0o600 });

  let client: PoolClient | undefined;
  try {
    client = await pool.connect();
    await client.query('BEGIN');
    await client.query(
      `INSERT INTO documents (id, user_id, name, status) VALUES ($1, $2, $3, 'PROCESSING')`,
      [documentId, userId, safeDisplayName(file.originalname)]
    );
    await client.query(
      `INSERT INTO document_versions (id, document_id, version_number, storage_key, mime_type, size_bytes, checksum, status)
       VALUES ($1, $2, 1, $3, $4, $5, $6, 'PROCESSING')`,
      [versionId, documentId, storageKey, file.mimetype, file.size, createHash('sha256').update(file.buffer).digest('hex')]
    );
    await client.query('COMMIT');
  } catch (error) {
    await client?.query('ROLLBACK').catch(() => undefined);
    await rm(path.join(env.UPLOAD_DIR, storageKey), { force: true });
    throw error;
  } finally {
    client?.release();
  }
  await processVersion(userId, documentId, versionId, file.buffer, file.mimetype);
  return documentId;
}

export async function ingestNewVersion(
  userId: string,
  documentId: string,
  file: UploadedFile
): Promise<void> {
  const versionId = randomUUID();
  const storageKey = `${randomUUID()}${file.mimetype === 'application/pdf' ? '.pdf' : '.txt'}`;
  await mkdir(env.UPLOAD_DIR, { recursive: true });
  await writeFile(path.join(env.UPLOAD_DIR, storageKey), file.buffer, { flag: 'wx', mode: 0o600 });
  let client: PoolClient | undefined;
  try {
    client = await pool.connect();
    await client.query('BEGIN');
    const owned = await client.query(
      `SELECT COALESCE((SELECT MAX(version_number) FROM document_versions WHERE document_id = documents.id), 0) + 1 AS next_version,
              EXISTS (SELECT 1 FROM document_versions WHERE document_id = documents.id AND status = 'PROCESSING') AS has_processing_version
       FROM documents WHERE id = $1 AND user_id = $2 AND status <> 'DELETING' FOR UPDATE`,
      [documentId, userId]
    );
    if (!owned.rowCount) {
      await client.query('ROLLBACK');
      throw Object.assign(new Error('Document not found'), { status: 404 });
    }
    if (owned.rows[0].has_processing_version) {
      await client.query('ROLLBACK');
      throw Object.assign(new Error('Wait for the current version to finish processing before uploading another.'), {
        status: 409
      });
    }
    await client.query(
      `INSERT INTO document_versions (id, document_id, version_number, storage_key, mime_type, size_bytes, checksum, status)
       VALUES ($1, $2, $3, $4, $5, $6, $7, 'PROCESSING')`,
      [
        versionId,
        documentId,
        owned.rows[0].next_version,
        storageKey,
        file.mimetype,
        file.size,
        createHash('sha256').update(file.buffer).digest('hex')
      ]
    );
    await client.query(
      `UPDATE documents SET status = CASE WHEN active_version_id IS NULL THEN 'PROCESSING' ELSE 'READY' END,
       updated_at = now() WHERE id = $1`,
      [documentId]
    );
    await client.query('COMMIT');
  } catch (error) {
    await client?.query('ROLLBACK').catch(() => undefined);
    await rm(path.join(env.UPLOAD_DIR, storageKey), { force: true });
    throw error;
  } finally {
    client?.release();
  }
  await processVersion(userId, documentId, versionId, file.buffer, file.mimetype);
}

async function processVersion(
  userId: string,
  documentId: string,
  versionId: string,
  buffer: Buffer,
  mimeType: string
): Promise<void> {
  try {
    const chunks = chunkPages(await extractFile(buffer, mimeType));
    const embeddings = await embed(chunks.map((chunk) => chunk.content));
    if (embeddings.length !== chunks.length || embeddings.some((vector) => vector.length !== 1536)) {
      throw new Error('Embedding response did not match the 1536-dimensional pgvector schema.');
    }

    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const document = await client.query(
        `SELECT id FROM documents WHERE id = $1 AND status <> 'DELETING' FOR UPDATE`,
        [documentId]
      );
      if (!document.rowCount) throw new Error('Document is being deleted; ingestion was cancelled.');
      await saveChunks(client, userId, documentId, versionId, chunks, embeddings);
      await client.query(
        `UPDATE document_versions SET status = 'SUPERSEDED'
         WHERE document_id = $1 AND id <> $2 AND status = 'READY'`,
        [documentId, versionId]
      );
      await client.query(
        `UPDATE document_versions SET status = 'READY' WHERE id = $1`,
        [versionId]
      );
      await client.query(
        `UPDATE documents SET active_version_id = $2, status = 'READY', updated_at = now() WHERE id = $1`,
        [documentId, versionId]
      );
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  } catch (error) {
    await pool.query(`UPDATE document_versions SET status = 'FAILED' WHERE id = $1`, [versionId]);
    await pool.query(
      `UPDATE documents SET status = CASE WHEN active_version_id IS NULL THEN 'FAILED' ELSE 'READY' END,
       updated_at = now() WHERE id = $1 AND status <> 'DELETING'`,
      [documentId]
    );
    throw error;
  }
}

async function saveChunks(
  client: PoolClient,
  userId: string,
  documentId: string,
  versionId: string,
  chunks: ReturnType<typeof chunkPages>,
  embeddings: number[][]
): Promise<void> {
  for (let index = 0; index < chunks.length; index += 1) {
    const chunk = chunks[index];
    const vector = embeddings[index];
    if (!chunk || !vector) throw new Error('Incomplete chunk/embedding batch.');
    await client.query(
      `INSERT INTO document_chunks
       (user_id, document_id, document_version_id, chunk_index, page_start, page_end, content, embedding)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8::vector)`,
      [userId, documentId, versionId, index, chunk.pageStart, chunk.pageEnd, chunk.content, toVectorLiteral(vector)]
    );
  }
}

function safeDisplayName(name: string): string {
  const sanitized = path.basename(name).replace(/[^\p{L}\p{N}._ -]/gu, '_').slice(0, 200);
  return sanitized || 'document';
}
