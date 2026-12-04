const express = require('express');
const sync = require('../services/knowledgeSync');
const vectorStore = require('../services/vectorStoreService');
const router = express.Router();
router.use(require('../middleware/auth'), require('../middleware/database'));
router.put('/operations', async (req, res, next) => {
  res.set('Cache-Control', 'no-store');
  try {
    const result = await sync.apply(req.user.id, req.body);
    if (!result.replayed) {
      try { await vectorStore.upsert(result.point); }
      catch { result.indexNotice = '笔记已同步，索引可在私有知识库重试'; }
    }
    res.json(result);
  } catch (error) {
    if (error.status) res.status(error.status).json({ msg: error.message, ...(error.reason && { reason: error.reason, remote: error.remote }) });
    else next(error);
  }
});
module.exports = router;
