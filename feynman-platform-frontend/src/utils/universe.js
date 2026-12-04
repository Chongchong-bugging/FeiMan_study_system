export const universeCategories = [
  { name: '已掌握', color: '#527c59' },
  { name: '待复习', color: '#c58a44' },
  { name: '学习探索', color: '#648eaf' },
];

// 地球模式跑在深色太空 + 明亮卫星影像上，纸质主题的暗色地标几乎看不见。
// 这里换成同色相的高亮版本：绿/琥珀/青，顺序与 universeCategories 一致。
export const globeCategories = [
  { name: '已掌握', color: '#3ef2a2' },
  { name: '待复习', color: '#ffc44d' },
  { name: '学习探索', color: '#5cc8ff' },
];

export function universeCategory(node) {
  return node.status === 'mastered' ? 0 : node.reviewList ? 1 : 2;
}

// 兼容第十二课的 nodes/links 和第十三课的 nodes/edges、label 命名。
export function normalizeUniverse(data) {
  if (!data || !Array.isArray(data.nodes)) throw new Error('图谱数据格式不正确，请重新加载。');
  const seen = new Set();
  const nodes = data.nodes.filter(node => node?.id != null && !seen.has(String(node.id)) && seen.add(String(node.id)))
    .map(node => ({ ...node, id: String(node.id), name: String(node.name ?? node.label ?? '未命名知识点'), value: String(node.value ?? ''), reviewList: Boolean(node.reviewList) }));
  const ids = new Set(nodes.map(node => node.id));
  const links = (Array.isArray(data.links) ? data.links : Array.isArray(data.edges) ? data.edges : [])
    .filter(link => link && ids.has(String(link.source)) && ids.has(String(link.target)) && String(link.source) !== String(link.target))
    .map(link => ({ ...link, source: String(link.source), target: String(link.target) }));
  return { nodes, links };
}

export function universeDegrees(graph) {
  const degrees = new Map(graph.nodes.map(node => [node.id, 0]));
  graph.links.forEach(link => {
    degrees.set(link.source, (degrees.get(link.source) || 0) + 1);
    degrees.set(link.target, (degrees.get(link.target) || 0) + 1);
  });
  return degrees;
}

// 中心是关联最多的知识点；其余按确定性黄金角铺开，筛选不会随机改变位置。
export function universeLayout(graph) {
  const degrees = universeDegrees(graph);
  const sorted = [...graph.nodes].sort((a, b) => degrees.get(b.id) - degrees.get(a.id) || a.id.localeCompare(b.id));
  const result = new Map();
  const maxDegree = Math.max(1, ...degrees.values());
  sorted.forEach((node, index) => {
    const angle = index * 2.399963229728653;
    const distance = index === 0 ? 0 : 2.2 + 3.8 * Math.sqrt(index / Math.max(1, sorted.length - 1));
    result.set(node.id, {
      position: [Math.cos(angle) * distance, Math.sin(angle) * distance * 0.68, index === 0 ? 0.8 : Math.sin(index * 1.7) * 1.8],
      radius: index === 0 ? 0.72 : 0.26 + 0.22 * Math.sqrt(degrees.get(node.id) / maxDegree),
    });
  });
  return result;
}

// 仅由用户主动开启的课程示例，永远不自动写入私有知识库。
export const demoUniverse = normalizeUniverse({
  nodes: [
    { id: 'demo-react', name: 'React', value: '从组件、状态到副作用，建立对声明式界面的完整理解。', status: 'mastered' },
    { id: 'demo-state', name: 'useState', value: '为函数组件添加状态，并通过更新状态驱动界面。', reviewList: true },
    { id: 'demo-effect', name: 'useEffect', value: '将组件与外部系统同步，理解依赖与清理函数。' },
    { id: 'demo-component', name: '组件与 Props', value: '将界面拆分成独立、可复用的组件，通过 Props 传递数据。', status: 'mastered' },
    { id: 'demo-js', name: 'JavaScript', value: '理解闭包、异步任务与对象，为组件开发打好基础。', status: 'mastered' },
    { id: 'demo-closure', name: '闭包', value: '函数捕获词法作用域，与 Hooks 中的状态快照密切相关。', reviewList: true },
    { id: 'demo-three', name: 'Three.js', value: '使用场景、相机和渲染器，把知识关系映射到三维空间。' },
    { id: 'demo-webgl', name: 'WebGL', value: '浏览器中的图形接口，让 GPU 参与三维渲染。' },
    { id: 'demo-feynman', name: '费曼学习法', value: '用自己的话解释知识，发现薄弱环节，再回到材料中验证。', status: 'mastered' },
  ],
  links: [
    ['demo-react', 'demo-state'], ['demo-react', 'demo-effect'], ['demo-react', 'demo-component'],
    ['demo-react', 'demo-js'], ['demo-state', 'demo-closure'], ['demo-effect', 'demo-closure'],
    ['demo-js', 'demo-closure'], ['demo-three', 'demo-webgl'], ['demo-three', 'demo-js'],
    ['demo-feynman', 'demo-react'], ['demo-react', 'demo-three'],
  ].map(([source, target]) => ({ source, target, relation: '引用' })),
});
