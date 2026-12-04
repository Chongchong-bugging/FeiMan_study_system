import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { loadNote, draft, saveDraft, queueNote } from '../offline/repository.js';
import { newPointId } from '../offline/syncCore.js';
import { useOffline } from '../context/OfflineContext.jsx';
import ContentRenderer from '../components/ContentRenderer';
import RichTextEditor from '../components/RichTextEditor';
import { statuses } from '../utils/knowledgeStatus';
const sample = `## 什么是真正的理解？

用自己的话解释一个概念，并找出解释中的空白。

| 阶段 | 行动 |
| --- | --- |
| 学习 | 阅读并整理 |
| 解释 | 用自己的话复述 |

行内公式：$E=mc^2$

$$
\\int_a^b f(x)\\,dx = F(b)-F(a)
$$

\`\`\`mermaid
flowchart LR
  A[学习] --> B[解释]
  B --> C[发现空白]
  C --> A
\`\`\`
`;
export default function KnowledgePointFormPage() {
  const { id } = useParams(), navigate = useNavigate();
  const { owner, syncNow } = useOffline();
  const baseline = useRef(null), draftPointId = useRef(null);
  const [draftMessage, setDraftMessage] = useState('');
  const [title, setTitle] = useState(''), [content, setContent] = useState(''), [format, setFormat] = useState('markdown');
  const [status, setStatus] = useState('not_started'), [review, setReview] = useState(false);
  const [initialHtml, setInitialHtml] = useState(''), [loading, setLoading] = useState(Boolean(id)), [saving, setSaving] = useState(false), [error, setError] = useState(''), [dirty, setDirty] = useState(false);
  const textarea = useRef(null);
  useEffect(() => {
    let active = true;
    setLoading(Boolean(id)); setError(''); setTitle(''); setContent(''); setInitialHtml(''); setFormat('markdown'); setStatus('not_started'); setReview(false); setDirty(false);
    baseline.current = null; draftPointId.current = id || newPointId(); setDraftMessage('');
    setLoading(true);
    (async () => {
      const saved = await draft(owner, id || 'new');
      const p = saved || (id ? await loadNote(owner, id) : null);
      if (!active || !p) return;
      setTitle(p.title); setContent(p.content); setInitialHtml(p.content); setFormat(p.contentFormat || 'markdown'); setStatus(p.status); setReview(p.reviewList);
      baseline.current = saved ? saved.baseline : p; draftPointId.current = saved?.pointId || draftPointId.current;
      if (saved) { setDirty(true); setDraftMessage('已恢复本机草稿'); }
    })().catch(err => { if (active) setError(err.response?.data?.msg || err.message || '加载失败。'); }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [id, owner]);
  useEffect(() => {
    if (!dirty || loading || saving || !owner) return;
    const timer = setTimeout(() => saveDraft(owner, id || 'new', { title, content, contentFormat: format, status, reviewList: review, baseline: baseline.current, pointId: draftPointId.current })
      .then(() => setDraftMessage('草稿已自动保存到本机')).catch(err => setError(err.message)), 500);
    return () => clearTimeout(timer);
  }, [owner, id, title, content, format, status, review, dirty, loading, saving]);
  useEffect(() => {
    const handler = e => { if (dirty) { e.preventDefault(); e.returnValue = ''; } };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [dirty]);
  function change(setter, value) { setter(value); setDirty(true); }
  function switchFormat(next) {
    if (next === format) return;
    if (content.trim() && !window.confirm('切换格式将清空当前正文，是否继续？')) return;
    setFormat(next); setContent(''); setInitialHtml(''); setDirty(true);
  }
  function insert(before, after = '') {
    const node = textarea.current, start = node.selectionStart, end = node.selectionEnd;
    setContent(content.slice(0, start) + before + (content.slice(start, end) || '文字') + after + content.slice(end)); setDirty(true);
    requestAnimationFrame(() => { node.focus(); node.setSelectionRange(start + before.length, start + before.length + (end - start || 2)); });
  }
  async function submit(e) {
    e.preventDefault();
    if (!title.trim() || !content.trim()) { setError('请填写标题和正文。'); return; }
    if (content.length > 50000) { setError('正文不能超过 50,000 个字符。'); return; }
    setSaving(true); setError('');
    try {
      const payload = { title, content, contentFormat: format, status, reviewList: review };
      const data = await queueNote(owner, id || (owner ? draftPointId.current : null), payload, { baseline: baseline.current, editorId: id || 'new' });
      syncNow();
      setDirty(false); navigate(`/kp/${data._id}`, { replace: true });
    } catch (err) { setError(err.response?.data?.msg || err.message || '保存失败，正文仍保留在当前页面。'); } finally { setSaving(false); }
  }
  if (loading) return <div className="page" role="status">正在加载知识点…</div>;
  return <div className="page editor-page"><Link className="back-link" to="/" onClick={e => { if (dirty && !window.confirm('放弃尚未保存的修改？')) e.preventDefault(); }}>← 返回知识库</Link><form onSubmit={submit}><div className="library-heading"><div><span className="overline">{id ? '编辑记录' : '新的记录'} / NOTE</span><h1>{id ? '编辑知识点' : '写下你的理解'}</h1></div><button className="button button-primary" disabled={saving}>{saving ? '正在保存…' : '保存知识点 ↗'}</button></div>{error && <p className="error-banner" role="alert">{error}</p>}{owner && <p className="innovation-hint" role="status">{draftMessage || '编辑时自动保存本机草稿；保存知识点后自动同步到云端。'} <Link to="/sync">查看同步状态</Link></p>}<label className="field-label" htmlFor="note-title">知识点标题</label><input id="note-title" className="title-input" required maxLength={200} placeholder="给这个知识点一个清晰的标题" value={title} onChange={e => change(setTitle, e.target.value)} /><div className="editor-settings"><label>学习状态 <select value={status} onChange={e => change(setStatus, e.target.value)}>{Object.entries(statuses).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label><label><input type="checkbox" checked={review} onChange={e => change(setReview, e.target.checked)} /> 加入复习列表</label><span>{dirty ? '有未保存的修改' : '准备就绪'}</span></div><div className="editor-format"><div className="filter-tabs"><button type="button" className={format === 'markdown' ? 'selected' : ''} onClick={() => switchFormat('markdown')}>Markdown</button><button type="button" className={format === 'html' ? 'selected' : ''} onClick={() => switchFormat('html')}>富文本</button></div>{format === 'markdown' && <button type="button" className="plain-button" onClick={() => { if (!content || window.confirm('用示例替换当前正文？')) change(setContent, sample); }}>插入表格、公式与流程图示例</button>}</div><div className="editor-columns"><section className="editor-panel"><div className="panel-heading">正文 <span>{format === 'markdown' ? 'MARKDOWN' : 'RICH TEXT'}</span></div>{format === 'markdown' ? <><div className="markdown-toolbar"><button type="button" onClick={() => insert('**', '**')}>粗体</button><button type="button" onClick={() => insert('## ')}>标题</button><button type="button" onClick={() => insert('$', '$')}>公式</button><button type="button" onClick={() => insert('`', '`')}>代码</button></div><textarea ref={textarea} aria-label="Markdown 正文" maxLength={50000} value={content} onChange={e => change(setContent, e.target.value)} placeholder="从一个概念、一段解释开始…" /></> : <RichTextEditor initialValue={initialHtml} onChange={value => change(setContent, value)} />}<div className="editor-foot">{content.length.toLocaleString()} / 50,000 字符</div></section><section className="editor-panel preview-panel"><div className="panel-heading">实时预览 <span>PREVIEW</span></div>{content ? <ContentRenderer content={content} format={format} /> : <p className="preview-placeholder">你的内容将在这里呈现。</p>}</section></div></form></div>;
}
