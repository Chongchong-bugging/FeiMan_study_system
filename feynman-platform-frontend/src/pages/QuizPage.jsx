import { useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import api from '../api/axios';
import Icon from '../components/Icon.jsx';
import { statuses } from '../utils/knowledgeStatus';
import '../styles/quiz.css';

const types = { 'single-choice': '单选题', 'short-answer': '简答题' };
const difficulties = { 基础: '从核心概念开始', 中等: '检验理解与应用', 困难: '分析情境与边界' };
const errorText = (error, fallback) => {
  const message = error.response?.data?.msg || fallback;
  return /尚未配置千帆|QIANFAN_API/.test(message) ? '尚未配置千帆，AI 功能暂未启用。配置完成后可继续练习。' : message;
};

export default function QuizPage() {
  const { id } = useParams();
  const [point, setPoint] = useState(null), [loading, setLoading] = useState(true), [loadError, setLoadError] = useState(''), [reload, setReload] = useState(0);
  const [type, setType] = useState('single-choice'), [difficulty, setDifficulty] = useState('基础');
  const [question, setQuestion] = useState(null), [answer, setAnswer] = useState(''), [result, setResult] = useState(null);
  const [busy, setBusy] = useState(''), [error, setError] = useState('');
  const [settingsCollapsed, setSettingsCollapsed] = useState(false);
  const [history, setHistory] = useState([]), [historyPage, setHistoryPage] = useState(1), [hasMore, setHasMore] = useState(false);
  const [historyBusy, setHistoryBusy] = useState(false), [historyError, setHistoryError] = useState(''), [historyRevision, setHistoryRevision] = useState(0);
  const operation = useRef(null), generationId = useRef(null), workspace = useRef(null), questionHeading = useRef(null);
  const step = result ? 3 : question ? 2 : 1;

  useEffect(() => {
    const controller = new AbortController();
    operation.current?.abort(); generationId.current = null;
    setPoint(null); setLoading(true); setLoadError(''); setQuestion(null); setResult(null); setAnswer(''); setError(''); setBusy('');
    setHistory([]); setHistoryPage(1); setHasMore(false);
    setSettingsCollapsed(false);
    api.get(`/knowledge-points/${id}`, { signal: controller.signal }).then(({ data }) => {
      if (!controller.signal.aborted) setPoint(data);
    }).catch(err => {
      if (!controller.signal.aborted) setLoadError(errorText(err, '无法加载知识点，请检查后端连接。'));
    }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => { controller.abort(); operation.current?.abort(); };
  }, [id, reload]);

  useEffect(() => {
    if (!question) return;
    questionHeading.current?.focus({ preventScroll: true });
    if (window.matchMedia('(max-width: 760px)').matches) {
      workspace.current?.scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth', block: 'start' });
    }
  }, [question?.questionId]);

  useEffect(() => {
    if (!point || point._id !== id) return;
    const controller = new AbortController();
    setHistoryBusy(true); setHistoryError('');
    api.get(`/ai/quiz-history/${id}?page=${historyPage}`, { signal: controller.signal }).then(({ data }) => {
      if (!controller.signal.aborted) { setHistory(data.attempts); setHasMore(data.hasMore); }
    }).catch(err => {
      if (!controller.signal.aborted) setHistoryError(errorText(err, '无法加载测评记录，请重试。'));
    }).finally(() => { if (!controller.signal.aborted) setHistoryBusy(false); });
    return () => controller.abort();
  }, [id, point?._id, historyPage, historyRevision]);

  function changeSetting(setter, value, current) {
    if (value === current || busy === 'grading') return;
    operation.current?.abort(); generationId.current = null;
    setter(value); setQuestion(null); setAnswer(''); setResult(null); setError(''); setBusy('');
  }

  async function generate(fresh = false) {
    if (!point) return;
    operation.current?.abort();
    const controller = new AbortController(); operation.current = controller;
    if (fresh || !generationId.current) generationId.current = crypto.randomUUID();
    setBusy('generating'); setError(''); setQuestion(null); setAnswer(''); setResult(null);
    try {
      const { data } = await api.post('/ai/generate-question', { knowledgePointId: id, type, difficulty, clientRequestId: generationId.current }, { signal: controller.signal });
      if (!controller.signal.aborted) { setQuestion(data); setSettingsCollapsed(true); }
    } catch (err) {
      if (!controller.signal.aborted) { setError(errorText(err, '出题失败，请稍后重试。')); setSettingsCollapsed(false); }
    } finally { if (!controller.signal.aborted) setBusy(''); }
  }

  async function submit(event) {
    event.preventDefault();
    if (!answer.trim() || !question || busy) return;
    operation.current?.abort();
    const controller = new AbortController(); operation.current = controller;
    setBusy('grading'); setError('');
    try {
      const { data } = await api.post('/ai/grade-answer', { questionId: question.questionId, studentAnswer: answer.trim() }, { signal: controller.signal });
      if (!controller.signal.aborted) {
        setResult(data); setSettingsCollapsed(true); setPoint(current => ({ ...current, ...data.knowledgePoint }));
        setHistoryPage(1); setHistoryRevision(value => value + 1);
      }
    } catch (err) {
      if (!controller.signal.aborted) setError(errorText(err, '评分失败，答案已保留，请重新提交。'));
    } finally { if (!controller.signal.aborted) setBusy(''); }
  }

  return <div className="page quiz-page">
    <nav className="quiz-breadcrumb" aria-label="面包屑导航"><Link to="/">知识库</Link><Icon name="chevron" size={12} /><Link className="back-link" to={`/kp/${id}`}>返回知识点</Link><Icon name="chevron" size={12} /><span>智能测评</span></nav>
    {loading && <p role="status">正在加载知识点…</p>}
    {loadError && <div className="error-banner" role="alert"><p>{loadError}</p><button className="button button-light" onClick={() => setReload(value => value + 1)}>重新加载</button></div>}
    {point && <>
      <div className="library-heading quiz-heading"><div><span className="quiz-heading-label"><Icon name="spark" size={15} />AI 知识点练习<span>PERSONAL PRACTICE</span></span><h1>测评：{point.title}</h1><p>从记住一个概念，到真正理解它。选一道题，试试自己。</p></div><div className="quiz-heading-meta"><span className={`status ${point.status}`}>{statuses[point.status]}</span>{point.reviewList && <span className="quiz-review-badge"><Icon name="book" size={13} />待复习</span>}</div></div>
      <ol className="quiz-steps" aria-label="练习进度">{['选择挑战', '思考作答', '查看解析'].map((label, index) => <li key={label} className={step === index + 1 ? 'current' : step > index + 1 ? 'completed' : ''} aria-current={step === index + 1 ? 'step' : undefined}><span>{step > index + 1 ? <Icon name="check" size={14} /> : `0${index + 1}`}</span><strong>{label}</strong></li>)}</ol>
      <div className="quiz-layout">
        <section className="note-paper quiz-settings" aria-labelledby="quiz-settings-title" data-collapsed={settingsCollapsed}>
          <div className="quiz-settings-heading"><div><span className="overline">YOUR CHALLENGE</span><h2 id="quiz-settings-title">选择你的挑战</h2></div><button className="quiz-settings-toggle" type="button" aria-expanded={!settingsCollapsed} aria-controls="quiz-settings-body" onClick={() => setSettingsCollapsed(value => !value)}>{settingsCollapsed ? '调整设置' : '收起设置'}<Icon name="chevron" size={14} /></button></div>
          <p className="quiz-settings-summary">{types[type]}<span>·</span>{difficulty}<span>·</span>围绕当前知识点</p>
          <div className="quiz-settings-body" id="quiz-settings-body">
          <fieldset disabled={busy === 'grading'}><legend>题目类型</legend><div className="quiz-type-tabs">{Object.entries(types).map(([key, label]) => <button key={key} type="button" aria-pressed={type === key} className={type === key ? 'selected' : ''} onClick={() => changeSetting(setType, key, type)}><Icon name={key === 'single-choice' ? 'target' : 'edit'} size={16} />{label}</button>)}</div></fieldset>
          <fieldset disabled={busy === 'grading'}><legend>题目难度</legend><div className="quiz-difficulties">{Object.entries(difficulties).map(([key, label], index) => <button key={key} type="button" aria-label={`${key} ${label}`} aria-pressed={difficulty === key} className={difficulty === key ? 'selected' : ''} onClick={() => changeSetting(setDifficulty, key, difficulty)}><span className="quiz-level-bars" aria-hidden="true">{[0, 1, 2].map(bar => <i key={bar} className={bar <= index ? 'filled' : ''} />)}</span><span className="quiz-level-copy"><span>{key}</span><small>{label}</small></span>{difficulty === key && <Icon name="check" size={16} />}</button>)}</div></fieldset>
          <button className="button button-primary quiz-generate" disabled={Boolean(busy)} onClick={() => generate(Boolean(question))}><Icon name="spark" size={17} />{busy === 'generating' ? '正在出题…' : question ? '重新出题' : error ? '重试出题' : '生成题目'}</button>
          {question && !result && <p className="quiz-change-note">更换题型或难度会清空当前答案。</p>}
          <div className="quiz-settings-tip"><Icon name="info" size={16} /><p>答错的知识点会加入复习列表。每一次练习，都能帮你找到下一步。</p></div>
          <Link className="text-link" to={`/feynman/${id}`}>先用自己的话复述<Icon name="arrow" size={14} /></Link>
          </div>
        </section>

        <section ref={workspace} className="note-paper quiz-workspace" aria-label="答题区域" aria-busy={Boolean(busy)}>
          <div className="quiz-workspace-heading"><span className="overline">{result ? 'FEEDBACK / 本次练习' : 'QUESTION / 思考与作答'}</span><span className="quiz-question-tag"><Icon name={type === 'single-choice' ? 'target' : 'edit'} size={13} />{question ? `${types[question.type]} · ${question.difficulty}` : `${types[type]} · ${difficulty}`}</span></div>
          {error && <div role="alert" className="error-banner quiz-error"><Icon name="info" size={19} /><div><strong>{question ? '暂时无法完成评判' : '暂时无法生成题目'}</strong><p>{error}</p>{question && <small>你的答案已保留，可以重新提交。</small>}</div></div>}
          {busy === 'generating' && <div className="quiz-placeholder quiz-generating" role="status"><div className="quiz-placeholder-mark"><span className="evaluation-spinner" /></div><h2>正在准备你的题目</h2><p>AI 正在阅读知识点并组织题目，请稍候。</p><div className="quiz-skeleton" aria-hidden="true"><i /><i /><i /></div></div>}
          {!question && !busy && <div className="quiz-placeholder"><div className="quiz-placeholder-art" aria-hidden="true"><div className="quiz-art-sheet"><i /><i /><i /><span>A</span><span>B</span><span>C</span></div><span className="quiz-art-target"><Icon name="target" size={29} /></span></div><h2>理解，值得检验一次。</h2><p>选择一个适合自己的挑战，<br />用自己的思考，填上理解中的空白。</p><span className="quiz-placeholder-foot">学一个概念 · 做一道题 · 多一点理解</span></div>}
          {question && <>
            <h2 ref={questionHeading} tabIndex={-1} className="quiz-question">{question.question}</h2>
            {!result ? <form onSubmit={submit}>
              {question.type === 'single-choice' ? <fieldset className="quiz-options"><legend className="quiz-answer-label">请选择一个答案</legend>{Object.entries(question.options).map(([key, text]) => <label key={key} className={`quiz-option${answer === key ? ' selected' : ''}`}><input type="radio" name="quiz-answer" value={key} checked={answer === key} disabled={Boolean(busy)} onChange={e => setAnswer(e.target.value)} /><span className="quiz-option-letter">{key}</span><span className="quiz-option-text">{text}</span><span className="quiz-option-check" aria-hidden="true">{answer === key && <Icon name="check" size={15} />}</span></label>)}</fieldset> : <><label className="quiz-answer-label" htmlFor="short-answer">你的答案（最多 10000 字符）</label><div className="quiz-writing-area"><textarea id="short-answer" className="transcript-editor" rows={7} maxLength={10000} placeholder="用自己的话说明概念，也可以举一个例子…" value={answer} disabled={Boolean(busy)} onChange={e => setAnswer(e.target.value)} /><div className="quiz-writing-footer"><span>表达清楚，比背下原文更重要。</span><span className="quiz-char-count">{answer.length} / 10000</span></div></div></>}
              <div className="quiz-submit-row"><span><Icon name="info" size={14} />{answer.trim() ? '准备好了，就检验一下。' : '作答后即可查看答案与解析'}</span><button className="button button-primary" type="submit" disabled={!answer.trim() || Boolean(busy)}>{busy === 'grading' ? <><span className="evaluation-spinner" />{question.type === 'short-answer' ? 'AI 正在评判…' : '正在提交…'}</> : <>提交答案<Icon name="arrow" size={16} /></>}</button></div>
            </form> : <div className={`quiz-result ${result.isCorrect ? 'is-correct' : 'is-incorrect'}`} role="status">
              <div className="quiz-outcome"><span className="quiz-outcome-icon"><Icon name={result.isCorrect ? 'check' : 'book'} size={23} /></span><div><span className="quiz-outcome-caption">{result.isCorrect ? '理解又前进了一步' : '发现一个值得复习的地方'}</span><h3>{result.isCorrect ? '回答正确，继续保持。' : '这道题，值得再回顾。'}</h3></div></div>
              <div className={`quiz-result-answers ${result.answer ? 'is-choice' : ''}`}><div><p><strong>你的答案：</strong>{result.studentAnswer}</p>{result.answer && <span>{question.options[result.studentAnswer]}</span>}</div>{result.answer && <div className="quiz-reference-answer"><p><strong>正确答案：</strong>{result.answer}</p><span>{question.options[result.answer]}</span></div>}</div>
              {result.answer_key_points && <div className="quiz-key-points"><h4>参考答案要点</h4><ol>{result.answer_key_points.map((text, index) => <li key={index}>{text}</li>)}</ol></div>}
              <div className="quiz-explanation"><h4>{question.type === 'short-answer' ? 'AI 评判' : '答案解析'}</h4><p>{result.explanation}</p></div>
              <div className="quiz-review-message"><Icon name={result.knowledgePoint.reviewList ? 'book' : 'check'} size={17} /><div><p>{!result.isCorrect ? '该知识点已自动加入复习列表。' : result.knowledgePoint.reviewList ? '该知识点仍在复习列表，掌握后可手动调整。' : '本次练习已记录，可以继续检验你的理解。'}</p><Link to="/">回知识库查看<Icon name="arrow" size={13} /></Link></div></div>
              <div className="record-controls"><button className="button button-primary" disabled={Boolean(busy)} onClick={() => generate(true)}><Icon name="refresh" size={16} />再来一题</button><Link className="button button-light" to={`/kp/${id}`}><Icon name="book" size={16} />回顾知识点</Link></div>
            </div>}
          </>}
        </section>
      </div>

      <section className="note-paper quiz-history" aria-labelledby="quiz-history-title">
        <div className="coach-heading"><div><span className="overline">PRACTICE JOURNAL</span><h2 id="quiz-history-title">测评记录<span className="quiz-history-count">本页 {history.length} 次</span></h2></div><button className="plain-button" disabled={historyBusy} onClick={() => setHistoryRevision(value => value + 1)}><Icon name="refresh" size={14} />刷新记录</button></div>
        {historyBusy ? <p className="quiz-history-loading" role="status"><span className="evaluation-spinner" />正在加载测评记录…</p> : historyError ? <p role="alert" className="error-banner">{historyError}</p> : history.length ? history.map(row => <details className="quiz-history-item" key={row.questionId}><summary><span className={`quiz-history-state ${row.isCorrect ? 'is-correct' : 'is-incorrect'}`}><Icon name={row.isCorrect ? 'check' : 'book'} size={12} />{row.isCorrect ? '正确' : '待复习'}</span><span>{row.question}</span><small>{types[row.type]}<i>·</i>{row.difficulty}<i>·</i>{new Date(row.gradedAt).toLocaleString('zh-CN')}</small><Icon name="chevron" size={16} className="quiz-history-chevron" /></summary><div><p><strong>你的答案：</strong>{row.studentAnswer}</p>{row.answer && <p><strong>正确答案：</strong>{row.answer} · {row.options[row.answer]}</p>}{row.answer_key_points && <ul>{row.answer_key_points.map((text, index) => <li key={index}>{text}</li>)}</ul>}<p><strong>解析：</strong>{row.explanation}</p></div></details>) : <div className="quiz-history-empty"><Icon name="book" size={24} /><div><strong>给你的学习，留一点足迹。</strong><p>还没有测评记录，完成第一道题后会保存在这里。</p></div></div>}
        {(hasMore || historyPage > 1) && <div className="record-controls"><button className="button button-light" disabled={historyBusy || historyPage === 1} onClick={() => setHistoryPage(value => value - 1)}>上一页</button><span>第 {historyPage} 页</span><button className="button button-light" disabled={historyBusy || !hasMore} onClick={() => setHistoryPage(value => value + 1)}>下一页</button></div>}
      </section>
    </>}
  </div>;
}
