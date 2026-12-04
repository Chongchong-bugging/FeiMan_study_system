const express = require('express');
const mongoose = require('mongoose');
const auth = require('../middleware/auth');
const requireDatabase = require('../middleware/database');
const KnowledgePoint = require('../models/KnowledgePoint');
const QuizQuestion = require('../models/QuizQuestion');
const quiz = require('../services/quiz');
const router = express.Router();
const generating = new Map(), grading = new Map();
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
router.use(auth, requireDatabase);
const ragController = require('../controllers/baiduAiController');
router.get('/rag-status', ragController.ragStatus);
router.post('/rag-qa', ragController.answerWithRAG);
router.post('/rag-qa/stream', ragController.streamAnswerWithRAG);
const failure = (message, status) => Object.assign(new Error(message), { status });

async function ownedPoint(id, user) {
  if (typeof id !== 'string' || !mongoose.isValidObjectId(id)) throw failure('知识点 ID 无效', 400);
  const point = await KnowledgePoint.findById(id);
  if (!point) throw failure('知识点不存在', 404);
  if (point.user.toString() !== user) throw failure('无权访问该知识点', 403);
  return point;
}
function publicQuestion(row) {
  return { questionId: row.id, knowledgePointId: row.knowledgePoint.toString(), type: row.type, difficulty: row.difficulty, question: row.question, ...(row.type === 'single-choice' && { options: Object.fromEntries(quiz.LETTERS.map(key => [key, row.options[key]])) }), createdAt: row.createdAt };
}
function publicResult(row) {
  return { ...publicQuestion(row), studentAnswer: row.studentAnswer, isCorrect: row.result.isCorrect, explanation: row.result.explanation, gradedAt: row.gradedAt, ...(row.type === 'single-choice' ? { answer: row.answer } : { answer_key_points: row.answer_key_points }) };
}
function handleError(err, res, next) {
  if (!err.status) return next(err);
  res.status(err.status).json({ msg: err.message });
}

router.post('/generate-question', async (req, res, next) => {
  try {
    const { knowledgePointId, type = 'single-choice', difficulty, clientRequestId } = req.body || {};
    if (!quiz.TYPES.includes(type) || !quiz.DIFFICULTIES.includes(difficulty)) throw failure('请选择有效的题型与难度', 400);
    if (typeof clientRequestId !== 'string' || !uuid.test(clientRequestId)) throw failure('出题请求标识无效，请刷新后重试', 400);
    const point = await ownedPoint(knowledgePointId, req.user.id);
    const query = { user: req.user.id, clientRequestId }, key = `${req.user.id}:${clientRequestId}`;
    const matches = row => row.knowledgePoint.toString() === knowledgePointId && row.type === type && row.difficulty === difficulty;
    let row = await QuizQuestion.findOne(query);
    if (row && !matches(row)) throw failure('此出题请求标识已用于其他内容，请重新出题', 409);
    const job = generating.get(key);
    if (job && (job.pointId !== knowledgePointId || job.type !== type || job.difficulty !== difficulty)) throw failure('此请求正在为其他内容出题', 409);
    if (!row) {
      if (job) row = await job.promise;
      else {
        const pending = { pointId: knowledgePointId, type, difficulty };
        pending.promise = (async () => {
          // 从本人数据库读取原文，客户端不能自行提供标准答案或伪造材料。
          const question = quiz.parseQuestion(JSON.stringify(await quiz.generateQuestion(point.content, type, difficulty)), type, difficulty);
          try { return await QuizQuestion.create({ ...query, knowledgePoint: knowledgePointId, originalContent: point.content, ...question }); }
          catch (err) {
            if (err.code !== 11000) throw err;
            const existing = await QuizQuestion.findOne(query);
            if (!existing || !matches(existing)) throw failure('出题请求内容冲突', 409);
            return existing;
          }
        })().finally(() => { if (generating.get(key) === pending) generating.delete(key); });
        generating.set(key, pending); row = await pending.promise;
      }
    }
    // 生成接口不透露答案，避免学生答题前看到答案和解析。
    res.json(publicQuestion(row));
  } catch (err) { handleError(err, res, next); }
});

