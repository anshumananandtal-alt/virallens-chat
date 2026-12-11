import type { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';

export function requireAuth(req: Request, res: Response, next: NextFunction): void {
  const token = req.cookies?.virallens_token as string | undefined;
  if (!token) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }
  try {
    const claims = jwt.verify(token, env.JWT_SECRET);
    if (typeof claims === 'string' || typeof claims.sub !== 'string') {
      res.status(401).json({ error: 'Invalid authentication token' });
      return;
    }
    req.userId = claims.sub;
    next();
  } catch {
    res.status(401).json({ error: 'Invalid authentication token' });
  }
}

export function requireSameOrigin(req: Request, res: Response, next: NextFunction): void {
  const origin = req.get('origin');
  if (origin && origin !== env.CLIENT_ORIGIN) {
    res.status(403).json({ error: 'Request origin is not allowed' });
    return;
  }
  next();
}
