const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { splitText, plainText } = require('../services/textSplitter');
const { loadTextFile } = require('../services/documentLoader');
const { createVectorStore, cosineSimilarity, contentHash } = require('../services/vectorStoreService');
const owner = '507f1f77bcf86cd799439001', other = '507f1f77bcf86cd799439002';
const point = { _id: '507f1f77bcf86cd799439011', user: owner, title: 'React Hooks', content: 'React Hooks 管理状态与副作用。', contentFormat: 'markdown' };
const provider = { status: () => ({ configured: true, model: 'test', signature: 'test:v1' }), embedDocuments: async texts => ({ vectors: texts.map(t => t.includes('React') ? [1, 0] : [0, 1]), signature: 'test:v1' }) };
async function withStore(callback, extra = {}) {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'feynman-store-'));
  const store = createVectorStore({ directory, provider, ...extra });
  try { await callback(store, directory); } finally { await store.drain(); await fs.rm(directory, { recursive: true, force: true }); }
}

test('分割器：长度、重叠、偏移、段落优先与 Unicode 连续性', () => {
  const text = '甲'.repeat(350) + '\n\n' + '乙'.repeat(700) + '🧠'.repeat(50);
  for (const strategy of ['recursive', 'character', 'markdown']) {
    const { chunks } = splitText(text, { strategy });
    assert.ok(chunks.length >= 3);
    for (const chunk of chunks) {
      assert.ok(chunk.pageContent.length <= 500);
      assert.equal(text.slice(chunk.metadata.start, chunk.metadata.end), chunk.pageContent);
      assert.ok(!/^[\uDC00-\uDFFF]|[\uD800-\uDBFF]$/.test(chunk.pageContent));
    }
    for (let i = 1; i < chunks.length; i++) assert.ok(chunks[i].metadata.start <= chunks[i - 1].metadata.end);
    assert.equal(chunks.at(-1).metadata.end, text.length);
  }
  assert.equal(splitText(text).chunks[0].metadata.end, 350);
  const chunks = splitText('甲'.repeat(1100), { strategy: 'character' }).chunks;
  assert.deepEqual(chunks.map(c => [c.metadata.start, c.metadata.end]), [[0, 500], [450, 950], [900, 1100]]);
  assert.throws(() => splitText('x', { chunkOverlap: 500 }), e => e.status === 400);
  assert.throws(() => splitText('x', { strategy: 'bad' }), e => e.status === 400);
});
test('Markdown 标题路径与富文本净化', () => {
  const chunks = splitText('# React\n\n## Hooks\n\n' + '状态。'.repeat(300), { strategy: 'markdown' }).chunks;
  assert.equal(chunks[0].metadata.heading, 'React');
  assert.equal(chunks[1].metadata.heading, 'React / Hooks');
  assert.equal(plainText('<h1>Hooks</h1><p>A &amp; B &#x1f9e0;</p><script>private()</script>', 'html'), 'Hooks\nA & B 🧠');
  assert.throws(() => splitText('<p> </p>', { contentFormat: 'html' }), e => e.status === 400);
});
test('文本加载：UTF-8/BOM、UTF-16、文件名、空文档、编码与二进制拒绝', () => {
  const load = (name, data) => loadTextFile({ originalname: name, buffer: Buffer.from(data) });
  assert.equal(load('学习.txt', '\uFEFF第一行\r\n第二行').content, '第一行\n第二行');
  assert.equal(load('dir/React.md', '# React').title, 'React');
  assert.equal(load('utf16.txt', Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from('中文', 'utf16le')])).content, '中文');
  for (const [name, text] of [['a.pdf', 'pdf'], ['a.txt', ' '], ['a.txt', 'x'.repeat(50001)], ['a.txt', Buffer.from([0xff])], ['a.txt', 'a\0b']]) assert.throws(() => load(name, text), e => e.status === 400);
});
test('未配置千帆：持久化真实分块，不调用模型、不生成假向量', async () => withStore(async (store, directory) => {
  const status = await store.upsert(point); assert.equal(status.state, 'pending_configuration');
  const saved = JSON.parse(await fs.readFile(path.join(directory, owner, 'store.json'), 'utf8'));
  assert.equal(saved.documents[0].chunks[0].pageContent, point.content);
  assert.equal('vector' in saved.documents[0].chunks[0], false);
  await assert.rejects(() => store.search(owner, 'React', [point]), e => e.status === 503);
}, { provider: { status: () => ({ configured: false, message: '尚未配置千帆' }), embedDocuments: () => { throw new Error('不可调用'); } } }));
test('追加、替换、去重、持久化重载、删除、用户隔离与相似度排序', async () => withStore(async (store, directory) => {
  const vue = { ...point, _id: '507f1f77bcf86cd799439012', title: 'Vue', content: 'Vue Composition API' };
  const secret = { ...point, _id: '507f1f77bcf86cd799439013', user: other, content: 'React 私密资料' };
  await Promise.all([store.upsert(point), store.upsert(vue), store.upsert(secret)]); await store.drain();
  assert.equal((await store.summary(owner, [point, vue])).readyCount, 2);
  const result = await store.search(owner, 'React', [point, vue, secret]);
  assert.equal(result.results[0].metadata.knowledgePointId, point._id); assert.equal(result.results.length, 2); assert.equal(result.results[0].score, 1);
  await store.upsert({ ...point, content: 'React 更新后内容' }); await store.drain();
  assert.equal((await store.read(owner)).documents.length, 2);
  assert.equal((await store.read(owner)).documents.find(d => d.id === point._id).chunks[0].pageContent, 'React 更新后内容');
  const reloaded = createVectorStore({ directory, provider });
  const updated = { ...point, content: 'React 更新后内容' };
  assert.equal((await reloaded.getStatus(updated)).state, 'ready');
  await reloaded.upsert(updated); await reloaded.drain(); assert.equal((await reloaded.read(owner)).documents.length, 2);
  await reloaded.remove(updated); assert.equal((await reloaded.read(owner)).documents.length, 1);
  assert.equal((await reloaded.read(other)).documents.length, 1);
  assert.equal(cosineSimilarity([1, 0], [0, 1]), 0);
  await assert.rejects(() => store.read('../escape'), e => e.status === 400);
}));
test('后台向量化期间更新 / 删除：旧任务不能覆盖新内容或复活已删除文档', async () => {
  let release, entered;
  const started = new Promise(resolve => { entered = resolve; });
  const blocked = { ...provider, embedDocuments: async texts => { entered(); await new Promise(resolve => { release = resolve; }); return provider.embedDocuments(texts); } };
  await withStore(async store => {
    await store.upsert(point); await started;
    const newer = { ...point, content: 'Vue 最新内容' }; await store.upsert(newer);
    release();
    // 第二个任务仍阻塞时删除；后续提交不得写回。
    while ((await store.getStatus(newer)).state !== 'indexing') await new Promise(resolve => setTimeout(resolve, 5));
    await store.remove(newer); release(); await store.drain();
    assert.equal((await store.read(owner)).documents.length, 0);
  }, { provider: blocked });
});
test('失败后可重试；模型切换不混用旧向量；损坏文件不会被重置', async () => withStore(async (store, directory) => {
  let broken = true, signature = 'test:v1';
  const custom = { status: () => ({ configured: true, model: 'test', signature }), embedDocuments: async texts => { if (broken) throw new Error('private upstream details'); return { ...(await provider.embedDocuments(texts)), signature }; } };
  store = createVectorStore({ directory, provider: custom });
  await store.upsert(point); await store.drain(); assert.equal((await store.getStatus(point)).state, 'failed');
  assert.equal((await store.getStatus(point)).message.includes('private'), false);
  broken = false; await store.sync([point]); await store.drain(); assert.equal((await store.getStatus(point)).state, 'ready');
  signature = 'test:v2'; assert.equal((await store.getStatus(point)).state, 'stale');
  await assert.rejects(() => store.search(owner, 'React', [point]), e => e.status === 409);
  await store.sync([point]); await store.drain(); assert.equal((await store.getStatus(point)).state, 'ready');
  const file = path.join(directory, owner, 'store.json'); await fs.writeFile(file, 'corrupted');
  await assert.rejects(() => store.upsert(point), e => e.status === 503); assert.equal(await fs.readFile(file, 'utf8'), 'corrupted');
}));
test('服务重启后，可重新排队曾中断的任务', async () => withStore(async (store, directory) => {
  const file = path.join(directory, owner, 'store.json'); await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, JSON.stringify({ version: 1, owner, documents: [{ id: point._id, title: point.title, hash: contentHash(point), signature: 'test:v1', revision: 'old-job', state: 'indexing', chunks: [] }] }));
  assert.equal((await store.getStatus(point)).state, 'interrupted');
  assert.equal((await store.getStatus(point)).recoverable, true);
  assert.equal((await store.sync([point], { retryFailed: false })).queued, 1); await store.drain(); assert.equal((await store.getStatus(point)).state, 'ready');
}));

