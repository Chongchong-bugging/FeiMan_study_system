const KnowledgePoint = require('../models/KnowledgePoint');
const vectorStore = require('../services/vectorStoreService');
const deepseek = require('../services/deepseek');
const rag = require('../services/rag');
const active = new Set();

exports.ragStatus = async (req, res, next) => {
  try {
    const points = await KnowledgePoint.find({ user: req.user.id }).sort({ createdAt: -1 });
    const summary = await vectorStore.summary(req.user.id, points);
    let chat;
    try { const config = deepseek.configuration(); chat = { configured: true, model: config.model, version: config.version }; }
    catch (err) { chat = { configured: false, message: err.message }; }
    res.json({ chat, embeddings: summary.provider, documentCount: summary.documentCount, readyCount: summary.readyCount });
  } catch (err) { next(err); }
};
function handler(isStream) {
  return async (req, res, next) => {
    const owner = req.user.id, controller = new AbortController();
    let acquired = false, heartbeat;
    const closed = () => { if (!res.writableEnded) controller.abort(); };
    const send = (event, data) => { if (!res.destroyed) res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`); };
    res.on('close', closed);
    try {
      const question = rag.validateQuestion(req.body?.question);
      // 多轮对话：前端把之前的问答原样带上来；检索范围始终是整个知识库，不指定单个知识点。
      const history = rag.validateHistory(req.body?.history);
      if (active.has(owner)) throw deepseek.serviceError('上一条问题仍在回答，请等待完成或停止后再试', 429);
      active.add(owner); acquired = true;
      const points = await KnowledgePoint.find({ user: owner }).sort({ createdAt: -1 });
      const prepared = await rag.prepare(owner, question, points, controller.signal, history);
      controller.signal.throwIfAborted();
      if (!isStream) return res.json(await rag.answer(prepared, controller.signal));
      res.set({ 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache, no-transform', 'X-Accel-Buffering': 'no' });
      res.flushHeaders();
      heartbeat = setInterval(() => { if (!res.destroyed) res.write(': heartbeat\n\n'); }, 15000);
      send('sources', { sources: prepared.sources, grounded: prepared.sources.length > 0 });
      let answer = '';
      for await (const delta of rag.stream(prepared, controller.signal)) {
        controller.signal.throwIfAborted(); answer += delta;
        if (answer.length > 16000) throw deepseek.serviceError('回答过长，请缩小问题范围', 502);
        send('delta', { text: delta });
      }
      if (!answer.trim()) throw deepseek.serviceError('AI 未返回有效的回答，请重试', 502);
      send('done', { answer, grounded: prepared.sources.length > 0 }); res.end();
    } catch (err) {
      if (controller.signal.aborted || res.destroyed) return;
      if (res.headersSent) { send('error', { msg: err.status ? err.message : '回答暂时失败，请重试', status: err.status || 500 }); res.end(); }
      else if (err.status) res.status(err.status).json({ msg: err.message });
      else next(err);
    } finally {
      clearInterval(heartbeat); res.off('close', closed); if (acquired) active.delete(owner);
    }
  };
}
exports.answerWithRAG = handler(false);
exports.streamAnswerWithRAG = handler(true);
