// 流式聊天已迁移到 DeepSeek；保留此模块路径以兼容旧引用。
// 向量化（Embedding）仍由千帆负责，见 services/embeddings.js。
module.exports = { chatStream: require('./deepseek').chatStream };