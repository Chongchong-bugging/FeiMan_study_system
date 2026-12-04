import api from '../api/axios.js';
import { transaction, requestResult, ownerRows, localState, subscribeLocalChanges } from './database.js';
import { eligibleOperation, retryable, retryDelay } from './syncCore.js';

async function lease(owner, holder, release = false) {
  return transaction(['leases'], 'readwrite', async ({ leases }) => {
    const key = `sync:${owner}`, current = await requestResult(leases.get(key));
    if (release) { if (current?.holder === holder) leases.delete(key); return true; }
    if (current && current.holder !== holder && current.expires > Date.now()) return false;
    leases.put({ key, owner, holder, expires: Date.now() + 30000 }); return true;
  }, false);
}
async function acknowledge(owner, operation, result) {
  await transaction(['notes', 'queue'], 'readwrite', async ({ notes, queue }) => {
    if (!await requestResult(queue.get(operation.key))) return;
    const row = await requestResult(notes.get(`${owner}:${operation.pointId}`));
    const pending = (await ownerRows(queue, owner)).filter(item => item.pointId === operation.pointId && item.operationId !== operation.operationId);
    queue.delete(operation.key);
    for (const item of pending) if (item.dependsOn === operation.operationId) queue.put({ ...item, dependsOn: null, baseRevision: result.appliedRevision });
    if (!row) return;
    notes.put({ ...row, serverKnown: true, state: pending.length ? 'pending' : 'synced',
      point: pending.length ? { ...row.point, __v: result.appliedRevision } : result.point });
  });
}
async function failed(owner, operation, error) {
  await transaction(['notes', 'queue'], 'readwrite', async ({ notes, queue }) => {
    const latest = await requestResult(queue.get(operation.key));
    if (!latest) return;
    if (error.response?.status === 401) return;
    if (retryable(error)) {
      queue.put({ ...latest, nextAttemptAt: Date.now() + retryDelay(latest.attempts), error: error.response?.data?.msg || '连接中断，稍后自动重试' }); return;
    }
    const state = error.response?.status === 409 ? 'conflict' : 'blocked';
    const rows = (await ownerRows(queue, owner)).filter(item => item.pointId === operation.pointId);
    const message = error.response?.data?.msg || '同步被拒绝，请保留本机副本并检查内容';
    for (const item of rows) queue.put({ ...item, state, error: message });
    const row = await requestResult(notes.get(`${owner}:${operation.pointId}`));
    if (row) notes.put({ ...row, state, error: message, remote: error.response?.data?.remote || null });
  });
}
export function startSynchronization({ owner, token, onState = () => {} }) {
  const holder = crypto.randomUUID();
  let stopped = false, running = false, timer, requestController;
  function schedule(delay = 100) { if (stopped || running) return; clearTimeout(timer); timer = setTimeout(run, delay); }
  async function run() {
    if (stopped || running || !navigator.onLine) return;
    running = true;
    try {
      if (!await lease(owner, holder)) return;
      onState('syncing');
      for (let count = 0; count < 20 && !stopped && navigator.onLine; count++) {
        const operation = eligibleOperation((await localState(owner)).queue);
        if (!operation) break;
        if (!await lease(owner, holder)) break;
        const exists = await transaction(['queue'], 'readwrite', async ({ queue }) => {
          const current = await requestResult(queue.get(operation.key));
          if (!current || current.state !== 'pending' || current.baseRevision !== operation.baseRevision) return false;
          queue.put({ ...current, attempts: current.attempts + 1 }); return true;
        });
        if (!exists) continue;
        requestController = new AbortController();
        try {
          const { data } = await api.put('/sync/operations', {
            operationId: operation.operationId, pointId: operation.pointId, baseRevision: operation.baseRevision, payload: operation.payload,
          }, { headers: { Authorization: `Bearer ${token}` }, signal: requestController.signal, timeout: 15000 });
          await acknowledge(owner, operation, data);
        } catch (error) {
          if (!stopped) await failed(owner, operation, error);
          if (error.response?.status === 401 || stopped) break;
        }
      }
      onState('idle');
    } catch (error) { onState('storage-error', error.message); }
    finally {
      await lease(owner, holder, true).catch(() => {});
      running = false;
      if (!stopped) {
        const { queue } = await localState(owner).catch(() => ({ queue: [] }));
        const pending = queue.filter(item => item.state === 'pending');
        if (pending.length && navigator.onLine) schedule(Math.max(500, Math.min(...pending.map(item => (item.nextAttemptAt || 0) - Date.now()))));
      }
    }
  }
  const unsubscribe = subscribeLocalChanges(() => schedule());
  const online = () => schedule(0);
  window.addEventListener('online', online);
  schedule(0);
  return { sync: () => schedule(0), stop: () => { stopped = true; clearTimeout(timer); requestController?.abort(); unsubscribe(); window.removeEventListener('online', online); } };
}
