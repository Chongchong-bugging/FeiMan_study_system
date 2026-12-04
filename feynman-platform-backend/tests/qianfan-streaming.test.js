const { test } = require('node:test');
const assert = require('node:assert/strict');
const { chatStream } = require('../services/qianfanStreaming');
const qianfan = require('../services/qianfan');
const { readSSE } = require('../services/sse');
function response(text) {
  const bytes = new TextEncoder().encode(text);
  return new Response(new ReadableStream({ start(controller) { for (const byte of bytes) controller.enqueue(Uint8Array.of(byte)); controller.close(); } }), { headers: { 'Content-Type': 'text/event-stream' } });
}
const collect = async iterable => { let output = ''; for await (const text of iterable) output += text; return output; };
test('千帆流式：真实 SSE 解析、结束判定、异常、旧版刷新和取消', async t => {
  const previous = global.fetch;
  process.env.QIANFAN_API_KEY = 'test-key'; process.env.QIANFAN_API_VERSION = 'v2'; delete process.env.QIANFAN_SECRET_KEY;
  try {
    await t.test('跨包中文/emoji、CRLF、多行 data、注释与末尾残帧', async () => {
      const frames = []; for await (const item of readSSE(response(': ping\r\n\r\nevent: delta\r\ndata: 中文🧠\r\ndata: 第二行\r\n\r\ndata: last').body)) frames.push(item);
      assert.deepEqual(frames, [{ event: 'delta', data: '中文🧠\n第二行' }, { event: 'message', data: 'last' }]);
    });
    await t.test('V2 发出 stream:true；只显示 delta.content，不输出思考内容', async () => {
      global.fetch = async (url, options) => {
        assert.equal(url, 'https://qianfan.baidubce.com/v2/chat/completions'); assert.equal(options.headers.Authorization, 'Bearer test-key'); assert.equal(JSON.parse(options.body).stream, true);
        return response('data: {"choices":[{"delta":{"reasoning_content":"秘密思考"}}]}\n\ndata: {"choices":[{"delta":{"content":"中文🧠"}}]}\r\n\r\ndata: {"choices":[{"delta":{"content":"回答"},"finish_reason":"stop"}]}\n\n');
      };
      assert.equal(await collect(chatStream('问题')), '中文🧠回答');
    });
    await t.test('DONE 与终止帧；无结束标记、空回答、非法 JSON、截断和流内异常均拒绝', async () => {
      global.fetch = async () => response('data: {"choices":[{"delta":{"content":"好"}}]}\n\ndata: [DONE]\n\n'); assert.equal(await collect(chatStream('问题')), '好');
      for (const text of ['data: {"choices":[{"delta":{"content":"部分"}}]}\n\n', 'data: [DONE]\n\n', 'data: bad\n\n', 'data: {"choices":[{"finish_reason":"length"}]}\n\n', 'data: {"error":{"message":"test-key"}}\n\n']) {
        global.fetch = async () => response(text);
        await assert.rejects(() => collect(chatStream('问题')), err => err.status === 502 && !err.message.includes('test-key'));
      }
    });
    await t.test('HTTP 鉴权、限流、网络失败及不支持流式可读', async () => {
      for (const [status, expected] of [[401, 503], [403, 503], [429, 429], [500, 502]]) { global.fetch = async () => new Response('private', { status }); await assert.rejects(() => collect(chatStream('问题')), { status: expected }); }
      global.fetch = async () => { throw new TypeError('private'); }; await assert.rejects(() => collect(chatStream('问题')), /DNS/);
      global.fetch = async () => Response.json({ result: '不是流' }); await assert.rejects(() => collect(chatStream('问题')), /未返回流式/);
    });
    await t.test('旧版 Token 错误首帧刷新后重试，返回 result/is_end', async () => {
      process.env.QIANFAN_SECRET_KEY = 'test-secret'; process.env.QIANFAN_API_VERSION = 'v1'; qianfan.invalidateToken(); let tokens = 0, requests = 0;
      global.fetch = async url => {
        if (String(url).includes('/oauth/')) return Response.json({ access_token: `token-${++tokens}`, expires_in: 3600 });
        requests++; return response(requests === 1 ? 'data: {"error_code":110}\n\n' : 'data: {"result":"旧版回答","is_end":true}\n\n');
      };
      assert.equal(await collect(chatStream('问题')), '旧版回答'); assert.equal(tokens, 2); assert.equal(requests, 2);
    });
    await t.test('取消信号中止上游；缺配置不联网', async () => {
      process.env.QIANFAN_API_VERSION = 'v2'; delete process.env.QIANFAN_SECRET_KEY;
      const controller = new AbortController();
      global.fetch = async (url, { signal }) => { controller.abort(); signal.throwIfAborted(); };
      await assert.rejects(() => collect(chatStream('问题', { signal: controller.signal })), { name: 'AbortError' });
      delete process.env.QIANFAN_API_KEY; global.fetch = async () => assert.fail('unexpected fetch'); await assert.rejects(() => collect(chatStream('问题')), { status: 503 });
    });
  } finally { global.fetch = previous; delete process.env.QIANFAN_API_KEY; delete process.env.QIANFAN_SECRET_KEY; delete process.env.QIANFAN_API_VERSION; qianfan.invalidateToken(); }
});