test('旧笔记与遗留模型失败自动整理；缺配置不调用千帆，重复同步不替换分块', async () => {
  let configured = false, calls = 0;
  const custom = { status: () => configured ? provider.status() : { configured: false, message: '尚未配置千帆' }, embedDocuments: async texts => { calls++; return provider.embedDocuments(texts); } };
  await withStore(async (store, directory) => {
    const second = { ...point, _id: '507f1f77bcf86cd799439012', content: 'Vue 学习笔记' };
    const file = path.join(directory, owner, 'store.json'); await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(file, JSON.stringify({ version: 1, owner, documents: [{ id: second._id, hash: contentHash(second), title: second.title, state: 'failed', message: '上次网络失败', chunks: [], revision: 'legacy' }] }));
    assert.equal((await store.getStatus(point)).recoverable, true);
    const result = await store.sync([point, second], { retryFailed: false }); assert.equal(result.pending, 2);
    const prepared = await store.read(owner); assert.ok(prepared.documents.every(d => d.chunks.length && !d.chunks[0].vector));
    const revisions = prepared.documents.map(d => d.revision);
    assert.equal((await store.sync([point, second], { retryFailed: false })).skipped, 2);
    assert.deepEqual((await store.read(owner)).documents.map(d => d.revision), revisions); assert.equal(calls, 0);
    configured = true;
    assert.ok((await store.summary(owner, [point, second])).documents.every(d => d.recoverable));
    assert.equal((await store.sync([point, second], { retryFailed: false })).queued, 2);
    await store.drain(); assert.equal((await store.summary(owner, [point, second])).readyCount, 2); assert.equal(calls, 2);
  }, { provider: custom });
});

