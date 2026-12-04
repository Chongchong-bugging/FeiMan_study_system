import test from 'node:test';
import assert from 'node:assert/strict';
import { eligibleOperation, newPointId, retryable, retryDelay, tokenOwner } from '../src/offline/syncCore.js';
test('offline token partition rejects malformed or missing owners', () => {
  const token = `x.${btoa(JSON.stringify({ user: { id: '1234567890abcdef12345678' } }))}.x`;
  assert.equal(tokenOwner(token), '1234567890abcdef12345678'); assert.equal(tokenOwner('bad'), null);
});
test('offline ids are Mongo compatible and random', () => { const ids = new Set(Array.from({ length: 100 }, newPointId)); assert.equal(ids.size, 100); for (const id of ids) assert.match(id, /^[0-9a-f]{24}$/); });
test('queue dependencies prevent later edits preceding creation', () => {
  const first = { operationId: 'a', state: 'pending', createdAt: 1, nextAttemptAt: 0 }, second = { operationId: 'b', state: 'pending', createdAt: 2, dependsOn: 'a' };
  assert.equal(eligibleOperation([second, first], 10), first); assert.equal(eligibleOperation([second], 10), second);
  assert.equal(eligibleOperation([{ ...first, state: 'conflict' }, second], 10), undefined);
});
test('retry uses bounded exponential backoff and excludes permanent rejection', () => {
  assert.equal(retryDelay(1), 1000); assert.equal(retryDelay(100), 30000);
  for (const status of [408, 429, 500, 503]) assert.equal(retryable({ response: { status } }), true);
  for (const status of [400, 401, 403, 409]) assert.equal(retryable({ response: { status } }), false);
  assert.equal(retryable(new Error('offline')), true);
});
test('retry timestamp suppresses premature submission', () => { assert.equal(eligibleOperation([{ operationId: 'a', state: 'pending', createdAt: 1, nextAttemptAt: 100 }], 50), undefined); });
