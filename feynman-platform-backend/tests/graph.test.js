const { test } = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const jwt = require('jsonwebtoken');
const { buildKnowledgeGraph } = require('../services/knowledgeGraph');

test('知识图谱：有向引用、自引用排除、重复提及去重与孤立节点', () => {
  const points = [
    { _id: 'a', title: 'React Hooks', content: 'React Hooks 使用 useState 和 useEffect。useState！', status: 'mastered', reviewList: true },
    { _id: 'b', title: 'useState', content: 'useState 是 React Hooks 的一部分。', status: 'in_progress', reviewList: true },
    { _id: 'c', title: 'useEffect', content: '管理副作用。' },
    { _id: 'd', title: '独立笔记', content: '独立内容。' },
  ];
  const graph = buildKnowledgeGraph(points);
  assert.deepEqual(graph.links.map(link => [link.source, link.target]), [['a', 'b'], ['a', 'c'], ['b', 'a']]);
  assert.equal(graph.nodes.length, 4);
  assert.equal(graph.nodes[0].status, 'mastered'); assert.equal(graph.nodes[0].reviewList, true);
  assert.equal(graph.nodes[2].status, 'not_started'); assert.equal(graph.nodes[2].reviewList, false);
  assert.deepEqual(buildKnowledgeGraph([]), { nodes: [], links: [] });
});

test('知识图谱：同名笔记按 ID 保留；HTML 可见正文匹配且不匹配标签属性/脚本', () => {
  const graph = buildKnowledgeGraph([
    { _id: 'a', title: '笔记', content: '<p data-x="隐藏">React <strong>Hooks</strong> 与 A&amp;B。</p><script>隐藏</script>', contentFormat: 'html' },
    { _id: 'b', title: 'React Hooks', content: '笔记' },
    { _id: 'c', title: 'React Hooks', content: '其他内容' },
    { _id: 'd', title: '隐藏', content: '其他内容' },
    { _id: 'e', title: 'A&B', content: '其他内容' },
  ]);
  assert.deepEqual(graph.links.map(link => [link.source, link.target]), [['a', 'b'], ['a', 'c'], ['a', 'e'], ['b', 'a']]);
  assert.equal(graph.nodes[0].value, 'React Hooks 与 A&B。');
});

test('知识图谱：简介截断不切开 emoji，尺寸有上限，不返回用户或全文', () => {
  const graph = buildKnowledgeGraph([{ _id: 'a', title: '标题', content: '🧠'.repeat(200), user: 'private-owner', createdAt: new Date('2026-10-06'), reviewList: false }]);
  const node = graph.nodes[0];
  assert.equal(Array.from(node.value).length, 100);
  assert.equal(node.value, '🧠'.repeat(100));
  assert.ok(node.symbolSize <= 52); assert.equal(node.createdAt.toISOString(), '2026-10-06T00:00:00.000Z');
  assert.equal('user' in node, false); assert.equal('content' in node, false);
});

test('图谱 HTTP：鉴权、数据库状态、用户隔离、空数据与异常响应', async t => {
  process.env.JWT_SECRET = 'graph-test-secret-at-least-32-characters-long';
  const KnowledgePoint = require('../models/KnowledgePoint');
  const app = require('../index');
  const originalFind = KnowledgePoint.find;
  const originalState = Object.getOwnPropertyDescriptor(mongoose.connection, 'readyState');
  const owner = '507f1f77bcf86cd799439001', other = '507f1f77bcf86cd799439002';
  let ready = 1, failure = false, lastQuery, calls = 0;
  const points = [
    { _id: '507f1f77bcf86cd799439011', user: owner, title: 'React', content: '提到 Hooks，私密标题。', status: 'mastered', reviewList: false },
    { _id: '507f1f77bcf86cd799439012', user: owner, title: 'Hooks', content: '其他内容', status: 'in_progress', reviewList: true },
    { _id: '507f1f77bcf86cd799439013', user: other, title: '私密标题', content: '其他用户的正文' },
  ];
  Object.defineProperty(mongoose.connection, 'readyState', { configurable: true, get: () => ready });
  KnowledgePoint.find = query => {
    calls++; lastQuery = query;
    return { select() { return this; }, sort() { return this; }, async lean() {
      if (failure) throw new Error('graph-test-database-failure');
      return points.filter(point => point.user === query.user);
    } };
  };
  const server = app.listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  const base = `http://127.0.0.1:${server.address().port}/api/graph/knowledge-map`;
  const request = (user = owner, suffix = '') => fetch(base + suffix, { headers: user ? { Authorization: `Bearer ${jwt.sign({ user: { id: user } }, process.env.JWT_SECRET)}` } : {} });
  try {
    await t.test('无令牌、篡改令牌与过期令牌拒绝，且不查询数据库', async () => {
      assert.equal((await request(null)).status, 401);
      assert.equal((await fetch(base, { headers: { Authorization: 'Bearer invalid' } })).status, 401);
      const expired = jwt.sign({ user: { id: owner } }, process.env.JWT_SECRET, { expiresIn: -1 });
      assert.equal((await fetch(base, { headers: { Authorization: `Bearer ${expired}` } })).status, 401);
      assert.equal(calls, 0);
    });
    await t.test('本人资料形成边；客户端 userId 不能改变所属用户', async () => {
      const res = await request(owner, `?userId=${other}`); assert.equal(res.status, 200);
      assert.equal(res.headers.get('cache-control'), 'no-store');
      const graph = await res.json(); assert.deepEqual(lastQuery, { user: owner });
      assert.equal(graph.nodes.length, 2); assert.equal(graph.links.length, 1);
      assert.deepEqual(graph.links[0], { source: points[0]._id, target: points[1]._id, relation: '引用' });
      assert.equal(graph.nodes[1].reviewList, true); assert.equal(graph.nodes.some(node => node.id === points[2]._id), false);
      assert.ok(graph.nodes.every(node => !('user' in node) && !('content' in node)));
    });
    await t.test('其他用户只有自己的孤立节点；新用户返回空图', async () => {
      const graph = await (await request(other)).json(); assert.equal(graph.nodes.length, 1); assert.equal(graph.links.length, 0);
      assert.deepEqual(await (await request('507f1f77bcf86cd799439003')).json(), { nodes: [], links: [] });
    });
    await t.test('数据库未连接 503；数据库异常由 Express 5 返回 JSON 500', async () => {
      ready = 0; const unavailable = await request(); assert.equal(unavailable.status, 503); assert.match((await unavailable.json()).msg, /数据库/);
      ready = 1; failure = true; const failed = await request(); assert.equal(failed.status, 500); assert.deepEqual(await failed.json(), { msg: 'Server Error' });
    });
  } finally {
    await new Promise(resolve => server.close(resolve)); KnowledgePoint.find = originalFind;
    if (originalState) Object.defineProperty(mongoose.connection, 'readyState', originalState); else delete mongoose.connection.readyState;
  }
});
