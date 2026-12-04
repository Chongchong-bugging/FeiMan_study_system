import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useOffline } from '../context/OfflineContext.jsx';
import { localState } from '../offline/database.js';
import { clearLocal, listNotes, resolveConflict } from '../offline/repository.js';
import ContentRenderer from '../components/ContentRenderer.jsx';
import Icon from '../components/Icon.jsx';
import '../styles/innovations.css';

const labels = { synced: '已同步', pending: '等待同步', conflict: '版本冲突', blocked: '同步受阻' };
const dateLabel = value => {
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? date.toLocaleDateString('zh-CN', { month: 'numeric', day: 'numeric' }) : '';
};

export default function SyncCenterPage() {
  const { owner, epoch, state, message, syncNow } = useOffline();
  const [data, setData] = useState({ notes: [], queue: [], drafts: [] }), [error, setError] = useState(''), [busy, setBusy] = useState(false), [notice, setNotice] = useState(''), [downloading, setDownloading] = useState(false);
  useEffect(() => { let active = true; if (owner) localState(owner).then(value => { if (active) setData(value); }).catch(err => setError(err.message)); return () => { active = false; }; }, [owner, epoch]);
  async function action(work) { setBusy(true); setError(''); try { await work(); } catch (err) { setError(err.response?.data?.msg || err.message); } finally { setBusy(false); } }
  async function download() {
    setError(''); setNotice('');
    if (!navigator.onLine) { setNotice('当前离线：只能使用本机缓存，联网后再点一次才会拉取云端。'); return; }
    setDownloading(true);
    const before = data.notes.length;
    try {
      const rows = await listNotes(owner);
      const total = Array.isArray(rows) ? rows.length : before;
      setNotice(total === 0
        ? '云端暂时没有笔记，新建一篇后会自动同步上去。'
        : total === before
          ? `已和云端核对：${total} 篇笔记，本机内容都是最新的。`
          : `下载完成：本机笔记 ${before} → ${total} 篇。`);
      syncNow();
    } catch (err) {
      setError(err.response?.data?.msg || err.message || '下载失败，请检查后端服务是否已启动');
    } finally { setDownloading(false); }
  }
  function manualSync() {
    setNotice('');
    setError('');
    if (!data.queue.length) setNotice('本机没有待提交的修改，已经是最新状态。');
    syncNow();
  }

  const attention = data.notes.filter(row => row.state !== 'synced');
  const settled = data.notes.filter(row => row.state === 'synced');
  const syncing = state === 'syncing';

  function renderAttention(row) {
    return <section className={`innovation-card sync-card ${row.state}`} key={row.key}>
      <div className="innovation-card-heading"><Link to={`/kp/${row.point._id}`}>{row.point.title}</Link><span className={`sync-label ${row.state}`}>{labels[row.state]}</span></div>
      {row.error && <p role="alert">{row.error}</p>}
      {['conflict', 'blocked'].includes(row.state) && <>
        <p className="innovation-hint">本机版本与云端版本不一致，需要你选一个保留。</p>
        <div className="conflict-columns">
          <div><h3>本机内容</h3><strong>{row.point.title}</strong><ContentRenderer content={row.point.content} format={row.point.contentFormat} /></div>
          <div><h3>云端内容</h3>{row.remote ? <><strong>{row.remote.title}</strong><ContentRenderer content={row.remote.content} format={row.remote.contentFormat} /></> : <p>云端已删除，或未提供可比较内容。</p>}</div>
        </div>
        <div className="innovation-actions">
          <button className="button button-primary" disabled={busy || !row.remote} onClick={() => { if (window.confirm('以本机内容更新当前云端版本？')) action(async () => { await resolveConflict(owner, row.point._id, 'local'); syncNow(); }); }}>保留本机</button>
          <button className="button button-light" disabled={busy} onClick={() => { if (window.confirm('放弃本机待同步修改，采用云端内容？')) action(() => resolveConflict(owner, row.point._id, 'remote')); }}>采用云端</button>
          <button className="button button-light" disabled={busy} onClick={() => action(async () => { await resolveConflict(owner, row.point._id, 'duplicate'); syncNow(); })}>另存本机副本</button>
        </div>
      </>}
      {row.state === 'pending' && <p className="innovation-hint">已保存在本机，恢复联网后自动提交。如果云端也被改过，这里会保留两份内容让你选择。</p>}
    </section>;
  }

  return <div className="page innovation-page">
    <header className="innovation-head">
      <div><span className="overline">本机与云端 / SYNC</span><h1>同步中心</h1><p>先保存到本机，再自动同步。断网也能编辑已下载的笔记；登录和 AI 训练需要联网。</p></div>
      <div className="innovation-actions innovation-head-actions">
        <button className="button button-primary" disabled={busy || !owner} onClick={manualSync}>{syncing ? '正在同步…' : '立即同步'}</button>
        <button className="button button-light" disabled={busy || downloading || !owner} aria-busy={downloading} title={!owner ? '请先登录以启用本机工作空间' : undefined} onClick={download}>{downloading ? '正在下载…' : '下载 / 更新知识库'}</button>
      </div>
    </header>
    {!owner && <p className="error-banner">请重新登录以启用本机工作空间。</p>}
    {(error || message) && <p className="error-banner" role="alert">{error || message}</p>}
    {notice && <p className="sync-ok sync-notice" role="status"><Icon name="check" size={15} />{notice}</p>}

    <div className="innovation-stats">
      <span><strong>{data.notes.length}</strong> 本机笔记</span>
      <span data-tone={data.queue.length ? 'warn' : undefined}><strong>{data.queue.length}</strong> 待同步</span>
      <span><strong>{data.drafts.length}</strong> 自动草稿</span>
      <span>{syncing ? '正在同步…' : '修改会自动同步'}</span>
    </div>

    {attention.length > 0
      ? <section className="sync-group"><h2 className="sync-group-title" data-tone="warn">需要处理 <span>{attention.length}</span></h2><div className="sync-list">{attention.map(renderAttention)}</div></section>
      : data.notes.length > 0 && !notice && <p className="sync-ok" role="status"><Icon name="check" size={15} />所有笔记都已同步到云端，没有待处理的内容。</p>}

    {settled.length > 0 && <details className="sync-settled">
      <summary><span>已同步 <b>{settled.length}</b></span><span className="sync-settled-hint">展开查看</span></summary>
      <ul className="sync-settled-list">
        {settled.map(row => <li key={row.key}>
          <i aria-hidden="true" />
          <Link to={`/kp/${row.point._id}`}>{row.point.title}</Link>
          <small>{dateLabel(row.localUpdatedAt || row.point.updatedAt)}</small>
        </li>)}
      </ul>
    </details>}

    {!data.notes.length && <div className="sync-empty"><h2>还没有本机笔记</h2><p>联网下载知识库，或<Link to="/kp/new">新建一篇笔记</Link>。</p></div>}

    {data.notes.length > 0 && <section className="sync-danger">
      <div><h2>本机数据</h2><p>清除后这台设备上的笔记与草稿会被删除，云端内容保留。共享电脑上离开前建议清除。</p></div>
      <button className="button button-light danger-outline" disabled={busy || !owner || data.queue.length > 0} onClick={() => { if (window.confirm('清除当前账号在本机的笔记和所有草稿？云端内容仍保留。')) action(() => clearLocal(owner)); }}>清除本机数据</button>
    </section>}
  </div>;
}