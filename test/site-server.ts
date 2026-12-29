// A stand-in for the site, to try the app without it: npx tsx test/site-server.ts [port]
// As long as it knows of confirmed codes, it asks the app to clear them.
import http from 'node:http';
import { pathToFileURL } from 'node:url';

export const TEST_KEY = 'test-key-0123456789';

export function createSite() {
  const uploads: any[] = [];
  const answers: Record<string, any> = {};
  let command: { id: string; type: 'clear'; vin: string; codes: string[]; expiresInSeconds: number } | undefined;
  let codes: { vin: string; stored: string[] } | undefined;
  let count = 0;
  const server = http.createServer((q, r) => {
    let body = '';
    q.on('data', (d) => (body += d)).on('end', () => {
      const end = (status: number, x: object) =>
        r.writeHead(status, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*' }).end(JSON.stringify(x));
      if (q.method === 'OPTIONS') return end(200, {});
      if (q.headers.authorization !== `Bearer ${TEST_KEY}`) return end(401, {});
      const answered = /^\/api\/commands\/(.+)$/.exec(q.url!)?.[1];
      if (answered) {
        const a = (answers[answered] ??= JSON.parse(body));
        console.log(`answer ${answered}: ${a.status} ${a.reason ?? ''}`);
        if (command?.id === answered) command = undefined;
        if (a.after) codes = { ...codes!, stored: a.after.stored };
        return end(200, { ok: true });
      }
      if (q.url === '/api/ping') return end(200, { ok: true, version: 1 });
      if (q.url === '/api/commands') {
        if (!command && codes?.stored.length) command = { id: `c${++count}`, type: 'clear', vin: codes.vin, codes: codes.stored, expiresInSeconds: 300 };
        return end(200, { commands: command ? [command] : [] });
      }
      if (q.url !== '/api/upload') return end(503, {});
      const data = JSON.parse(body);
      uploads.push(data);
      const saved: Record<string, string[]> = {};
      for (const [list, all] of Object.entries<any>(data)) {
        if (Array.isArray(all)) saved[list] = all.map((x) => (list === 'codes' ? `${x.firstSeen} ${x.code}` : (x.id ?? x.at ?? x.vin)));
      }
      const newest = [...(data.scans ?? [])].sort((a, b) => b.at.localeCompare(a.at))[0];
      if (newest) codes = { vin: newest.vin, stored: newest.stored };
      console.log(`upload: ${Object.entries(saved).map(([list, ids]) => `${list} ${ids.length}`).join(', ')}`);
      end(200, { saved, errors: [] });
    });
  });
  return { server, uploads, answers };
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) createSite().server.listen(Number(process.argv[2] ?? 35080), '127.0.0.1');
