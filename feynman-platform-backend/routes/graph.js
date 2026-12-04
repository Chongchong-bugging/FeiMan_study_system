const express = require('express');
const auth = require('../middleware/auth');
const requireDatabase = require('../middleware/database');
const KnowledgePoint = require('../models/KnowledgePoint');
const { buildKnowledgeGraph } = require('../services/knowledgeGraph');

const router = express.Router();
router.use(auth, requireDatabase);

router.get('/knowledge-map', async (req, res) => {
  const points = await KnowledgePoint.find({ user: req.user.id })
    .select('_id title content contentFormat status reviewList createdAt')
    .sort({ createdAt: -1, _id: 1 }).lean();
  res.set('Cache-Control', 'no-store');
  res.json(buildKnowledgeGraph(points));
});

module.exports = router;
