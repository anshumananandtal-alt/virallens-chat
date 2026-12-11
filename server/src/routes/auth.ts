import { Router } from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import type { Response } from 'express';
import { z } from 'zod';
import { env } from '../config/env.js';
import { pool } from '../db/pool.js';
import { requireAuth, requireSameOrigin } from '../middleware/auth.js';

export const authRouter = Router();
const credentialsSchema = z.object({
  email: z.string().email().max(254),
  password: z.string().min(8).max(128)
});

authRouter.post('/signup', requireSameOrigin, async (req, res, next) => {
  try {
    const parsed = credentialsSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Provide a valid email and a password of at least 8 characters.' });
      return;
    }
    const email = parsed.data.email.trim().toLowerCase();
    const passwordHash = await bcrypt.hash(parsed.data.password, 12);
    const result = await pool.query(
      `INSERT INTO users (email, password_hash) VALUES ($1, $2) RETURNING id, email`,
      [email, passwordHash]
    );
    setToken(res, result.rows[0].id);
    res.status(201).json({ user: result.rows[0] });
  } catch (error) {
    if (isUniqueViolation(error)) {
      res.status(409).json({ error: 'An account with that email already exists.' });
      return;
    }
    next(error);
  }
});

authRouter.post('/login', requireSameOrigin, async (req, res, next) => {
  try {
    const parsed = credentialsSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Provide a valid email and password.' });
      return;
    }
    const email = parsed.data.email.trim().toLowerCase();
    const result = await pool.query(`SELECT id, email, password_hash FROM users WHERE email = $1`, [email]);
    const user = result.rows[0];
    if (!user || !(await bcrypt.compare(parsed.data.password, user.password_hash))) {
      res.status(401).json({ error: 'Invalid email or password.' });
      return;
    }
    setToken(res, user.id);
    res.json({ user: { id: user.id, email: user.email } });
  } catch (error) {
    next(error);
  }
});

authRouter.post('/logout', requireSameOrigin, (_req, res) => {
  res.clearCookie('virallens_token', {
    httpOnly: true,
    secure: env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/'
  });
  res.status(204).end();
});

authRouter.get('/me', requireAuth, async (req, res, next) => {
  try {
    const result = await pool.query(`SELECT id, email FROM users WHERE id = $1`, [req.userId]);
    if (!result.rowCount) {
      res.status(401).json({ error: 'Account no longer exists.' });
      return;
    }
    res.json({ user: result.rows[0] });
  } catch (error) {
    next(error);
  }
});

function cookieOptions() {
  return {
    httpOnly: true,
    secure: env.NODE_ENV === 'production',
    sameSite: 'lax' as const,
    path: '/',
    maxAge: 7 * 24 * 60 * 60 * 1000
  };
}

function setToken(res: Response, userId: string) {
  const token = jwt.sign({}, env.JWT_SECRET, { subject: userId, expiresIn: '7d' });
  res.cookie('virallens_token', token, cookieOptions());
}

function isUniqueViolation(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === '23505';
}
