// Local diagnostics only. Do not serve the working tree, guest image, or browser profile.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

export async function diagnosticServer() {
  // Resolve this immutable file once; never derive a disk path from a request.
  const html = await readFile(new URL('./browser-preflight.html', import.meta.url));
  const server = createServer((req, res) => {
    const headers = {
      'Cache-Control':'no-store', 'Cross-Origin-Opener-Policy':'same-origin',
      'Cross-Origin-Embedder-Policy':'require-corp', 'Cross-Origin-Resource-Policy':'same-origin',
      'X-Content-Type-Options':'nosniff', 'X-Frame-Options':'DENY', 'Referrer-Policy':'no-referrer'
    };
    if (req.headers.host !== '127.0.0.1:' + server.address().port) {
      res.writeHead(403, headers); return res.end();
    }
    if (req.url !== '/' && req.url !== '/browser-preflight.html') {
      res.writeHead(404, headers); return res.end();
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405, {...headers, Allow:'GET, HEAD'}); return res.end();
    }
    res.writeHead(200, {...headers, 'Content-Type':'text/html; charset=utf-8', 'Content-Length':html.length});
    res.end(req.method === 'HEAD' ? undefined : html);
  });
  await new Promise((ok, fail) => { server.once('error', fail); server.listen(0, '127.0.0.1', ok); });
  return server;
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const server = await diagnosticServer();
  console.log('Chỉ trên máy này: http://127.0.0.1:' + server.address().port + '/browser-preflight.html (Ctrl+C để dừng)');
}
