import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import DOMPurify from 'dompurify';
import Icon from '../components/Icon.jsx';
import WorkspaceDoodle from '../components/WorkspaceDoodle.jsx';
import { listNotes, cachedNotes } from '../offline/repository.js';
import { useOffline } from '../context/OfflineContext.jsx';
import { statuses } from '../utils/knowledgeStatus';
import { categories, categoryOf, countCategories, otherCategory } from '../utils/knowledgeCategory.js';
export function excerpt(point) {
  const raw = point.contentFormat === 'html' ? DOMPurify.sanitize(point.content, { ALLOWED_TAGS: [], ALLOWED_ATTR: [] }) : point.content;
  return raw.replace(/<[^>]*>/g, '').replace(/[#*`>$|\[\]]/g, '').slice(0, 150);
}

/* 首页功能导航：每张卡片一句话说清这个功能做什么。 */
const FEATURES = [
  { to: '/kp/new', icon: 'book', title: '新建知识点', desc: '用自己的话写下一个概念', cta: '开始记录', accent: '#426348', tag: '常用' },
  { to: '/agent', icon: 'message', title: 'AI 助手', desc: '连续追问，答案来自你的全部笔记', cta: '开始提问', accent: '#3f6d8f', tag: '对话式' },
  { to: '/training', icon: 'spark', title: 'AI 追问训练', desc: '你讲 AI 问，产出知识缺口报告', cta: '开始训练', accent: '#8a6da8' },
  { to: '/graph', icon: 'graph', title: '知识图谱', desc: '看清哪些笔记相连、哪些是孤岛', cta: '查看关系', accent: '#4d7f6a' },
  { to: '/3d-world', icon: 'globe', title: '3D 视界', desc: '知识宇宙与知识地球两种视角', cta: '进入三维', accent: '#3a6ea5', tag: '3D' },
  { to: '/knowledge-base', icon: 'layers', title: '私有知识库', desc: '文档分块与向量索引', cta: '管理资料', accent: '#96702f' },
];
export default function DashboardPage() {
  const { owner, epoch } = useOffline();
  const [points, setPoints] = useState([]), [loading, setLoading] = useState(true), [error, setError] = useState('');
  const [query, setQuery] = useState(''), [filter, setFilter] = useState('all'), [sort, setSort] = useState('updated');
  const [category, setCategory] = useState('all');
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let active = true;
    setLoading(true); setError('');
    listNotes(owner).then(data => { if (active) setPoints(data); }).catch(err => {
      if (active) setError(err.response?.data?.msg || err.message || '暂时无法加载知识点。');
    }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [retry, owner]);
  useEffect(() => { let active = true; if (owner) cachedNotes(owner).then(rows => { if (active) setPoints(rows); }).catch(() => {}); return () => { active = false; }; }, [epoch, owner]);
  const categoryCounts = countCategories(points);
  // 分类标签只在真的分出两类以上时才显示，避免一串没意义的「其他 3」
  const categoryTags = categories
    .map(item => ({ ...item, count: categoryCounts.get(item.key) || 0 }))
    .filter(item => item.count > 0);
  const otherCount = categoryCounts.get('other') || 0;
  if (otherCount > 0) categoryTags.push({ ...otherCategory, count: otherCount });
  const showCategories = categoryTags.length > 1;
  const visible = points
    .filter(p => (filter === 'all' || (filter === 'review' ? p.reviewList : p.status === filter))
      && (category === 'all' || categoryOf(p).key === category)
      && `${p.title} ${excerpt(p)}`.toLowerCase().includes(query.toLowerCase()))
    .sort((a, b) => sort === 'title' ? a.title.localeCompare(b.title, 'zh') : new Date(b.updatedAt || b.createdAt) - new Date(a.updatedAt || a.createdAt));
  return <div className="page library-page">
    <div className="collection-masthead"><span>FEYNMAN / PERSONAL ARCHIVE</span><span>记录 · 理解 · 回顾</span></div>
    <section className="notebook-hero" aria-labelledby="notebook-hero-title">
      <WorkspaceDoodle kind="constellation" className="hero-constellation" />
      <div className="notebook-hero-copy"><span className="notebook-hero-badge"><Icon name="spark" size={16} />你的学习，从这里继续</span><h2 id="notebook-hero-title">把复杂的知识，<br /><em>讲得明明白白。</em></h2><p>记录一个概念，用自己的话解释它。<br />把每一次思考，留在你的学习笔记里。</p><div className="notebook-hero-actions"><Link className="notebook-hero-primary" to="/kp/new">新建知识点 <Icon name="arrow" size={19} /></Link><button className="notebook-hero-secondary" type="button" onClick={() => { setFilter('review'); setQuery(''); document.getElementById('knowledge-toolbar')?.scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' }); }}>查看复习列表</button></div></div>
      <div className="notebook-hero-art" aria-hidden="true"><div className="notebook-orbit orbit-outer" /><div className="notebook-orbit orbit-inner" /><div className="notebook-paper"><span>INPUT</span><i /><i /><i /></div><div className="notebook-blue-card"><span className="notebook-star">✳</span><strong>理解，是能用<br />自己的话说出来。</strong><span className="notebook-card-foot">LEARN · EXPLAIN · GROW <b>↗</b></span></div><span className="notebook-sticker sticker-react">React</span><span className="notebook-sticker sticker-f">F.</span></div>
    </section>
    <p className="section-label">全部功能 <span>/ WHAT YOU CAN DO HERE</span></p>
    <nav className="feature-nav" aria-label="功能导航">
      {FEATURES.map(feature => <Link className="feature-card" to={feature.to} key={feature.to} style={{ '--feature-accent': feature.accent }}>
        {feature.tag && <span className="feature-tag">{feature.tag}</span>}
        <div className="feature-card-head"><span className="feature-icon"><Icon name={feature.icon} size={20} /></span><h3>{feature.title}</h3></div>
        <p>{feature.desc}</p>
        <span className="feature-card-foot">{feature.cta}<Icon name="arrow" size={13} /></span>
      </Link>)}
    </nav>
    <div className="library-heading"><div><span className="overline">COLLECTION / 个人知识库</span><h1>知识与思考<span className="count">{points.length}</span></h1><p>记录、整理，逐渐形成自己的知识脉络。</p></div><Link className="button button-primary" to="/kp/new">＋ 新建知识点</Link></div>
    <div className="library-summary"><span><b>{points.filter(p => p.status === 'mastered').length}</b> 已掌握</span><span><b>{points.filter(p => p.status === 'in_progress').length}</b> 学习中</span><span><b>{points.filter(p => p.reviewList).length}</b> 待复习</span><span className="summary-note"><WorkspaceDoodle className="summary-sprout" /><span>每一篇笔记，<br />都是一次重新理解。</span></span></div>
    {showCategories && <div className="category-tabs" aria-label="按分类查看">
      <span className="category-tabs-label">分类</span>
      <button type="button" className="category-chip all" aria-pressed={category === 'all'} onClick={() => setCategory('all')}>全部<b>{points.length}</b></button>
      {categoryTags.map(item => <button type="button" key={item.key} className={`category-chip tone-${item.tone}`} aria-pressed={category === item.key} onClick={() => setCategory(category === item.key ? 'all' : item.key)}>{item.label}<b>{item.count}</b></button>)}
    </div>}
    <div className="library-toolbar" id="knowledge-toolbar"><div className="filter-tabs" aria-label="筛选知识点">{Object.entries({ all: '全部', ...statuses, review: '复习列表' }).map(([key, label]) => <button key={key} onClick={() => setFilter(key)} aria-pressed={filter === key} className={filter === key ? 'selected' : ''}>{label}</button>)}</div><input type="search" aria-label="搜索知识点" placeholder="搜索标题或内容" value={query} onChange={e => setQuery(e.target.value)} /><select aria-label="排序" value={sort} onChange={e => setSort(e.target.value)}><option value="updated">最近更新</option><option value="title">标题排序</option></select></div>
    {loading ? <div className="empty-state" role="status">正在加载知识库…</div> : error ? <div className="empty-state" role="alert"><p>{error}</p><button className="button button-light" onClick={() => setRetry(r => r + 1)}>重新加载</button></div> : visible.length ? <div className="knowledge-grid">{visible.map((p, i) => <article className={`knowledge-card note-${p.status} ${p.reviewList ? 'needs-review-card' : ''}`} key={p._id}><WorkspaceDoodle kind="clip" className="note-paperclip" /><span className="note-bookmark" aria-hidden="true" /><div className="card-meta"><span className="note-index">{String(i + 1).padStart(2, '0')} <span>/ NOTE</span></span><span className="card-meta-tags">{(() => { const cat = categoryOf(p); return cat.key !== 'other' && <span className={`category-tag tone-${cat.tone}`}>{cat.label}</span>; })()}<span className={`status ${p.status}`}>{statuses[p.status]}</span></span></div><Link to={`/kp/${p._id}`} className="card-body"><h2>{p.title}{p.reviewList && <span className="review-dot" aria-label="需要复习" />}</h2><p>{excerpt(p)}</p></Link><div className="card-footer"><div className="card-footer-meta"><span>{new Date(p.updatedAt || p.createdAt).toLocaleDateString('zh-CN')}{p.reviewList ? ' · 待复习' : ''}</span><Link to={`/kp/edit/${p._id}`}><Icon name="edit" size={12} />编辑</Link></div><div className="card-practice-actions"><Link to={`/feynman/${p._id}`}><Icon name="book" size={15} />开始复述</Link><Link className="card-quiz-link" to={`/quiz/${p._id}`}><Icon name="target" size={15} />开始测评<Icon name="arrow" size={13} /></Link></div></div></article>)}</div> : <div className="empty-state"><span className="empty-symbol">＋</span><h2>{points.length ? '没有匹配的知识点' : '从第一个知识点开始'}</h2><p>{points.length ? '试试其他关键词或筛选条件。' : '记录一个概念，用自己的话解释它。'}</p>{!points.length && <Link className="button button-primary" to="/kp/new">创建知识点</Link>}</div>}
  </div>;
}
