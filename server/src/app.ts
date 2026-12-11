import express from 'express';
import { randomUUID } from 'node:crypto';
import cors from 'cors';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import rateLimit from 'express-rate-limit';
import { env } from './config/env.js';
import { pool } from './db/pool.js';
import { authRouter } from './routes/auth.js';
import { documentsRouter } from './routes/documents.js';
import { chatsRouter } from './routes/chats.js';

export const app = express();
app.disable('x-powered-by');
app.use(helmet());
app.use(cors({ origin: env.CLIENT_ORIGIN, credentials: true }));
app.use(cookieParser());
app.use((req, res, next) => {
  req.requestId = randomUUID();
  res.setHeader('X-Request-Id', req.requestId);
  next();
});
app.use(express.json({ limit: '32kb' }));
app.use('/api/auth', rateLimit({ windowMs: 15 * 60 * 1000, limit: 1000 }));
app.use('/api', (_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  next();
});

app.get('/health', async (_req, res) => {
  try {
    await pool.query('SELECT 1');
    res.json({ status: 'ok', database: 'connected' });
  } catch {
    res.status(503).json({ status: 'unavailable', database: 'disconnected' });
  }
});
app.use('/api/auth', authRouter);
app.use('/api/documents', rateLimit({ windowMs: 60_000, limit: 10000 }), documentsRouter);
app.use('/api/chats', rateLimit({ windowMs: 60_000, limit: 10000 }), chatsRouter);
app.use((_req, res) => res.status(404).json({ error: 'Not found.' }));
app.use((error: unknown, req: express.Request, res: express.Response, _next: express.NextFunction) => {
  const candidate = error as { status?: number; code?: string; message?: string };
  if (candidate.code === 'LIMIT_FILE_SIZE') {
    res.status(413).json({ error: `File exceeds the ${env.MAX_UPLOAD_MB} MB upload limit.` });
    return;
  }
  if (candidate.code === 'LIMIT_UNEXPECTED_FILE') {
    res.status(400).json({ error: 'Upload one file using the file field.' });
    return;
  }
  console.error(JSON.stringify({
    level: 'error',
    message: 'Request failed',
    requestId: req.requestId,
    name: error instanceof Error ? error.name : 'UnknownError',
    code: candidate.code
  }));
  const status = candidate.status && candidate.status >= 400 && candidate.status < 600 ? candidate.status : 500;
  res.status(status).json({
    error: status === 500 ? 'The request could not be completed.' : candidate.message ?? 'Request failed.'
  });
});
