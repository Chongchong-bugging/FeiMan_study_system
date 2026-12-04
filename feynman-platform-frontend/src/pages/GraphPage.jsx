import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import ReactEChartsCore from 'echarts-for-react/lib/core';
import * as echarts from 'echarts/core';
import { GraphChart } from 'echarts/charts';
import { TooltipComponent } from 'echarts/components';
import { SVGRenderer } from 'echarts/renderers';
import apiClient from '../api/axios.js';
import Icon from '../components/Icon.jsx';
import { graphCategories, graphOption, nodeCategory } from '../utils/knowledgeGraph.js';
import '../styles/graph.css';

echarts.use([GraphChart, TooltipComponent, SVGRenderer]);
const chartOpts = { renderer: 'svg' };

function GraphPage() {
  const [graph, setGraph] = useState({ nodes: [], links: [] });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('all');
  const [layoutVersion, setLayoutVersion] = useState(0);
  const request = useRef(null);
  const navigate = useNavigate();
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const loadGraph = useCallback(async () => {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setLoading(true); setError('');
    try {
      const { data } = await apiClient.get('/graph/knowledge-map', { signal: controller.signal });
      if (!controller.signal.aborted) { setGraph(data); setLayoutVersion(version => version + 1); }
    } catch (failure) {
      if (!controller.signal.aborted) setError(failure.response?.data?.msg || '图谱加载失败，请检查网络后重试。');
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  }, []);

  useEffect(() => { loadGraph(); return () => request.current?.abort(); }, [loadGraph]);

  const visible = useMemo(() => {
    const term = query.trim().toLocaleLowerCase();
    const nodes = graph.nodes.filter(node => node.name.toLocaleLowerCase().includes(term) && (category === 'all' || nodeCategory(node) === Number(category)));
    const ids = new Set(nodes.map(node => node.id));
    return { nodes, links: graph.links.filter(link => ids.has(link.source) && ids.has(link.target)) };
  }, [graph, query, category]);
  const option = useMemo(() => graphOption(visible.nodes, visible.links, reducedMotion), [visible, reducedMotion]);
  const events = useMemo(() => ({ click: params => {
    if (params.componentType === 'series' && params.dataType === 'node') navigate(`/kp/edit/${encodeURIComponent(params.data.id)}`);
  } }), [navigate]);
  const connected = new Set(graph.links.flatMap(link => [link.source, link.target])).size;
  const degrees = useMemo(() => {
    const counts = new Map(graph.nodes.map(node => [node.id, 0]));
    graph.links.forEach(link => {
      counts.set(link.source, (counts.get(link.source) || 0) + 1);
      counts.set(link.target, (counts.get(link.target) || 0) + 1);
    });
    return counts;
  }, [graph]);
  const focalNodes = [...visible.nodes].sort((a, b) => degrees.get(b.id) - degrees.get(a.id)).slice(0, 4);
  const mastered = graph.nodes.filter(node => node.status === 'mastered').length;
  const progress = graph.nodes.length ? Math.round(mastered / graph.nodes.length * 100) : 0;

  return (
    <div className="page graph-page">
      <div className="graph-heading">
        <div><span className="overline">MY KNOWLEDGE ATLAS</span><h1>知识图谱<span className="graph-heading-dot">.</span></h1><p>让每一个知识点，找到它的联系。</p></div>
        <div className="graph-actions"><button className="button button-light" onClick={loadGraph} disabled={loading}><Icon name="refresh" size={16} />刷新图谱</button><Link className="button button-primary" to="/kp/new"><Icon name="book" size={16} />新建知识点</Link></div>
      </div>

      {!loading && !error && <div className="graph-stats" aria-label="图谱统计"><div><span className="graph-stat-icon"><Icon name="book" size={19} /></span><strong>{graph.nodes.length}</strong><span>知识节点</span></div><div><span className="graph-stat-icon"><Icon name="graph" size={19} /></span><strong>{graph.links.length}</strong><span>引用关系</span></div><div><span className="graph-stat-icon"><Icon name="layers" size={19} /></span><strong>{connected}</strong><span>有关联的知识点</span></div><p>从一个概念出发，<br /><em>看见更完整的知识。</em></p></div>}

      <div className={`graph-workbench${!loading && !error && graph.nodes.length ? ' has-overview' : ''}`}>
      <section className="graph-panel" aria-label="知识图谱画布" aria-busy={loading}>
        <div className="graph-panel-heading"><div><span className="graph-live-dot" /><strong>我的知识网络</strong></div><span className="graph-private-mark"><Icon name="lock" size={12} />只对你可见</span></div>
        {loading ? <div className="graph-message" role="status"><span className="evaluation-spinner" /><h2>正在整理知识的联系…</h2><p>从你的笔记中发现引用关系。</p></div>
          : error ? <div className="graph-message" role="alert"><Icon name="info" size={32} /><h2>暂时无法打开图谱</h2><p>{error}</p><button className="button button-primary" onClick={loadGraph}>重新加载</button></div>
          : graph.nodes.length === 0 ? <div className="graph-message"><Icon name="graph" size={45} /><h2>从第一个知识点开始</h2><p>记录笔记，在正文里提到其他知识点的完整标题，<br />这里就会出现它们之间的联系。</p><Link className="button button-primary" to="/kp/new">创建知识点<Icon name="arrow" size={16} /></Link></div>
          : <>
            <div className="graph-toolbar"><label className="graph-search"><Icon name="search" size={16} /><input type="search" aria-label="搜索图谱知识点" value={query} onChange={event => setQuery(event.target.value)} placeholder="按标题寻找知识点" /></label><select aria-label="筛选节点状态" value={category} onChange={event => setCategory(event.target.value)}><option value="all">全部状态</option>{graphCategories.map((item, index) => <option key={item.name} value={index}>{item.name}</option>)}</select><button className="button button-light graph-reset" onClick={() => setLayoutVersion(version => version + 1)}><Icon name="target" size={15} />重置视图</button></div>
            <div className="graph-legend">{graphCategories.map((item, index) => <span key={item.name}><i style={{ background: item.color }} />{item.name}<b>{graph.nodes.filter(node => nodeCategory(node) === index).length}</b></span>)}<span className="graph-direction">引用者 <span>→</span> 被引用知识点</span></div>
            {visible.nodes.length ? <div className="graph-canvas"><div className="graph-canvas-caption" aria-hidden="true"><span>CONNECT THE DOTS</span><span>每一次理解，都有迹可循</span></div><ReactEChartsCore key={layoutVersion} echarts={echarts} option={option} notMerge opts={chartOpts} onEvents={events} style={{ height: '100%', width: '100%' }} /><div className="graph-canvas-scale" aria-hidden="true"><span /><span /><span /><span />KNOWLEDGE MAP</div></div> : <div className="graph-message"><Icon name="search" size={32} /><h2>没有匹配的知识点</h2><p>试试其他标题，或查看全部状态。</p><button className="button button-light" onClick={() => { setQuery(''); setCategory('all'); }}>清除筛选</button></div>}
            {visible.nodes.length > 0 && !visible.links.length && <p className="graph-no-links">这些知识点暂时没有引用关系。在正文中写出其他知识点的完整标题，再刷新图谱。</p>}
            <div className="graph-footnote"><span>拖拽节点调整布局 · 拖拽空白平移 · 滚轮或双指缩放</span><span>悬停查看关联 · 点击节点编辑</span></div>
          </>}
      </section>
      {!loading && !error && graph.nodes.length > 0 && <aside className="graph-overview" aria-label="知识概览">
        <section className="graph-progress-card"><span className="graph-rail-kicker">LEARNING LANDSCAPE</span><h2>你的知识，正在生长。</h2><div className="graph-progress-ring" style={{ '--graph-progress': `${progress}%` }} role="img" aria-label={`${progress}% 的知识点已掌握`}><div><b>{progress}<small>%</small></b><span>已掌握</span></div></div><p>已掌握 {mastered} / {graph.nodes.length} 个知识点</p><div className="graph-progress-track"><span style={{ width: `${progress}%` }} /></div></section>
        <section className="graph-focus-card"><div className="graph-rail-heading"><h2>知识交汇处</h2><Icon name="graph" size={17} /></div><p>{graph.links.length ? '从关联丰富的笔记开始探索' : '连接，从一篇笔记开始'}</p><div className="graph-focus-list">{focalNodes.map((node, index) => <Link key={node.id} to={`/kp/edit/${encodeURIComponent(node.id)}`}><span className="graph-focus-number">{String(index + 1).padStart(2, '0')}</span><span className="graph-focus-copy"><b>{node.name}</b><small><i style={{ background: graphCategories[nodeCategory(node)].color }} />{degrees.get(node.id)} 条关联</small></span><Icon name="chevron" size={14} /></Link>)}</div></section>
        <section className="graph-insight-card"><Icon name="spark" size={23} /><h2>给知识多一点联系</h2><p>{graph.nodes.length - connected > 0 ? `还有 ${graph.nodes.length - connected} 个知识点等待连接。在笔记中提到相关概念的标题，让它们加入你的知识网络。` : '所有知识点都有了联系。继续记录、解释与复习，让这张知识地图慢慢丰富。'}</p><Link to="/kp/new">记录新的思考<Icon name="arrow" size={14} /></Link></section>
      </aside>}
      </div>

      {!loading && !error && graph.nodes.length > 0 && <details className="graph-directory"><summary>知识点索引<span>{visible.nodes.length} 个可见节点 · 也可用键盘打开</span></summary><div className="graph-directory-list">{visible.nodes.map(node => <Link key={node.id} to={`/kp/edit/${encodeURIComponent(node.id)}`}><i style={{ background: graphCategories[nodeCategory(node)].color }} /><span>{node.name}</span><small>{graphCategories[nodeCategory(node)].name}</small><Icon name="arrow" size={14} /></Link>)}</div></details>}
      <p className="graph-explanation"><Icon name="info" size={14} />连线来自正文对其他知识点标题的文字引用，仅展示你的笔记；它表示提及关系，需结合原文理解。</p>
    </div>
  );
}

export default GraphPage;
