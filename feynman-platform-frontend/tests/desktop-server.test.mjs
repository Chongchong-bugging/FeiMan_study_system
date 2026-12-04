import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
const { startDesktopServer } = createRequire(import.meta.url)('../electron/server.cjs');
const close = server => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); });

test('桌面生产服务：深层路由、静态资源、隔离和流式 API 代理', async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'feynman-desktop-'));
  fs.writeFileSync(path.join(root, 'index.html'), '<h1>费曼</h1>');
  fs.writeFileSync(path.join(root, 'app.js'), 'console.log(1)');
  const backend = http.createServer(async (req, res) => {
    if (req.url === '/api/stream') {
      res.writeHead(200, { 'content-type': 'text/event-stream' }); res.write('data: first\n\n');
      setTimeout(() => res.end('data: last\n\n'), 150); return;
    }
    let body = ''; for await (const chunk of req) body += chunk;
    res.writeHead(201, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ url: req.url, method: req.method, authorization: req.headers.authorization, type: req.headers['content-type'], body }));
  });
  await new Promise(resolve => backend.listen(0, '127.0.0.1', resolve));
  const { server, origin } = await startDesktopServer({ root, backend: `http://127.0.0.1:${backend.address().port}`, port: 0 });
  t.after(async () => { await close(server); await close(backend); fs.rmSync(root, { recursive: true, force: true }); });
  const page = await fetch(`${origin}/knowledge-universe`);
  assert.equal(page.status, 200); assert.match(await page.text(), /费曼/);
  assert.match(page.headers.get('content-security-policy'), /script-src 'self'/);
  assert.equal((await fetch(`${origin}/app.js`)).headers.get('content-type'), 'text/javascript');
  assert.equal((await fetch(`${origin}/missing.js`)).status, 404);
  assert.equal((await fetch(origin, { method: 'POST' })).status, 405);
  assert.equal((await fetch(`${origin}/api/test`, { headers: { Origin: 'https://attacker.example' } })).status, 403);
  const badHost = await new Promise(resolve => { http.get(origin, { headers: { Host: 'attacker.example' } }, response => { response.resume(); resolve(response.statusCode); }); });
  assert.equal(badHost, 403);
  const response = await fetch(`${origin}/api/upload?x=1`, { method: 'POST', headers: { Authorization: 'Bearer fixture', 'Content-Type': 'multipart/form-data; boundary=test' }, body: '--test\r\nfixture' });
  assert.equal(response.status, 201); assert.equal(response.headers.get('cache-control'), 'no-store');
  const data = await response.json(); assert.equal(data.authorization, 'Bearer fixture'); assert.equal(data.url, '/api/upload?x=1'); assert.equal(data.body, '--test\r\nfixture'); assert.match(data.type, /multipart/);
  const stream = await fetch(`${origin}/api/stream`); const reader = stream.body.getReader(); const decoder = new TextDecoder();
  assert.equal(decoder.decode((await reader.read()).value), 'data: first\n\n');
  assert.equal(decoder.decode((await reader.read()).value), 'data: last\n\n');
  assert.equal((await reader.read()).done, true);
  await close(backend);
  assert.equal((await fetch(`${origin}/api/knowledge-points`)).status, 502);
});

test('桌面后端地址拒绝远程明文及 URL 凭据', async () => {
  for (const backend of ['http://example.com', 'https://user:password@example.com', 'file:///etc/passwd', 'https://example.com/api']) {
    await assert.rejects(startDesktopServer({ root: '.', backend, port: 0 }));
  }
});
