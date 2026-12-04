const test = require('node:test');
const assert = require('node:assert/strict');
const Point = require('../models/KnowledgePoint');
test('real Mongoose middleware advances query revisions and hides sync receipts', async t => {
  const updates = [];
  t.mock.method(Point.collection, 'findOneAndUpdate', async (filter, update, options) => {
    updates.push({ filter, update, options });
    return { _id: filter._id, user: filter.user, title: '笔记', content: '正文', __v: 3, syncReceipts: [{ operationId: 'private' }] };
  });
  const filter = { _id: 'abcdef1234567890abcdef12', user: '1234567890abcdef12345678' };
  const result = await Point.findOneAndUpdate(filter, { $set: { reviewList: true } }, { returnDocument: 'after' });
  assert.equal(updates[0].update.$inc.__v, 1); assert.equal(result.toJSON().syncReceipts, undefined);
  await Point.findOneAndUpdate({ ...filter, __v: 2 }, { $set: { title: '新版' }, $inc: { __v: 1 } }, { returnDocument: 'after' });
  assert.equal(updates[1].filter.__v, 2); assert.equal(updates[1].update.$inc.__v, 1);
  assert.equal(Point.schema.options.optimisticConcurrency, true);
});
