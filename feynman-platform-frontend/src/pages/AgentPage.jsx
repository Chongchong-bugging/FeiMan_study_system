import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import apiClient from '../api/axios';
import { askRag } from '../api/rag';
import ContentRenderer from '../components/ContentRenderer';
import Icon from '../components/Icon';
import WorkspaceDoodle from '../components/WorkspaceDoodle.jsx';
import './AgentPage.css';

const suggestions = ['React Hooks 有什么好处？', 'React 和 Vue 如何组织可复用逻辑？', 'useEffect 的清理函数什么时候执行？'];
const suggestionIcons = ['book', 'layers', 'search'];

/** 追问建议：让对话像聊天一样可以自然接下去。 */
function followUps(message) {
  if (!message || message.phase !== 'done' || !message.text) return [];
  const title = message.sources?.[0]?.title;
  const chips = [];
  if (title) chips.push({ label: `《${title}》里还有哪些关键细节？`, icon: 'file' });
  if (message.sources?.length > 1) chips.push({ label: '把这几篇资料的观点对比一下', icon: 'layers' });
  chips.push({ label: '用一个更简单的例子再讲一遍', icon: 'spark' });
  chips.push({ label: '整理成一份复习提纲', icon: 'book' });
  return chips.slice(0, 3);
}

/** 组装多轮上下文：只取已完成的一问一答，最多 8 条。 */
function buildHistory(messages, pendingQuestion) {
  const turns = [];
  for (const message of messages) {
    if (message.sender === 'user') {
      if (message.text) turns.push({ role: 'user', content: message.text });
    } else if (message.sender === 'bot' && message.phase === 'done' && message.text) {
      turns.push({ role: 'assistant', content: message.text });
    }
  }
  // 重试时当前问题已在列表里，避免把它同时当成历史和本次提问。
  while (turns.length && turns[turns.length - 1].role === 'user' && turns[turns.length - 1].content === pendingQuestion) turns.pop();
  return turns.slice(-8);
}

