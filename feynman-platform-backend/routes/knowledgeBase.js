const express = require('express');
const multer = require('multer');
const mongoose = require('mongoose');
const auth = require('../middleware/auth');
const requireDatabase = require('../middleware/database');
const KnowledgePoint = require('../models/KnowledgePoint');
const store = require('../services/vectorStoreService');
const { splitText } = require('../services/textSplitter');
const { loadTextFile } = require('../services/documentLoader');

const router = express.Router();
router.use(auth, requireDatabase);
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 256 * 1024, files: 1, fields: 1, fieldSize: 1000 } }).single('file');
function fail(res, err) { return res.status(err.status || 500).json({ msg: err.status ? err.message : '知识库处理失败，请稍后重试' }); }
async function pointsFor(owner) { return KnowledgePoint.find({ user: owner }).sort({ createdAt: -1 }); }
async function ownedPoint(req, res) {
  if (!mongoose.isValidObjectId(req.params.id)) { res.status(400).json({ msg: '知识点 ID 无效' }); return; }
  const point = await KnowledgePoint.findById(req.params.id);
  if (!point) { res.status(404).json({ msg: '知识点不存在' }); return; }
  if (String(point.user) !== req.user.id) { res.status(403).json({ msg: '无权访问此知识点' }); return; }
  return point;
}
router.get('/status', async (req, res) => {
  try { res.json(await store.summary(req.user.id, await pointsFor(req.user.id))); } catch (err) { fail(res, err); }
});
router.post('/preview', (req, res) => {
  try {
    const { content, strategy, contentFormat, chunkSize, chunkOverlap } = req.body || {};
    res.json(splitText(content, { strategy, contentFormat, chunkSize, chunkOverlap }));
  } catch (err) { fail(res, err); }
});
router.post('/upload', (req, res, next) => {
  upload(req, res, err => {
    if (!err) return next();
    res.status(err.code === 'LIMIT_FILE_SIZE' ? 413 : 400).json({ msg: err.code === 'LIMIT_FILE_SIZE' ? '文档不能超过 256KB' : '请通过 file 字段上传一个文件；仅允许附加 title 字段' });
  });
}, async (req, res) => {
  try {
    const doc = loadTextFile(req.file);
    if (req.body.title !== undefined) {
      if (typeof req.body.title !== 'string' || !req.body.title.trim() || req.body.title.trim().length > 200) return res.status(400).json({ msg: '标题长度应为 1～200 个字符' });
      doc.title = req.body.title.trim();
    }
    const point = await KnowledgePoint.create({ ...doc, user: req.user.id });
    let index;
    try { index = await store.upsert(point); } catch { index = { state: 'failed', message: '文档已保存，索引暂未完成，请稍后重新同步' }; }
    res.status(201).json({ knowledgePoint: point, index });
  } catch (err) { fail(res, err); }
});
router.post('/sync', async (req, res) => {
  if (req.body?.mode !== undefined && !['automatic', 'manual'].includes(req.body.mode)) return res.status(400).json({ msg: '同步模式应为 automatic 或 manual' });
  try { res.status(202).json(await store.sync(await pointsFor(req.user.id), { retryFailed: req.body?.mode !== 'automatic' })); } catch (err) { fail(res, err); }
});
router.get('/documents/:id', async (req, res) => {
  try {
    const point = await ownedPoint(req, res); if (!point) return;
    const index = await store.getStatus(point);
    const preview = splitText(point.content, { contentFormat: point.contentFormat, metadata: { knowledgePointId: String(point._id), title: point.title } });
    res.json({ knowledgePointId: String(point._id), title: point.title, index, ...preview });
  } catch (err) { fail(res, err); }
});
router.post('/documents/:id/reindex', async (req, res) => {
  try {
    const point = await ownedPoint(req, res); if (!point) return;
    const index = await store.upsert(point, { force: true }); res.status(202).json({ index });
  } catch (err) { fail(res, err); }
});
router.post('/search', async (req, res) => {
  try { res.json(await store.search(req.user.id, req.body?.query, await pointsFor(req.user.id), req.body?.topK)); } catch (err) { fail(res, err); }
});
module.exports = router;
