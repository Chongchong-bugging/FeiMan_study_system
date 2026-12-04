// 验证 GET /users/me：需要 Bearer token、返回 username/email、无效 token 拒绝、不存在账号 404。
const { test } = require('node:test');
const assert = require('node:assert/strict');
const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');

process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret-at-least-32-characters-long';

test('GET /users/me 返回当前账号资料，并校验鉴权', async t => {
  const User = require('../models/User');
  const app = require('../index');
  const id = '507f1f77bcf86cd7994390aa';
  const originalFindById = User.findById;
  const originalState = Object.getOwnPropertyDescriptor(mongoose.connection, 'readyState');
  Object.defineProperty(mongoose.connection, 'readyState', { configurable: true, get: () => 1 });
  // 用可链式 select 的桩替代真实查询
  User.findById = query => ({
    select: async () => (String(query) === id ? { id, username: 'xiaowu', email: 'xiaowu@qq.com' } : null),
  });

  const server = app.listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  const base = `http://127.0.0.1:${server.address().port}/api/users/me`;
  const sign = payload => jwt.sign(payload, process.env.JWT_SECRET, { expiresIn: '1h' });

  try {
    await t.test('携带有效 token 返回账号', async () => {
      const res = await fetch(base, { headers: { Authorization: `Bearer ${sign({ user: { id } })}` } });
      assert.equal(res.status, 200);
      assert.deepEqual(await res.json(), { id, username: 'xiaowu', email: 'xiaowu@qq.com' });
    });
    await t.test('未携带 token 返回 401，且不回显凭证', async () => {
      const res = await fetch(base);
      assert.equal(res.status, 401);
      assert.equal((await res.text()).includes('xiaowu'), false);
    });
    await t.test('无效 token 返回 401', async () => {
      const res = await fetch(base, { headers: { Authorization: 'Bearer not-a-token' } });
      assert.equal(res.status, 401);
    });
    await t.test('账号已删除时返回 404', async () => {
      const res = await fetch(base, { headers: { Authorization: `Bearer ${sign({ user: { id: '507f1f77bcf86cd7994390bb' } })}` } });
      assert.equal(res.status, 404);
    });
  } finally {
    User.findById = originalFindById;
    if (originalState) Object.defineProperty(mongoose.connection, 'readyState', originalState);
    else delete mongoose.connection.readyState;
    await new Promise(resolve => { server.close(resolve); server.closeAllConnections(); });
  }
});