export default function AgentPage() {
  const [messages, setMessages] = useState([]), [input, setInput] = useState('');
  const [busy, setBusy] = useState(false), [stream, setStream] = useState(true);
  const [status, setStatus] = useState(null), [statusError, setStatusError] = useState(''), [refreshing, setRefreshing] = useState(false);
  const [follow, setFollow] = useState(true);
  const request = useRef(null), mounted = useRef(true), log = useRef(null), end = useRef(null), field = useRef(null);
  const historyRef = useRef([]);
  const ready = status?.chat.configured && status?.embeddings.configured && status.readyCount > 0;

  async function refresh() {
    setRefreshing(true); setStatusError('');
    try { const { data } = await apiClient.get('/ai/rag-status'); if (mounted.current) setStatus(data); }
    catch (err) { if (mounted.current) { setStatus(null); setStatusError(err.response?.data?.msg || '无法读取知识库状态，请刷新重试'); } }
    finally { if (mounted.current) setRefreshing(false); }
  }
  useEffect(() => {
    mounted.current = true; refresh();
    return () => { mounted.current = false; request.current?.abort(); };
  }, []);
  useEffect(() => { if (follow && messages.length) end.current?.scrollIntoView({ behavior: 'smooth', block: 'end' }); }, [messages, follow]);

  const patch = (id, data) => { if (mounted.current) setMessages(previous => previous.map(message => message.id === id ? { ...message, ...(typeof data === 'function' ? data(message) : data) } : message)); };

  async function send(question = input, retryId) {
    question = question.trim(); if (!question || question.length > 1000 || !ready || request.current) return;
    const controller = new AbortController(), id = retryId || crypto.randomUUID(); request.current = controller;
    // 上下文在追加本轮消息之前取，重试时排除掉当前问题本身。
    const history = retryId ? historyRef.current : buildHistory(messages, question);
    historyRef.current = history;
    setBusy(true); setFollow(true); setInput('');
    if (retryId) patch(id, { text: '', sources: [], error: '', phase: 'retrieving', stopped: false });
    else setMessages(previous => [...previous, { id: crypto.randomUUID(), sender: 'user', text: question }, { id, sender: 'bot', question, text: '', sources: [], phase: 'retrieving' }]);
    try {
      await askRag(question, { stream, history, signal: AbortSignal.any([controller.signal, AbortSignal.timeout(120000)]), onEvent: (event, data) => {
        if (controller.signal.aborted) return;
        if (event === 'sources') patch(id, { sources: data.sources || [], phase: 'generating' });
        if (event === 'delta') patch(id, current => ({ text: current.text + data.text, phase: 'generating' }));
        if (event === 'done') patch(id, { text: data.answer, phase: 'done', grounded: data.grounded });
      } });
    } catch (err) {
      patch(id, controller.signal.aborted ? { phase: 'stopped', stopped: true } : { phase: 'failed', error: err.response?.data?.msg || (err.name === 'TimeoutError' ? '回答超时，请稍后重试' : err.message) || '回答失败，请重试' });
    } finally {
      if (request.current === controller) request.current = null;
      if (mounted.current) { setBusy(false); field.current?.focus(); }
    }
  }

  const unavailable = !status ? '正在读取知识库…' : !status.chat.configured || !status.embeddings.configured ? '连接千帆后即可开始问答' : !status.documentCount ? '先写下你的第一个知识点' : !status.readyCount ? '知识点准备好向量后即可提问' : '';
  const lastAnswer = messages.findLast(message => message.sender === 'bot');
  const chips = useMemo(() => (busy ? [] : followUps(messages.at(-1))), [messages, busy]);
  const contextTurns = useMemo(() => messages.filter(message => message.sender === 'bot' && message.phase === 'done').length, [messages]);

  function clearAll() {
    setMessages([]); setInput(''); historyRef.current = [];
  }

  return <div className="page agent-page">
    <header className="agent-heading">
      <div>
        <p className="agent-kicker"><span />KNOWLEDGE ASSISTANT</p>
        <h1>和你的知识库<span>聊下去。</span></h1>
        <p>直接问，助手会在你的全部笔记里找答案，并记得上文。</p>
      </div>
      <Link className="agent-library-link" to="/knowledge-base"><Icon name="layers" size={16} />管理知识库<Icon name="arrow" size={16} /></Link>
    </header>

    <div className={`agent-status ${ready ? 'ready' : ''}`} role="status"><span className="agent-status-dot" /><span>{statusError || (ready ? `${status.readyCount} 篇文档可用于问答` : unavailable)}</span><button type="button" onClick={refresh} disabled={refreshing} aria-label="刷新问答状态"><Icon name="refresh" size={15} />{refreshing ? '读取中' : '刷新'}</button></div>

    <section className="agent-chat" aria-label="知识库问答">
      <div className="agent-chat-bar">
        <div className="agent-chat-identity">
          <span className="agent-avatar"><Icon name="spark" size={19} /></span>
          <div>
            <strong>费曼助手</strong>
            <span>{busy ? '正在阅读你的笔记' : ready ? `检索范围：全部 ${status.readyCount} 篇资料` : '等待知识库就绪'}</span>
          </div>
        </div>
        <div className="agent-chat-meta">
          {contextTurns > 0 && <span className="agent-context-chip" title="已带上之前的问答作为上下文"><Icon name="message" size={13} />已连接 {contextTurns} 轮上下文</span>}
          <button type="button" className="agent-clear" disabled={busy || !messages.length} onClick={clearAll}><Icon name="refresh" size={14} />清空对话</button>
        </div>
      </div>

      <div className="agent-log" ref={log} role="log" aria-label="问答记录" aria-live="off" onScroll={() => { const el = log.current; setFollow(el.scrollHeight - el.scrollTop - el.clientHeight < 80); }}>
        {status && !ready && <div className="agent-setup agent-setup-inline">
          <span className="agent-setup-icon"><Icon name="info" size={16} /></span>
          {!status.chat.configured || !status.embeddings.configured ? <><strong>连接你的 AI 助手</strong><p>先连接千帆，再让笔记成为可检索的知识。</p><details><summary>查看连接步骤</summary><p>在后端 .env 配置千帆 API Key，并开通聊天与向量模型。重启后端，在私有知识库同步文档，再刷新这里。</p></details></>
            : <><strong>{!status.documentCount ? '知识从一篇笔记开始' : '让笔记可以被检索'}</strong><p>{!status.documentCount ? '创建知识点或导入文档，索引完成后就能提问。' : '在私有知识库同步文档，等待索引完成；失败的文档可以查看原因并重试。'}</p></>}
          <Link to={!status.documentCount && status.chat.configured ? '/kp/new' : '/knowledge-base'}>{!status.documentCount && status.chat.configured ? '新建知识点' : '打开私有知识库'}<Icon name="arrow" size={15} /></Link>
        </div>}

        {!messages.length && <div className="agent-welcome">
          <div className="agent-welcome-icon" aria-hidden="true"><WorkspaceDoodle kind="constellation" className="agent-welcome-stars" /><span className="agent-orbit" /><span className="agent-orbit second" /><Icon name="spark" size={36} /><i /></div>
          <p className="agent-kicker">JUST ASK</p>
          <h2>你的下一次理解，<br />从一个好问题开始。</h2>
          <p>问一句、追一句，助手会在你的笔记里找线索。</p>
          <div className="agent-suggestions">{suggestions.map((question, index) => <button type="button" key={question} aria-label={question} disabled={!ready} onClick={() => { setInput(question); field.current?.focus(); }}><span className="agent-suggestion-heading"><Icon name={suggestionIcons[index]} size={17} /></span><span className="agent-suggestion-question">{question}</span><Icon name="arrow" size={15} /></button>)}</div>
        </div>}

        {messages.map(message => <article key={message.id} className={`agent-message ${message.sender}`} aria-label={message.sender === 'user' ? '我的问题' : '助手回答'}>
          <div className="agent-message-label">{message.sender === 'user' ? <><span className="agent-message-avatar"><Icon name="user" size={13} /></span>你</> : <><span className="agent-message-avatar"><Icon name="spark" size={15} /></span><strong>费曼助手</strong>{message.phase === 'done' && <span className="agent-answer-state"><Icon name="check" size={12} />已完成</span>}</>}</div>
          <div className="agent-bubble">
            {message.text ? message.sender === 'bot' && message.phase === 'done' ? <ContentRenderer content={message.text} /> : <div className="agent-plain">{message.text}{message.phase === 'generating' && <span className="agent-cursor" />}</div> : ['retrieving', 'generating'].includes(message.phase) ? <div className="agent-thinking" role="status"><span /><span /><span />{message.phase === 'retrieving' ? '正在你的全部笔记里检索…' : '正在组织回答…'}</div> : null}
            {message.sources?.length > 0 && <div className="agent-sources"><p><span className="agent-sources-label"><Icon name="layers" size={14} />参考片段 <b>{message.sources.length}</b></span><span>相关性仅用于检索排序</span></p>{message.sources.map(source => <details key={source.number}><summary><span className="agent-source-number">{String(source.number).padStart(2, '0')}</span><span>{source.title}</span><small>{Math.round(source.score * 100)}%</small><Icon name="chevron" size={14} /></summary><div className="agent-source-content"><p>{source.pageContent}</p><div><span>片段 {(source.chunkIndex ?? 0) + 1} · 字符 {source.start}–{source.end}</span><Link to={`/kp/${source.knowledgePointId}`}>打开原文<Icon name="arrow" size={14} /></Link></div></div></details>)}</div>}
            {message.phase === 'done' && message.grounded === false && <p className="agent-boundary">没有找到足够相关的资料。</p>}
            {message.error && <p className="agent-error" role="alert">{message.error}{message.text && '（以上为未完成的回答）'}</p>}
            {message.stopped && <p className="agent-boundary">已停止生成{message.text ? '，以上内容尚未完成。' : '。'}</p>}
            {['failed', 'stopped'].includes(message.phase) && <button className="agent-retry" type="button" disabled={busy || !ready} onClick={() => send(message.question, message.id)}><Icon name="refresh" size={14} />重新回答</button>}
          </div>
        </article>)}

        {chips.length > 0 && <div className="agent-followups" aria-label="继续追问">
          <p className="agent-followups-kicker">接着问</p>
          {chips.map(chip => <button type="button" key={chip.label} disabled={!ready} onClick={() => send(chip.label)}><Icon name={chip.icon} size={14} /><span>{chip.label}</span></button>)}
        </div>}
        <div ref={end} />
      </div>

      {!follow && messages.length > 0 && <button type="button" className="agent-latest" onClick={() => setFollow(true)}>回到最新回答 ↓</button>}
      <p className="agent-announcement" role="status">{busy ? '正在回答你的问题' : messages.at(-1)?.phase === 'done' ? '回答已完成，可以查看回答与引用来源' : messages.at(-1)?.phase === 'failed' ? '回答失败，可以重新回答' : messages.at(-1)?.phase === 'stopped' ? '已停止生成' : ''}</p>

      <form className="agent-composer" onSubmit={event => { event.preventDefault(); send(); }}>
        <label className="agent-input-label" htmlFor="agent-question">你的问题</label>
        <textarea id="agent-question" ref={field} rows={2} maxLength={1000} value={input} placeholder={messages.length ? '继续追问，助手记得上文…' : '向你的知识库提一个问题…'} disabled={busy} onChange={event => setInput(event.target.value)} onKeyDown={event => { if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); send(); } }} />
        <div className="agent-composer-bottom">
          <label><input type="checkbox" checked={stream} disabled={busy} onChange={event => setStream(event.target.checked)} />流式显示</label>
          <span>{input.length}/1000</span>
          {busy ? <button className="agent-send stop" type="button" onClick={() => request.current?.abort()}>停止生成<Icon name="close" size={15} /></button>
            : <button className="agent-send" type="submit" disabled={!input.trim() || !ready}>发送<Icon name="send" size={15} /></button>}
        </div>
      </form>
    </section>

    <section className="agent-context-strip" aria-label="本轮参考与提问提示">
      <div className="agent-strip-scope">
        <span className="agent-rail-kicker">检索范围</span>
        <div className="agent-strip-stats">
          <div><strong>{status?.documentCount ?? '—'}</strong><span>知识文档</span></div>
          <div><strong>{status?.readyCount ?? '—'}</strong><span>可检索</span></div>
        </div>
        <p>回答来自你的全部笔记，无需先选知识点。</p>
        <Link to="/knowledge-base">查看我的资料<Icon name="arrow" size={14} /></Link>
      </div>
      {lastAnswer?.sources?.length > 0 && <div className="agent-strip-sources">
        <span className="agent-rail-kicker">本轮参考</span>
        {[...new Map(lastAnswer.sources.map(source => [source.knowledgePointId, source])).values()].map(source => <Link to={`/kp/${source.knowledgePointId}`} key={source.knowledgePointId}><Icon name="file" size={15} /><span>{source.title}</span><Icon name="arrow" size={13} /></Link>)}
      </div>}
    </section>

    <p className="agent-footnote">每次提问都会重新检索你的全部笔记<span>·</span>Enter 发送，Shift + Enter 换行<span>·</span>对话仅保留在当前页面</p>
  </div>;
}
