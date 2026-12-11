import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { pool } from './pool.js';

export async function migrate(): Promise<void> {
  const migrationPath = fileURLToPath(new URL('../../migrations/001_init.sql', import.meta.url));
  const migration = await readFile(migrationPath, 'utf8');
  await pool.query(migration);
}
