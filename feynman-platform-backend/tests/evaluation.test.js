const { test } = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const jwt = require('jsonwebtoken');
const { randomUUID } = require('node:crypto');
process.env.JWT_SECRET = 'evaluation-test-secret-at-least-32-characters';
const app = require('../index');
const KnowledgePoint = require('../models/KnowledgePoint');
const FeynmanAttempt = require('../models/FeynmanAttempt');
const FeynmanEvaluation = require('../models/FeynmanEvaluation');
const qianfan = require('../services/qianfan');

test('第八次课：评价权限、真实原文、评分闭环、去重和反馈持久化', async t => {
  const owner = new mongoose.Types.ObjectId().toString(), outsider = new mongoose.Types.ObjectId().toString();
  const pointId = new mongoose.Types.ObjectId().toString(), otherPointId = new mongoose.Types.ObjectId().toString();
  const point = { id: pointId, user: owner, content: '数据库中的原文：闭包可以访问函数定义时所在作用域。', status: 'not_started', reviewList: false };
  const token = jwt.sign({ user: { id: owner } }, process.env.JWT_SECRET);
  const foreignToken = jwt.sign({ user: { id: outsider } }, process.env.JWT_SECRET);
  const rows = [], attempts = [];
  let databaseReady = 1, calls = 0, score = 50, mode = 'normal', failUpdate = false;
  const originals = { point: KnowledgePoint.findById, update: KnowledgePoint.updateOne, one: FeynmanEvaluation.findOne, create: FeynmanEvaluation.create, attemptOne: FeynmanAttempt.findOne, attemptCreate: FeynmanAttempt.create, evaluate: qianfan.evaluate, state: Object.getOwnPropertyDescriptor(mongoose.connection, 'readyState') };
  Object.defineProperty(mongoose.connection, 'readyState', { configurable: true, get: () => databaseReady });
  KnowledgePoint.findById = async id => [pointId, otherPointId].includes(id) ? point : null;
  KnowledgePoint.updateOne = async (filter, update) => {
    assert.equal(filter.user, owner);
    if (failUpdate) throw new Error('test workflow write failed');
    if (filter.status && filter.status !== point.status) return { matchedCount: 0 };
    Object.assign(point, update.$set); return { matchedCount: 1 };
  };
  const matches = (row, query) => Object.entries(query).every(([key, value]) => row[key]?.toString() === value.toString());
  FeynmanEvaluation.findOne = async query => rows.find(row => matches(row, query)) || null;
  FeynmanEvaluation.create = async input => {
    const row = new FeynmanEvaluation(input); await row.validate(); row.createdAt = new Date();
    row.save = async () => row; rows.push(row); return row;
  };
  FeynmanAttempt.findOne = async query => attempts.find(row => matches(row, query)) || null;
  FeynmanAttempt.create = async input => { const row = new FeynmanAttempt(input); await row.validate(); attempts.push(row); return row; };
  qianfan.evaluate = async (original, text) => {
    calls++; assert.equal(original, point.content); assert.ok(text.trim());
    if (mode === 'error') throw Object.assign(new Error('千帆权限不足'), { status: 503 });
    if (mode === 'malformed') return { score: 100 };
    if (mode === 'slow') await new Promise(resolve => setTimeout(resolve, 30));
    return { polishedText: '学生润色后的原有观点。', evaluation: '说明了部分概念，但缺少词法作用域。', strengths: ['尝试解释概念'], weaknesses: ['补充词法作用域'], score, dimensionScores: { accuracy: score, completeness: score, logic: score, fluency: score } };
  };
  const server = app.listen(0, '127.0.0.1'); await new Promise(resolve => server.once('listening', resolve));
  const base = `http://127.0.0.1:${server.address().port}/api`;
  const request = (route, payload, auth = token) => fetch(base + route, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(auth && { Authorization: `Bearer ${auth}` }) }, body: JSON.stringify(payload) });
  const payload = () => ({ knowledgePointId: pointId, transcribedText: '嗯，闭包是一个函数，可以使用外面的变量。', clientRequestId: randomUUID() });
  let evaluated, evaluatedPayload;
  try {
    await t.test('匿名和非本人知识点拒绝评价，不调用模型', async () => {
      assert.equal((await request('/audio/evaluate', payload(), null)).status, 401);
      assert.equal((await request('/audio/evaluate', payload(), foreignToken)).status, 403); assert.equal(calls, 0);
    });
    await t.test('使用数据库原文；返回润色、评价、维度和低分复习标记', async () => {
      evaluatedPayload = payload();
      const response = await request('/audio/evaluate', { ...evaluatedPayload, originalContent: '伪造原文', score: 100, user: outsider });
      assert.equal(response.status, 200); evaluated = await response.json();
      assert.equal(evaluated.score, 50); assert.equal(evaluated.dimensionScores.accuracy, 50); assert.ok(evaluated.evaluationId); assert.ok(evaluated.evaluatedAt);
      assert.equal(evaluated.knowledgePoint.reviewList, true); assert.equal(point.status, 'in_progress'); assert.equal(rows[0].originalContent, point.content); assert.equal(rows[0].user.toString(), owner);
      assert.equal('originalContent' in evaluated, false); assert.equal('clientRequestId' in evaluated, false);
    });
    await t.test('同一请求重试复用评价；冲突文字被拒绝；不会覆盖用户后续复习选择', async () => {
      const previous = calls; point.reviewList = false;
      const response = await request('/audio/evaluate', evaluatedPayload); assert.equal(response.status, 200);
      assert.equal((await response.json()).evaluationId, evaluated.evaluationId); assert.equal(calls, previous); assert.equal(point.reviewList, false);
      assert.equal((await request('/audio/evaluate', { ...evaluatedPayload, transcribedText: '另一段文字' })).status, 409);
      assert.equal((await request('/audio/evaluate', { ...evaluatedPayload, knowledgePointId: otherPointId })).status, 409);
    });
    await t.test('60 分边界和高分保留手工复习标记，不自动宣称掌握', async () => {
      score = 60; point.status = 'not_started'; point.reviewList = false;
      assert.equal((await request('/audio/evaluate', payload())).status, 200); assert.equal(point.reviewList, false); assert.equal(point.status, 'in_progress');
      score = 95; point.reviewList = true; point.status = 'mastered';
      assert.equal((await request('/audio/evaluate', payload())).status, 200); assert.equal(point.reviewList, true); assert.equal(point.status, 'mastered');
      score = 59; assert.equal((await request('/audio/evaluate', payload())).status, 200); assert.equal(point.status, 'in_progress');
    });
    await t.test('空白、超长、非法类型、无效知识点和无效请求标识被拒绝', async () => {
      const previous = calls;
      for (const patch of [{ transcribedText: ' ' }, { transcribedText: 12 }, { transcribedText: '字'.repeat(10001) }, { knowledgePointId: 'bad' }, { clientRequestId: 'bad' }]) assert.equal((await request('/audio/evaluate', { ...payload(), ...patch })).status, 400);
      assert.equal((await request('/audio/evaluate', { ...payload(), knowledgePointId: new mongoose.Types.ObjectId().toString() })).status, 404);
      databaseReady = 0; assert.equal((await request('/audio/evaluate', payload())).status, 503); databaseReady = 1;
      assert.equal(calls, previous);
    });
    await t.test('无效模型 JSON 和上游错误不会写入反馈或修改知识点', async () => {
      const count = rows.length; point.status = 'mastered'; point.reviewList = false;
      mode = 'malformed'; assert.equal((await request('/audio/evaluate', payload())).status, 502);
      mode = 'error'; assert.equal((await request('/audio/evaluate', payload())).status, 503);
      mode = 'normal'; assert.equal(rows.length, count); assert.equal(point.status, 'mastered'); assert.equal(point.reviewList, false);
    });
    await t.test('并发相同请求只调用一次模型、只生成一份评价', async () => {
      const input = payload(), previous = calls, count = rows.length; mode = 'slow';
      const responses = await Promise.all([request('/audio/evaluate', input), request('/audio/evaluate', input)]);
      const bodies = await Promise.all(responses.map(async response => { assert.equal(response.status, 200); return response.json(); }));
      assert.equal(calls, previous + 1); assert.equal(rows.length, count + 1); assert.equal(bodies[0].evaluationId, bodies[1].evaluationId); mode = 'normal';
    });
    await t.test('复习更新失败后重试复用已保存反馈并完成更新', async () => {
      const input = payload(); failUpdate = true;
      assert.equal((await request('/audio/evaluate', input)).status, 500); const previous = calls;
      failUpdate = false; const response = await request('/audio/evaluate', input); assert.equal(response.status, 200); assert.equal(calls, previous); assert.equal(point.reviewList, true);
    });
    await t.test('保存复述引用服务端评价，忽略客户端伪造反馈，并支持重试', async () => {
      const input = { knowledgePointId: pointId, transcribedText: evaluatedPayload.transcribedText, evaluationId: evaluated.evaluationId, clientRequestId: randomUUID(), aiFeedback: { score: 100 } };
      const response = await request('/feynman-attempts', input); assert.equal(response.status, 201);
      const row = await response.json(); assert.equal(row.aiFeedback.score, 50); assert.equal(row.aiFeedback.polishedText, evaluated.polishedText); assert.equal(row.evaluationId, evaluated.evaluationId);
      assert.equal((await request('/feynman-attempts', input)).status, 200); assert.equal(attempts.length, 1);
      assert.equal((await request('/feynman-attempts', { ...input, evaluationId: null })).status, 409);
    });
    await t.test('不匹配、其他用户或其他知识点评价不能绑定保存', async () => {
      const input = { knowledgePointId: pointId, transcribedText: evaluatedPayload.transcribedText, evaluationId: evaluated.evaluationId, clientRequestId: randomUUID() };
      assert.equal((await request('/feynman-attempts', { ...input, transcribedText: '校对后的不同文字' })).status, 400);
      assert.equal((await request('/feynman-attempts', { ...input, evaluationId: 'bad' })).status, 400);
      assert.equal((await request('/feynman-attempts', { ...input, evaluationId: new mongoose.Types.ObjectId().toString() })).status, 400);
      assert.equal((await request('/feynman-attempts', { ...input, knowledgePointId: otherPointId })).status, 400);
      assert.equal((await request('/feynman-attempts', input, foreignToken)).status, 403);
    });
  } finally {
    KnowledgePoint.findById = originals.point; KnowledgePoint.updateOne = originals.update; FeynmanEvaluation.findOne = originals.one; FeynmanEvaluation.create = originals.create;
    FeynmanAttempt.findOne = originals.attemptOne; FeynmanAttempt.create = originals.attemptCreate; qianfan.evaluate = originals.evaluate;
    if (originals.state) Object.defineProperty(mongoose.connection, 'readyState', originals.state); else delete mongoose.connection.readyState;
    await new Promise(resolve => server.close(resolve));
  }
});
