import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import apiClient from '../api/axios.js';
import Icon from '../components/Icon.jsx';
import UniverseScene from '../components/UniverseScene.jsx';
import GlobeScene from '../components/GlobeScene.jsx';
import { demoUniverse, globeCategories, normalizeUniverse, universeCategories, universeCategory, universeDegrees } from '../utils/universe.js';
import '../styles/universe.css';

const emptyGraph = { nodes: [], links: [] };

function KnowledgeUniversePage() {
  const [graph, setGraph] = useState(emptyGraph);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [demo, setDemo] = useState(false);
  const [mode, setMode] = useState('universe');
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('all');
  const [selectedId, setSelectedId] = useState(null);
  const [hoveredId, setHoveredId] = useState(null);
  const [showLabels, setShowLabels] = useState(true);
  const [showLinks, setShowLinks] = useState(true);
  const [quality, setQuality] = useState(() => window.innerWidth < 650 ? 'low' : 'standard');
  const [reducedMotion, setReducedMotion] = useState(() => window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  const [autoRotate, setAutoRotate] = useState(false);
  const [layoutPaused, setLayoutPaused] = useState(false);
  const [layoutState, setLayoutState] = useState('preparing');
  const [fullscreen, setFullscreen] = useState(false);
  const [fullscreenError, setFullscreenError] = useState('');
  const requestRef = useRef(null), sceneRef = useRef(null), stageRef = useRef(null);

  const loadGraph = useCallback(async () => {
    requestRef.current?.abort();
    const controller = new AbortController(); requestRef.current = controller;
    setLoading(true); setError('');
    try {
      const { data } = await apiClient.get('/graph/knowledge-map', { signal: controller.signal });
      if (!controller.signal.aborted) setGraph(normalizeUniverse(data));
    } catch (failure) {
      if (!controller.signal.aborted) setError(failure.response?.data?.msg || failure.message || '暂时无法获取图谱，请检查网络后重试。');
    } finally { if (!controller.signal.aborted) setLoading(false); }
  }, []);
  useEffect(() => { loadGraph(); return () => requestRef.current?.abort(); }, [loadGraph]);
  useEffect(() => {
    const media = window.matchMedia('(prefers-reduced-motion: reduce)');
    const update = () => setReducedMotion(media.matches);
    media.addEventListener('change', update);
    const onFull = () => setFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFull);
    return () => { media.removeEventListener('change', update); document.removeEventListener('fullscreenchange', onFull); };
  }, []);

  const currentGraph = demo ? demoUniverse : graph;
  // 地球模式跑在深色太空上，图例、列表和档案都跟着换成高亮配色，才和 3D 地标一致
  const palette = mode === 'globe' ? globeCategories : universeCategories;
  useEffect(() => { setLayoutState('preparing'); setLayoutPaused(false); }, [currentGraph]);
  const visible = useMemo(() => {
    const term = query.trim().toLocaleLowerCase();
    const nodes = currentGraph.nodes.filter(node => node.name.toLocaleLowerCase().includes(term) && (category === 'all' || universeCategory(node) === Number(category)));
    const ids = new Set(nodes.map(node => node.id));
    return { nodes, links: currentGraph.links.filter(link => ids.has(link.source) && ids.has(link.target)) };
  }, [currentGraph, query, category]);
  const degrees = useMemo(() => universeDegrees(currentGraph), [currentGraph]);
  const sortedNodes = useMemo(() => [...visible.nodes].sort((a, b) => degrees.get(b.id) - degrees.get(a.id)), [visible, degrees]);
  const activeId = hoveredId ?? selectedId;
  const active = visible.nodes.find(node => node.id === activeId);
  const selected = visible.nodes.find(node => node.id === selectedId);
  const related = active ? currentGraph.links.filter(link => link.source === active.id || link.target === active.id) : [];
  const neighbors = active ? currentGraph.nodes.filter(node => node.id !== active.id && related.some(link => link.source === node.id || link.target === node.id)) : [];
  const mastered = currentGraph.nodes.filter(node => node.status === 'mastered').length;
  const progress = currentGraph.nodes.length ? Math.round(mastered / currentGraph.nodes.length * 100) : 0;
  const selectNode = useCallback(id => { setSelectedId(id); setHoveredId(null); }, []);
  const hoverNode = useCallback(id => setHoveredId(id), []);
  useEffect(() => { setSelectedId(null); setHoveredId(null); }, [visible, mode]);
  useEffect(() => { setAutoRotate(mode === 'globe'); }, [mode]);
  function chooseNode(id) { selectNode(id); sceneRef.current?.focus?.(id); }
  function clearFilters() { setQuery(''); setCategory('all'); }
  function resetView() { selectNode(null); sceneRef.current?.reset(); }
  async function toggleFullscreen() {
    try {
      setFullscreenError('');
      if (document.fullscreenElement) await document.exitFullscreen();
      else if (stageRef.current?.requestFullscreen) await stageRef.current.requestFullscreen();
      else setFullscreenError('当前浏览器不支持全屏，请使用浏览器横屏模式。');
    } catch { setFullscreenError('当前浏览器未允许全屏，请使用浏览器横屏模式。'); }
  }
  const ready = visible.nodes.length > 0 && (demo || (!loading && !error));

  return <div className="page universe-page force-universe-page">
    <div className="universe-masthead"><span><i /> KNOWLEDGE EXPLORER</span><span>VOLUME 14 <b>/</b> CONNECTED IN MOTION</span></div>
    <header className="universe-heading">
      <div><div className="universe-eyebrow">让知识的联系，找到自己的位置</div><h1>每一次连接，<span>都有引力。</span><i>✦</i></h1><p>知识星球彼此牵引，在三维空间中汇聚成你的理解。</p></div>
      <div className="universe-heading-actions"><button className="u-button" onClick={loadGraph} disabled={loading}><Icon name="refresh" size={15} />刷新图谱</button><Link className="u-button u-button-primary" to="/kp/new"><Icon name="plus" size={15} />新建知识点</Link></div>
    </header>

    <div className="universe-summary" aria-label="宇宙统计">
      <div><span className="u-stat-icon"><Icon name="planet" size={21} /></span><span><small>知识星球</small><strong>{loading && !demo ? '—' : currentGraph.nodes.length}<em>PLANETS</em></strong></span></div>
      <div><span className="u-stat-icon gold"><Icon name="graph" size={21} /></span><span><small>关联航线</small><strong>{loading && !demo ? '—' : currentGraph.links.length}<em>CONNECTIONS</em></strong></span></div>
      <div><span className="u-stat-icon lavender"><Icon name="target" size={21} /></span><span><small>掌握进度</small><strong>{loading && !demo ? '—' : progress}<b>%</b><em>UNDERSTANDING</em></strong></span></div>
      <div className="u-summary-quote"><span>每个知识点都不是孤岛</span><p>连接越多，理解越深。</p><div><i style={{ width: `${progress}%` }} /></div></div>
    </div>

    <div className="universe-workspace">
      <section className="universe-stage" ref={stageRef} aria-label="3D 探索工作台">
        <div className="universe-stage-top"><div className="universe-mode" role="group" aria-label="选择场景"><button aria-pressed={mode === 'universe'} onClick={() => setMode('universe')}><Icon name="planet" size={16} />知识宇宙</button><button aria-pressed={mode === 'globe'} onClick={() => setMode('globe')}><Icon name="globe" size={16} />知识地球</button></div><span className="u-live"><i />{mode === 'globe' ? '数字地球' : demo ? '课程示例' : '私人星图'}</span></div>
        <div className="universe-toolbar"><label><Icon name="search" size={16} /><input aria-label="搜索宇宙知识点" type="search" placeholder="寻找一颗知识星球…" value={query} onChange={event => setQuery(event.target.value)} /></label><select aria-label="筛选星球状态" value={category} onChange={event => setCategory(event.target.value)}><option value="all">全部状态</option>{palette.map((item, index) => <option key={item.name} value={index}>{item.name}</option>)}</select><button className="u-icon-button" aria-label="重置视角" title="重置视角" onClick={resetView}><Icon name="target" size={17} /></button></div>
        <div className="universe-viewport" aria-busy={loading && !demo}>
          {ready ? <>
            {mode === 'globe'
              ? <GlobeScene graph={visible} selectedId={selectedId} hoveredId={hoveredId} onSelect={selectNode} onHover={hoverNode} sceneRef={sceneRef} showLabels={showLabels} showLinks={showLinks} autoRotate={autoRotate} quality={quality} reducedMotion={reducedMotion} />
              : <UniverseScene graph={visible} fullGraph={currentGraph} mode={mode} quality={quality} autoRotate={autoRotate} showLabels={showLabels} showLinks={showLinks} selectedId={selectedId} hoveredId={hoveredId} reducedMotion={reducedMotion} onHover={hoverNode} onSelect={selectNode} sceneRef={sceneRef} layoutMode="force" layoutPaused={layoutPaused} onLayoutState={setLayoutState} labelMode="hover" />}
            {selected && <section className="u-selection-overlay" aria-label="选中星球摘要"><div><span>已选中 · {demo ? '课程示例' : '知识星球'}</span><button className="u-icon-button" aria-label="关闭星球浮层" onClick={() => selectNode(null)}><Icon name="close" size={14} /></button></div><h3>{selected.name}</h3><p>{selected.value || '还没有简介，打开笔记继续记录。'}</p>{!demo && <Link to={`/kp/edit/${encodeURIComponent(selected.id)}`}>打开知识笔记 <Icon name="arrow" size={12} /></Link>}</section>}
            <div className="universe-scene-caption"><span>{mode === 'globe' ? 'KNOWLEDGE ON EARTH' : 'A UNIVERSE OF IDEAS'}</span><small>{mode === 'globe' ? `${visible.nodes.length} 个地标钉在地球上 · ${visible.links.length} 条知识航线` : demo ? '课程示例 · 体验后，回到你的星图' : `${visible.nodes.length} 颗星球 · ${visible.links.length} 条可见航线`}</small></div>
            <div className="universe-compass" aria-hidden="true"><span>N</span><i /><b>+</b><em>{mode === 'globe' ? 'GLOBE' : 'ORBIT'}</em></div>
            <div className="universe-viewport-tools"><button className="u-icon-button" aria-label="放大场景" onClick={() => sceneRef.current?.zoom(0.85)}><Icon name="plus" size={17} /></button><button className="u-icon-button" aria-label="缩小场景" onClick={() => sceneRef.current?.zoom(1.18)}><Icon name="minus" size={17} /></button><span /><button className="u-icon-button" aria-label="重置视角" onClick={resetView}><Icon name="target" size={17} /></button><button className="u-icon-button" aria-label={fullscreen ? '退出全屏' : '全屏探索'} onClick={toggleFullscreen}><Icon name="expand" size={16} /></button></div>
            {!visible.links.length && <div className="u-no-links">{mode === 'globe' ? '地球上还没有航线。在笔记里提及其他知识点的完整标题，航线就会连起来。' : '这片星图还没有航线。试着在笔记里提及其他知识点的完整标题。'}</div>}
          </> : loading && !demo ? <div className="universe-message" role="status"><span className="u-loader" /><h2>正在点亮你的知识宇宙</h2><p>从笔记中发现每一次联系。</p></div>
            : error && !demo ? <div className="universe-message" role="alert"><Icon name="info" size={35} /><h2>星图暂时未能连接</h2><p>{error}</p><button className="u-button u-button-primary" onClick={loadGraph}>重新加载</button></div>
            : !currentGraph.nodes.length ? <div className="universe-message"><div className="u-empty-orbit"><Icon name="planet" size={42} /></div><span className="universe-eyebrow">EVERY UNIVERSE STARTS WITH A SPARK</span><h2>点亮你的第一颗星球</h2><p>写下一个知识点，在正文中提及其他笔记的完整标题。<br />它们的联系，会在这里变成航线。</p><Link className="u-button u-button-primary" to="/kp/new"><Icon name="plus" size={16} />创建知识点</Link><button className="u-text-button" onClick={() => setDemo(true)}>先探索课程示例 <Icon name="arrow" size={14} /></button></div>
            : <div className="universe-message"><Icon name="search" size={34} /><h2>没有找到这颗星球</h2><p>换个关键词，或重新查看全部状态。</p><button className="u-button" onClick={clearFilters}>清除筛选</button></div>}
        </div>
        {mode === 'universe' && <div className="u-layout-toolbar"><span className="u-layout-state" role="status" data-state={layoutState}><i />{!ready ? '等待知识星球' : ({ preparing: '正在准备布局', running: '星球正在寻找平衡', paused: '布局已暂停', settled: '星图已稳定', unavailable: '3D 暂不可用' })[layoutState]}</span><div><button className="u-button" disabled={!ready || reducedMotion || layoutState === 'settled' || layoutState === 'unavailable'} onClick={() => setLayoutPaused(value => !value)}>{layoutPaused ? '继续布局' : '暂停布局'}</button><button className="u-button" disabled={!ready || layoutState === 'unavailable'} onClick={() => { setLayoutPaused(false); sceneRef.current?.relayout(); }}><Icon name="refresh" size={13} />重新布局</button></div></div>}
        <div className="universe-stage-bottom"><div className="universe-legend">{palette.map(item => <span key={item.name}><i style={{ background: item.color }} />{item.name}</span>)}</div><span className="universe-gesture"><Icon name="mouse" size={14} />拖拽旋转 · 滚轮缩放<span> · 右键平移</span></span><span className="universe-touch">单指旋转 · 双指缩放与平移</span></div>
        {fullscreenError && <p className="u-notice" role="status">{fullscreenError}</p>}
      </section>

      <aside className="universe-inspector" aria-label="星球详情和显示设置">
        <section className="u-detail"><div className="u-panel-title"><span>{mode === 'globe' ? '地标档案' : '星球档案'}</span><small>{mode === 'globe' ? 'EARTH PROFILE' : 'PLANET PROFILE'}</small></div>
          {active ? <div className="u-active-profile" aria-live="polite"><div className="u-profile-status" style={{ color: palette[universeCategory(active)].color }}><i />{palette[universeCategory(active)].name}<button aria-label="取消选择星球" onClick={() => selectNode(null)}><Icon name="close" size={15} /></button></div><h2>{active.name}</h2><p>{active.value || '这个知识点还没有简介，打开笔记继续完善你的理解。'}</p><dl><div><dt>关联航线</dt><dd>{related.length} 条</dd></div><div><dt>创建时间</dt><dd>{active.createdAt && Number.isFinite(new Date(active.createdAt).getTime()) ? new Date(active.createdAt).toLocaleDateString('zh-CN') : demo ? '课程示例' : '未记录'}</dd></div></dl>{neighbors.length > 0 && <div className="u-neighbors"><small>与它相连</small>{neighbors.map(node => <button key={node.id} onClick={() => chooseNode(node.id)}>{node.name}<Icon name="arrow" size={12} /></button>)}</div>}{demo ? <span className="u-demo-note">示例星球 · 不会写入你的笔记</span> : <Link className="u-button u-button-primary" to={`/kp/edit/${encodeURIComponent(active.id)}`}>打开知识笔记<Icon name="arrow" size={14} /></Link>}</div>
            : <div className="u-profile-empty"><span className="u-profile-symbol"><Icon name={mode === 'globe' ? 'globe' : 'planet'} size={31} /></span><h2>{mode === 'globe' ? '每个地标，都是一次理解' : '每颗星球，都有故事'}</h2><p>{mode === 'globe' ? '点击地球上的光点，<br />看看这个知识点连着谁。' : '悬停查看，点击留住。<br />探索一个知识点与整个宇宙的联系。'}</p><span><i />也可以从下方列表选择</span></div>}
        </section>
        <section className="u-settings"><div className="u-panel-title"><span>探索设置</span><Icon name="sliders" size={15} /></div><label><span>自动旋转</span><input type="checkbox" role="switch" checked={autoRotate && !reducedMotion} disabled={reducedMotion} onChange={event => setAutoRotate(event.target.checked)} /><i /></label><label><span>关联航线</span><input type="checkbox" role="switch" checked={showLinks} onChange={event => setShowLinks(event.target.checked)} /><i /></label><label><span>{mode === 'globe' ? '地标名称' : '星球名称'}</span><input type="checkbox" role="switch" checked={showLabels} onChange={event => setShowLabels(event.target.checked)} /><i /></label><label className="u-quality"><span>渲染质量</span><select aria-label="渲染质量" value={quality} onChange={event => setQuality(event.target.value)}><option value="standard">精细</option><option value="low">流畅</option></select></label>{reducedMotion && <p>已遵循系统的减少动态效果设置。</p>}</section>
        <div className="u-explorer-note"><Icon name="spark" size={20} /><p>{mode === 'globe' ? '把知识钉在地球上。<span>看看你的理解，覆盖了多远的地方。</span>' : '理解，从连接开始。<span>试着用自己的话，讲清一颗星球。</span>'}</p></div>
      </aside>
    </div>

    <section className="universe-directory"><header><div><span className="universe-eyebrow">CONTINUE YOUR EXPLORATION</span><h2>星球导航 <span>{visible.nodes.length}</span></h2></div><div><button className="u-text-button" onClick={() => { setDemo(value => !value); clearFilters(); setMode('universe'); }}>{demo ? '返回我的星图' : '探索课程示例'}<Icon name="arrow" size={14} /></button><Link to="/graph" className="u-text-button">查看二维图谱<Icon name="arrow" size={14} /></Link></div></header>{demo && <p className="u-demo-banner"><Icon name="info" size={14} />当前显示课程示例，所有统计和星球均为示例数据，不会保存到私有知识库。</p>}
      <div className="universe-node-list">{sortedNodes.map(node => <button key={node.id} onClick={() => chooseNode(node.id)} aria-pressed={selectedId === node.id} className="u-node-item"><i style={{ background: palette[universeCategory(node)].color }} /><span><strong>{node.name}</strong><small>{palette[universeCategory(node)].name} · {degrees.get(node.id)} 条关联</small></span><Icon name="arrow" size={15} /></button>)}{!visible.nodes.length && <p className="u-directory-empty">{loading && !demo ? '星球导航正在加载…' : error && !demo ? '加载图谱后，知识点会出现在这里。' : '你的下一次思考，将成为一颗新的星球。'}</p>}</div>
    </section>
    <footer className="universe-footer"><span><Icon name="lock" size={12} />你的知识宇宙，只对你可见</span><Link className="u-text-button" to="/3d-world">回看第十三课基础场景<Icon name="arrow" size={12} /></Link></footer>
  </div>;
}

export default KnowledgeUniversePage;
