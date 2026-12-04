// 知识点的轻量分类：不改数据库结构，按标题与正文里的关键词推断。
// 标题命中权重更高；都不命中归入「其他」。规则集中在这里，增删改都只改这个文件。
const RULES = [
  {
    key: 'java', label: 'Java', tone: 'java',
    words: ['java', 'jvm', 'jdk', 'jre', 'spring', 'mybatis', 'hibernate', 'gc',
      '继承', '封装', '多态', '重写', '重载', '抽象类', '面向对象', '字节码', '栈帧',
      '类加载', '集合框架', '线程池', '异常处理', '垃圾回收', '接口'],
  },
  {
    key: 'frontend', label: '前端', tone: 'frontend',
    words: ['react', 'vue', 'angular', 'jsx', '组件', 'props', 'hooks', 'usestate', 'useeffect',
      '前端', 'javascript', 'typescript', 'css', 'html', 'dom', '浏览器', '工程化',
      'webpack', 'vite', '状态管理', '响应式', '渲染', '路由'],
  },
  {
    key: 'physics', label: '物理', tone: 'physics',
    words: ['物理', '力学', '牛顿', '加速度', '动量', '守恒', '能量', '电场', '磁场',
      '电路', '热力学', '熵', '光学', '折射', '焦耳', '功率', '摩擦力', '重力', '惯性'],
  },
  {
    key: 'design', label: '可视化', tone: 'design',
    words: ['three.js', 'threejs', 'webgl', 'cesium', '可视化', '知识图谱', '力导向', '三维', '地球'],
  },
];

export const categories = RULES.map(({ key, label, tone }) => ({ key, label, tone }));
export const otherCategory = { key: 'other', label: '其他', tone: 'other' };

// 拉丁词按词边界匹配，避免 "gc" 命中 "cgpa"；中文词直接包含匹配。
const latinOf = word => /^[a-z0-9.]+$/.test(word);
function hits(haystack, word) {
  if (!haystack) return false;
  if (!latinOf(word)) return haystack.includes(word);
  return new RegExp(`(^|[^a-z0-9])${word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([^a-z0-9]|$)`, 'i').test(haystack);
}

export function categoryOf(point) {
  const title = String(point?.title || '').toLowerCase();
  const body = typeof point?.content === 'string' ? point.content.toLowerCase() : '';
  const text = `${title}\n${body}`;
  let best = null;
  for (const rule of RULES) {
    let score = 0;
    for (const word of rule.words) {
      if (hits(title, word)) score += 3;
      else if (hits(body, word)) score += 1;
    }
    if (score > 0 && (!best || score > best.score)) best = { rule, score };
  }
  if (!best) return otherCategory;
  const { key, label, tone } = best.rule;
  return { key, label, tone, score: best.score };
}

/** 按分类分组统计，用于标签栏的数量徽标。 */
export function countCategories(points) {
  const counts = new Map();
  for (const point of points) {
    const { key } = categoryOf(point);
    counts.set(key, (counts.get(key) || 0) + 1);
  }
  return counts;
}