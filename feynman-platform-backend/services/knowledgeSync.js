const crypto = require('node:crypto');
const mongoose = require('mongoose');
const KnowledgePoint = require('../models/KnowledgePoint');
const fields = ['title', 'content', 'contentFormat', 'status', 'reviewList'];
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const failure = (message, status, details = {}) => Object.assign(new Error(message), { status, ...details });
function publicPoint(row) {
  const point = row.toObject ? row.toObject() : { ...row };
  delete point.syncReceipts;
  point.__v ??= 0;
  return point;
}
function validateOperation(input) {
  if (!input || !uuid.test(input.operationId || '') || typeof input.pointId !== 'string' || !mongoose.isValidObjectId(input.pointId)) throw failure('同步记录标识无效', 400);
  if (input.baseRevision !== null && (!Number.isSafeInteger(input.baseRevision) || input.baseRevision < 0)) throw failure('同步版本无效', 400);
  const p = input.payload;
  if (!p || typeof p.title !== 'string' || !p.title.trim() || p.title.trim().length > 200 || typeof p.content !== 'string' || !p.content.trim() || p.content.length > 50000) throw failure('请提供有效的标题和正文', 400);
  if (!['markdown', 'html'].includes(p.contentFormat) || !['not_started', 'in_progress', 'mastered'].includes(p.status) || typeof p.reviewList !== 'boolean') throw failure('同步内容的格式或学习状态无效', 400);
  const payload = Object.fromEntries(fields.map(field => [field, field === 'title' ? p[field].trim() : p[field]]));
  const operation = { operationId: input.operationId, pointId: input.pointId.toLowerCase(), baseRevision: input.baseRevision, payload };
  operation.fingerprint = crypto.createHash('sha256').update(JSON.stringify({ pointId: operation.pointId, baseRevision: operation.baseRevision, payload })).digest('hex');
  return operation;
}
function createSyncService({ model = KnowledgePoint } = {}) {
  const read = id => model.findById(id).select('+syncReceipts');
  function replay(row, operation) {
    const receipt = row?.syncReceipts?.find(item => item.operationId === operation.operationId);
    if (!receipt) return null;
    if (receipt.fingerprint !== operation.fingerprint) throw failure('同一同步标识对应不同内容，请处理此记录', 409, { reason: 'operation_reused', remote: publicPoint(row) });
    return { point: publicPoint(row), appliedRevision: receipt.revision, replayed: true };
  }
  async function apply(owner, input) {
    const operation = validateOperation(input);
    let row = await read(operation.pointId);
    if (row && String(row.user) !== owner) throw failure('无权同步该知识点', 403);
    const cached = replay(row, operation);
    if (cached) return cached;
    if (operation.baseRevision === null) {
      if (row) throw failure('此知识点已存在，请处理版本冲突', 409, { reason: 'version', remote: publicPoint(row) });
      try {
        row = await model.create({ _id: operation.pointId, user: owner, ...operation.payload, __v: 0,
          syncReceipts: [{ operationId: operation.operationId, fingerprint: operation.fingerprint, revision: 0 }] });
        return { point: publicPoint(row), appliedRevision: 0, replayed: false };
      } catch (error) {
        if (error.code !== 11000) throw error;
        row = await read(operation.pointId);
        if (!row || String(row.user) !== owner) throw failure('此知识点标识不可用', 403);
        const result = replay(row, operation);
        if (result) return result;
        throw failure('另一份内容已经使用此标识', 409, { reason: 'version', remote: publicPoint(row) });
      }
    }
    if (!row) throw failure('此笔记已在云端删除，内容仍保留在本机', 409, { reason: 'deleted', remote: null });
    const query = { _id: operation.pointId, user: owner,
      ...(operation.baseRevision === 0 ? { $or: [{ __v: 0 }, { __v: { $exists: false } }] } : { __v: operation.baseRevision }) };
    const saved = await model.findOneAndUpdate(query, {
      $set: operation.payload, $inc: { __v: 1 },
      $push: { syncReceipts: { $each: [{ operationId: operation.operationId, fingerprint: operation.fingerprint, revision: operation.baseRevision + 1 }], $slice: -128 } },
    }, { returnDocument: 'after', runValidators: true });
    if (saved) return { point: publicPoint(saved), appliedRevision: operation.baseRevision + 1, replayed: false };
    row = await read(operation.pointId);
    if (row && String(row.user) !== owner) throw failure('无权同步该知识点', 403);
    const result = replay(row, operation);
    if (result) return result;
    throw failure('云端已有更新，请比较后选择保留的内容', 409, { reason: row ? 'version' : 'deleted', remote: row ? publicPoint(row) : null });
  }
  return { apply };
}
module.exports = { ...createSyncService(), createSyncService, validateOperation, publicPoint };
