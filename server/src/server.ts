import { app } from './app.js';
import { env } from './config/env.js';
import { migrate } from './db/migrate.js';
import { pool } from './db/pool.js';

try {
  await migrate();
  app.listen(env.PORT, () => {
    console.log(JSON.stringify({ level: 'info', message: 'ViralLens API listening', port: env.PORT }));
  });
} catch (error) {
  const code = typeof error === 'object' && error !== null && 'code' in error ? error.code : undefined;
  console.error(JSON.stringify({ level: 'error', message: 'API startup failed', code }));
  await pool.end();
  process.exitCode = 1;
}
