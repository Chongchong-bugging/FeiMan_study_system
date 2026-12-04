const { test } = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const jwt = require('jsonwebtoken');
const { randomUUID } = require('node:crypto');
process.env.JWT_SECRET = 'test-secret-at-least-32-characters-long';
const KnowledgePoint = require('../models/KnowledgePoint');
const FeynmanAttempt = require('../models/FeynmanAttempt');
const app = require('../index');

test('复述保存与历史：持久化字段、归属校验、重试去重及分页', async t => {
  const owner = new mongoose.Types.ObjectId().toString(), outsider = new mongoose.Types.ObjectId().toString();
  const pointId = new mongoose.Types.ObjectId().toString(), otherPointId = new mongoose.Types.ObjectId().toString();
  const token = jwt.sign({ user: { id: owner } }, process.env.JWT_SECRET);
  const foreignToken = jwt.sign({ user: { id: outsider } }, process.env.JWT_SECRET);
  const rows = [];
  let databaseReady = 1;
  const originals = { point: KnowledgePoint.findById, create: FeynmanAttempt.create, one: FeynmanAttempt.findOne, find: FeynmanAttempt.find, state: Object.getOwnPropertyDescriptor(mongoose.connection, 'readyState') };
  Object.defineProperty(mongoose.connection, 'readyState', { configurable: true, get: () => databaseReady });
  KnowledgePoint.findById = async id => [pointId, otherPointId].includes(id) ? { user: owner } : null;
  FeynmanAttempt.create = async input => {
    const row = new FeynmanAttempt(input); await row.validate();
    row.createdAt = new Date(); row.updatedAt = row.createdAt; rows.push(row); return row;
  };
  const matches = (row, query) => Object.entries(query).every(([key, value]) => row[key].toString() === value);
  FeynmanAttempt.findOne = async query => rows.find(row => matches(row, query)) || null;
  FeynmanAttempt.find = query => {
    assert.equal(query.user, owner); assert.equal(query.knowledgePoint, pointId);
    let offset = 0, limit = 0;
    const chain = {
      sort: order => { assert.deepEqual(order, { createdAt: -1, _id: -1 }); return chain; },
      skip: value => { offset = value; return chain; },
      limit: value => { limit = value; return chain; },
      select: value => { assert.equal(value, '-clientRequestId'); return chain; },
      lean: async () => rows.filter(row => matches(row, query)).slice().reverse().slice(offset, offset + limit).map(row => { const plain = row.toObject(); delete plain.clientRequestId; return plain; })
    }; return chain;
  };
  const server = app.listen(0, '127.0.0.1'); await new Promise(resolve => server.once('listening', resolve));
  const request = (method, route, body, auth = token) => fetch(`http://127.0.0.1:${server.address().port}/api/feynman-attempts${route}`, {
    method, headers: { ...(auth && { Authorization: `Bearer ${auth}` }), ...(body !== undefined && { 'Content-Type': 'application/json' }) },
    ...(body !== undefined && { body: JSON.stringify(body) })
  });
  const payload = { knowledgePointId: pointId, transcribedText: '  React 是构建界面的库。\n组件可以组合。  ', duration: 12.5, clientRequestId: randomUUID() };
  try {
    await t.test('保存文字和音频时长，由服务端确定用户身份', async () => {
      const response = await request('POST', '/', { ...payload, user: outsider }); assert.equal(response.status, 201);
      const row = await response.json(); assert.equal(row.user, owner); assert.equal(row.knowledgePoint, pointId);
      assert.equal(row.transcribedText, payload.transcribedText.trim()); assert.equal(row.duration, 12.5); assert.ok(row.createdAt); assert.equal(rows.length, 1);
    });
    await t.test('同一保存请求重试不重复写入，内容冲突被拒绝', async () => {
      assert.equal((await request('POST', '/', payload)).status, 200); assert.equal(rows.length, 1);
      assert.equal((await request('POST', '/', { ...payload, transcribedText: '改变文字' })).status, 409);
      assert.equal((await request('POST', '/', { ...payload, knowledgePointId: otherPointId })).status, 409); assert.equal(rows.length, 1);
    });
    await t.test('再次读取历史返回已保存内容，隐藏内部去重标识', async () => {
      const response = await request('GET', `/${pointId}`); assert.equal(response.status, 200);
      const history = await response.json(); assert.equal(history.attempts.length, 1); assert.equal(history.attempts[0].transcribedText, payload.transcribedText.trim());
      assert.equal('clientRequestId' in history.attempts[0], false); assert.equal(history.hasMore, false); assert.equal(history.page, 1);
    });
    await t.test('匿名、其他用户、未知知识点均无法保存或读取历史', async () => {
      for (const [auth, expected] of [[null, 401], [foreignToken, 403]]) {
        assert.equal((await request('POST', '/', payload, auth)).status, expected); assert.equal((await request('GET', `/${pointId}`, undefined, auth)).status, expected);
      }
      assert.equal((await request('POST', '/', { ...payload, knowledgePointId: 'bad-id' })).status, 400);
      assert.equal((await request('GET', '/bad-id')).status, 400);
      assert.equal((await request('POST', '/', { ...payload, knowledgePointId: new mongoose.Types.ObjectId().toString() })).status, 404);
      assert.equal(rows.length, 1);
    });
    await t.test('空文字、超长文字、非法时长、无效请求标识被拒绝', async () => {
      for (const patch of [{ transcribedText: ' ' }, { transcribedText: 'x'.repeat(10001) }, { transcribedText: 123 }, { duration: -1 }, { duration: 0 }, { duration: 61 }, { duration: '12' }, { clientRequestId: 'invalid' }]) {
        assert.equal((await request('POST', '/', { ...payload, ...patch })).status, 400);
      }
      for (const page of ['0', '-1', '1.5', 'abc', '100000']) assert.equal((await request('GET', `/${pointId}?page=${page}`)).status, 400);
      databaseReady = 0; assert.equal((await request('GET', `/${pointId}`)).status, 503); databaseReady = 1;
    });
    await t.test('并发插入竞争出现唯一索引冲突后返回同一记录', async () => {
      const originalCreate = FeynmanAttempt.create, originalFindOne = FeynmanAttempt.findOne;
      const conflict = { ...payload, clientRequestId: randomUUID() }; let calls = 0;
      FeynmanAttempt.findOne = async query => ++calls === 1 ? null : originalFindOne(query);
      FeynmanAttempt.create = async input => { await originalCreate(input); const err = new Error('duplicate'); err.code = 11000; throw err; };
      try { const response = await request('POST', '/', conflict); assert.equal(response.status, 200); assert.equal((await response.json()).clientRequestId, conflict.clientRequestId); assert.equal(rows.length, 2); }
      finally { FeynmanAttempt.create = originalCreate; FeynmanAttempt.findOne = originalFindOne; }
    });
    await t.test('超过一页时完整分页，其他知识点的数据不混入', async () => {
      for (let i = 0; i < 20; i++) await FeynmanAttempt.create({ user: owner, knowledgePoint: pointId, transcribedText: `复述 ${i}`, clientRequestId: randomUUID() });
      await FeynmanAttempt.create({ user: owner, knowledgePoint: otherPointId, transcribedText: '其他知识点', clientRequestId: randomUUID() });
      const first = await (await request('GET', `/${pointId}`)).json(), second = await (await request('GET', `/${pointId}?page=2`)).json();
      assert.equal(first.attempts.length, 20); assert.equal(first.hasMore, true); assert.equal(first.attempts[0].transcribedText, '复述 19');
      assert.equal(second.attempts.length, 2); assert.equal(second.hasMore, false); assert.equal(second.page, 2);
      assert.equal(new Set([...first.attempts, ...second.attempts].map(row => row._id)).size, 22);
    });
  } finally {
    KnowledgePoint.findById = originals.point; FeynmanAttempt.create = originals.create; FeynmanAttempt.findOne = originals.one; FeynmanAttempt.find = originals.find;
    if (originals.state) Object.defineProperty(mongoose.connection, 'readyState', originals.state); else delete mongoose.connection.readyState;
    await new Promise(resolve => server.close(resolve));
  }
});
