import api from '../api/axios.js';
import { transaction, requestResult, ownerRows, localState } from './database.js';
import { noteFields, newPointId } from './syncCore.js';
const key = (owner, id) => `${owner}:${id}`;
const visible = row => ({ ...row.point, localState: row.state, localUpdatedAt: row.localUpdatedAt });
const networkFailure = error => !error.response || error.response.status >= 500;
export async function cachedNote(owner, id) {
  if (!owner) return null;
  return transaction(['notes'], 'readonly', async ({ notes }) => { const row = await requestResult(notes.get(key(owner, id))); return row ? visible(row) : null; });
}
export async function cachedNotes(owner) { return (await localState(owner)).notes.map(visible); }
export async function rememberRemote(owner, points, reconcile = false) {
  if (!owner) return points;
  await transaction(['notes'], 'readwrite', async ({ notes }) => {
    const existing = await ownerRows(notes, owner), remoteIds = new Set(points.map(point => point._id));
    for (const point of points) {
      const row = existing.find(item => item.point._id === point._id);
      if (!row || row.state === 'synced') notes.put({ key: key(owner, point._id), owner, point: { ...point, __v: point.__v ?? 0 }, state: 'synced', serverKnown: true, localUpdatedAt: point.updatedAt });
    }
    if (reconcile) for (const row of existing) if (row.state === 'synced' && !remoteIds.has(row.point._id)) notes.delete(row.key);
  });
  return points;
}
export async function listNotes(owner) {
  if (owner && !navigator.onLine) {
    const rows = await cachedNotes(owner);
    if (!rows.length) throw new Error('本机还没有笔记，请联网下载或新建一篇离线笔记');
    return rows;
  }
  try {
    const { data } = await api.get('/knowledge-points', { timeout: 10000 });
    await rememberRemote(owner, data, true);
    return owner ? cachedNotes(owner) : data;
  } catch (error) {
    if (!owner || !networkFailure(error)) throw error;
    const rows = await cachedNotes(owner);
    if (!rows.length) throw new Error('没有可用的本机笔记，请联网后先下载知识库');
    return rows;
  }
}
export async function loadNote(owner, id) {
  const cached = await cachedNote(owner, id);
  if (owner && !navigator.onLine) {
    if (cached) return cached;
    throw new Error('这篇笔记尚未下载到本机，请联网后打开一次');
  }
  if (cached && cached.localState !== 'synced') return cached;
  try {
    const { data } = await api.get(`/knowledge-points/${id}`, { timeout: 10000 });
    await rememberRemote(owner, [data]); return owner ? cachedNote(owner, id) : data;
  } catch (error) { if (cached && networkFailure(error)) return cached; throw error; }
}
export async function draft(owner, editorId) {
  if (!owner) return null;
  return transaction(['drafts'], 'readonly', ({ drafts }) => requestResult(drafts.get(key(owner, editorId))));
}
export async function saveDraft(owner, editorId, value) {
  if (!owner) return;
  await transaction(['drafts'], 'readwrite', ({ drafts }) => { drafts.put({ ...value, key: key(owner, editorId), owner, updatedAt: new Date().toISOString() }); });
}
export async function queueNote(owner, pointId, payload, { baseline, editorId } = {}) {
  if (!owner) {
    const { data } = pointId ? await api.put(`/knowledge-points/${pointId}`, payload) : await api.post('/knowledge-points', payload);
    return data;
  }
  const id = pointId || newPointId(), now = new Date().toISOString();
  return transaction(['notes', 'queue', 'drafts'], 'readwrite', async ({ notes, queue, drafts }) => {
    const row = await requestResult(notes.get(key(owner, id)));
    if (row && ['conflict', 'blocked'].includes(row.state)) throw new Error('这篇笔记有同步冲突，请先到同步中心处理');
    const pending = (await ownerRows(queue, owner)).filter(operation => operation.pointId === id);
    const previous = pending.find(operation => !pending.some(other => other.dependsOn === operation.operationId));
    const serverKnown = row?.serverKnown || Boolean(baseline?._id && baseline.localState !== 'pending');
    let baseRevision = serverKnown ? (baseline?.__v ?? row?.point.__v ?? 0) : null;
    // 自己的提交已同步但正文没有变化时，可以跟进新版本；其他修改仍会触发冲突。
    if (row?.serverKnown && baseline && JSON.stringify(noteFields(baseline)) === JSON.stringify(noteFields(row.point))) baseRevision = row.point.__v ?? 0;
    const operationId = crypto.randomUUID();
    const operation = { key: key(owner, operationId), owner, operationId, pointId: id, payload: noteFields(payload), baseRevision,
      dependsOn: previous?.operationId || null, state: 'pending', attempts: 0, nextAttemptAt: 0, createdAt: Date.now() };
    queue.put(operation);
    const point = { ...(row?.point || {}), _id: id, ...noteFields(payload), __v: row?.point.__v ?? baseline?.__v ?? 0, createdAt: row?.point.createdAt || now, updatedAt: now };
    notes.put({ key: key(owner, id), owner, point, state: 'pending', serverKnown, localUpdatedAt: now });
    if (editorId) drafts.delete(key(owner, editorId));
    return { ...point, localState: 'pending' };
  });
}
export async function removeNote(owner, id) {
  const row = await cachedNote(owner, id);
  if (!navigator.onLine || (row && row.localState !== 'synced')) throw new Error('请先联网并完成同步，再删除笔记');
  await api.delete(`/knowledge-points/${id}`);
  if (owner) await transaction(['notes', 'drafts'], 'readwrite', ({ notes, drafts }) => { notes.delete(key(owner, id)); drafts.delete(key(owner, id)); });
}
export async function resolveConflict(owner, id, choice) {
  return transaction(['notes', 'queue'], 'readwrite', async ({ notes, queue }) => {
    const row = await requestResult(notes.get(key(owner, id)));
    if (!row || !['conflict', 'blocked'].includes(row.state)) return;
    const operations = (await ownerRows(queue, owner)).filter(item => item.pointId === id);
    for (const operation of operations) queue.delete(operation.key);
    if (choice === 'remote') {
      if (row.remote) notes.put({ key: row.key, owner, point: row.remote, state: 'synced', serverKnown: true, localUpdatedAt: row.remote.updatedAt });
      else notes.delete(row.key);
      return;
    }
    const duplicate = choice === 'duplicate', newId = duplicate ? newPointId() : id;
    const operationId = crypto.randomUUID();
    if (!duplicate && !row.remote) throw new Error('云端笔记已删除，请将本机内容另存为新笔记');
    const payload = noteFields(row.point);
    if (duplicate) payload.title = `${payload.title.slice(0, 185)}（本机副本）`;
    const newRow = { key: key(owner, newId), owner, point: { ...row.point, ...payload, _id: newId, __v: duplicate ? 0 : row.remote.__v ?? 0 }, state: 'pending', serverKnown: !duplicate, localUpdatedAt: new Date().toISOString() };
    if (duplicate) {
      if (row.remote) notes.put({ key: row.key, owner, point: row.remote, state: 'synced', serverKnown: true, localUpdatedAt: row.remote.updatedAt });
      else notes.delete(row.key);
    }
    notes.put(newRow);
    queue.put({ key: key(owner, operationId), owner, operationId, pointId: newId, payload, baseRevision: duplicate ? null : row.remote.__v ?? 0,
      dependsOn: null, state: 'pending', attempts: 0, nextAttemptAt: 0, createdAt: Date.now() });
    return newId;
  });
}
export async function clearLocal(owner) {
  await transaction(['notes', 'queue', 'drafts'], 'readwrite', async stores => {
    const operations = await ownerRows(stores.queue, owner);
    if (operations.length) throw new Error('仍有待同步内容，请先同步或处理冲突');
    for (const name of ['notes', 'drafts']) for (const row of await ownerRows(stores[name], owner)) stores[name].delete(row.key);
  });
}
