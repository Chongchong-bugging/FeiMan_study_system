// 手动验收；配置后共调用两次向量请求，会使用千帆额度。只发送公开示例，不连接数据库。
const path = require('node:path');
require('dotenv').config({ path: path.join(__dirname, '../.env'), quiet: true });
const embeddings = require('../services/embeddings');
const { cosineSimilarity } = require('../services/vectorStoreService');
(async () => {
  try {
    const docs = await embeddings.embedDocuments(['React useEffect 的清理函数用于取消订阅和释放资源。', 'Vue 的 ref 用于创建响应式状态。']);
    const question = await embeddings.embedDocuments(['React 如何清理副作用？']);
    const scores = docs.vectors.map(vector => cosineSimilarity(vector, question.vectors[0]));
    console.log(`真实千帆向量请求通过：${docs.vectors.length} 段文档，${docs.dimension} 维；检索相似度 ${scores.map(n => n.toFixed(3)).join(' / ')}`);
  } catch (err) {
    console.error(err.status ? `真实向量验收未通过：${err.message}` : '真实向量验收未通过：服务异常'); process.exitCode = 1;
  }
})();
