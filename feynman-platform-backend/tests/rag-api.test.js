const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const mongoose = require('mongoose');
const jwt = require('jsonwebtoken');

test('第十次课 HTTP：自动索引、文档上传、分块预览、同步与私有权限', async t => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'feynman-rag-api-'));
  process.env.RAG_STORE_PATH = directory;
  process.env.JWT_SECRET = 'test-secret-at-least-32-characters-long';
  delete process.env.QIANFAN_API_KEY; delete process.env.QIANFAN_SECRET_KEY;
  const KnowledgePoint = require('../models/KnowledgePoint'), app = require('../index'), store = require('../services/vectorStoreService');
  const original = { create: KnowledgePoint.create, find: KnowledgePoint.find, findById: KnowledgePoint.findById, state: Object.getOwnPropertyDescriptor(mongoose.connection, 'readyState') };
  const owner = '507f1f77bcf86cd799439001', other = '507f1f77bcf86cd799439002', points = [];
  Object.defineProperty(mongoose.connection, 'readyState', { configurable: true, get: () => 1 });
  KnowledgePoint.create = async data => {
    const point = new KnowledgePoint(data); await point.validate(); point.createdAt = new Date();
    point.save = async () => point;
    point.deleteOne = async () => { const i = points.indexOf(point); if (i >= 0) points.splice(i, 1); };
    points.push(point); return point;
  };
  KnowledgePoint.find = query => ({ sort: async () => points.filter(p => String(p.user) === query.user) });
  KnowledgePoint.findById = async id => points.find(p => String(p._id) === id);
  const token = user => jwt.sign({ user: { id: user } }, process.env.JWT_SECRET);
  const server = app.listen(0, '127.0.0.1'); await new Promise(resolve => server.once('listening', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const request = (method, route, body, user = owner) => fetch(`${base}/api${route}`, { method, headers: { ...(user && { Authorization: `Bearer ${token(user)}` }), ...(!(body instanceof FormData) && body !== undefined && { 'Content-Type': 'application/json' }) }, ...(body !== undefined && { body: body instanceof FormData ? body : JSON.stringify(body) }) });
  const upload = (name, content, field = 'file') => { const form = new FormData(); form.append(field, new Blob([content]), name); return form; };
  let id;
  try {
    await t.test('未配置时知识点保存成功，真实分块落盘，没有向量', async () => {
      const res = await request('POST', '/knowledge-points', { title: 'React', content: 'React 学习笔记。'.repeat(80) }); assert.equal(res.status, 201);
      const data = await res.json(); id = data._id; assert.equal(data.ragIndex.state, 'pending_configuration');
      const stored = await store.read(owner); assert.ok(stored.documents[0].chunks.length > 1); assert.equal('vector' in stored.documents[0].chunks[0], false);
    });
    await t.test('旧知识点自动整理；缺配置时重复同步和状态更新不重建分块', async () => {
      const previous = await store.read(owner), revision = previous.documents[0].revision;
      const inherited = await KnowledgePoint.create({ user: owner, title: '从第九次课继承', content: '# 旧笔记' });
      const before = await (await request('GET', '/knowledge-base/status')).json(); assert.equal(before.provider.configured, false); assert.equal(before.readyCount, 0);
      const doc = before.documents.find(d => d.knowledgePointId === String(inherited._id)); assert.equal(doc.title, inherited.title); assert.equal(doc.state, 'not_indexed');
      assert.equal(doc.recoverable, true);
      assert.equal((await request('PUT', `/knowledge-points/${id}`, { status: 'mastered' })).status, 200);
      assert.equal((await store.read(owner)).documents[0].revision, revision);
      const res = await request('POST', '/knowledge-base/sync', { mode: 'automatic' }); assert.equal(res.status, 202); assert.equal((await res.json()).pending, 1);
      const after = await (await request('GET', '/knowledge-base/status')).json();
      assert.ok(after.documents.every(d => d.state === 'pending_configuration' && !d.recoverable && d.chunkCount > 0));
      const revisions = (await store.read(owner)).documents.map(d => d.revision);
      const repeated = await (await request('POST', '/knowledge-base/sync')).json(); assert.equal(repeated.skipped, 2); assert.equal(repeated.pending, 0);
      assert.deepEqual((await store.read(owner)).documents.map(d => d.revision), revisions);
      assert.equal((await request('POST', '/knowledge-base/sync', { mode: 'invalid' })).status, 400);
    });
    await t.test('正文更新替换旧块；读取分块只返回文字与元数据', async () => {
      const res = await request('PUT', `/knowledge-points/${id}`, { content: 'React 最新短正文' }); assert.equal(res.status, 200);
      const doc = await (await request('GET', `/knowledge-base/documents/${id}`)).json(); assert.equal(doc.chunks.length, 1); assert.equal(doc.chunks[0].pageContent, 'React 最新短正文');
      assert.equal(doc.chunks[0].metadata.knowledgePointId, id); assert.equal('vector' in doc.chunks[0], false);
    });
    await t.test('TXT/Markdown 上传可选标题，创建知识点并自动分块', async () => {
      const form = upload('React.md', '# React\n学习笔记'); form.append('title', ' 文档导入 ');
      const res = await request('POST', '/knowledge-base/upload', form); assert.equal(res.status, 201); const data = await res.json();
      assert.equal(data.knowledgePoint.title, '文档导入'); assert.equal(data.index.state, 'pending_configuration');
      assert.equal((await store.read(owner)).documents.length, 3);
    });
    await t.test('拒绝错误字段、多文件、文件类型、二进制、空文档和超限', async () => {
      for (const form of [upload('file.pdf', 'x'), upload('empty.txt', ' '), upload('binary.txt', 'a\0b'), upload('a.txt', 'x', 'wrong')]) assert.equal((await request('POST', '/knowledge-base/upload', form)).status, 400);
      const double = upload('a.txt', 'x'); double.append('file', new Blob(['y']), 'b.txt'); assert.equal((await request('POST', '/knowledge-base/upload', double)).status, 400);
      assert.equal((await request('POST', '/knowledge-base/upload', upload('a.txt', 'x'.repeat(262145)))).status, 413);
    });
    await t.test('预览三种策略不调用千帆；错误参数和未配置检索可读', async () => {
      for (const strategy of ['recursive', 'character', 'markdown']) { const res = await request('POST', '/knowledge-base/preview', { content: '# React\n' + '笔记。'.repeat(400), strategy }); assert.equal(res.status, 200); assert.ok((await res.json()).chunks.length > 1); }
      assert.equal((await request('POST', '/knowledge-base/preview', { content: 'x', strategy: 'bad' })).status, 400);
      const res = await request('POST', '/knowledge-base/search', { query: 'React' }); assert.equal(res.status, 503); assert.match((await res.json()).msg, /尚未配置千帆/);
    });
    await t.test('匿名与跨用户拒绝预览、读取分块和重新索引', async () => {
      assert.equal((await request('GET', '/knowledge-base/status', undefined, null)).status, 401);
      assert.equal((await request('POST', '/knowledge-base/preview', { content: 'x' }, null)).status, 401);
      assert.equal((await request('GET', `/knowledge-base/documents/${id}`, undefined, other)).status, 403);
      assert.equal((await request('POST', `/knowledge-base/documents/${id}/reindex`, undefined, other)).status, 403);
      assert.equal((await request('GET', '/knowledge-base/documents/invalid')).status, 400);
      const summary = await (await request('GET', '/knowledge-base/status', undefined, other)).json(); assert.equal(summary.documentCount, 0);
    });
    await t.test('删除知识点后本地索引一并移除', async () => {
      assert.equal((await request('DELETE', `/knowledge-points/${id}`)).status, 200); assert.equal((await store.read(owner)).documents.some(d => d.id === id), false);
      assert.equal((await request('GET', `/knowledge-base/documents/${id}`)).status, 404);
    });
  } finally {
    await new Promise(resolve => server.close(resolve)); await store.drain();
    KnowledgePoint.create = original.create; KnowledgePoint.find = original.find; KnowledgePoint.findById = original.findById;
    if (original.state) Object.defineProperty(mongoose.connection, 'readyState', original.state); else delete mongoose.connection.readyState;
    await fs.rm(directory, { recursive: true, force: true });
  }
});
