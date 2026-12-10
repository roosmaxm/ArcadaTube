/*
 * Liten testserver som levererar den byggda appen (dist/) komprimerad med gzip
 * och skickar allt annat (api/, videor och miniatyrer) vidare till PHP-servern.
 * Den används bara för att mäta vad komprimering betyder för LCP, eftersom PHP:s
 * inbyggda server inte komprimerar. En riktig webbserver gör det normalt
 * (i Apache med mod_deflate).
 *
 *   php -S localhost:8000 router.php           (i projektroten)
 *   node tools/server-komprimering.mjs          (lyssnar på port 8100)
 */
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PHP = { host: 'localhost', port: 8000 };
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.json': 'application/json' };

http.createServer((req, res) => {
  const url = new URL(req.url, 'http://localhost');
  if (url.pathname.startsWith('/dist/')) {
    const file = path.join(ROOT, path.normalize(url.pathname).replace(/^[/\\]+/, ''));
    if (!file.startsWith(path.join(ROOT, 'dist')) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
      res.writeHead(404).end();
      return;
    }
    const type = TYPES[path.extname(file)] || 'application/octet-stream';
    const body = fs.readFileSync(file);
    if (/gzip/.test(req.headers['accept-encoding'] || '') && !type.startsWith('image/')) {
      res.writeHead(200, { 'Content-Type': type, 'Content-Encoding': 'gzip', Vary: 'Accept-Encoding' });
      res.end(zlib.gzipSync(body));
    } else {
      res.writeHead(200, { 'Content-Type': type });
      res.end(body);
    }
    return;
  }
  // Allt annat skickas vidare oförändrat, också Range-anrop för videor
  const forward = http.request({ ...PHP, path: req.url, method: req.method, headers: req.headers }, upstream => {
    res.writeHead(upstream.statusCode, upstream.headers);
    upstream.pipe(res);
  });
  forward.on('error', () => res.writeHead(502).end());
  req.pipe(forward);
}).listen(8100, () => console.log('Komprimerande testserver på http://localhost:8100/dist/'));
