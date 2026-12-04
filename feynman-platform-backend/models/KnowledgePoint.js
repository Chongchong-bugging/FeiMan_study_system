const mongoose = require('mongoose');

const KnowledgePointSchema = new mongoose.Schema({
  user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  title: { type: String, required: true, trim: true, maxlength: 200 },
  content: { type: String, required: true, maxlength: 50000 },
  contentFormat: { type: String, enum: ['markdown', 'html'], default: 'markdown' },
  status: { type: String, enum: ['not_started', 'in_progress', 'mastered'], default: 'not_started' },
  reviewList: { type: Boolean, default: false },
  syncReceipts: { type: [{ operationId: String, fingerprint: String, revision: Number, _id: false }], default: [], select: false }
}, { timestamps: true, optimisticConcurrency: true,
  toJSON: { transform: (_doc, value) => { delete value.syncReceipts; return value; } },
  toObject: { transform: (_doc, value) => { delete value.syncReceipts; return value; } }
});

// 测评、评价等查询式更新同样推进版本，离线提交不能覆盖这些更新。
KnowledgePointSchema.pre(['updateOne', 'updateMany', 'findOneAndUpdate'], function () {
  const update = this.getUpdate();
  if (update && !Array.isArray(update) && !Object.hasOwn(update.$inc || {}, '__v')) {
    this.setUpdate({ ...update, $inc: { ...update.$inc, __v: 1 } });
  }
});

// 与第九次课保持一致，覆盖当前用户知识点列表的筛选与排序。
KnowledgePointSchema.index({ user: 1, createdAt: -1 });
module.exports = mongoose.model('KnowledgePoint', KnowledgePointSchema);
