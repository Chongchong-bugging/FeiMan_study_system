import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import api from '../api/axios';
import Icon from '../components/Icon';
import RagChunkViewer from '../components/RagChunkViewer';
import '../styles/knowledge-base.css';

const states = { not_indexed: '待整理', pending_configuration: '待配置千帆', queued: '排队中', indexing: '处理中', retrying: '自动重试中', interrupted: '等待恢复', ready: '可检索', failed: '索引失败', stale: '需要更新' };
const filters = { all: '全部状态', pending: '待处理', ready: '可检索', processing: '处理中 / 自动重试', attention: '索引失败 / 需要更新' };
const processingStates = ['queued', 'indexing', 'retrying', 'interrupted'];
const strategies = {
  recursive: { title: '递归分割', tag: '推荐', description: '优先段落与句子，在长度和上下文之间取得平衡。', suited: '适合一般学习笔记' },
  character: { title: '固定字符分割', tag: '长度优先', description: '按固定长度切分，直观观察文本长度和重叠的关系。', suited: '适合统一长度的文本' },
  markdown: { title: 'Markdown 分割', tag: '结构优先', description: '优先标题边界，保留章节路径，方便追溯内容。', suited: '适合有标题层级的笔记' }
};
const sample = [
  '# React Hooks 学习笔记',
  '## 状态与渲染',
  '函数组件的每次渲染都是一次新的函数执行。useState 保存组件状态，状态更新后 React 会安排下一次渲染。一次渲染中的事件处理函数读取的是那次渲染的状态快照；调用更新函数不会立即改写当前函数中的局部变量。如果新状态依赖旧状态，可以使用函数式更新，例如 setCount(previous => previous + 1)。',
  '对象和数组作为状态时，应创建新的对象或数组再提交更新。直接修改原对象会让变化难以被追踪，也可能让依赖该状态的其他逻辑读到不一致的数据。良好的状态设计通常先明确哪些值需要保存，哪些值可以从已有状态计算出来，再考虑如何组织组件。',
  '## 副作用与清理',
  'useEffect 用于让组件与外部系统保持同步，例如订阅事件、建立连接或发送网络请求。依赖数组列出副作用读取的响应式值。依赖变化时，React 会先清理上一次副作用，再执行新的副作用；组件卸载时也会执行清理。遗漏依赖可能让副作用持续读取旧值。',
  '清理函数应释放本次副作用创建的资源。订阅事件后解除对应的事件监听；创建定时器后清除定时器；发起请求时可以使用 AbortController 取消失效的请求。也可以设置忽略标记，防止较早请求的迟到响应覆盖较新的结果。资源清理不仅关乎内存，也关乎数据一致性。',
  '## 逻辑复用',
  '自定义 Hook 可以复用状态与副作用逻辑，例如在线状态或窗口尺寸监听。两个组件调用同一个 Hook，共享的是实现逻辑，而不是自动共享一份状态。需要共享状态时，应根据场景选择提升状态、Context 或其他状态管理方案。'
].join('\n\n');
const message = err => err.response?.data?.msg || '请求暂未完成，请稍后重试。';
const scrollTo = node => node?.scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
const sizeLabel = size => size < 1024 ? size + ' B' : (size / 1024).toFixed(1) + ' KB';

function matchesFilter(state, filter) {
  if (filter === 'all') return true;
  if (filter === 'pending') return ['not_indexed', 'pending_configuration'].includes(state);
  if (filter === 'processing') return processingStates.includes(state);
  if (filter === 'attention') return ['failed', 'stale'].includes(state);
  return state === filter;
}
function dateLabel(value) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleDateString('zh-CN', { month: 'short', day: 'numeric' });
}

