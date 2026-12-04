import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { loadNote, cachedNote, queueNote, removeNote } from '../offline/repository.js';
import { useOffline } from '../context/OfflineContext.jsx';
import ContentRenderer from '../components/ContentRenderer';
import { statuses } from '../utils/knowledgeStatus';
export default function KnowledgePointDetailPage() {
  const { id } = useParams(), navigate = useNavigate();
  const { owner, epoch, syncNow } = useOffline();
  const [point, setPoint] = useState(null), [error, setError] = useState(''), [busy, setBusy] = useState(false);
  useEffect(() => { let active = true; setPoint(null); setError(''); loadNote(owner, id).then(data => { if (active) setPoint(data); }).catch(err => { if (active) setError(err.response?.data?.msg || err.message || '无法加载知识点。'); }); return () => { active = false; }; }, [id, owner]);
  useEffect(() => { let active = true; if (owner) cachedNote(owner, id).then(data => { if (active && data) setPoint(data); }).catch(() => {}); return () => { active = false; }; }, [epoch, owner, id]);
  async function remove() {
    if (!window.confirm(`确定删除「${point.title}」？此操作无法撤销。`)) return;
    setBusy(true);
    try { await removeNote(owner, id); navigate('/', { replace: true }); } catch (err) { setError(err.response?.data?.msg || err.message || '删除失败，请重试。'); setBusy(false); }
  }
  async function update(payload) {
    setBusy(true); setError('');
    try { const data = await queueNote(owner, id, { ...point, ...payload }, { baseline: point }); setPoint(data); syncNow(); } catch (err) { setError(err.response?.data?.msg || err.message || '更新失败，请重试。'); } finally { setBusy(false); }
  }
  return <div className="page detail-page"><Link className="back-link" to="/">← 返回知识库</Link>{error && <p role="alert" className="error-banner">{error}</p>}{point ? <><div className="library-heading"><div><span className="overline">知识笔记 / NOTE</span><h1>{point.title}</h1><p>最近更新于 {new Date(point.updatedAt || point.createdAt).toLocaleString('zh-CN')}</p></div><div className="detail-actions"><Link className="button button-primary" to={`/training/${id}`}>AI追问训练</Link><Link className="button button-light" to={`/feynman/${id}`}>开始复述</Link><Link className="button button-light" to={`/quiz/${id}`}>开始测评</Link><Link className="button button-light" to={`/kp/edit/${id}`}>编辑</Link><button className="plain-button danger" disabled={busy} onClick={remove}>删除</button></div></div><div className="editor-settings"><select disabled={busy} aria-label="学习状态" value={point.status} onChange={e => update({ status: e.target.value })}>{Object.entries(statuses).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select><button disabled={busy} className="plain-button" onClick={() => update({ reviewList: !point.reviewList })}>{point.reviewList ? '✓ 已加入复习列表' : '＋ 加入复习列表'}</button><Link className="detail-index-link" to={'/knowledge-base?document=' + id}>查看文档分块 <span aria-hidden="true">↗</span></Link></div>{point.localState && point.localState !== 'synced' && <p className="innovation-hint" role="status">{point.localState === 'pending' ? '已保存到本机，等待同步' : '存在同步冲突或受阻，内容保留在本机'} · <Link to="/sync">查看同步状态</Link></p>}<article className="note-paper"><ContentRenderer content={point.content} format={point.contentFormat} /></article></> : !error && <p role="status">正在加载知识点…</p>}</div>;
}
