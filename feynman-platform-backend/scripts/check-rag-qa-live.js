// 手动真实模型检查：只读取公开课程示例，向量存到临时目录，不连接 MongoDB。
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
require('dotenv').config({ path: path.join(__dirname, '../.env'), quiet: true });
require('../index'); // 保持课程 DNS 设置。
const qianfan = require('../services/qianfan');
const { createVectorStore } = require('../services/vectorStoreService');
const { createRagService } = require('../services/rag');

(async () => {
  let directory, store;
  try {
    if (!process.argv.includes('--run')) throw new Error('此检查会调用真实 Embedding 与聊天模型并使用额度；配置后运行 npm run check:rag-qa -- --run');
    qianfan.configuration();
    directory = await fs.mkdtemp(path.join(os.tmpdir(), 'feynman-rag-live-'));
    store = createVectorStore({ directory });
    const owner = '507f1f77bcf86cd799439001';
    const points = await Promise.all(['react-hooks.txt', 'vue-composition.md'].map(async (filename, index) => ({ _id: `507f1f77bcf86cd79943901${index + 1}`, user: owner, title: filename, contentFormat: 'markdown', content: await fs.readFile(path.join(__dirname, '../../examples', filename), 'utf8') })));
    for (const point of points) await store.upsert(point); await store.drain();
    const status = await store.summary(owner, points);
    assert.equal(status.readyCount, 2, status.documents.map(doc => doc.message).join('; '));
    const rag = createRagService({ search: async (...args) => (await store.search(...args)).results });
    for (const question of ['React Hooks 有什么好处？', 'React 和 Vue 如何组织可复用逻辑？', '这些资料是否说明了月球的地质年龄？']) {
      const result = await rag.answer(await rag.prepare(owner, question, points));
      console.log(`\n问题：${question}\n回答：${result.answer}\n参考片段：${result.sources.length}`);
    }
    console.log('\n流式检查：');
    let pieces = 0, answer = '';
    for await (const delta of rag.stream(await rag.prepare(owner, 'useEffect 的清理函数有什么用？', points), new AbortController().signal)) { pieces++; answer += delta; process.stdout.write(delta); }
    assert.ok(answer.trim()); console.log(`\n收到 ${pieces} 个流式片段。请人工核对回答是否受原文支持以及资料外问题是否拒答。`);
  } catch (err) { console.error(err.status || err.message?.startsWith('此检查') ? err.message : '真实 RAG 检查未通过，请检查配置、模型权限、网络及样例回答'); process.exitCode = 1; }
  finally { await store?.drain(); if (directory) await fs.rm(directory, { recursive: true, force: true }); }
})();
