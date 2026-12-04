const mongoose = require('mongoose');
const resultSchema = new mongoose.Schema({
  isCorrect: { type: Boolean, required: true },
  explanation: { type: String, required: true, maxlength: 4000 }
}, { _id: false });
// 题目与首次作答保存在同一记录；答案仅通过评分/历史接口返回。
const schema = new mongoose.Schema({
  user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  knowledgePoint: { type: mongoose.Schema.Types.ObjectId, ref: 'KnowledgePoint', required: true },
  clientRequestId: { type: String, required: true },
  originalContent: { type: String, required: true, maxlength: 50000 },
  type: { type: String, enum: ['single-choice', 'short-answer'], required: true },
  difficulty: { type: String, enum: ['基础', '中等', '困难'], required: true },
  question: { type: String, required: true, maxlength: 4000 },
  options: { A: String, B: String, C: String, D: String },
  answer: String,
  answer_key_points: { type: [String], default: undefined },
  explanation: { type: String, required: true, maxlength: 4000 },
  studentAnswer: { type: String, maxlength: 10000 },
  result: resultSchema,
  gradedAt: Date,
  workflowApplied: { type: Boolean, default: false }
}, { timestamps: true });
schema.index({ user: 1, clientRequestId: 1 }, { unique: true });
schema.index({ user: 1, knowledgePoint: 1, gradedAt: -1, _id: -1 });
module.exports = mongoose.model('QuizQuestion', schema);
