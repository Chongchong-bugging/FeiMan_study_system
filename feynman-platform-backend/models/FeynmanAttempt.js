const mongoose = require('mongoose');

const schema = new mongoose.Schema({
  user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  knowledgePoint: { type: mongoose.Schema.Types.ObjectId, ref: 'KnowledgePoint', required: true },
  transcribedText: { type: String, required: true, trim: true, maxlength: 10000 },
  duration: { type: Number, min: 0, max: 60, default: null },
  evaluationId: { type: mongoose.Schema.Types.ObjectId, ref: 'FeynmanEvaluation', default: null },
  aiFeedback: { type: require('./feedbackSchema'), default: undefined },
  clientRequestId: { type: String, required: true }
}, { timestamps: true });
schema.index({ user: 1, clientRequestId: 1 }, { unique: true });
schema.index({ user: 1, knowledgePoint: 1, createdAt: -1, _id: -1 });
module.exports = mongoose.model('FeynmanAttempt', schema);
