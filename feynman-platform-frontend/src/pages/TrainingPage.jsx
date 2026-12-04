import { useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import api from '../api/axios.js';
import { sendTrainingTurn } from '../api/training.js';
import { useOffline } from '../context/OfflineContext.jsx';
import { listNotes, draft, saveDraft } from '../offline/repository.js';
import TrainingVoiceInput from '../components/TrainingVoiceInput.jsx';
import { statuses } from '../utils/knowledgeStatus.js';
import '../styles/innovations.css';
export default function TrainingPage() {
  const { owner } = useOffline(), { id } = useParams();
  return <TrainingWorkspace key={`${owner}:${id || ''}`} />;
}
function TrainingWorkspace() {
  const { id } = useParams(), { owner } = useOffline();
  const [notes, setNotes] = useState([]), [notesReady, setNotesReady] = useState(false), [pointId, setPointId] = useState(id || ''), [rounds, setRounds] = useState(3);
  const [session, setSession] = useState(null), [history, setHistory] = useState([]), [answer, setAnswer] = useState('');
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [streamText, setStreamText] = useState(''), [stage, setStage] = useState(''), [draftState, setDraftState] = useState('');
  const pending = useRef(null), controller = useRef(null), active = useRef(true), creation = useRef(null);
  const refreshHistory = () => api.get('/training/sessions', { timeout: 10000 }).then(({ data }) => { if (active.current) setHistory(data); });
  useEffect(() => {
    active.current = true;
    setNotesReady(false);
    listNotes(owner).then(data => { if (active.current) { setNotes(data); setPointId(id || data[0]?._id || ''); } }).catch(err => setError(err.message))
      .finally(() => { if (active.current) setNotesReady(true); });
    refreshHistory().catch(() => {});
    return () => { active.current = false; controller.current?.abort(); };
  }, [owner, id]);
  useEffect(() => {
    if (!session || !owner || busy) return;
    const timer = setTimeout(() => saveDraft(owner, `training:${session._id}`, { answer, pending: pending.current })
      .then(() => { if (active.current) setDraftState('回答草稿已保存到本机'); }).catch(err => { if (active.current) setError(err.message); }), 500);
    return () => clearTimeout(timer);
  }, [answer, session?._id, owner, busy]);
  async function resume(sessionId) {
    setBusy(true); setError(''); setStreamText('');
    try {
      const { data } = await api.get(`/training/sessions/${sessionId}`, { timeout: 10000 });
      const saved = await draft(owner, `training:${sessionId}`);
      if (!active.current) return;
      setSession(data); setPointId(data.knowledgePoint);
      const unresolved = saved?.pending && saved.pending.version === data.version && data.status === 'active';
      pending.current = unresolved ? saved.pending : null;
      setAnswer(unresolved || !saved?.pending ? saved?.answer || '' : '');
      setDraftState(saved ? '已恢复本机回答草稿' : '');
    } catch (err) { if (active.current) setError(err.response?.data?.msg || err.message); }
    finally { if (active.current) setBusy(false); }
  }
  async function start() {
    setBusy(true); setError('');
    if (!creation.current || creation.current.knowledgePointId !== pointId || creation.current.maxRounds !== rounds) creation.current = { knowledgePointId: pointId, maxRounds: rounds, clientRequestId: crypto.randomUUID() };
    try { const { data } = await api.post('/training/sessions', creation.current, { timeout: 15000 }); if (!active.current) return; setSession(data); setAnswer(''); pending.current = null; creation.current = null; refreshHistory().catch(() => {}); }
    catch (err) { if (active.current) setError(err.response?.data?.msg || err.message); }
    finally { if (active.current) setBusy(false); }
  }
  async function submit(finish = false) {
    if (!answer.trim()) { setError('先写下或录制你的回答。'); return; }
    setBusy(true); setError(''); setStreamText(''); setStage('AI 正在阅读你的解释…'); controller.current = new AbortController();
    const request = pending.current?.answer === answer && pending.current.version === session.version && pending.current.finish === finish ? pending.current : { requestId: crypto.randomUUID(), version: session.version, answer, finish };
    pending.current = request;
    try {
      await saveDraft(owner, `training:${session._id}`, { answer, pending: request });
      await sendTrainingTurn(session._id, request, { signal: controller.current.signal, onEvent: (event, data) => {
        if (!active.current) return;
        if (event === 'delta') setStreamText(value => value + data.text);
        if (event === 'stage') setStage(data.message);
        if (event === 'done') { pending.current = null; setSession(data.session); setAnswer(''); setStreamText(''); setDraftState('回答已保存到云端'); }
      } });
      await saveDraft(owner, `training:${session._id}`, { answer: '', pending: null }); refreshHistory().catch(() => {});
    } catch (err) { if (active.current) setError(controller.current.signal.aborted ? '训练已停止，回答保存在本机。恢复记录后可以继续。' : err.message); }
    finally { if (active.current) { setBusy(false); setStage(''); } }
  }
  const selected = notes.find(point => point._id === pointId), reportSources = session?.turns.at(-1)?.sources || [];
  return <div className="page innovation-page">
    <header className="innovation-head"><div><span className="overline">把知识讲清楚 / FEYNMAN LAB</span><h1>AI 追问训练</h1><p>你来当老师，AI 当学生。解释、追问、再解释，最后用原文核对知识缺口。</p></div></header>
    {error && <p role="alert" className="error-banner">{error}</p>}
    <div className="training-grid"><section>
      {!session ? <div className="innovation-card training-setup">
        <div className="setup-head"><h2>开始一次训练</h2><ol className="setup-steps"><li>你讲解</li><li>AI 追问</li><li>缺口报告</li></ol></div>
        <div className="setup-body">
          <div className="setup-picker">
            <span className="field-label" id="training-note-label">选择知识点{notes.length > 0 && <b>{notes.length}</b>}</span>
            {notes.length
              ? <div className="note-picker" role="group" aria-labelledby="training-note-label">{notes.map(point => {
                const unsynced = Boolean(point.localState && point.localState !== 'synced');
                return <button type="button" key={point._id} className="note-option" aria-pressed={point._id === pointId} disabled={busy} onClick={() => setPointId(point._id)}>
                  <span className="note-option-title">{point.title}</span>
                  <span className={`note-option-status ${point.status}`}>{statuses[point.status] || '待学习'}</span>
                  {unsynced && <span className="note-option-warn">待同步</span>}
                </button>;
              })}</div>
              : <p className="setup-picker-empty">{notesReady ? <>还没有可训练的笔记。<Link to="/kp/new">先写一篇知识点</Link></> : '正在加载知识点…'}</p>}
          </div>
          <div className="setup-side">
            <label className="field-label" htmlFor="training-rounds">训练轮数</label>
            <select id="training-rounds" aria-label="训练轮数" value={rounds} onChange={e => setRounds(Number(e.target.value))}><option value={3}>3 轮</option><option value={5}>5 轮</option></select>
            <button className="button button-primary setup-start" disabled={busy || !pointId || Boolean(selected?.localState && selected.localState !== 'synced')} onClick={start}>{busy ? '正在创建…' : '开始训练'}</button>
          </div>
        </div>
        {selected?.localState && selected.localState !== 'synced' && <p className="innovation-hint">请先在<Link to="/sync">同步中心</Link>同步这篇笔记。</p>}
      </div>
      : <><div className="session-head"><div className="innovation-card-heading"><h2>{session.snapshot.title}</h2><span className="sync-label">{session.status === 'completed' ? '训练完成' : `已完成 ${session.version} / ${session.maxRounds} 轮`}</span></div>
        <div className="session-progress" role="progressbar" aria-label="训练进度" aria-valuemin={0} aria-valuemax={session.maxRounds} aria-valuenow={session.version}><i style={{ width: `${Math.round(Math.min(1, session.version / Math.max(1, session.maxRounds)) * 100)}%` }} /></div>
        <p className="innovation-hint">依据开始训练时的笔记快照。每轮完成后保存云端，回答草稿保存在本机。</p></div>
        <div className="training-transcript">
        <div className="training-turn"><strong>AI 学生 · 首个问题</strong>{session.question}</div>
        {session.turns.map((turn, index) => <div key={index}><div className="training-turn answer"><strong>我的解释 · 第 {index + 1} 轮</strong>{turn.answer}</div><div className="training-turn"><strong>AI 学生</strong>{turn.assistant}</div><div className="training-sources">{turn.sources.map(source => <details key={source.number}><summary>原文 [{source.number}] · {source.title} · 第 {source.chunkIndex + 1} 块</summary><blockquote>{source.pageContent}</blockquote><small>快照正文位置：{source.start}–{source.end}</small></details>)}</div></div>)}
        {streamText && <div className="training-turn" role="status"><strong>AI 学生 · 正在追问</strong>{streamText}</div>}
        </div>
        {session.status === 'active' && <section className="innovation-card"><label className="field-label" htmlFor="training-answer">用自己的话回答</label><textarea className="training-answer" id="training-answer" maxLength={6000} value={answer} disabled={busy} onChange={e => { pending.current = null; setAnswer(e.target.value); }} placeholder="先解释为什么，再给出一个例子…" /><p className="innovation-hint" role="status">{stage || draftState} · {answer.length} / 6,000 字符</p><TrainingVoiceInput key={session._id} pointId={session.knowledgePoint} disabled={busy} onText={text => { pending.current = null; setAnswer(value => (value ? `${value}\n` : '') + text); }} /><div className="innovation-actions"><button className="button button-primary" disabled={busy || !answer.trim()} onClick={() => submit(false)}>提交回答</button><button className="button button-light" disabled={busy || !answer.trim()} onClick={() => submit(true)}>提交并生成报告</button>{busy && <button className="button button-light" onClick={() => controller.current?.abort()}>停止</button>}</div></section>}
        {session.report && <section className="innovation-card training-report"><h2>知识缺口报告</h2><p>{session.report.summary}</p><h3>讲清楚的部分</h3><ul>{session.report.strengths.map((item, index) => <li key={index}>{item}</li>)}</ul><h3>需要再解释的部分</h3>{!session.report.gaps.length && <p>本次引用材料中没有发现有证据支持的缺口。</p>}{session.report.gaps.map((gap, index) => <div key={index}><h4>{gap.issue}</h4><blockquote>原文 [{gap.sourceNumber}]：{gap.quote}</blockquote><p>{gap.suggestion}</p><small>{reportSources.find(source => source.number === gap.sourceNumber)?.title}</small></div>)}<h3>下一次练习</h3><ul>{session.report.nextPractice.map((item, index) => <li key={index}>{item}</li>)}</ul><p className="innovation-hint">报告依据本次检索片段与回答，不自动修改笔记的学习状态。</p></section>}
        <div className="innovation-actions"><button className="button button-light" disabled={busy} onClick={() => resume(session._id)}>恢复最新云端记录</button><button className="plain-button" disabled={busy} onClick={() => { setSession(null); setAnswer(''); pending.current = null; }}>选择新的训练</button></div>
      </>}
    </section><aside className="training-history"><h3>最近训练</h3><button disabled={busy} onClick={() => refreshHistory().catch(err => setError(err.message))}>刷新记录</button>{history.map(item => <button key={item._id} disabled={busy} onClick={() => resume(item._id)}><strong>{item.snapshot.title}</strong><p>{item.status === 'completed' ? '已完成' : `可继续 · ${item.version}/${item.maxRounds} 轮`}</p><small>{new Date(item.updatedAt).toLocaleString('zh-CN')}</small></button>)}{!history.length && <p className="innovation-hint">训练记录将在这里保留。</p>}</aside></div>
  </div>;
}
