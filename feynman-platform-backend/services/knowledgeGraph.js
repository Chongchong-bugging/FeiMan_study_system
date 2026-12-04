const { plainText } = require('./textSplitter');

// 引用按知识点 ID 建立；同名笔记也是不同节点，不能用标题作为唯一键。
function buildKnowledgeGraph(points) {
  const documents = points.map(point => ({
    id: String(point._id),
    title: point.title.trim(),
    text: plainText(point.content || '', point.contentFormat),
    point,
  }));
  const nodes = documents.map(({ id, title, text, point }) => ({
    id, name: title, value: Array.from(text).slice(0, 100).join(''),
    symbolSize: 24 + Math.min(text.length / 50, 28),
    status: point.status || 'not_started', reviewList: point.reviewList === true,
    createdAt: point.createdAt || null,
  }));
  const links = [];
  for (const source of documents) {
    for (const target of documents) {
      if (source.id !== target.id && target.title && source.text.includes(target.title)) {
        links.push({ source: source.id, target: target.id, relation: '引用' });
      }
    }
  }
  return { nodes, links };
}

module.exports = { buildKnowledgeGraph };
