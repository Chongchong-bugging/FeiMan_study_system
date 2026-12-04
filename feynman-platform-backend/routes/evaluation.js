const express = require('express');
const mongoose = require('mongoose');
const auth = require('../middleware/auth');
const requireDatabase = require('../middleware/database');
const KnowledgePoint = require('../models/KnowledgePoint');
const FeynmanEvaluation = require('../models/FeynmanEvaluation');
const deepseek = require('../services/deepseek');
const router = express.Router();
const pending = new Map();

router.post('/evaluate', auth, requireDatabase, async (req, res) => {
  const { knowledgePointId, transcribedText, clientRequestId } = req.body || {};
  if (typeof knowledgePointId !== 'string' || !mongoose.isValidObjectId(knowledgePointId)) return res.status(400).json({ msg: '知识点 ID 无效' });
  if (typeof transcribedText !== 'string' || !transcribedText.trim() || transcribedText.length > 10000) return res.status(400).json({ msg: '复述文字长度应为 1～10000 个字符' });
  if (typeof clientRequestId !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(clientRequestId)) return res.status(400).json({ msg: '评价请求标识无效，请刷新后重试' });
  const point = await KnowledgePoint.findById(knowledgePointId);
  if (!point) return res.status(404).json({ msg: '知识点不存在' });
  if (point.user.toString() !== req.user.id) return res.status(403).json({ msg: '无权访问该知识点' });
  const query = { user: req.user.id, clientRequestId };
  const text = transcribedText.trim();
  const key = `${req.user.id}:${clientRequestId}`;
  const matches = row => row.knowledgePoint.toString() === knowledgePointId && row.transcribedText === text;
  try {
    let row = await FeynmanEvaluation.findOne(query);
    if (row && !matches(row)) return res.status(409).json({ msg: '此评价请求标识已用于其他内容，请重新评价' });
    const inFlight = pending.get(key);
    if (inFlight && (inFlight.point !== knowledgePointId || inFlight.text !== text)) return res.status(409).json({ msg: '此评价请求正在处理其他内容' });
    if (!row) {
      if (inFlight) row = await inFlight.promise;
      else {
        const job = { point: knowledgePointId, text };
        job.promise = (async () => {
          // 原文只能来自本人数据库记录，不信任客户端的 originalContent/score。
          const feedback = deepseek.parseFeedback(JSON.stringify(await deepseek.evaluate(point.content, text)));
          try { return await FeynmanEvaluation.create({ ...query, knowledgePoint: knowledgePointId, originalContent: point.content, transcribedText: text, feedback }); }
          catch (err) { if (err.code !== 11000) throw err; const existing = await FeynmanEvaluation.findOne(query); if (!existing || !matches(existing)) throw Object.assign(new Error('评价请求内容冲突'), { status: 409 }); return existing; }
        })().finally(() => { if (pending.get(key) === job) pending.delete(key); });
        pending.set(key, job);
        row = await job.promise;
      }
    }
    if (!row.workflowApplied) {
      if (row.feedback.score < 60) {
        await KnowledgePoint.updateOne({ _id: knowledgePointId, user: req.user.id }, { $set: { reviewList: true, status: 'in_progress' } });
      } else {
        await KnowledgePoint.updateOne({ _id: knowledgePointId, user: req.user.id, status: 'not_started' }, { $set: { status: 'in_progress' } });
      }
      row.workflowApplied = true;
      await row.save();
    }
    const currentPoint = await KnowledgePoint.findById(knowledgePointId);
    if (!currentPoint) return res.status(404).json({ msg: '知识点已被删除' });
    res.json({ ...row.feedback.toObject(), evaluationId: row.id, evaluatedAt: row.createdAt, knowledgePoint: { _id: currentPoint.id, status: currentPoint.status, reviewList: currentPoint.reviewList } });
  } catch (err) {
    if (!err.status) throw err;
    res.status(err.status).json({ msg: err.message });
  }
});
module.exports = router;
