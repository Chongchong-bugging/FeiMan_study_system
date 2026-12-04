const mongoose = require('mongoose');
const feedbackSchema = require('./feedbackSchema');
const schema = new mongoose.Schema({
  user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  knowledgePoint: { type: mongoose.Schema.Types.ObjectId, ref: 'KnowledgePoint', required: true },
  originalContent: { type: String, required: true, maxlength: 50000 },
  transcribedText: { type: String, required: true, maxlength: 10000 },
  clientRequestId: { type: String, required: true },
  feedback: { type: feedbackSchema, required: true },
  workflowApplied: { type: Boolean, default: false }
}, { timestamps: true });
schema.index({ user: 1, clientRequestId: 1 }, { unique: true });
module.exports = mongoose.model('FeynmanEvaluation', schema);
