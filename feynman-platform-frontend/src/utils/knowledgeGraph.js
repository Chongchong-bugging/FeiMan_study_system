import { statuses } from './knowledgeStatus.js';

export const graphCategories = [
  { name: '已掌握', color: '#527c59' },
  { name: '待复习', color: '#c58a44' },
  { name: '学习探索', color: '#648eaf' },
];

export function nodeCategory(node) {
  return node.status === 'mastered' ? 0 : node.reviewList ? 1 : 2;
}

const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, character => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
})[character]);

export function graphTooltip(params) {
  if (params.dataType === 'edge') return '引用关系：箭头由引用者指向被引用的知识点';
  const node = params.data;
  const date = node.createdAt && new Date(node.createdAt);
  const created = date && Number.isFinite(date.getTime()) ? date.toLocaleDateString('zh-CN') : '未记录';
  return `<div style="font-size:14px;font-weight:650;margin-bottom:5px">${escapeHtml(node.name)}</div><span style="color:#6e7c69">${escapeHtml(statuses[node.status] || '待学习')}${node.reviewList ? ' · 待复习' : ''} · ${node.degree || 0} 条关联</span><div style="margin:9px 0;color:#435441">${escapeHtml(node.value)}</div><div style="border-top:1px solid #e8ece3;padding-top:7px;font-size:11px;color:#7a8873">创建时间：${created}<br/>点击打开编辑 ↗</div>`;
}

export function graphOption(nodes, links, reducedMotion = false) {
  const degrees = new Map(nodes.map(node => [node.id, 0]));
  for (const link of links) {
    degrees.set(link.source, (degrees.get(link.source) || 0) + 1);
    degrees.set(link.target, (degrees.get(link.target) || 0) + 1);
  }
  const tints = ['#e1ecdf', '#f5e8d6', '#e2edf3'];
  const largestDegree = Math.max(1, ...degrees.values());
  return {
    animation: !reducedMotion,
    media: [
      { query: { maxWidth: 500 }, option: { series: [{ id: 'knowledge-map', label: { width: 100, fontSize: 10, padding: [5, 8] }, force: { repulsion: 350, edgeLength: [85, 125] } }] } },
      { option: { series: [{ id: 'knowledge-map', label: { width: 155, fontSize: 12, padding: [7, 12] }, force: { repulsion: 1200, edgeLength: [150, 230] } }] } },
    ],
    tooltip: {
      trigger: 'item', confine: true, formatter: graphTooltip,
      backgroundColor: '#fffefa', borderColor: '#dfe4d9', padding: [15, 18],
      textStyle: { color: '#2c3f30', fontSize: 12 },
      extraCssText: 'max-width:290px;white-space:normal;overflow-wrap:anywhere;line-height:1.9;border-radius:12px;box-shadow:0 12px 36px #2c3f301a;',
    },
    series: [{
      id: 'knowledge-map', type: 'graph', layout: 'force',
      data: nodes.map(node => {
        const category = nodeCategory(node), degree = degrees.get(node.id) || 0;
        return {
          ...node, degree, symbolSize: nodes.length === 1 ? 64 : 35 + 31 * Math.sqrt(degree / largestDegree),
          category, draggable: true, cursor: 'pointer',
          label: { width: Math.min(150, Math.max(36, 10 + Array.from(node.name).reduce((width, character) => width + (/^[\x00-\xff]$/.test(character) ? 7 : 12), 0))) },
          itemStyle: { color: graphCategories[category].color, borderColor: tints[category], borderWidth: 7, shadowColor: '#36513b18', shadowBlur: 16, shadowOffsetY: 5 },
          emphasis: { itemStyle: { color: graphCategories[category].color, borderColor: tints[category], borderWidth: 9, shadowColor: '#36513b30', shadowBlur: 24 }, label: { borderColor: '#adc2a5' } },
        };
      }),
      links, categories: graphCategories.map(({ name }) => ({ name })),
      roam: true, draggable: true, scaleLimit: { min: 0.3, max: 3 },
      // 力计算保留异步帧；同步迭代会在拖动时先重置位置，导致节点无法拖拽。
      force: { initLayout: 'circular', repulsion: 1200, edgeLength: [150, 230], gravity: 0.12, friction: 0.6, layoutAnimation: true },
      label: { show: true, position: 'bottom', distance: 12, color: '#3e5340', fontFamily: 'Microsoft YaHei, sans-serif', fontSize: 12, fontWeight: 550, formatter: '{b}', width: 155, overflow: 'truncate', backgroundColor: '#fffefaf2', borderColor: '#e2e7dc', borderWidth: 1, borderRadius: 7, padding: [7, 12], shadowColor: '#36513b06', shadowBlur: 8, shadowOffsetY: 3 },
      labelLayout: { hideOverlap: true },
      edgeSymbol: ['none', 'arrow'], edgeSymbolSize: [0, 7],
      lineStyle: { color: '#9eb399', width: 1.8, opacity: 0.65, curveness: 0.16 },
      emphasis: { focus: 'adjacency', scale: 1.12, lineStyle: { width: 3, color: '#6f9267', opacity: 1 }, label: { show: true } },
      blur: { itemStyle: { opacity: 0.18 }, lineStyle: { opacity: 0.08 }, label: { opacity: 0.25 } },
    }],
  };
}
