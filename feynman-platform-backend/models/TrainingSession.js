const mongoose = require('mongoose');
const schema = new mongoose.Schema({
  user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  knowledgePoint: { type: mongoose.Schema.Types.ObjectId, ref: 'KnowledgePoint', required: true },
  clientRequestId: { type: String, required: true },
  snapshot: { title: String, content: String, revision: Number },
  maxRounds: { type: Number, enum: [3, 5], required: true },
  question: { type: String, required: true },
  turns: { type: [mongoose.Schema.Types.Mixed], default: [] },
  report: { type: mongoose.Schema.Types.Mixed, default: null },
  status: { type: String, enum: ['active', 'completed'], default: 'active' },
  version: { type: Number, default: 0 },
  lease: { type: mongoose.Schema.Types.Mixed, default: null, select: false },
}, { timestamps: true });
schema.index({ user: 1, clientRequestId: 1 }, { unique: true });
schema.index({ user: 1, knowledgePoint: 1, updatedAt: -1 });
module.exports = mongoose.model('TrainingSession', schema);
