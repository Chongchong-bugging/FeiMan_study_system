const http = require('node:http');
const https = require('node:https');
const fs = require('node:fs');
const path = require('node:path');
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.woff': 'font/woff', '.ttf': 'font/ttf' };
const csp = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self'; worker-src 'self' blob:; object-src 'none'; base-uri 'self'; frame-ancestors 'none'";

async function startDesktopServer({ root, backend = 'http://127.0.0.1:3000', port = 17815 }) {
  const target = new URL(backend);
  if (!['http:', 'https:'].includes(target.protocol) || target.username || target.password || target.search || target.hash || target.pathname !== '/') throw new Error('FEYNMAN_BACKEND_URL 必须是无凭据和路径的 HTTP(S) 服务地址');
  if (target.protocol === 'http:' && !['localhost', '127.0.0.1', '[::1]'].includes(target.hostname)) throw new Error('远程后端请使用 HTTPS 地址');
  const rootPath = path.resolve(root);
  let origin;
  const server = http.createServer((req, res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    if (!req.url.startsWith('/') || req.url.startsWith('//')) { res.writeHead(400); return res.end('Bad request'); }
    if (req.headers.host !== new URL(origin).host || (req.headers.origin && req.headers.origin !== origin)) { res.writeHead(403); return res.end('Forbidden'); }
    let pathname;
    try { pathname = decodeURIComponent(new URL(req.url, origin).pathname); }
    catch { res.writeHead(400); return res.end('Bad request'); }
    if (pathname === '/api' || pathname.startsWith('/api/')) {
      const headers = { ...req.headers, host: target.host };
      delete headers.origin; delete headers.connection;
      const upstream = (target.protocol === 'https:' ? https : http).request(new URL(req.url, target), { method: req.method, headers }, response => {
        res.writeHead(response.statusCode, { ...response.headers, 'cache-control': 'no-store' });
        response.pipe(res);
      });
      upstream.setTimeout(120000, () => upstream.destroy(new Error('Backend timeout')));
      upstream.on('error', () => {
        if (res.headersSent) return res.destroy();
        res.writeHead(502, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
        res.end(JSON.stringify({ msg: '无法连接后端，请启动后端服务或检查桌面后端地址。' }));
      });
      req.on('aborted', () => upstream.destroy());
      res.on('close', () => { if (!res.writableFinished) upstream.destroy(); });
      return req.pipe(upstream);
    }
    if (!['GET', 'HEAD'].includes(req.method)) { res.writeHead(405); return res.end(); }
    const requested = path.resolve(rootPath, `.${pathname}`);
    if (requested !== rootPath && !requested.startsWith(`${rootPath}${path.sep}`)) { res.writeHead(403); return res.end(); }
    let file = requested;
    if (!fs.existsSync(file) || !fs.statSync(file).isFile()) {
      if (path.extname(pathname)) { res.writeHead(404); return res.end(); }
      file = path.join(rootPath, 'index.html');
    }
    if (!fs.existsSync(file)) { res.writeHead(503); return res.end('请先运行 npm run build:desktop'); }
    res.writeHead(200, { 'content-type': types[path.extname(file)] || 'application/octet-stream', 'content-security-policy': csp, 'cache-control': 'no-store' });
    if (req.method === 'HEAD') return res.end();
    fs.createReadStream(file).on('error', () => res.destroy()).pipe(res);
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () => { origin = `http://127.0.0.1:${server.address().port}`; resolve(); });
  });
  return { server, origin };
}
module.exports = { startDesktopServer };
