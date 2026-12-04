const { test } = require('node:test');
const assert = require('node:assert/strict');
const embeddings = require('../services/embeddings');
test('千帆 Embedding：缺配置、V2 批处理/排序、旧版 Token 更新、错误与维度校验', async t => {
  const keys = ['QIANFAN_API_KEY', 'QIANFAN_SECRET_KEY', 'QIANFAN_API_VERSION', 'QIANFAN_EMBEDDING_MODEL', 'QIANFAN_EMBEDDING_LEGACY_MODEL'];
  const saved = Object.fromEntries(keys.map(key => [key, process.env[key]])), nativeFetch = global.fetch;
  const ok = body => ({ ok: true, status: 200, json: async () => body });
  try {
    keys.forEach(key => delete process.env[key]);
    global.fetch = () => { throw new Error('不可调用'); };
    await t.test('缺配置不调用外部接口', async () => { assert.equal(embeddings.status().configured, false); await assert.rejects(() => embeddings.embedDocuments(['React']), e => e.status === 503); });
    process.env.QIANFAN_API_KEY = 'private-v2'; process.env.QIANFAN_API_VERSION = 'v2';
    await t.test('V2 鉴权、16 条批次、顺序还原', async () => {
      const sizes = [];
      global.fetch = async (url, options) => {
        assert.equal(url, 'https://qianfan.baidubce.com/v2/embeddings'); assert.equal(options.headers.Authorization, 'Bearer private-v2');
        const body = JSON.parse(options.body); assert.equal(body.model, 'qwen3-embedding-0.6b'); sizes.push(body.input.length);
        return ok({ data: body.input.map((text, index) => ({ index, embedding: [Number(text.slice(1)) + 1, 1] })).reverse() });
      };
      const result = await embeddings.embedDocuments(Array.from({ length: 18 }, (_, i) => `x${i}`)); assert.deepEqual(sizes, [16, 2]); assert.deepEqual(result.vectors[17], [18, 1]);
    });
    await t.test('HTTP 错误与恶意上游消息不泄露凭证', async () => {
      for (const [status, expected, retryable] of [[401, 503, false], [403, 503, false], [400, 502, false], [429, 429, true], [500, 502, true]]) {
        global.fetch = async () => ({ ok: false, status }); await assert.rejects(() => embeddings.embedDocuments(['React']), e => e.status === expected && e.retryable === retryable && !e.message.includes('private'));
      }
      global.fetch = async () => { throw new TypeError('private network detail'); };
      await assert.rejects(() => embeddings.embedDocuments(['React']), e => e.code === 'network' && e.retryable && !e.message.includes('private'));
      global.fetch = async () => { throw Object.assign(new Error(), { name: 'TimeoutError' }); };
      await assert.rejects(() => embeddings.embedDocuments(['React']), e => e.code === 'timeout' && e.retryable);
      for (const data of [[], [{ index: 0, embedding: [0, 0] }], [{ index: 0, embedding: [NaN] }], [{ index: 1, embedding: [1] }]]) { global.fetch = async () => ok({ data }); await assert.rejects(() => embeddings.embedDocuments(['React']), e => e.status === 502); }
    });
    await t.test('旧版 OAuth 过期后刷新 Token', async () => {
      process.env.QIANFAN_API_VERSION = 'v1'; process.env.QIANFAN_API_KEY = 'private-old'; process.env.QIANFAN_SECRET_KEY = 'private-secret';
      let tokens = 0, requests = 0;
      global.fetch = async (url, options) => {
        if (url.includes('oauth')) { tokens++; assert.equal(options.body.get('client_secret'), 'private-secret'); return ok({ access_token: `token-${tokens}`, expires_in: 3600 }); }
        requests++; assert.ok(url.includes('/embeddings/embedding-v1'));
        return requests === 1 ? ok({ error_code: 110 }) : ok({ data: [{ index: 0, embedding: [1, 2] }] });
      };
      assert.deepEqual((await embeddings.embedDocuments(['React'])).vectors, [[1, 2]]); assert.equal(tokens, 2);
    });
  } finally { global.fetch = nativeFetch; for (const key of keys) { if (saved[key] === undefined) delete process.env[key]; else process.env[key] = saved[key]; } }
});