router.post('/grade-answer', async (req, res, next) => {
  try {
    const { questionId, studentAnswer } = req.body || {};
    if (typeof questionId !== 'string' || !mongoose.isValidObjectId(questionId)) throw failure('题目 ID 无效', 400);
    if (typeof studentAnswer !== 'string' || !studentAnswer.trim() || studentAnswer.length > 10000) throw failure('答案长度应为 1～10000 个字符', 400);
    let row = await QuizQuestion.findById(questionId);
    if (!row) throw failure('题目不存在，请重新出题', 404);
    if (row.user.toString() !== req.user.id) throw failure('无权作答该题目', 403);
    await ownedPoint(row.knowledgePoint.toString(), req.user.id);
    const answer = studentAnswer.trim();
    if (row.type === 'single-choice' && !quiz.LETTERS.includes(answer)) throw failure('请选择 A～D 中的一个答案', 400);
    if (row.gradedAt && row.studentAnswer !== answer) throw failure('此题已经提交，请生成新题后再作答', 409);
    const key = `${req.user.id}:${questionId}`, job = grading.get(key);
    if (job && job.answer !== answer) throw failure('此题正在评判另一份答案，请等待结果', 409);
    if (!row.gradedAt) {
      if (job) row = await job.promise;
      else {
        const pending = { answer };
        pending.promise = (async () => {
          const result = quiz.parseGrade(JSON.stringify(await quiz.gradeAnswer(row, answer)));
          // 原子写入保证每题只接受首次作答；重复提交读取同一结果。
          const saved = await QuizQuestion.findOneAndUpdate({ _id: questionId, user: req.user.id, gradedAt: null }, { $set: { studentAnswer: answer, result, gradedAt: new Date() } }, { new: true, runValidators: true });
          if (saved) return saved;
          const existing = await QuizQuestion.findById(questionId);
          if (!existing) throw failure('题目已被删除', 404);
          if (existing.studentAnswer !== answer) throw failure('此题已经提交另一份答案', 409);
          return existing;
        })().finally(() => { if (grading.get(key) === pending) grading.delete(key); });
        grading.set(key, pending); row = await pending.promise;
      }
    }
    if (!row.workflowApplied) {
      const pointId = row.knowledgePoint.toString();
      if (!row.result.isCorrect) await KnowledgePoint.updateOne({ _id: pointId, user: req.user.id }, { $set: { reviewList: true, status: 'in_progress' } });
      else await KnowledgePoint.updateOne({ _id: pointId, user: req.user.id, status: 'not_started' }, { $set: { status: 'in_progress' } });
      await QuizQuestion.updateOne({ _id: row.id, user: req.user.id }, { $set: { workflowApplied: true } });
    }
    const current = await ownedPoint(row.knowledgePoint.toString(), req.user.id);
    res.json({ ...publicResult(row), knowledgePoint: { _id: current.id, status: current.status, reviewList: current.reviewList } });
  } catch (err) { handleError(err, res, next); }
});

router.get('/quiz-history/:knowledgePointId', async (req, res, next) => {
  try {
    await ownedPoint(req.params.knowledgePointId, req.user.id);
    const page = Number(req.query.page || 1);
    if (!Number.isInteger(page) || page < 1 || page > 10000) throw failure('页码无效', 400);
    const rows = await QuizQuestion.find({ user: req.user.id, knowledgePoint: req.params.knowledgePointId, gradedAt: { $ne: null } }).sort({ gradedAt: -1, _id: -1 }).skip((page - 1) * 10).limit(11);
    res.json({ attempts: rows.slice(0, 10).map(publicResult), page, hasMore: rows.length > 10 });
  } catch (err) { handleError(err, res, next); }
});
module.exports = router;
