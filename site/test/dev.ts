/** Runs the whole site on this computer, with a database in memory: npm run dev. The key is dev-key-0123456789. */
import { createServer } from 'node:http';
import { PGlite } from '@electric-sql/pglite';
import { createServer as createVite } from 'vite';
import { createHandler } from '../server/handler.js';
import type { Db } from '../server/db.js';

const handler = createHandler({ SITE_KEY: 'dev-key-0123456789' }, new PGlite() as unknown as Db);
const port = 5173;
const vite = await createVite({ server: { middlewareMode: true, hmr: false }, appType: 'spa' });

createServer(async (req, res) => {
  if (!req.url!.startsWith('/api/')) return vite.middlewares(req, res);
  const chunks: Buffer[] = [];
  for await (const c of req) chunks.push(c as Buffer);
  const body = chunks.length ? Buffer.concat(chunks) : undefined;
  const r = await handler(new Request(`http://localhost:${port}${req.url}`, { method: req.method, headers: req.headers as Record<string, string>, body }));
  res.writeHead(r.status, Object.fromEntries(r.headers));
  res.end(await r.text());
}).listen(port, () => console.log(`http://localhost:${port}`));
