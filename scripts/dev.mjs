import {localApi} from "./v6-api.mjs";
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const web = path.join(root, 'web');
const types = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.jpg': 'image/jpeg', '.png': 'image/png', '.py': 'text/plain; charset=utf-8' };
const option = name => { const i = process.argv.indexOf(name); return i >= 0 ? process.argv[i + 1] : undefined; };
const port = Number(option('--port') || process.env.PORT || 3000);
const host = option('--host') || '127.0.0.1';

http.createServer(async (req, res) => {
  try {
    const pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
    if(pathname.startsWith('/api/'))return localApi(req,res,root,pathname);
    const candidate = pathname === '/runner/geoflow_runner.py'
      ? path.join(root, 'runner/geoflow_runner.py')
      : path.resolve(web, '.' + (pathname === '/' ? '/index.html' : pathname));
    if (!candidate.startsWith(web + path.sep) && candidate !== path.join(root, 'runner/geoflow_runner.py')) {
      res.writeHead(403); res.end('Forbidden'); return;
    }
    const body = await readFile(candidate);
    res.writeHead(200, { 'Content-Type': types[path.extname(candidate)] || 'application/octet-stream', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
    res.end(req.method === 'HEAD' ? undefined : body);
  } catch {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); res.end('Not found');
  }
}).listen(port, host, () => console.log(`GeoFlow preview: http://localhost:${port}`));
