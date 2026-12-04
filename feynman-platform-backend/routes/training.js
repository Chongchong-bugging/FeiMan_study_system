const express = require('express');
const training = require('../services/training');
const Session = require('../models/TrainingSession');
const router = express.Router();
router.use(require('../middleware/auth'), require('../middleware/database'));
router.use((req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });
const errorResponse = (error, res, next) => error.status ? res.status(error.status).json({ msg: error.message }) : next(error);
router.post('/sessions', async (req, res, next) => { try { res.json(await training.create(req.user.id, req.body)); } catch (error) { errorResponse(error, res, next); } });
router.get('/sessions', async (req, res, next) => {
  try { const sessions = await Session.find({ user: req.user.id }).select('knowledgePoint snapshot.title maxRounds status version updatedAt').sort({ updatedAt: -1 }).limit(30).lean(); res.json(sessions); } catch (error) { next(error); }
});
router.get('/sessions/:id', async (req, res, next) => { try { res.json(await training.get(req.user.id, req.params.id)); } catch (error) { errorResponse(error, res, next); } });
router.post('/sessions/:id/turns/stream', async (req, res, next) => {
  const controller = new AbortController();
  const close = () => { if (!res.writableEnded) controller.abort(new Error('训练连接已关闭')); };
  res.on('close', close);
  let heartbeat;
  const send = (event, data) => {
    if (res.destroyed || controller.signal.aborted) return;
    if (!res.headersSent) {
      res.set({ 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache, no-transform', 'X-Accel-Buffering': 'no' }); res.flushHeaders();
      heartbeat = setInterval(() => { if (!res.destroyed) res.write(': heartbeat\n\n'); }, 15000);
    }
    res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  };
  try { await training.turn(req.user.id, req.params.id, req.body, { signal: controller.signal, emit: send }); }
  catch (error) {
    if (!controller.signal.aborted && !res.destroyed) {
      if (res.headersSent) send('error', { msg: error.status ? error.message : '训练未完成，请保留回答后重试' });
      else errorResponse(error, res, next);
    }
  } finally { clearInterval(heartbeat); res.removeListener('close', close); if (res.headersSent && !res.writableEnded) res.end(); }
});
module.exports = router;