test('相同正文并发重新索引共享任务，不重复调用模型', async () => {
  let entered, release, calls = 0;
  const started = new Promise(resolve => { entered = resolve; });
  const custom = { ...provider, embedDocuments: async texts => { calls++; entered(); await new Promise(resolve => { release = resolve; }); return provider.embedDocuments(texts); } };
  await withStore(async store => {
    await store.upsert(point); await started;
    const results = await Promise.all([store.upsert(point, { force: true }), store.upsert(point), store.sync([point])]);
    assert.equal(results[0].state, 'indexing'); assert.equal(results[2].skipped, 1); assert.equal(calls, 1);
    release(); await store.drain(); assert.equal((await store.getStatus(point)).state, 'ready'); assert.equal(calls, 1);
  }, { provider: custom });
});

test('临时网络故障有限自动重试，成功后清除错误并保存真实向量', async () => {
  let calls = 0;
  const custom = { ...provider, embedDocuments: async texts => {
    if (++calls < 3) throw Object.assign(new Error('网络暂时不可用'), { status: 502, code: 'network', retryable: true });
    return provider.embedDocuments(texts);
  } };
  await withStore(async store => {
    await store.upsert(point); await store.drain();
    const status = await store.getStatus(point); assert.equal(status.state, 'ready'); assert.equal(status.attempt, 3); assert.equal(status.errorCode, null); assert.equal(calls, 3);
    assert.deepEqual((await store.read(owner)).documents[0].chunks[0].vector, [1, 0]);
  }, { provider: custom, retryDelays: [0, 0] });
});

test('重试用尽保留失败原因；自动同步不会无限重试，手动同步可恢复', async () => {
  let broken = true, calls = 0;
  const custom = { ...provider, embedDocuments: async texts => {
    calls++; if (broken) throw Object.assign(new Error('请求超时'), { status: 504, code: 'timeout', retryable: true });
    return provider.embedDocuments(texts);
  } };
  await withStore(async store => {
    await store.upsert(point); await store.drain();
    const failed = await store.getStatus(point); assert.equal(failed.state, 'failed'); assert.equal(failed.errorCode, 'timeout'); assert.match(failed.message, /自动重试已用尽/); assert.equal(calls, 3);
    assert.equal((await store.sync([point], { retryFailed: false })).skipped, 1); await store.drain(); assert.equal(calls, 3);
    broken = false; assert.equal((await store.sync([point])).queued, 1); await store.drain(); assert.equal((await store.getStatus(point)).state, 'ready'); assert.equal(calls, 4);
  }, { provider: custom, retryDelays: [0, 0] });
});

test('凭证或权限错误保留明确原因，不自动重复请求', async () => {
  let calls = 0;
  const custom = { ...provider, embedDocuments: async () => { calls++; throw Object.assign(new Error('请检查凭证和模型权限'), { status: 503, code: 'authentication', retryable: false }); } };
  await withStore(async store => {
    await store.upsert(point); await store.drain();
    const failed = await store.getStatus(point); assert.equal(failed.state, 'failed'); assert.equal(failed.errorCode, 'authentication'); assert.match(failed.message, /凭证和模型权限/); assert.equal(calls, 1);
    await store.sync([point], { retryFailed: false }); await store.drain(); assert.equal(calls, 1);
  }, { provider: custom, retryDelays: [0, 0] });
});

test('自动重试等待期间删除文档，不再调用模型或复活文档', async () => {
  let calls = 0;
  const custom = { ...provider, embedDocuments: async () => { calls++; throw Object.assign(new Error('网络暂时不可用'), { status: 502, retryable: true }); } };
  await withStore(async store => {
    await store.upsert(point);
    while ((await store.getStatus(point)).state !== 'retrying') await new Promise(resolve => setTimeout(resolve, 1));
    await store.remove(point); await store.drain(); assert.equal(calls, 1); assert.equal((await store.read(owner)).documents.length, 0);
  }, { provider: custom, retryDelays: [100] });
});

test('无法分块的旧正文记录真实失败，不因自动同步反复处理；修改正文可恢复', async () => withStore(async store => {
  const invalid = { ...point, content: '<p> </p>', contentFormat: 'html' };
  assert.equal((await store.sync([invalid], { retryFailed: false })).failed, 1);
  const status = await store.getStatus(invalid); assert.equal(status.state, 'failed'); assert.equal(status.errorCode, 'invalid_content'); assert.equal(status.recoverable, false);
  assert.equal((await store.sync([invalid], { retryFailed: false })).skipped, 1);
  await store.upsert(point); await store.drain(); assert.equal((await store.getStatus(point)).state, 'ready');
}));
