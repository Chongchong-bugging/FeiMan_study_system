const fs = require('node:fs/promises');
const path = require('node:path');
const { createHash, randomUUID } = require('node:crypto');
const embeddings = require('./embeddings');
const { splitText } = require('./textSplitter');
const { serviceError } = require('./deepseek');

function contentHash(point) {
  return createHash('sha256').update(JSON.stringify([point.title, point.content, point.contentFormat || 'markdown'])).digest('hex');
}
function cosineSimilarity(a, b) {
  if (a.length !== b.length || !a.length) throw serviceError('向量维度不一致，请重新索引', 409);
  let dot = 0, aa = 0, bb = 0;
  for (let i = 0; i < a.length; i++) { dot += a[i] * b[i]; aa += a[i] ** 2; bb += b[i] ** 2; }
  return aa && bb ? Math.max(-1, Math.min(1, dot / Math.sqrt(aa * bb))) : 0;
}
function createVectorStore({ directory = process.env.RAG_STORE_PATH || path.join(__dirname, '../vector_store'), provider = embeddings, retryDelays = [1000, 3000] } = {}) {
  const writes = new Map();
  const active = new Set();
  let jobs = Promise.resolve();
  function storePath(owner) {
    if (!/^[a-f\d]{24}$/i.test(String(owner))) throw serviceError('用户 ID 无效', 400);
    return path.join(directory, String(owner), 'store.json');
  }
  async function rawRead(owner) {
    try {
      const value = JSON.parse(await fs.readFile(storePath(owner), 'utf8'));
      if (value.version !== 1 || value.owner !== String(owner) || !Array.isArray(value.documents) || !value.documents.every(d => typeof d.id === 'string' && Array.isArray(d.chunks))) throw new Error('corrupt');
      return value;
    } catch (err) {
      if (err.code === 'ENOENT') return { version: 1, owner: String(owner), documents: [] };
      if (err.status) throw err;
      throw serviceError('本地向量库无法读取，请检查文件完整性与目录权限；原文件已保留', 503);
    }
  }
  async function read(owner) { await writes.get(String(owner)); return rawRead(owner); }
  function mutate(owner, callback) {
    owner = String(owner);
    const task = (writes.get(owner) || Promise.resolve()).then(async () => {
      const store = await rawRead(owner), result = await callback(store);
      const file = storePath(owner), temporary = `${file}.${randomUUID()}.tmp`;
      try {
        await fs.mkdir(path.dirname(file), { recursive: true });
        await fs.writeFile(temporary, JSON.stringify(store), 'utf8');
        await fs.rename(temporary, file);
      } catch {
        await fs.unlink(temporary).catch(() => {});
        throw serviceError('本地向量库保存失败，请检查磁盘空间与目录权限', 503);
      }
      return result;
    });
    const tail = task.catch(() => {});
    writes.set(owner, tail);
    tail.then(() => { if (writes.get(owner) === tail) writes.delete(owner); });
    return task;
  }
  function publicStatus(doc, currentPoint) {
    if (!doc) return { knowledgePointId: String(currentPoint._id), title: currentPoint.title, state: 'not_indexed', chunkCount: 0, recoverable: true, message: '已有笔记尚未整理，进入知识库后会自动补齐分块' };
    const config = provider.status();
    const stale = (currentPoint && doc.hash !== contentHash(currentPoint)) || (doc.state === 'ready' && config.configured && doc.signature !== config.signature);
    const interrupted = ['queued', 'indexing', 'retrying'].includes(doc.state) && !active.has(doc.revision);
    const state = stale ? 'stale' : interrupted ? 'interrupted' : doc.state;
    const recoverable = stale || interrupted || (state === 'pending_configuration' && config.configured) || (state === 'failed' && doc.stage !== 'preparation' && !config.configured);
    return { knowledgePointId: doc.id, title: doc.title, state, chunkCount: doc.chunks.length, dimension: doc.dimension || 0, updatedAt: doc.updatedAt, recoverable, attempt: doc.attempt || 0, nextRetryAt: doc.nextRetryAt || null, errorCode: doc.errorCode || null, message: stale ? '内容或 Embedding 模型已变化，将自动更新索引' : interrupted ? '上次任务被服务重启中断，将自动恢复' : doc.message };
  }
  async function getStatus(point) {
    const store = await read(String(point.user));
    return publicStatus(store.documents.find(d => d.id === String(point._id)), point);
  }
  async function upsert(point, { force = false } = {}) {
    const owner = String(point.user), id = String(point._id), hash = contentHash(point), config = provider.status();
    let chunks = [], preparationError;
    try { chunks = splitText(point.content, { contentFormat: point.contentFormat || 'markdown', metadata: { knowledgePointId: id, userId: owner, title: point.title } }).chunks; }
    catch (err) { preparationError = err; }
    const revision = randomUUID();
    const result = await mutate(owner, store => {
      const previous = store.documents.find(d => d.id === id);
      if (previous?.hash === hash) {
        // 同一篇正文的重复同步 / 重试共享正在执行的任务，避免重复调用模型。
        if (previous.signature === config.signature && active.has(previous.revision)) return { skipped: true, index: publicStatus(previous, point) };
        if (!force && ((previous.state === 'ready' && (!config.configured || previous.signature === config.signature)) || (previous.state === 'pending_configuration' && !config.configured))) return { skipped: true, index: publicStatus(previous, point) };
      }
      const doc = { id, title: point.title, hash, revision, signature: config.signature || null, stage: preparationError ? 'preparation' : 'embedding', state: preparationError ? 'failed' : config.configured ? 'queued' : 'pending_configuration', message: preparationError ? (preparationError.status ? preparationError.message : '正文无法分块，请检查内容后重试') : config.configured ? '已加入向量化队列' : config.message, errorCode: preparationError ? 'invalid_content' : null, updatedAt: new Date().toISOString(), chunks };
      if (!preparationError && config.configured) active.add(revision);
      store.documents = store.documents.filter(d => d.id !== id); store.documents.push(doc);
      return { skipped: false, index: publicStatus(doc, point) };
    }).catch(err => { active.delete(revision); throw err; });
    if (!result.skipped && !preparationError && config.configured) {
      jobs = jobs.then(async () => {
        for (let attempt = 0; attempt <= retryDelays.length; attempt++) {
          const currentConfig = provider.status();
          const stored = (await read(owner)).documents.find(d => d.id === id);
          if (stored?.revision !== revision) return;
          if (!currentConfig.configured || currentConfig.signature !== config.signature) {
            await mutate(owner, store => {
              const doc = store.documents.find(d => d.id === id);
              if (doc?.revision !== revision) return;
              doc.state = currentConfig.configured ? 'stale' : 'pending_configuration';
              doc.message = currentConfig.configured ? 'Embedding 模型已变化，将自动更新索引' : currentConfig.message;
              doc.nextRetryAt = null;
            });
            return;
          }
          await mutate(owner, store => {
            const doc = store.documents.find(d => d.id === id);
            if (doc?.revision === revision) { doc.state = 'indexing'; doc.message = '正在生成文本向量'; doc.attempt = attempt + 1; doc.nextRetryAt = null; }
          });
          try {
            const output = await provider.embedDocuments(chunks.map(c => c.pageContent));
            const vectors = embeddings.validateVectors(output.vectors.map((embedding, index) => ({ embedding, index })), chunks.length);
            if (output.signature !== config.signature) throw serviceError('向量化期间模型配置发生变化，请重新索引', 409);
            const committed = await mutate(owner, store => {
              const doc = store.documents.find(d => d.id === id);
              // 更新 / 删除与后台请求交错时，不允许旧任务覆盖新正文或复活已删除的知识点。
              if (doc?.revision !== revision) return false;
              doc.state = 'ready'; doc.message = '文本向量已保存'; doc.dimension = vectors[0].length;
              doc.errorCode = null; doc.nextRetryAt = null;
              doc.chunks = chunks.map((chunk, index) => ({ ...chunk, vector: vectors[index] }));
              doc.updatedAt = new Date().toISOString();
              return true;
            });
            if (committed) console.log(`[RAG] 知识点 ${id} 已完成 ${chunks.length} 个文本块的向量化`);
            return;
          } catch (err) {
            const available = provider.status().configured;
            const retry = available && err.retryable === true && attempt < retryDelays.length;
            const committed = await mutate(owner, store => {
              const doc = store.documents.find(d => d.id === id);
              if (doc?.revision !== revision) return false;
              doc.state = !available ? 'pending_configuration' : retry ? 'retrying' : 'failed';
              doc.errorCode = err.code || 'embedding_failed';
              const reason = err.status ? err.message : '向量化失败，请稍后重试';
              doc.message = !available ? provider.status().message : retry ? `${reason}；正在等待第 ${attempt + 1} 次自动重试（最多 ${retryDelays.length} 次）` : `${reason}${err.retryable ? '；自动重试已用尽，可手动重试索引' : ''}`;
              doc.nextRetryAt = retry ? new Date(Date.now() + retryDelays[attempt]).toISOString() : null;
              doc.updatedAt = new Date().toISOString();
              return true;
            });
            if (!committed || !retry) return;
            await new Promise(resolve => setTimeout(resolve, retryDelays[attempt]));
          }
        }
      }).catch(() => console.error('[RAG] 索引任务未完成，请在知识库页面重新同步，并检查本地目录权限')).finally(() => active.delete(revision));
    }
    return result.index;
  }
  async function remove(point) {
    await mutate(String(point.user), store => { store.documents = store.documents.filter(d => d.id !== String(point._id)); });
  }
  async function summary(owner, points) {
    const store = await read(owner), config = provider.status();
    const documents = points.map(point => publicStatus(store.documents.find(d => d.id === String(point._id)), point));
    return { provider: config, storage: 'local-json-cosine', chunkSize: 500, chunkOverlap: 50, documentCount: documents.length, chunkCount: documents.reduce((n, d) => n + d.chunkCount, 0), readyCount: documents.filter(d => d.state === 'ready').length, documents };
  }
  async function search(owner, query, points, topK = 4, { signal } = {}) {
    if (typeof query !== 'string' || !query.trim() || query.trim().length > 1000) throw serviceError('检索问题应为 1～1,000 个字符', 400);
    if (!Number.isInteger(topK) || topK < 1 || topK > 10) throw serviceError('topK 应为 1～10 的整数', 400);
    const config = provider.status();
    if (!config.configured) throw serviceError(config.message, 503);
    const allowed = new Map(points.filter(p => String(p.user) === String(owner)).map(p => [String(p._id), contentHash(p)]));
    const select = store => store.documents.filter(d => d.state === 'ready' && d.signature === config.signature && allowed.get(d.id) === d.hash);
    if (!select(await read(owner)).length) throw serviceError('暂无可检索的向量，请先同步知识库并等待索引完成', 409);
    const { vectors, signature } = await provider.embedDocuments([query.trim()], { signal });
    if (signature !== config.signature) throw serviceError('Embedding 模型已变化，请重新检索', 409);
    const store = await read(owner), results = [];
    for (const doc of select(store)) for (const chunk of doc.chunks) results.push({ pageContent: chunk.pageContent, metadata: chunk.metadata, score: cosineSimilarity(vectors[0], chunk.vector) });
    results.sort((a, b) => b.score - a.score);
    return { query: query.trim(), results: results.slice(0, topK), model: config.model };
  }
  async function sync(points, { retryFailed = true } = {}) {
    const counts = { queued: 0, pending: 0, skipped: 0, failed: 0, errors: [] };
    for (const point of points) {
      try {
        const current = await getStatus(point);
        if (current.state === 'ready' || ['queued', 'indexing', 'retrying'].includes(current.state) || (current.state === 'pending_configuration' && !provider.status().configured) || (current.state === 'failed' && !current.recoverable && !retryFailed)) { counts.skipped++; continue; }
        const indexed = await upsert(point);
        if (indexed.state === 'failed') { counts.failed++; counts.errors.push({ knowledgePointId: String(point._id), message: indexed.message }); }
        else counts[indexed.state === 'pending_configuration' ? 'pending' : 'queued']++;
      } catch (err) { counts.failed++; counts.errors.push({ knowledgePointId: String(point._id), message: err.status ? err.message : '索引整理失败，请稍后重试' }); }
    }
    return counts;
  }
  return { upsert, remove, getStatus, summary, search, sync, drain: async () => { await jobs; await Promise.all(writes.values()); }, read };
}

const store = createVectorStore();
// 第十一次课复用检索结果，不重复生成问题向量。
const queryVectorStore = async (owner, query, points, topK = 4, options) => (await store.search(owner, query, points, topK, options)).results;
module.exports = { ...store, queryVectorStore, createVectorStore, contentHash, cosineSimilarity };
