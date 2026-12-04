// 独立真实数据库检查：只使用本次随机生成的测试用户，结束后清理其记录。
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
const owner = new mongoose.Types.ObjectId();
let server, pointId;
const deadline = setTimeout(() => { console.error('数据库检查超时'); process.exit(1); }, 45000);
async function connect() { await mongoose.connect(process.env.MONGO_URI, mongoOptions(process.env.MONGO_URI)); }
(async () => {
  try {
    await connect(); await FeynmanAttempt.init();
    const point = await KnowledgePoint.create({ user: owner, title: '第七次课临时验收记录', content: '选做持久化检查，测试后清理。' });
    pointId = point.id;
    const token = jwt.sign({ user: { id: owner.toString() } }, process.env.JWT_SECRET, { expiresIn: '5m' });
    server = app.listen(0, '127.0.0.1'); await new Promise(resolve => server.once('listening', resolve));
    const base = `http://127.0.0.1:${server.address().port}/api/feynman-attempts`;
    const payload = { knowledgePointId: pointId, transcribedText: '真实数据库保存及重连读取测试。', duration: 3.5, clientRequestId: randomUUID() };
    const save = () => fetch(base, { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
    assert.equal((await save()).status, 201);
    assert.equal((await save()).status, 200);
    assert.equal(await FeynmanAttempt.countDocuments({ user: owner, knowledgePoint: pointId }), 1);
    await mongoose.disconnect(); await connect();
    const response = await fetch(`${base}/${pointId}`, { headers: { Authorization: `Bearer ${token}` } });
    assert.equal(response.status, 200); const history = await response.json();
    assert.equal(history.attempts.length, 1); assert.equal(history.attempts[0].transcribedText, payload.transcribedText);
    console.log('真实 MongoDB：保存、请求重试去重、断开后重连读取全部通过。');
  } catch (err) {
    console.error('数据库检查失败：' + err.name + (err.code ? ` (${err.code})` : '')); process.exitCode = 1;
  } finally {
    try {
      if (pointId) {
        if (mongoose.connection.readyState !== 1) await connect();
        await FeynmanAttempt.deleteMany({ user: owner, knowledgePoint: pointId });
        await KnowledgePoint.deleteOne({ _id: pointId, user: owner });
        console.log('本次临时测试记录已清理。');
      }
    } catch { console.error('测试记录未能自动清理，请根据本次验收标题检查。'); process.exitCode = 1; }
    if (server) await new Promise(resolve => server.close(resolve));
    await mongoose.disconnect(); clearTimeout(deadline);
  }
})();