export default function KnowledgeBasePage() {
  const [params] = useSearchParams();
  const [summary, setSummary] = useState(null), [error, setError] = useState(''), [notice, setNotice] = useState('');
  const [refreshing, setRefreshing] = useState(false), [busy, setBusy] = useState(''), [tab, setTab] = useState('documents');
  const [document, setDocument] = useState(null), [selectedId, setSelectedId] = useState(''), [documentLoading, setDocumentLoading] = useState(false), [documentError, setDocumentError] = useState('');
  const [documentQuery, setDocumentQuery] = useState(''), [filter, setFilter] = useState('all');
  const [file, setFile] = useState(null), [title, setTitle] = useState(''), [fileError, setFileError] = useState(''), [dragging, setDragging] = useState(false);
  const [content, setContent] = useState(sample), [strategy, setStrategy] = useState('recursive'), [preview, setPreview] = useState(null);
  const [query, setQuery] = useState(''), [search, setSearch] = useState(null);
  const uploadInput = useRef(null), uploadPanel = useRef(null), previewPanel = useRef(null), tabButtons = useRef([]);
  const alive = useRef(true), documentRequest = useRef(0), statusRequest = useRef(0), action = useRef(''), shouldScroll = useRef(false);
  const configured = Boolean(summary?.provider.configured), searchable = configured && summary?.readyCount > 0;

  const loadStatus = useCallback(async (manual = false) => {
    const requestId = ++statusRequest.current;
    if (manual) { setRefreshing(true); setError(''); }
    try {
      let { data } = await api.get('/knowledge-base/status');
      if (!alive.current || requestId !== statusRequest.current) return;
      // 补齐旧笔记并恢复中断任务；已失败的模型请求不会因轮询再次提交。
      if (data.documents.some(doc => doc.recoverable)) {
        const { data: result } = await api.post('/knowledge-base/sync', { mode: 'automatic' });
        if (!alive.current || requestId !== statusRequest.current) return;
        if (result.failed) setError(result.errors?.[0]?.message || '部分文档未能整理，请检查失败原因后重试。');
        else if (result.queued || result.pending) setNotice('已自动整理知识库：' + result.pending + ' 篇完成分块，' + result.queued + ' 篇已提交向量化。');
        ({ data } = await api.get('/knowledge-base/status'));
      }
      if (alive.current && requestId === statusRequest.current) setSummary(data);
    } catch (err) {
      if (alive.current && requestId === statusRequest.current) setError(message(err));
    } finally {
      if (alive.current && requestId === statusRequest.current) setRefreshing(false);
    }
  }, []);
  const showDocument = useCallback(async id => {
    const requestId = ++documentRequest.current;
    setSelectedId(id); setDocument(null); setDocumentLoading(true); setDocumentError('');
    shouldScroll.current = true;
    try {
      const { data } = await api.get('/knowledge-base/documents/' + id);
      if (alive.current && requestId === documentRequest.current) setDocument(data);
    } catch (err) {
      if (alive.current && requestId === documentRequest.current) setDocumentError(message(err));
    } finally {
      if (alive.current && requestId === documentRequest.current) setDocumentLoading(false);
    }
  }, []);
  useEffect(() => {
    alive.current = true; loadStatus(true);
    return () => { alive.current = false; statusRequest.current++; documentRequest.current++; };
  }, [loadStatus]);
  const initialDocument = params.get('document');
  useEffect(() => { if (initialDocument) showDocument(initialDocument); }, [initialDocument, showDocument]);
  const polling = summary?.documents.some(doc => processingStates.includes(doc.state));
  useEffect(() => {
    if (!polling) return;
    const timer = setInterval(() => loadStatus(), 2000);
    return () => clearInterval(timer);
  }, [polling, loadStatus]);
  useEffect(() => {
    if (!summary || tab !== 'documents' || !document || !shouldScroll.current) return;
    shouldScroll.current = false;
    scrollTo(previewPanel.current);
  }, [document, tab, summary]);

  const visible = useMemo(() => (summary?.documents || []).filter(doc => matchesFilter(doc.state, filter) && doc.title.toLowerCase().includes(documentQuery.trim().toLowerCase())), [summary, documentQuery, filter]);
  const readyPercent = summary?.documentCount ? Math.round(summary.readyCount / summary.documentCount * 100) : 0;
  async function act(name, callback) {
    if (action.current) return;
    action.current = name; setBusy(name); setError(''); setNotice('');
    try { await callback(); } catch (err) { if (alive.current) setError(message(err)); }
    finally { action.current = ''; if (alive.current) setBusy(''); }
  }
  function selectFile(value) {
    setFileError(''); setNotice('');
    if (!value) return;
    if (!/\.(txt|md|markdown)$/i.test(value.name) || !value.size || value.size > 256 * 1024) {
      setFileError('请选择非空、256KB 以内的 TXT 或 Markdown 文件。'); return;
    }
    setFile(value); setTitle(value.name.replace(/\.(txt|md|markdown)$/i, '').slice(0, 200));
  }
  function removeFile() {
    setFile(null); setTitle(''); setFileError('');
    if (uploadInput.current) uploadInput.current.value = '';
  }
  function closeDocument() {
    documentRequest.current++; setSelectedId(''); setDocument(null); setDocumentLoading(false); setDocumentError('');
  }
  function openUpload() {
    setTab('documents');
    requestAnimationFrame(() => { scrollTo(uploadPanel.current); uploadInput.current?.focus({ preventScroll: true }); });
  }
  async function sync() {
    await act('sync', async () => {
      const { data } = await api.post('/knowledge-base/sync');
      if (!alive.current) return;
      setNotice('同步完成：' + data.queued + ' 篇进入队列，' + data.pending + ' 篇完成分块、待配置千帆，' + data.skipped + ' 篇无需重复处理' + (data.failed ? '，' + data.failed + ' 篇处理失败' : '') + '。');
      if (data.failed) setError(data.errors?.[0]?.message || '部分文档处理失败，请检查文档状态。');
      await loadStatus();
    });
  }
  async function reindex(doc) {
    await act('reindex:' + doc.knowledgePointId, async () => {
      const { data } = await api.post('/knowledge-base/documents/' + doc.knowledgePointId + '/reindex');
      if (!alive.current) return;
      if (data.index.state === 'failed') setError(data.index.message);
      else setNotice(data.index.state === 'pending_configuration' ? '分块已保存，配置千帆后会自动生成向量。' : '已提交索引任务，完成后会更新状态。');
      await loadStatus();
      if (selectedId === doc.knowledgePointId) await showDocument(doc.knowledgePointId);
    });
  }
  async function upload(event) {
    event.preventDefault();
    if (!file) { setFileError('请先选择一份文档。'); return; }
    await act('upload', async () => {
      const form = new FormData(); form.append('file', file);
      if (title.trim()) form.append('title', title.trim());
      const { data } = await api.post('/knowledge-base/upload', form);
      if (!alive.current) return;
      setNotice(data.index.state === 'pending_configuration' ? '文档已保存并分块；连接千帆后同步，即可开始语义检索。' : data.index.state === 'failed' ? data.index.message : '文档已导入，正在等待向量化。');
      removeFile(); await loadStatus();
      if (alive.current) await showDocument(data.knowledgePoint._id);
    });
  }
  async function previewText() {
    await act('preview', async () => {
      const { data } = await api.post('/knowledge-base/preview', { content, strategy });
      if (alive.current) setPreview(data);
    });
  }
  async function searchText(event) {
    event.preventDefault();
    if (!searchable || !query.trim()) return;
    const submitted = query.trim();
    await act('search', async () => {
      setSearch(null);
      const { data } = await api.post('/knowledge-base/search', { query: submitted, topK: 4 });
      if (alive.current) setSearch({ query: submitted, results: data.results });
    });
  }
  const tabs = [['documents', '文档与索引', 'book'], ['experiment', '分块实验', 'layers'], ['search', '语义检索', 'search']];
  function navigateTabs(event, index) {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length - 1 : (index + (event.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length;
    setTab(tabs[next][0]); tabButtons.current[next]?.focus();
  }

  return <div className="page rag-page">
    <div className="rag-masthead"><span>FEYNMAN / PRIVATE COLLECTION</span><span><Icon name="lock" size={12} />只对你可见</span></div>
    <div className="library-heading rag-heading"><div><span className="overline">整理资料 · 连接知识</span><h1>私有知识库<span className="rag-heading-number">/ 11</span></h1><p>把学习资料收进来，让每一段知识都能被找到。</p></div><div className="rag-heading-actions"><Link className="button button-light" to="/agent"><Icon name="spark" size={16} />AI助手</Link><Link className="button button-light" to="/kp/new">新建知识点</Link><button type="button" className="button button-primary" onClick={openUpload}><Icon name="upload" size={16} />导入文档</button></div></div>
    {error && <div className="error-banner rag-message" role="alert"><Icon name="info" size={17} /><span>{error}</span><button type="button" aria-label="关闭错误提示" onClick={() => setError('')}><Icon name="close" size={16} /></button></div>}
    {notice && <div className="rag-notice rag-message" role="status"><Icon name="check" size={17} /><span>{notice}</span><button type="button" aria-label="关闭提示" onClick={() => setNotice('')}><Icon name="close" size={16} /></button></div>}
    {!summary ? <section className="rag-loading" role="status">{error ? <button className="button button-light" onClick={() => loadStatus(true)}>重新加载</button> : <><span className="evaluation-spinner" />正在打开你的资料架…</>}</section> : <>
      <section className="rag-overview" aria-label="知识库概况">
        <div className="rag-overview-copy"><span className="rag-kicker">A LIBRARY OF YOUR OWN</span><h2>让零散的记录，成为有联系的知识。</h2><p>{configured ? '新笔记和已有资料都会自动整理，索引完成后用问题找到相关片段。' : '现在就可以导入资料、查看分块。连接千帆后，让笔记成为可检索的知识。'}</p><div className="rag-flow"><span><b>01</b>收集资料</span><i>→</i><span><b>02</b>整理分块</span><i>→</i><span className={!configured ? 'waiting' : ''}><b>03</b>建立索引</span><i>→</i><span className={!searchable ? 'waiting' : ''}><b>04</b>语义检索</span></div></div>
        <div className={'rag-provider ' + (configured ? 'configured' : '')}><div className="rag-provider-top"><span className="rag-provider-icon"><Icon name="layers" size={24} /></span><span className="rag-connection-dot" /><span>{configured ? '已填写服务配置' : '资料整理已可用'}</span></div><strong>{configured ? '千帆已配置' : '等待连接千帆'}</strong><p>{configured ? searchable ? '已有资料可以进行语义检索。' : '已有笔记会自动整理，索引完成后即可检索。' : '文档导入和分块实验无需等待。'}</p><div className="rag-readiness"><span>可检索文档 <b>{summary.readyCount} / {summary.documentCount}</b></span><progress value={summary.readyCount} max={Math.max(1, summary.documentCount)} aria-label="可检索文档进度" /><small>{configured ? '索引就绪率 ' + readyPercent + '%' : '配置千帆后自动补齐向量'}</small></div><details className="rag-connection-details"><summary>{configured ? '查看服务信息' : '如何开始检索？'}</summary><p>{configured ? summary.provider.model + ' · 配置不代表权限验证成功，请以索引结果为准。' : '在后端填写千帆凭证，重启服务后打开或刷新知识库。已有文档和分块会保留。'}</p></details></div>
      </section>
      <div className="rag-stats" aria-label="文档统计"><div><span className="rag-stat-icon"><Icon name="book" size={18} /></span><strong>{summary.documentCount}</strong><span>知识文档</span></div><div><span className="rag-stat-icon"><Icon name="layers" size={18} /></span><strong>{summary.chunkCount}</strong><span>已整理文本块</span></div><div><span className="rag-stat-icon"><Icon name="check" size={18} /></span><strong>{summary.readyCount}</strong><span>可检索文档</span></div></div>
      <div className="rag-toolbar"><div className="rag-tabs" role="tablist" aria-label="知识库工作区">{tabs.map(([key, label, icon], index) => <button type="button" role="tab" key={key} id={'rag-tab-' + key} aria-selected={tab === key} aria-controls={'rag-panel-' + key} tabIndex={tab === key ? 0 : -1} ref={node => { tabButtons.current[index] = node; }} onKeyDown={event => navigateTabs(event, index)} onClick={() => setTab(key)}><Icon name={icon} size={16} />{label}{key === 'documents' && <span>{summary.documentCount}</span>}</button>)}</div><button className="button button-light rag-sync" disabled={Boolean(busy)} onClick={sync}><Icon name="refresh" size={15} className={busy === 'sync' ? 'rag-spinning' : ''} />{busy === 'sync' ? '正在同步…' : '同步知识库'}</button></div>

      {tab === 'documents' && <div id="rag-panel-documents" role="tabpanel" aria-labelledby="rag-tab-documents">
        <div className="rag-document-grid">
          <section className="rag-panel rag-library"><div className="rag-panel-title"><div><span className="rag-kicker">THE COLLECTION</span><h2>我的文档</h2></div><button type="button" className="rag-text-button" disabled={refreshing} onClick={() => loadStatus(true)}><Icon name="refresh" size={14} className={refreshing ? 'rag-spinning' : ''} />{refreshing ? '刷新中' : '刷新'}</button></div>
            <div className="rag-document-tools"><label className="rag-search-field"><Icon name="search" size={16} /><input type="search" aria-label="搜索知识文档" placeholder="查找文档标题" value={documentQuery} onChange={e => setDocumentQuery(e.target.value)} /></label><select aria-label="筛选索引状态" value={filter} onChange={e => setFilter(e.target.value)}>{Object.entries(filters).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></div>
            <div className="rag-list-caption"><span>{documentQuery || filter !== 'all' ? '找到 ' + visible.length + ' / ' + summary.documentCount + ' 份文档' : '共 ' + summary.documentCount + ' 份文档'}</span><span>保存后自动整理</span></div>
            {visible.length ? <div className="rag-documents">{visible.map(doc => <article className={'rag-document ' + (selectedId === doc.knowledgePointId ? 'selected' : '')} key={doc.knowledgePointId}><span className="rag-document-icon"><Icon name="file" size={21} /></span><div className="rag-document-body"><div className="rag-document-title"><Link to={'/kp/' + doc.knowledgePointId}>{doc.title}</Link><span className={'rag-state ' + doc.state}><i />{states[doc.state] || doc.state}</span></div><div className="rag-document-meta"><span>{doc.chunkCount} 个文本块</span>{doc.dimension > 0 && <span>{doc.dimension} 维</span>}{dateLabel(doc.updatedAt) && <span>{dateLabel(doc.updatedAt)} 更新</span>}</div>{['failed', 'stale', 'retrying', 'interrupted', 'not_indexed'].includes(doc.state) && <p className="rag-document-problem">{doc.message}</p>}{doc.state === 'pending_configuration' && <p className="rag-document-problem">分块已保存；配置千帆后会自动生成向量。</p>}<div className="rag-document-actions"><button type="button" className="rag-document-preview" aria-pressed={selectedId === doc.knowledgePointId} onClick={() => showDocument(doc.knowledgePointId)}>查看分块<Icon name="arrow" size={14} /></button><button type="button" className="rag-text-button" disabled={Boolean(busy) || processingStates.includes(doc.state)} onClick={() => reindex(doc)}><Icon name="refresh" size={13} />{busy === 'reindex:' + doc.knowledgePointId ? '提交中…' : doc.state === 'failed' ? '重试索引' : doc.state === 'pending_configuration' ? '刷新分块' : doc.state === 'not_indexed' ? '整理分块' : '重新索引'}</button></div></div></article>)}</div> : <div className="rag-empty"><span><Icon name={summary.documentCount ? 'search' : 'book'} size={30} /></span><h3>{summary.documentCount ? '没有匹配的文档' : '从第一份资料开始'}</h3><p>{summary.documentCount ? '换一个关键词，或清除状态筛选。' : '导入文档，或同步已有知识点，慢慢建立你的资料架。'}</p><button type="button" className="button button-light" onClick={summary.documentCount ? () => { setDocumentQuery(''); setFilter('all'); } : openUpload}>{summary.documentCount ? '清除筛选' : '导入第一份文档'}</button></div>}
          </section>
          <form ref={uploadPanel} className="rag-panel rag-upload" onSubmit={upload}><div className="rag-panel-title"><div><span className="rag-kicker">ADD TO YOUR LIBRARY</span><h2>导入学习资料</h2></div><Icon name="upload" size={20} /></div><p className="rag-upload-intro">一份文档，一个新的知识起点。</p>
            <label className={'rag-file-zone ' + (dragging ? 'dragging' : '') + (file ? 'has-file' : '') + (busy ? ' disabled' : '')} onDragOver={e => { e.preventDefault(); if (!busy) setDragging(true); }} onDragLeave={e => { if (!e.currentTarget.contains(e.relatedTarget)) setDragging(false); }} onDrop={e => { e.preventDefault(); setDragging(false); if (busy) return; if (e.dataTransfer.files.length !== 1) { setFileError('每次请选择一份文档。'); return; } selectFile(e.dataTransfer.files[0]); }}><span className="rag-upload-symbol"><Icon name={file ? 'file' : 'upload'} size={25} /></span><strong>{file ? file.name : dragging ? '松开即可选择' : '点击选择，或拖入文档'}</strong><span>{file ? sizeLabel(file.size) + ' · 点击更换文件' : 'TXT / Markdown · 最大 256KB'}</span><input ref={uploadInput} type="file" accept=".txt,.md,.markdown" aria-label="选择学习文档" aria-describedby="rag-file-help" disabled={Boolean(busy)} onChange={e => selectFile(e.target.files?.[0])} /></label>
            {file && <div className="rag-file-selected"><span><Icon name="check" size={13} />文件已选择</span><button type="button" className="rag-text-button" disabled={Boolean(busy)} onClick={removeFile}>移除文件<Icon name="close" size={13} /></button></div>}
            {fileError && <p className="rag-field-error" role="alert">{fileError}</p>}
            <label htmlFor="document-title" className="field-label">文档标题 <span>可选</span></label><input id="document-title" maxLength={200} placeholder="默认使用文件名" value={title} disabled={Boolean(busy)} onChange={e => setTitle(e.target.value)} /><p id="rag-file-help" className="rag-upload-help">正文最多 50,000 字符；支持 UTF-8 和带 BOM 的 UTF-16 文本。</p><button className="button button-primary" disabled={Boolean(busy) || !file}>{busy === 'upload' ? <><span className="rag-button-spinner" />正在导入…</> : <>导入并建立索引<Icon name="arrow" size={16} /></>}</button><span className="rag-upload-private"><Icon name="lock" size={12} />仅保存到你的学习空间</span>
          </form>
        </div>
        {selectedId && <section ref={previewPanel} className="rag-panel rag-preview-panel" aria-busy={documentLoading}><div className="rag-panel-title"><div><span className="rag-kicker">A CLOSER LOOK</span><h2>文档分块</h2></div><button type="button" className="rag-text-button" onClick={closeDocument}>收起<Icon name="close" size={16} /></button></div>{documentLoading ? <div className="rag-inline-loading" role="status"><span className="evaluation-spinner" />正在整理预览…</div> : documentError ? <div className="rag-preview-error" role="alert"><p>{documentError}</p><button className="button button-light" onClick={() => showDocument(selectedId)}>重试预览</button></div> : document && <RagChunkViewer data={document} />}</section>}
      </div>}

      {tab === 'experiment' && <section className="rag-panel rag-experiment" id="rag-panel-experiment" role="tabpanel" aria-labelledby="rag-tab-experiment"><div className="rag-panel-title"><div><span className="rag-kicker">EXPLORE THE BOUNDARIES</span><h2>试一试，文字怎样分成块</h2></div><span className="rag-free-label"><Icon name="check" size={13} />无需连接千帆</span></div><p className="rag-section-intro">选择一种切分方式，观察段落边界、文本长度和重叠内容。</p><div className="rag-strategies">{Object.entries(strategies).map(([key, value], index) => <label key={key} className={strategy === key ? 'selected' : ''}><div><span className="rag-strategy-number">{String(index + 1).padStart(2, '0')}</span><span className="rag-strategy-tag">{value.tag}</span><input type="radio" name="strategy" value={key} checked={strategy === key} disabled={Boolean(busy)} onChange={() => { setStrategy(key); setPreview(null); }} /></div><strong>{value.title}</strong><p>{value.description}</p><small>{value.suited}</small></label>)}</div>
        <div className="rag-experiment-workspace"><div className="rag-experiment-source"><div className="rag-source-heading"><label className="field-label" htmlFor="split-text">待分割文本</label><button type="button" className="rag-text-button" disabled={Boolean(busy)} onClick={() => { setContent(sample); setPreview(null); }}>使用示例</button></div><textarea id="split-text" value={content} maxLength={50000} disabled={Boolean(busy)} onChange={e => { setContent(e.target.value); setPreview(null); }} /><div className="rag-experiment-footer"><span>{content.length.toLocaleString()} / 50,000 字符</span><button type="button" className="button button-primary" disabled={Boolean(busy) || !content.trim()} onClick={previewText}>{busy === 'preview' ? '正在分割…' : '预览分块'}<Icon name="arrow" size={15} /></button></div></div><div className="rag-experiment-result">{preview ? <RagChunkViewer data={preview} /> : <div className="rag-preview-placeholder"><Icon name="layers" size={36} /><h3>在这里看见文字的边界</h3><p>点击“预览分块”，比较三种方式如何组织同一段内容。</p><span>最多 {summary.chunkSize || 500} 字符 / 重叠 {summary.chunkOverlap || 50} 字符</span></div>}</div></div>
      </section>}

      {tab === 'search' && <section className="rag-panel rag-search" id="rag-panel-search" role="tabpanel" aria-labelledby="rag-tab-search"><div className="rag-search-intro"><span className="rag-search-emblem"><Icon name="search" size={27} /></span><span className="rag-kicker">FOLLOW A QUESTION</span><h2>从一个问题，找到相关知识。</h2><p>{searchable ? '在自己的资料中寻找答案的线索。检索会调用一次向量服务。' : configured ? '还没有可检索的文档。同步资料，等待索引完成后再试。' : '连接千帆并完成索引后，可以通过语义找到相关的笔记片段。'}</p></div><form onSubmit={searchText}><label className="rag-search-field"><Icon name="search" size={19} /><input aria-label="检索问题" placeholder="你想从笔记中找到什么？" maxLength={1000} value={query} onChange={e => setQuery(e.target.value)} disabled={!searchable || Boolean(busy)} /></label><button className="button button-primary" disabled={!searchable || Boolean(busy) || !query.trim()}>{busy === 'search' ? '正在检索…' : '检索片段'}<Icon name="arrow" size={16} /></button></form>
        {searchable ? <div className="rag-question-ideas"><span>可以这样问</span>{['useEffect 如何清理副作用？', 'React 与 Vue 如何管理状态？'].map(idea => <button type="button" key={idea} disabled={Boolean(busy)} onClick={() => setQuery(idea)}>{idea}<Icon name="arrow" size={13} /></button>)}</div> : <div className="rag-search-waiting"><Icon name="lock" size={15} /><span>你的资料已保留，等待检索服务就绪。</span><button type="button" className="rag-text-button" onClick={() => setTab('documents')}>查看文档<Icon name="arrow" size={14} /></button></div>}
        {search && <div className="rag-search-results"><div className="rag-results-heading"><h3>找到 {search.results.length} 个相关片段</h3><span>问题：{search.query}</span></div>{search.results.length ? search.results.map((result, index) => <article className="rag-search-result" key={index}><div className="rag-result-meta"><span className="rag-result-number">{String(index + 1).padStart(2, '0')}</span><Link to={'/kp/' + result.metadata.knowledgePointId}><Icon name="file" size={15} />{result.metadata.title}</Link><span className="rag-result-score">相似度 {result.score.toFixed(3)}</span></div><p>{result.pageContent}</p><Link className="rag-text-button" to={'/kp/' + result.metadata.knowledgePointId}>阅读原文<Icon name="arrow" size={14} /></Link></article>) : <div className="rag-empty"><Icon name="search" size={30} /><h3>暂时没有相关片段</h3><p>尝试更具体的问题，或同步更多资料。</p></div>}</div>}
      </section>}
      <div className="rag-page-footer"><span><Icon name="lock" size={12} />知识只属于你</span><span>收集 · 整理 · 重新理解</span></div>
    </>}
  </div>;
}
