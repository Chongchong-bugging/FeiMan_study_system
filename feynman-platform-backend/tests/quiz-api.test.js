const { test } = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const jwt = require('jsonwebtoken');
const { randomUUID } = require('node:crypto');
process.env.JWT_SECRET = 'quiz-test-secret-at-least-32-characters';
const app = require('../index');
const KnowledgePoint = require('../models/KnowledgePoint');
const QuizQuestion = require('../models/QuizQuestion');
const quiz = require('../services/quiz');
const qianfan = require('../services/qianfan');
const choice = { type: 'single-choice', difficulty: '基础', question: '闭包捕获什么环境？', options: { A: '调用环境', B: '词法环境', C: '任意环境', D: '没有环境' }, answer: 'B', explanation: '闭包保存函数定义时的词法环境。' };
const short = { type: 'short-answer', difficulty: '中等', question: '简述闭包的作用。', answer_key_points: ['词法环境', '外层变量可持续访问'], explanation: '函数与词法环境的组合。' };

test('第九次课 API：归属、标准答案保护、持久化、重试与复习闭环', async t => {
  const owner = new mongoose.Types.ObjectId().toString(), outsider = new mongoose.Types.ObjectId().toString(), pointId = new mongoose.Types.ObjectId().toString();
  const point = { id: pointId, user: owner, content: '数据库的闭包原文', status: 'not_started', reviewList: false };
  const token = jwt.sign({ user: { id: owner } }, process.env.JWT_SECRET), foreignToken = jwt.sign({ user: { id: outsider } }, process.env.JWT_SECRET);
  const rows = [], originals = [];
  function replace(object, key, value) { originals.push([object, key, object[key]]); object[key] = value; }
  const originalState = Object.getOwnPropertyDescriptor(mongoose.connection, 'readyState');
  let databaseState = 1, generateCalls = 0, gradeCalls = 0, mode = 'normal', failWorkflow = false;
  Object.defineProperty(mongoose.connection, 'readyState', { configurable: true, get: () => databaseState });
  const matches = (row, query) => Object.entries(query).every(([key, value]) => value === null ? row[key] == null : row[key]?.toString() === value.toString());
  replace(KnowledgePoint, 'findById', async id => id === pointId ? point : null);
  replace(KnowledgePoint, 'updateOne', async (query, update) => {
    assert.equal(query.user, owner);
    if (failWorkflow) throw new Error('test workflow failure');
    if (query.status && query.status !== point.status) return { matchedCount: 0 };
    Object.assign(point, update.$set); return { matchedCount: 1 };
  });
  replace(QuizQuestion, 'findOne', async query => rows.find(row => matches(row, query)) || null);
  replace(QuizQuestion, 'findById', async id => rows.find(row => row.id === id) || null);
  replace(QuizQuestion, 'create', async input => { const row = new QuizQuestion(input); await row.validate(); row.createdAt = new Date(); rows.push(row); return row; });
  replace(QuizQuestion, 'findOneAndUpdate', async (query, update) => { const row = rows.find(item => matches(item, query)); if (!row) return null; Object.assign(row, update.$set); await row.validate(); return row; });
  replace(QuizQuestion, 'updateOne', async (query, update) => { const row = rows.find(item => matches(item, query)); if (row) Object.assign(row, update.$set); return { matchedCount: row ? 1 : 0 }; });
  replace(QuizQuestion, 'find', query => {
    assert.equal(query.user, owner); assert.equal(query.knowledgePoint, pointId); assert.deepEqual(query.gradedAt, { $ne: null });
    let skip = 0;
    const chain = { sort: () => chain, skip: value => { skip = value; return chain; }, limit: async count => rows.filter(row => row.gradedAt).slice().reverse().slice(skip, skip + count) }; return chain;
  });
  replace(quiz, 'generateQuestion', async (content, type, difficulty) => {
    generateCalls++; assert.equal(content, point.content);
    if (mode === 'error') throw Object.assign(new Error('尚未配置千帆'), { status: 503 });
    if (mode === 'bad') return { type, difficulty, question: '错误结构' };
    if (mode === 'slow') await new Promise(resolve => setTimeout(resolve, 30));
    return { ...(type === 'single-choice' ? choice : short), type, difficulty };
  });
  const originalGenerate = originals.find(([object, key]) => object === quiz && key === 'generateQuestion')[2];
  replace(quiz, 'gradeAnswer', async (row, answer) => {
    gradeCalls++;
    if (mode === 'error') throw Object.assign(new Error('千帆评判不可用'), { status: 503 });
    if (mode === 'bad') return { isCorrect: 'false', explanation: '无效类型' };
    if (mode === 'slow') await new Promise(resolve => setTimeout(resolve, 30));
    return row.type === 'single-choice' ? { isCorrect: answer === row.answer, explanation: row.explanation } : { isCorrect: answer.includes('词法环境'), explanation: '按答案要点评判。' };
  });
  const server = app.listen(0, '127.0.0.1'); await new Promise(resolve => server.once('listening', resolve));
  const base = `http://127.0.0.1:${server.address().port}/api/ai`;
  const request = (route, input, auth = token) => fetch(base + route, { method: input === undefined ? 'GET' : 'POST', headers: { 'Content-Type': 'application/json', ...(auth && { Authorization: `Bearer ${auth}` }) }, ...(input !== undefined && { body: JSON.stringify(input) }) });
  const input = (type = 'single-choice') => ({ knowledgePointId: pointId, type, difficulty: type === 'single-choice' ? '基础' : '中等', clientRequestId: randomUUID() });
  const generate = async payload => { const response = await request('/generate-question', payload); assert.equal(response.status, 200); return response.json(); };
  const submit = (question, answer, extra = {}, auth = token) => request('/grade-answer', { questionId: question.questionId, studentAnswer: answer, ...extra }, auth);
  let first, firstInput;
  try {
    await t.test('拒绝匿名、他人知识点、无数据库和非法参数', async () => {
      assert.equal((await request('/generate-question', input(), null)).status, 401);
      assert.equal((await request('/generate-question', input(), foreignToken)).status, 403);
      databaseState = 0; assert.equal((await request('/generate-question', input())).status, 503); databaseState = 1;
      for (const patch of [{ knowledgePointId: 'bad-id' }, { type: 'essay' }, { difficulty: '未知' }, { clientRequestId: 'bad-id' }]) assert.equal((await request('/generate-question', { ...input(), ...patch })).status, 400);
      assert.equal((await request('/generate-question', { ...input(), knowledgePointId: new mongoose.Types.ObjectId().toString() })).status, 404); assert.equal(generateCalls, 0);
    });
    await t.test('使用数据库原文，保存题目，答题前隐藏答案和解析', async () => {
      firstInput = input(); first = await generate({ ...firstInput, knowledgePointContent: '客户端伪造原文', answer: 'A' });
      assert.equal(first.question, choice.question); assert.deepEqual(first.options, choice.options); assert.ok(first.questionId);
      for (const key of ['answer', 'answer_key_points', 'explanation', 'originalContent', 'user', 'clientRequestId']) assert.equal(key in first, false);
      assert.equal(rows[0].answer, 'B'); assert.equal(rows[0].originalContent, point.content); assert.equal(point.status, 'not_started');
    });
    await t.test('相同出题请求重试与并发复用，内容冲突拒绝', async () => {
      const previous = generateCalls; assert.equal((await generate(firstInput)).questionId, first.questionId); assert.equal(generateCalls, previous);
      assert.equal((await request('/generate-question', { ...firstInput, difficulty: '困难' })).status, 409);
      mode = 'slow'; const payload = input(); const pair = await Promise.all([generate(payload), generate(payload)]); mode = 'normal';
      assert.equal(pair[0].questionId, pair[1].questionId); assert.equal(generateCalls, previous + 1);
    });
    await t.test('答题归属和格式校验；不接受客户端标准答案、分数或复习状态', async () => {
      assert.equal((await submit(first, 'B', {}, foreignToken)).status, 403);
      assert.equal((await submit(first, 'B', {}, null)).status, 401);
      for (const value of ['', 'E', {}, 'x'.repeat(10001)]) assert.equal((await submit(first, value)).status, 400);
      const response = await submit(first, 'A', { answer: 'A', isCorrect: true, reviewList: false, answerKeyPoints: ['伪造'] }); assert.equal(response.status, 200);
      const result = await response.json(); assert.equal(result.isCorrect, false); assert.equal(result.answer, 'B'); assert.equal(result.knowledgePoint.reviewList, true); assert.equal(point.status, 'in_progress'); assert.ok(result.gradedAt);
    });
    await t.test('重复提交不重评分，不覆盖后来手工修改的复习标记；改答案拒绝', async () => {
      const previous = gradeCalls; point.reviewList = false;
      assert.equal((await submit(first, 'A')).status, 200); assert.equal(gradeCalls, previous); assert.equal(point.reviewList, false);
      assert.equal((await submit(first, 'B')).status, 409);
    });
    await t.test('正确答案进入学习中，保留已有复习标记；不直接标为已掌握', async () => {
      point.status = 'not_started'; point.reviewList = true;
      const question = await generate(input()), response = await submit(question, 'B'); assert.equal(response.status, 200);
      const result = await response.json(); assert.equal(result.isCorrect, true); assert.equal(point.status, 'in_progress'); assert.equal(point.reviewList, true);
    });
    await t.test('简答题答案要点隐藏；AI 评判并发复用，答案要点在提交后展示', async () => {
      const question = await generate(input('short-answer')); assert.equal('answer_key_points' in question, false); assert.equal('options' in question, false);
      const previous = gradeCalls; mode = 'slow'; const pair = await Promise.all([submit(question, '词法环境'), submit(question, '词法环境')]); mode = 'normal';
      assert.equal(pair[0].status, 200); assert.equal(pair[1].status, 200); assert.equal(gradeCalls, previous + 1);
      const result = await pair[0].json(); assert.equal(result.isCorrect, true); assert.deepEqual(result.answer_key_points, short.answer_key_points);
    });
    await t.test('出题或评分失败、格式错误不保存假结果或修改状态，支持重试', async () => {
      point.status = 'mastered'; point.reviewList = false;
      const payload = input('short-answer'), before = rows.length;
      mode = 'error'; assert.equal((await request('/generate-question', payload)).status, 503);
      mode = 'bad'; assert.equal((await request('/generate-question', payload)).status, 502); assert.equal(rows.length, before);
      mode = 'normal'; const question = await generate(payload);
      mode = 'error'; assert.equal((await submit(question, '错误回答')).status, 503);
      mode = 'bad'; assert.equal((await submit(question, '错误回答')).status, 502);
      assert.equal(rows.find(row => row.id === question.questionId).gradedAt, undefined); assert.equal(point.status, 'mastered'); assert.equal(point.reviewList, false);
      mode = 'normal'; assert.equal((await submit(question, '错误回答')).status, 200); assert.equal(point.reviewList, true);
    });
    await t.test('评分已保存但复习更新失败时，重试补齐闭环且不再调用模型', async () => {
      const question = await generate(input()), previous = gradeCalls;
      failWorkflow = true; assert.equal((await submit(question, 'A')).status, 500); failWorkflow = false;
      assert.equal((await submit(question, 'A')).status, 200); assert.equal(gradeCalls, previous + 1);
      assert.equal(rows.find(row => row.id === question.questionId).workflowApplied, true);
    });
    await t.test('测评历史只返回已提交记录，分页与权限校验', async () => {
      for (let i = 0; i < 6; i++) { const question = await generate(input()); assert.equal((await submit(question, 'B')).status, 200); }
      const response = await request(`/quiz-history/${pointId}?page=1`); assert.equal(response.status, 200); const history = await response.json();
      assert.equal(history.attempts.length, 10); assert.equal(history.hasMore, true); assert.ok(history.attempts.every(row => row.gradedAt));
      assert.equal(history.attempts.some(row => 'originalContent' in row || 'user' in row), false);
      const next = await (await request(`/quiz-history/${pointId}?page=2`)).json(); assert.ok(next.attempts.length > 0); assert.equal(next.hasMore, false);
      assert.equal((await request(`/quiz-history/${pointId}?page=0`)).status, 400);
      assert.equal((await request(`/quiz-history/${pointId}`, undefined, foreignToken)).status, 403);
    });
    await t.test('真实出题函数在千帆未配置时返回 503，不联网且不生成题目', async () => {
      const keys = ['QIANFAN_API_KEY', 'QIANFAN_SECRET_KEY'], saved = keys.map(key => process.env[key]);
      const nativeFetch = global.fetch, currentGenerate = quiz.generateQuestion;
      try {
        keys.forEach(key => delete process.env[key]); quiz.generateQuestion = originalGenerate;
        // HTTP 到测试服务器保留，任何上游请求都视为失败。
        global.fetch = (url, options) => { assert.ok(String(url).startsWith(base)); return nativeFetch(url, options); };
        const previous = rows.length, response = await request('/generate-question', input()); assert.equal(response.status, 503);
        assert.match((await response.json()).msg, /尚未配置千帆/); assert.equal(rows.length, previous);
      } finally { global.fetch = nativeFetch; quiz.generateQuestion = currentGenerate; keys.forEach((key, i) => saved[i] === undefined ? delete process.env[key] : process.env[key] = saved[i]); }
    });
  } finally {
    originals.reverse().forEach(([object, key, value]) => { object[key] = value; });
    if (originalState) Object.defineProperty(mongoose.connection, 'readyState', originalState); else delete mongoose.connection.readyState;
    await new Promise(resolve => server.close(resolve));
  }
});
