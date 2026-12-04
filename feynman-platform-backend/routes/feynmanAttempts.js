const express = require('express');
const mongoose = require('mongoose');
const auth = require('../middleware/auth');
const requireDatabase = require('../middleware/database');
const KnowledgePoint = require('../models/KnowledgePoint');
const FeynmanAttempt = require('../models/FeynmanAttempt');
const FeynmanEvaluation = require('../models/FeynmanEvaluation');
const router = express.Router();
router.use(auth, requireDatabase);

async function ownedPoint(id, user, res) {
  if (typeof id !== 'string' || !mongoose.isValidObjectId(id)) { res.status(400).json({ msg: '知识点 ID 无效' }); return false; }
  const point = await KnowledgePoint.findById(id);
  if (!point) { res.status(404).json({ msg: '知识点不存在' }); return false; }
  if (point.user.toString() !== user) { res.status(403).json({ msg: '无权访问该知识点' }); return false; }
  return true;
}

router.post('/', async (req, res) => {
  const { knowledgePointId, transcribedText, duration, clientRequestId, evaluationId } = req.body || {};
  if (typeof transcribedText !== 'string' || !transcribedText.trim() || transcribedText.length > 10000) return res.status(400).json({ msg: '复述文字长度应为 1～10000 个字符' });
  if (duration != null && (typeof duration !== 'number' || !Number.isFinite(duration) || duration <= 0 || duration > 60)) return res.status(400).json({ msg: '音频时长应大于 0 且不超过 60 秒' });
  if (typeof clientRequestId !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(clientRequestId)) return res.status(400).json({ msg: '保存请求标识无效，请刷新后重试' });
  if (!await ownedPoint(knowledgePointId, req.user.id, res)) return;
  let evaluation;
  if (evaluationId != null) {
    if (typeof evaluationId !== 'string' || !mongoose.isValidObjectId(evaluationId)) return res.status(400).json({ msg: '评价记录 ID 无效' });
    evaluation = await FeynmanEvaluation.findOne({ _id: evaluationId, user: req.user.id, knowledgePoint: knowledgePointId });
    if (!evaluation || evaluation.transcribedText !== transcribedText.trim()) return res.status(400).json({ msg: '评价记录与当前复述不匹配，请重新评价' });
  }
  const query = { user: req.user.id, clientRequestId };
  const respondExisting = row => {
    if (row.knowledgePoint.toString() !== knowledgePointId || row.transcribedText !== transcribedText.trim() || (row.duration ?? null) !== (duration ?? null) || (row.evaluationId?.toString() ?? null) !== (evaluationId ?? null)) return res.status(409).json({ msg: '此请求标识已保存其他内容，请重新发起保存' });
    return res.json(row);
  };
  const existing = await FeynmanAttempt.findOne(query);
  if (existing) return respondExisting(existing);
  try {
    const attempt = await FeynmanAttempt.create({ ...query, knowledgePoint: knowledgePointId, transcribedText: transcribedText.trim(), duration: duration ?? null, ...(evaluation && { evaluationId: evaluation.id, aiFeedback: evaluation.feedback.toObject() }) });
    res.status(201).json(attempt);
  } catch (err) {
    if (err.code !== 11000) throw err;
    const saved = await FeynmanAttempt.findOne(query);
    if (!saved) throw err;
    respondExisting(saved);
  }
});

router.get('/:knowledgePointId', async (req, res) => {
  if (!await ownedPoint(req.params.knowledgePointId, req.user.id, res)) return;
  const value = req.query.page ?? '1';
  if (typeof value !== 'string' || !/^[1-9]\d{0,4}$/.test(value)) return res.status(400).json({ msg: '页码无效' });
  const page = Number(value), pageSize = 20;
  const rows = await FeynmanAttempt.find({ user: req.user.id, knowledgePoint: req.params.knowledgePointId })
    .sort({ createdAt: -1, _id: -1 }).skip((page - 1) * pageSize).limit(pageSize + 1).select('-clientRequestId').lean();
  res.json({ attempts: rows.slice(0, pageSize), page, hasMore: rows.length > pageSize });
});
module.exports = router;
