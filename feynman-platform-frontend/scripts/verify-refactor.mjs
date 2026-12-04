// 一次性静态一致性校验：图标名、遗留类名、cube 模式残留、新增类名是否有样式。
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../src/', import.meta.url));
const files = [];
(function walk(dir) {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) walk(full);
    else if (/\.(jsx|js|css)$/.test(entry)) files.push(full);
  }
})(root);

const read = f => readFileSync(f, 'utf8');
const sources = new Map(files.map(f => [relative(root, f), read(f)]));
const allJsx = [...sources].filter(([f]) => /\.jsx?$/.test(f)).map(([, s]) => s).join('\n');
const allCss = [...sources].filter(([f]) => f.endsWith('.css')).map(([, s]) => s).join('\n');

let problems = 0;
const fail = msg => { problems++; console.log('  ✖ ' + msg); };

// 1. Icon name 是否都已定义
const iconSrc = sources.get(join('components', 'Icon.jsx'));
const defined = new Set([...iconSrc.matchAll(/^\s{2}([a-z-]+):/gm)].map(m => m[1]));
const used = new Set([...allJsx.matchAll(/<Icon\s+name=\{?["'`]([a-z-]+)["'`]/g)].map(m => m[1]));
console.log(`[1] Icon 定义 ${defined.size} 个，使用 ${used.size} 个`);
for (const name of used) if (!defined.has(name)) fail(`Icon name="${name}" 未定义`);
const unusedIcons = [...defined].filter(n => !used.has(n));
console.log(`    未使用的图标: ${unusedIcons.join(', ') || '(无)'}`);

// 2. 所有 JSX 里静态书写的 class token 都必须在某个 CSS 文件中有定义
console.log('[2] JSX class token 与 CSS 定义对账');
const cssTokens = new Set([...allCss.matchAll(/\.(-?[_a-zA-Z][\w-]*)/g)].map(m => m[1]));
const tokenUse = new Map();
for (const [file, src] of sources) {
  if (!/\.jsx?$/.test(file)) continue;
  for (const m of src.matchAll(/className="([^"{}]+)"/g)) {
    for (const token of m[1].split(/\s+/).filter(Boolean)) {
      if (!tokenUse.has(token)) tokenUse.set(token, new Set());
      tokenUse.get(token).add(file);
    }
  }
}
let missing = 0;
// 既有的“钩子类”：本身不单独定义样式，靠同元素的伴随类或后代选择器上妆。
// 例如 .rag-panel.rag-library、.quiz-placeholder.quiz-generating、.universe-inspector > section（覆盖 .u-detail）。
const HOOK_CLASSES = new Set(['quiz-generating', 'rag-current-chunk', 'rag-documents', 'rag-empty-copy', 'rag-experiment-source', 'rag-library', 'u-detail']);
for (const [token, where] of [...tokenUse].sort()) {
  if (cssTokens.has(token) || HOOK_CLASSES.has(token)) continue;
  missing++; fail(`class "${token}" 无样式定义（用于 ${[...where].join(', ')}）`);
}
console.log(`    检查 ${tokenUse.size} 个 class token，未定义 ${missing} 个（已知钩子类 ${HOOK_CLASSES.size} 个不计）`);
// AgentPage 重构后不应再有右侧栏容器
for (const cls of ['agent-workspace', 'agent-rail', 'agent-collection', 'agent-guide', 'agent-current-sources']) {
  if (tokenUse.has(cls)) fail(`AgentPage 重构后仍在使用已废弃的 .${cls}`);
}

// 3. cube 模式不应残留在两个 3D 页面
console.log('[3] cube 模式残留检查');
for (const page of ['pages/ThreeJSPage.jsx', 'pages/KnowledgeUniversePage.jsx']) {
  const src = sources.get(join(...page.split('/')));
  for (const m of src.matchAll(/.{0,45}cube.{0,45}/g)) fail(`${page}: ${m[0].trim()}`);
}
console.log('    OK（两个页面均已切换为 globe）');

// 4. 新增的关键类名必须有样式定义
const required = ['dynamic-bg', 'dynamic-blob', 'dynamic-particles', 'dynamic-grid', 'dynamic-vignette',
  'nav-group', 'nav-group-title', 'nav-item-text', 'feature-nav', 'feature-card',
  'feature-icon', 'feature-card-head', 'feature-card-foot', 'feature-tag', 'section-label',
  'globe-scene', 'globe-label', 'globe-label-layer', 'globe-label-leaders',
  'agent-context-strip', 'agent-strip-scope', 'agent-strip-stats', 'agent-strip-sources',
  'agent-followups', 'agent-followups-kicker', 'agent-setup-inline', 'agent-context-chip', 'agent-clear'];
console.log('[4] 新增类名样式覆盖检查');
for (const cls of required) if (!allCss.includes('.' + cls)) fail(`.${cls} 在 CSS 中没有定义`);
console.log('    OK');

// 5. 验收脚本断言的可访问名/选择器仍然存在
console.log('[5] 验收脚本依赖的选择器与文案');
const agentJsx = sources.get(join('pages', 'AgentPage.jsx'));
const layout = sources.get(join('components', 'Layout.jsx'));
for (const label of ['知识库', '新建知识点', '私有知识库', '知识图谱', '3D视界', '知识宇宙', 'AI追问训练', '同步中心', 'AI助手']) {
  if (!layout.includes(`label: '${label}'`)) fail(`导航缺少精确标签 '${label}'`);
}
if (!/aria-hidden="true">\{hint\}/.test(layout)) fail('导航说明文字未加 aria-hidden，会污染可访问名');
for (const sel of ['.agent-status', '.agent-message', '.agent-bubble', '.agent-sources', '.agent-source-content', '.agent-boundary', '.agent-error', '.agent-retry', '.agent-plain']) {
  if (!agentJsx.includes(sel.slice(1))) fail(`AgentPage.jsx 缺少验收脚本依赖的 ${sel}`);
}
for (const text of ['清空对话', '刷新问答状态', '打开私有知识库', '你的问题', '流式显示', '停止生成', '重新回答', '发送']) {
  if (!agentJsx.includes(text)) fail(`AgentPage.jsx 缺少验收脚本文案 '${text}'`);
}
console.log('    OK');

console.log(problems ? `\n❌ 发现 ${problems} 处问题` : '\n✅ 全部静态校验通过');
process.exit(problems ? 1 : 0);
