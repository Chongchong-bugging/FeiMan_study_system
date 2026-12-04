// 个人中心：统计聚合的形状与边界，以及改名/改密码两条写接口的校验。
const { test } = require('node:test');
const assert = require('node:assert/strict');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');

process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret-at-least-32-characters-long';

const ID = '507f1f77bcf86cd7994390aa';
const DAY = 24 * 60 * 60 * 1000;
const sign = () => jwt.sign({ user: { id: ID } }, process.env.JWT_SECRET, { expiresIn: '1h' });

test('buildAccountStats 汇总笔记、复述、测评、训练与活跃度', async () => {
  const KnowledgePoint = require('../models/KnowledgePoint');
  const FeynmanAttempt = require('../models/FeynmanAttempt');
  const FeynmanEvaluation = require('../models/FeynmanEvaluation');
  const QuizQuestion = require('../models/QuizQuestion');
  const TrainingSession = require('../models/TrainingSession');
  const { buildAccountStats } = require('../services/accountStats');

  const originals = {
    kpFind: KnowledgePoint.find, attemptCount: FeynmanAttempt.countDocuments, attemptFind: FeynmanAttempt.find,
    evalAggregate: FeynmanEvaluation.aggregate, quizCount: QuizQuestion.countDocuments, quizFind: QuizQuestion.find,
    trainingCount: TrainingSession.countDocuments, trainingAggregate: TrainingSession.aggregate, trainingFind: TrainingSession.find,
  };
  const today = new Date();
  const yesterday = new Date(Date.now() - DAY);
  const points = [
    { _id: '1', title: '面向对象', content: '多态是核心', contentFormat: 'markdown', status: 'mastered', reviewList: false, createdAt: today },
    { _id: '2', title: '多态', content: '方法重写', contentFormat: 'markdown', status: 'in_progress', reviewList: true, createdAt: yesterday },
    { _id: '3', title: '孤立节点', content: '没有被引用', contentFormat: 'markdown', status: 'not_started', reviewList: false, createdAt: yesterday },
  ];
  const lean = value => async () => value;
  try {
    KnowledgePoint.find = () => ({ select: () => ({ lean: lean(points) }) });
    FeynmanAttempt.countDocuments = async () => 3;
    FeynmanAttempt.find = () => ({ select: () => ({ lean: lean([{ createdAt: today }]) }) });
    FeynmanEvaluation.aggregate = async () => [{ count: 2, score: 82.5, accuracy: 74.6, completeness: 88.4, logic: 61.2, fluency: 90 }];
    QuizQuestion.countDocuments = async filter => (filter['result.isCorrect'] === true ? 3 : 4);
    QuizQuestion.find = () => ({ select: () => ({ lean: lean([]) }) });
    TrainingSession.countDocuments = async () => 5;
    TrainingSession.aggregate = async () => [{ count: 2, turns: 3.5 }];
    TrainingSession.find = () => ({ select: () => ({ lean: lean([]) }) });

    const stats = await buildAccountStats(ID);

    assert.deepEqual(stats.notes, { total: 3, not_started: 1, in_progress: 1, mastered: 1, review: 1, links: 1, isolated: 1 });
    assert.equal(stats.feynman.attempts, 3);
    assert.equal(stats.feynman.evaluations, 2);
    assert.equal(stats.feynman.averageScore, 83);
    assert.deepEqual(stats.feynman.dimensions, { accuracy: 75, completeness: 88, logic: 61, fluency: 90 });
    assert.deepEqual(stats.quiz, { answered: 4, correct: 3, accuracy: 75 });
    assert.deepEqual(stats.training, { total: 5, completed: 2, active: 3, averageTurns: 4 });
    assert.equal(stats.activity.days.length, 30);
    assert.equal(stats.activity.activeDays, 2);
    assert.equal(stats.activity.currentStreak, 2);
    assert.equal(stats.activity.days.at(-1).count, 2);
  } finally {
    KnowledgePoint.find = originals.kpFind;
    FeynmanAttempt.countDocuments = originals.attemptCount;
    FeynmanAttempt.find = originals.attemptFind;
    FeynmanEvaluation.aggregate = originals.evalAggregate;
    QuizQuestion.countDocuments = originals.quizCount;
    QuizQuestion.find = originals.quizFind;
    TrainingSession.countDocuments = originals.trainingCount;
    TrainingSession.aggregate = originals.trainingAggregate;
    TrainingSession.find = originals.trainingFind;
  }
});

test('PATCH /users/me 与 PUT /users/me/password 的参数与权限', async t => {
  const User = require('../models/User');
  const app = require('../index');
  const originalFindById = User.findById;
  const originalFindOne = User.findOne;
  const originalState = Object.getOwnPropertyDescriptor(mongoose.connection, 'readyState');
  Object.defineProperty(mongoose.connection, 'readyState', { configurable: true, get: () => 1 });

  let saved = 0;
  const makeUser = (overrides = {}) => ({
    id: ID, username: 'xiaowu', email: 'xiaowu@qq.com', password: 'hashed', saved: 0,
    async save() { saved += 1; this.saved += 1; }, ...overrides,
  });
  let current = makeUser();
  User.findById = () => ({ select: async () => current });
  User.findOne = () => ({ select: async () => null });

  const server = app.listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  const base = `http://127.0.0.1:${server.address().port}/api/users/me`;
  const call = (method, path, body) => fetch(base + path, {
    method,
    headers: { Authorization: `Bearer ${sign()}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });

  try {
    await t.test('改名成功后返回最新资料', async () => {
      current = makeUser();
      const res = await call('PATCH', '', { username: '  费曼同学  ' });
      assert.equal(res.status, 200);
      assert.equal((await res.json()).username, '费曼同学');
      assert.equal(current.saved, 1);
    });
    await t.test('用户名为空或超长返回 400', async () => {
      assert.equal((await call('PATCH', '', { username: '   ' })).status, 400);
      assert.equal((await call('PATCH', '', { username: 'x'.repeat(51) })).status, 400);
      assert.equal((await call('PATCH', '', {})).status, 400);
    });
    await t.test('用户名已被占用返回 409', async () => {
      User.findOne = () => ({ select: async () => ({ _id: 'other' }) });
      const res = await call('PATCH', '', { username: 'taken' });
      assert.equal(res.status, 409);
    });
    await t.test('当前密码错误返回 403', async () => {
      User.findOne = () => ({ select: async () => null });
      current = makeUser({ password: await bcrypt.hash('correct-password', 10) });
      const res = await call('PUT', '/password', { currentPassword: 'wrong-password', newPassword: 'new-password-1' });
      assert.equal(res.status, 403);
    });
    await t.test('新密码过短返回 400', async () => {
      const res = await call('PUT', '/password', { currentPassword: 'correct-password', newPassword: 'short' });
      assert.equal(res.status, 400);
    });
    await t.test('密码正确时写入新的哈希', async () => {
      User.findOne = () => ({ select: async () => null });
      current = makeUser({ password: await bcrypt.hash('correct-password', 10), saved: 0 });
      const res = await call('PUT', '/password', { currentPassword: 'correct-password', newPassword: 'new-password-1' });
      assert.equal(res.status, 200);
      assert.equal(await bcrypt.compare('new-password-1', current.password), true);
      assert.equal(current.saved, 1);
    });
  } finally {
    User.findById = originalFindById;
    User.findOne = originalFindOne;
    if (originalState) Object.defineProperty(mongoose.connection, 'readyState', originalState);
    else delete mongoose.connection.readyState;
    await new Promise(resolve => { server.close(resolve); server.closeAllConnections(); });
  }
});