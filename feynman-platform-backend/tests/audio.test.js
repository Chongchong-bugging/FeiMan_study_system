const { test } = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const jwt = require('jsonwebtoken');
process.env.JWT_SECRET = 'test-secret-at-least-32-characters-long';
const KnowledgePoint = require('../models/KnowledgePoint');
const speech = require('../services/baiduSpeech');
const { validateWav } = require('../services/audioFormat');
const app = require('../index');

function wav(seconds = 1) {
  const b = Buffer.alloc(44 + seconds * 32000);
  b.write('RIFF'); b.writeUInt32LE(b.length - 8, 4); b.write('WAVE', 8); b.write('fmt ', 12);
  b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(16000, 24);
  b.writeUInt32LE(32000, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(b.length - 44, 40);
  return b;
}
test('WAV 校验拒绝改后缀、错误编码、采样率、声道、时长和截断文件', () => {
  assert.equal(validateWav(wav()), 1);
  assert.equal(validateWav(wav(60)), 60);
  assert.throws(() => validateWav(wav(61)));
  assert.throws(() => validateWav(Buffer.from('webm pretend wav')));
  for (const [offset, value] of [[20, 3], [22, 2], [24, 48000], [34, 8], [40, 500000]]) {
    const b = wav(); offset === 24 || offset === 40 ? b.writeUInt32LE(value, offset) : b.writeUInt16LE(value, offset);
    assert.throws(() => validateWav(b));
  }
  assert.throws(() => validateWav(wav().subarray(0, 50)));
});
test('转录接口：身份、归属、上传限制、成功结果和服务异常', async t => {
  const owner = new mongoose.Types.ObjectId().toString(), id = new mongoose.Types.ObjectId().toString();
  const token = jwt.sign({ user: { id: owner } }, process.env.JWT_SECRET);
  const foreign = jwt.sign({ user: { id: new mongoose.Types.ObjectId().toString() } }, process.env.JWT_SECRET);
  const originals = { find: KnowledgePoint.findById, speech: speech.transcribe, state: Object.getOwnPropertyDescriptor(mongoose.connection, 'readyState') };
  Object.defineProperty(mongoose.connection, 'readyState', { configurable: true, get: () => 1 });
  KnowledgePoint.findById = async value => value === id ? { user: owner } : null;
  let calls = 0;
  speech.transcribe = async (buffer, user) => { calls++; assert.equal(user, owner); assert.equal(validateWav(buffer), 1); return 'React 是构建用户界面的库。'; };
  const server = app.listen(0, '127.0.0.1'); await new Promise(resolve => server.once('listening', resolve));
  const request = (auth = token, buffer = wav(), point = id, field = 'audio') => {
    const form = new FormData(); form.append('knowledgePointId', point);
    if (buffer) form.append(field, new Blob([buffer], { type: 'audio/wav' }), 'test.wav');
    return fetch(`http://127.0.0.1:${server.address().port}/api/audio/transcribe`, { method: 'POST', headers: auth ? { Authorization: `Bearer ${auth}` } : {}, body: form });
  };
  try {
    await t.test('拒绝无令牌及越权，不调用第三方', async () => {
      assert.equal((await request(null)).status, 401); assert.equal((await request(foreign)).status, 403); assert.equal(calls, 0);
    });
    await t.test('拒绝缺文件、错误字段、未知知识点及伪造音频', async () => {
      assert.equal((await request(token, null)).status, 400);
      assert.equal((await request(token, wav(), id, 'wrong')).status, 400);
      assert.equal((await request(token, wav(), 'invalid')).status, 400);
      assert.equal((await request(token, wav(), new mongoose.Types.ObjectId().toString())).status, 404);
      assert.equal((await request(token, Buffer.from('not wav'))).status, 400);
      assert.equal((await request(token, Buffer.alloc(2 * 1024 * 1024 + 1))).status, 413); assert.equal(calls, 0);
    });
    await t.test('返回真实转录结构', async () => {
      const response = await request(); assert.equal(response.status, 200);
      assert.deepEqual(await response.json(), { result: 'React 是构建用户界面的库。', knowledgePointId: id, duration: 1 }); assert.equal(calls, 1);
    });
    await t.test('服务未配置等错误透传可读信息', async () => {
      speech.transcribe = async () => { const err = new Error('尚未配置百度语音识别'); err.status = 503; throw err; };
      const response = await request(); assert.equal(response.status, 503); assert.equal((await response.json()).msg, '尚未配置百度语音识别');
    });
  } finally {
    KnowledgePoint.findById = originals.find; speech.transcribe = originals.speech;
    if (originals.state) Object.defineProperty(mongoose.connection, 'readyState', originals.state); else delete mongoose.connection.readyState;
    await new Promise(resolve => server.close(resolve));
  }
});

test('百度 REST 调用：缺失配置、Token 缓存、过期重试、静音和网络故障', async () => {
  const originalFetch = global.fetch, originalKey = process.env.BAIDU_API_KEY, originalSecret = process.env.BAIDU_SECRET_KEY;
  try {
    delete process.env.BAIDU_API_KEY; delete process.env.BAIDU_SECRET_KEY;
    await assert.rejects(() => speech.transcribe(wav(), 'user'), err => err.status === 503);
    process.env.BAIDU_API_KEY = 'test-key'; process.env.BAIDU_SECRET_KEY = 'test-secret';
    let tokens = 0, recognitions = 0, expired = false, mode = 'success';
    global.fetch = async (url, options) => {
      assert.ok(options.signal);
      if (mode === 'network') throw new Error('network unavailable');
      if (url.includes('oauth')) { tokens++; return { ok: true, json: async () => ({ access_token: `token-${tokens}`, expires_in: 3600 }) }; }
      const body = JSON.parse(options.body); assert.equal(body.rate, 16000); assert.equal(body.format, 'wav'); assert.equal(body.len, wav().length); assert.equal(body.channel, 1);
      recognitions++;
      if (expired) { expired = false; return { ok: true, json: async () => ({ err_no: 110 }) }; }
      return { ok: true, json: async () => mode === 'silence' ? ({ err_no: 3301 }) : ({ err_no: 0, result: ['测试结果'] }) };
    };
    assert.equal(await speech.transcribe(wav(), 'user'), '测试结果');
    assert.equal(await speech.transcribe(wav(), 'user'), '测试结果'); assert.equal(tokens, 1);
    expired = true; assert.equal(await speech.transcribe(wav(), 'user'), '测试结果'); assert.equal(tokens, 2); assert.equal(recognitions, 4);
    mode = 'silence'; await assert.rejects(() => speech.transcribe(wav(), 'user'), err => err.status === 422);
    mode = 'network'; await assert.rejects(() => speech.transcribe(wav(), 'user'), err => err.status === 502);
  } finally {
    global.fetch = originalFetch;
    if (originalKey === undefined) delete process.env.BAIDU_API_KEY; else process.env.BAIDU_API_KEY = originalKey;
    if (originalSecret === undefined) delete process.env.BAIDU_SECRET_KEY; else process.env.BAIDU_SECRET_KEY = originalSecret;
  }
});
