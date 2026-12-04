const express = require('express');
const multer = require('multer');
const mongoose = require('mongoose');
const auth = require('../middleware/auth');
const requireDatabase = require('../middleware/database');
const KnowledgePoint = require('../models/KnowledgePoint');
const speech = require('../services/baiduSpeech');
const { validateWav } = require('../services/audioFormat');
const router = express.Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 2 * 1024 * 1024, files: 1, fields: 1, parts: 2 } });
router.post('/transcribe', auth, requireDatabase, upload.single('audio'), async (req, res) => {
  if (!req.file) return res.status(400).json({ msg: '请选择音频文件' });
  const id = req.body.knowledgePointId;
  if (typeof id !== 'string' || !mongoose.isValidObjectId(id)) return res.status(400).json({ msg: '知识点 ID 无效' });
  const point = await KnowledgePoint.findById(id);
  if (!point) return res.status(404).json({ msg: '知识点不存在' });
  if (point.user.toString() !== req.user.id) return res.status(403).json({ msg: '无权访问该知识点' });
  try {
    const duration = validateWav(req.file.buffer);
    const result = await speech.transcribe(req.file.buffer, req.user.id);
    res.json({ result, knowledgePointId: id, duration });
  } catch (err) {
    if (!err.status) throw err;
    res.status(err.status).json({ msg: err.message });
  }
});
module.exports = router;
