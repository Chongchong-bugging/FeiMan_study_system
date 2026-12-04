// 真 MongoDB + 千帆替身：隔离随机用户，验证落库及复习闭环，最后只清理本次数据。
const assert = require('node:assert/strict');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
require('dotenv').config({ path: path.join(__dirname, '../.env'), quiet: true });
const mongoose = require('mongoose');
const { mongoOptions } = require('../config/mongo');
const jwt = require('jsonwebtoken');
const app = require('../index');
const KnowledgePoint = require('../models/KnowledgePoint');
const FeynmanAttempt = require('../models/FeynmanAttempt');
const FeynmanEvaluation = require('../models/FeynmanEvaluation');
const qianfan = require('../services/qianfan');
const owner = new mongoose.Types.ObjectId(), originalEvaluate = qianfan.evaluate;
let server, pointId, calls = 0;
const deadline = setTimeout(() => { console.error('数据库检查超时'); process.exit(1); }, 45000);
const connect = () => mongoose.connect(process.env.MONGO_URI, mongoOptions(process.env.MONGO_URI));
(async () => {
  try {
    await connect(); await FeynmanAttempt.init(); await FeynmanEvaluation.init();
    const point = await KnowledgePoint.create({ user: owner, title: '第八次课临时 AI 验收记录', content: '闭包保存函数的词法环境。' }); pointId = point.id;
    qianfan.evaluate = async () => { calls++; return { polishedText: '闭包可以访问外部变量。', evaluation: '需补充词法环境与生命周期。', strengths: ['指出外部变量'], weaknesses: ['解释词法环境'], score: 50 }; };
    const token = jwt.sign({ user: { id: owner.toString() } }, process.env.JWT_SECRET, { expiresIn: '5m' });
    server = app.listen(0, '127.0.0.1'); await new Promise(resolve => server.once('listening', resolve));
    const base = `http://127.0.0.1:${server.address().port}/api`, headers = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
    const post = (route, body) => fetch(base + route, { method: 'POST', headers, body: JSON.stringify(body) });
    const input = { knowledgePointId: pointId, transcribedText: '闭包可以用外面的变量。', clientRequestId: randomUUID() };
    const response = await post('/audio/evaluate', input); assert.equal(response.status, 200); const feedback = await response.json();
    assert.equal(feedback.score, 50); assert.equal(feedback.knowledgePoint.reviewList, true);
    assert.equal((await post('/audio/evaluate', input)).status, 200); assert.equal(calls, 1);
    assert.equal(await FeynmanEvaluation.countDocuments({ user: owner }), 1);
    const attempt = { ...input, clientRequestId: randomUUID(), evaluationId: feedback.evaluationId };
    assert.equal((await post('/feynman-attempts', attempt)).status, 201); assert.equal((await post('/feynman-attempts', attempt)).status, 200);
    await mongoose.disconnect(); await connect();
    const historyResponse = await fetch(`${base}/feynman-attempts/${pointId}`, { headers }); assert.equal(historyResponse.status, 200);
    const history = await historyResponse.json(); assert.equal(history.attempts.length, 1); assert.equal(history.attempts[0].aiFeedback.score, 50);
    const persistedPoint = await KnowledgePoint.findById(pointId); assert.equal(persistedPoint.reviewList, true); assert.equal(persistedPoint.status, 'in_progress');
    console.log('真实 MongoDB 检查通过：评价及反馈落库、请求去重、低分复习、保存关联反馈、断开重连后读取。千帆使用替身。');
  } catch (err) { console.error(`数据库检查失败：${err.name}${err.code ? ` (${err.code})` : ''}`); process.exitCode = 1; }
  finally {
    qianfan.evaluate = originalEvaluate;
    try {
      if (pointId) {
        if (mongoose.connection.readyState !== 1) await connect();
        await FeynmanAttempt.deleteMany({ user: owner, knowledgePoint: pointId });
        await FeynmanEvaluation.deleteMany({ user: owner, knowledgePoint: pointId });
        await KnowledgePoint.deleteOne({ _id: pointId, user: owner });
        console.log('本次临时验收记录已清理。');
      }
    } catch { console.error('临时记录清理失败，请根据第八次课临时 AI 验收标题检查。'); process.exitCode = 1; }
    if (server) await new Promise(resolve => server.close(resolve));
    await mongoose.disconnect(); clearTimeout(deadline);
  }
})();
