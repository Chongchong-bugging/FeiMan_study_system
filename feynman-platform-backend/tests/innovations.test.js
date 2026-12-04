const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { memoryModel } = require('../test-support/memoryModel');
const { createSyncService, validateOperation } = require('../services/knowledgeSync');
const { createTrainingService, parseReport, sourcesFor } = require('../services/training');
const owner = '1234567890abcdef12345678', other = '1234567890abcdef12345679', pointId = 'abcdef1234567890abcdef12';
const payload = { title: '事件循环', content: '同步任务执行完毕后，先执行微任务，再执行宏任务。Promise 回调属于微任务。', contentFormat: 'markdown', status: 'in_progress', reviewList: false };
const operation = (changes = {}) => ({ pointId, operationId: randomUUID(), baseRevision: null, payload, ...changes });
test('sync create replay is idempotent and receipts stay private', async () => {
  const model = memoryModel(), sync = createSyncService({ model }), input = operation();
  const first = await sync.apply(owner, input), second = await sync.apply(owner, input);
  assert.equal(first.replayed, false); assert.equal(second.replayed, true); assert.equal(model.rows.size, 1); assert.equal(second.point.__v, 0); assert.equal(second.point.syncReceipts, undefined);
});
test('sync simultaneous create accepts only one mutation', async () => {
  const model = memoryModel(), sync = createSyncService({ model }), input = operation();
  const values = await Promise.all([sync.apply(owner, input), sync.apply(owner, input)]);
  assert.equal(values.filter(value => !value.replayed).length, 1); assert.equal(model.rows.size, 1);
});
test('sync simultaneous edits compare versions atomically', async () => {
  const model = memoryModel(), sync = createSyncService({ model }); await sync.apply(owner, operation());
  const values = await Promise.allSettled([sync.apply(owner, operation({ baseRevision: 0 })), sync.apply(owner, operation({ baseRevision: 0, payload: { ...payload, title: '另一份修改' } }))]);
  assert.equal(values.filter(value => value.status === 'fulfilled').length, 1);
  const conflict = values.find(value => value.status === 'rejected').reason;
  assert.equal(conflict.status, 409); assert.equal(conflict.remote.__v, 1);
});
test('sync update retry returns committed revision even after later edit', async () => {
  const model = memoryModel(), sync = createSyncService({ model }); await sync.apply(owner, operation());
  const input = operation({ baseRevision: 0 }); await sync.apply(owner, input);
  await sync.apply(owner, operation({ baseRevision: 1, payload: { ...payload, title: '新标题' } }));
  const replay = await sync.apply(owner, input); assert.equal(replay.appliedRevision, 1); assert.equal(replay.point.__v, 2);
});
test('sync refuses request identifier reuse with changed payload', async () => {
  const sync = createSyncService({ model: memoryModel() }), input = operation(); await sync.apply(owner, input);
  await assert.rejects(sync.apply(owner, { ...input, payload: { ...payload, title: '改变请求' } }), error => error.status === 409 && error.reason === 'operation_reused');
});
test('sync refuses cross-user mutation without leaking remote', async () => {
  const sync = createSyncService({ model: memoryModel() }); await sync.apply(owner, operation());
  await assert.rejects(sync.apply(other, operation({ baseRevision: 0 })), error => error.status === 403 && !error.remote);
});
test('deleted note conflicts instead of being recreated', async () => {
  const sync = createSyncService({ model: memoryModel() });
  await assert.rejects(sync.apply(owner, operation({ baseRevision: 3 })), error => error.status === 409 && error.reason === 'deleted' && error.remote === null);
});
test('sync validates snapshot and strips ownership injection', () => {
  assert.throws(() => validateOperation(operation({ baseRevision: -1 })), { status: 400 });
  assert.throws(() => validateOperation(operation({ payload: { ...payload, title: '' } })), { status: 400 });
  assert.equal(validateOperation(operation({ payload: { ...payload, user: other } })).payload.user, undefined);
});
async function fixture(overrides = {}) {
  const points = memoryModel(), sessions = memoryModel({ defaults: { turns: [], version: 0, status: 'active', lease: null, report: null }, unique: [['user', 'clientRequestId']] });
  await points.create({ _id: pointId, user: owner, __v: 0, ...payload });
  let calls = 0;
  const service = createTrainingService({ points, sessions,
    chatStream: async function* () { calls++; yield '能解释为什么'; yield '微任务先执行吗？[1]'; },
    chat: async () => { calls++; return JSON.stringify({ summary: '需要解释执行顺序。', strengths: ['指出了任务类型'], gaps: [{ issue: '缺少执行顺序的原因', sourceNumber: 1, quote: '先执行微任务', suggestion: '用执行栈和队列画出顺序' }], nextPractice: ['给出 Promise 与定时器的输出顺序'] }); }, ...overrides });
  const input = { knowledgePointId: pointId, maxRounds: 3, clientRequestId: randomUUID() };
  const session = await service.create(owner, input);
  return { service, session, sessions, points, input, calls: () => calls };
}
const answer = version => ({ requestId: randomUUID(), version, answer: 'Promise 回调是微任务，因此先执行。', finish: false });
test('training creation is idempotent, ownership scoped and snapshot frozen', async () => {
  const f = await fixture(); assert.equal((await f.service.create(owner, f.input))._id, f.session._id);
  assert.equal(f.sessions.rows.size, 1);
  f.points.rows.get(pointId).content = '后续修改';
  assert.equal((await f.service.get(owner, f.session._id)).snapshot.content, payload.content);
  await assert.rejects(f.service.create(other, { ...f.input, clientRequestId: randomUUID() }), { status: 404 });
  await assert.rejects(f.service.get(other, f.session._id), { status: 404 });
});
test('training streams real deltas and persists a turn before done', async () => {
  const f = await fixture(), events = [];
  const result = await f.service.turn(owner, f.session._id, answer(0), { emit: (event, data) => events.push({ event, data }) });
  assert.equal(result.version, 1); assert.equal(result.turns.length, 1); assert.equal(result.turns[0].assistant, '能解释为什么微任务先执行吗？[1]');
  assert.deepEqual(events.map(item => item.event), ['sources', 'delta', 'delta', 'done']);
  assert.equal(result.turns[0].fingerprint, undefined); assert.equal(result.lease, undefined);
});
test('training response loss can replay without another model call', async () => {
  const f = await fixture(), input = answer(0); await f.service.turn(owner, f.session._id, input);
  const calls = f.calls(); let replayed;
  await f.service.turn(owner, f.session._id, input, { emit: (event, data) => { replayed = data.replayed; } });
  assert.equal(replayed, true); assert.equal(f.calls(), calls);
  await assert.rejects(f.service.turn(owner, f.session._id, { ...input, answer: '不同回答' }), { status: 409 });
});
test('training version check and leases reject concurrent answers', async () => {
  let unblock, entered; const gate = new Promise(resolve => { unblock = resolve; }), start = new Promise(resolve => { entered = resolve; });
  const f = await fixture({ chatStream: async function* () { entered(); await gate; yield '请举一个例子。[1]'; } });
  const first = f.service.turn(owner, f.session._id, answer(0)); await start;
  await assert.rejects(f.service.turn(owner, f.session._id, answer(0)), { status: 409 }); unblock(); await first;
  await assert.rejects(f.service.turn(owner, f.session._id, answer(0)), { status: 409 });
});
test('training cancellation releases lease and preserves previous version', async () => {
  const controller = new AbortController();
  const f = await fixture({ chatStream: async function* () { yield '半句'; controller.abort(new Error('cancelled')); yield '余下内容'; } });
  await assert.rejects(f.service.turn(owner, f.session._id, answer(0), { signal: controller.signal }), /cancelled/);
  const row = f.sessions.rows.get(f.session._id); assert.equal(row.lease, null); assert.equal(row.version, 0); assert.equal(row.turns.length, 0);
});
test('training third round produces grounded report without changing mastery', async () => {
  const f = await fixture(); for (let version = 0; version < 3; version++) await f.service.turn(owner, f.session._id, answer(version));
  const row = await f.service.get(owner, f.session._id); assert.equal(row.status, 'completed'); assert.equal(row.version, 3); assert.equal(row.report.gaps[0].quote, '先执行微任务');
  assert.equal(f.points.rows.get(pointId).status, 'in_progress'); assert.equal(f.calls(), 3);
  await assert.rejects(f.service.turn(owner, f.session._id, answer(3)), { status: 409 });
});
test('training allows explicitly finishing after first answer', async () => {
  const f = await fixture(), result = await f.service.turn(owner, f.session._id, { ...answer(0), finish: true });
  assert.equal(result.status, 'completed'); assert.equal(result.turns.length, 1);
});
test('invalid generated citations cannot persist a turn', async () => {
  const f = await fixture({ chatStream: async function* () { yield '请解释原因。[99]'; } });
  await assert.rejects(f.service.turn(owner, f.session._id, answer(0)), { status: 502 }); assert.equal(f.sessions.rows.get(f.session._id).version, 0);
});
test('report validates verbatim quotations and source numbers', () => {
  const report = { summary: '总结', strengths: [], gaps: [{ issue: '缺口', sourceNumber: 1, quote: '凭空捏造', suggestion: '练习' }], nextPractice: [] };
  assert.throws(() => parseReport(JSON.stringify(report), [{ number: 1, pageContent: payload.content }]), { status: 502 });
  report.gaps[0].quote = '先执行微任务'; assert.equal(parseReport(JSON.stringify(report), [{ number: 1, pageContent: payload.content }]).gaps.length, 1);
  report.gaps[0].sourceNumber = 8; assert.throws(() => parseReport(JSON.stringify(report), [{ number: 1, pageContent: payload.content }]), { status: 502 });
});
test('source offsets point to actual snapshot text', async () => {
  const { session } = await fixture(); for (const source of sourcesFor(session, 'Promise')) assert.equal(session.snapshot.content.slice(source.start, source.end), source.pageContent);
});
