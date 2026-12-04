let connection;
let channel;
const listeners = new Set();
export function subscribeLocalChanges(listener) {
  listeners.add(listener);
  if (!channel && typeof BroadcastChannel !== 'undefined') {
    channel = new BroadcastChannel('feynman-local-changes');
    channel.onmessage = () => listeners.forEach(callback => callback());
  }
  return () => listeners.delete(listener);
}
function notify() { listeners.forEach(callback => callback()); channel?.postMessage('changed'); }
export function requestResult(request) {
  return new Promise((resolve, reject) => { request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error); });
}
export async function database() {
  if (!connection) connection = new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') return reject(new Error('当前环境不支持本机存储，请使用新版浏览器'));
    const request = indexedDB.open('feynman-workspace-v1', 1);
    request.onupgradeneeded = () => {
      for (const name of ['notes', 'queue', 'drafts', 'leases']) {
        const store = request.result.createObjectStore(name, { keyPath: 'key' });
        store.createIndex('owner', 'owner');
      }
    };
    request.onsuccess = () => { request.result.onversionchange = () => { request.result.close(); connection = null; }; resolve(request.result); };
    request.onerror = () => { connection = null; reject(new Error('无法打开本机存储，请检查磁盘空间及浏览器存储设置')); };
    request.onblocked = () => reject(new Error('请关闭其他旧版页面后重试本机存储'));
  });
  return connection;
}
export async function transaction(names, mode, callback, announce = true) {
  const db = await database();
  const tx = db.transaction(names, mode);
  const complete = new Promise((resolve, reject) => { tx.oncomplete = resolve; tx.onabort = () => reject(tx.error || new Error('本机保存被中断')); tx.onerror = () => {}; });
  const stores = Object.fromEntries(names.map(name => [name, tx.objectStore(name)]));
  let result;
  try { result = await callback(stores); }
  catch (error) { try { tx.abort(); } catch {} await complete.catch(() => {}); throw error; }
  await complete;
  if (mode === 'readwrite' && announce) notify();
  return result;
}
export const ownerRows = (store, owner) => requestResult(store.index('owner').getAll(owner));
export async function localState(owner) {
  if (!owner) return { notes: [], queue: [], drafts: [] };
  return transaction(['notes', 'queue', 'drafts'], 'readonly', async stores => ({
    notes: await ownerRows(stores.notes, owner), queue: await ownerRows(stores.queue, owner), drafts: await ownerRows(stores.drafts, owner),
  }));
}
