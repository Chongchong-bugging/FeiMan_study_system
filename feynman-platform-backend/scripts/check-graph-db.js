// 只读真实 MongoDB + HTTP 验收，不创建账号或写入笔记，也不输出正文和凭证。
const assert = require('node:assert/strict');
const path = require('node:path');
const mongoose = require('mongoose');
const { mongoOptions } = require('../config/mongo');
const jwt = require('jsonwebtoken');
require('dotenv').config({ path: path.join(__dirname, '../.env'), quiet: true });
const app = require('../index');
const User = require('../models/User');
const KnowledgePoint = require('../models/KnowledgePoint');
let server;
(async () => {
  try {
    await mongoose.connect(process.env.MONGO_URI, mongoOptions(process.env.MONGO_URI));
    const existingPoint = await KnowledgePoint.findOne().select('user').lean();
    const user = existingPoint
      ? await User.findById(existingPoint.user).select('_id').lean()
      : await User.findOne().select('_id').lean();
    if (!user) throw new Error('数据库暂无用户，无法验证登录后的图谱');
    const userId = String(user._id);
    const points = await KnowledgePoint.find({ user: userId }).select('_id').lean();
    const allowed = new Set(points.map(point => String(point._id)));
    const token = jwt.sign({ user: { id: userId } }, process.env.JWT_SECRET, { expiresIn: '1m' });
    server = app.listen(0, '127.0.0.1'); await new Promise(resolve => server.once('listening', resolve));
    const url = `http://127.0.0.1:${server.address().port}/api/graph/knowledge-map`;
    assert.equal((await fetch(url)).status, 401);
    const response = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
    assert.equal(response.status, 200);
    const graph = await response.json();
    assert.equal(graph.nodes.length, points.length);
    assert.ok(graph.nodes.every(node => allowed.has(node.id) && typeof node.status === 'string' && typeof node.reviewList === 'boolean'));
    assert.ok(graph.links.every(link => allowed.has(link.source) && allowed.has(link.target) && link.source !== link.target));
    console.log(`真实 MongoDB + 图谱 HTTP 只读验收通过：${graph.nodes.length} 个本人节点，${graph.links.length} 条引用，无跨用户节点。`);
  } catch (error) {
    console.error(`图谱数据库验收失败：${error.name}${error.code ? ` (${error.code})` : ''}`);
    process.exitCode = 1;
  } finally {
    if (server) await new Promise(resolve => server.close(resolve));
    await mongoose.disconnect();
  }
})();
