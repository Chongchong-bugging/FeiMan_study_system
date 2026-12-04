import { useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import api from '../api/axios';
import { toWav } from '../utils/audio';
import AudioWaveform from '../components/AudioWaveform';
import AiFeedback from '../components/AiFeedback';
import ContentRenderer from '../components/ContentRenderer';

export default function FeynmanRecordPage() {
  const { id } = useParams();
  return <RecordPage key={id} id={id} />;
}

function RecordPage({ id }) {
  const [point, setPoint] = useState(null), [error, setError] = useState('');
  const [status, setStatus] = useState('idle'), [seconds, setSeconds] = useState(0);
  const [audio, setAudio] = useState(null), [result, setResult] = useState(''), [busy, setBusy] = useState(false);
  const [microphoneStream, setMicrophoneStream] = useState(null);
  const [duration, setDuration] = useState(null), [saving, setSaving] = useState(false), [saved, setSaved] = useState(false);
  const [history, setHistory] = useState([]), [historyPage, setHistoryPage] = useState(1), [hasMore, setHasMore] = useState(false);
  const [historyLoading, setHistoryLoading] = useState(true), [historyError, setHistoryError] = useState(''), [historyRevision, setHistoryRevision] = useState(0);
  const saveRequestId = useRef(null);
  const [aiFeedback, setAiFeedback] = useState(null), [isEvaluating, setIsEvaluating] = useState(false), [evaluationError, setEvaluationError] = useState('');
  const evaluationRequest = useRef(null), evaluationRequestId = useRef(null), evaluationRevision = useRef(0);
  const recorder = useRef(null), stream = useRef(null), alive = useRef(false), timer = useRef(null), request = useRef(null), locked = useRef(false);
  function release() { clearInterval(timer.current); stream.current?.getTracks().forEach(track => track.stop()); stream.current = null; if (alive.current) setMicrophoneStream(null); }
  useEffect(() => {
    alive.current = true;
    const controller = new AbortController();
    api.get(`/knowledge-points/${id}`, { signal: controller.signal }).then(({ data }) => setPoint(data)).catch(err => { if (!controller.signal.aborted) setError(err.response?.data?.msg || '知识点加载失败'); });
    return () => { alive.current = false; controller.abort(); request.current?.abort(); evaluationRequest.current?.abort(); if (recorder.current && recorder.current.state !== 'inactive') { recorder.current.onstop = null; recorder.current.stop(); } release(); };
  }, [id]);
  useEffect(() => {
    const controller = new AbortController();
    setHistoryLoading(true); setHistoryError('');
    api.get(`/feynman-attempts/${id}`, { params: { page: historyPage }, signal: controller.signal })
      .then(({ data }) => { setHistory(data.attempts); setHasMore(data.hasMore); })
      .catch(err => { if (!controller.signal.aborted) setHistoryError(err.response?.data?.msg || '无法加载复述历史，请重试。'); })
      .finally(() => { if (!controller.signal.aborted) setHistoryLoading(false); });
    return () => controller.abort();
  }, [id, historyPage, historyRevision]);
  useEffect(() => () => { if (audio) URL.revokeObjectURL(audio.url); }, [audio]);
  function invalidateFeedback() { evaluationRevision.current++; evaluationRequest.current?.abort(); evaluationRequest.current = null; evaluationRequestId.current = null; setAiFeedback(null); setEvaluationError(''); setIsEvaluating(false); }
  function resetTranscript() { setResult(''); setDuration(null); setSaved(false); saveRequestId.current = null; invalidateFeedback(); }
  function setBlob(blob, name) { setAudio({ blob, name, url: URL.createObjectURL(blob) }); resetTranscript(); }
  function stop() { if (recorder.current && recorder.current.state !== 'inactive') { setStatus('stopping'); recorder.current.stop(); release(); } }
  async function start() {
    if (locked.current) return;
    if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) { setError('当前浏览器无法录音，请使用 HTTPS 或 localhost，并更新浏览器；也可以上传音频。'); return; }
    if (audio && !window.confirm('开始新录音会替换当前音频和转录结果，是否继续？')) return;
    locked.current = true; setError(''); setStatus('requesting');
    try {
      const input = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (!alive.current) { input.getTracks().forEach(track => track.stop()); return; }
      stream.current = input;
      setMicrophoneStream(input);
      const mimeType = ['audio/webm;codecs=opus', 'audio/ogg;codecs=opus', 'audio/mp4'].find(type => MediaRecorder.isTypeSupported(type));
      const current = new MediaRecorder(input, mimeType ? { mimeType } : undefined), chunks = [];
      recorder.current = current;
      current.ondataavailable = event => { if (event.data.size) chunks.push(event.data); };
      current.onstop = () => { release(); if (!alive.current) return; const blob = new Blob(chunks, { type: current.mimeType }); if (blob.size) setBlob(blob, '我的复述'); else setError('没有采集到声音，请检查麦克风。'); setStatus('idle'); };
      current.onerror = () => { release(); if (alive.current) { setError('录音失败，请检查麦克风后重试。'); setStatus('idle'); } };
      current.start(); setAudio(null); resetTranscript(); setSeconds(0); setStatus('recording');
      let elapsed = 0;
      timer.current = setInterval(() => { if (current.state === 'recording') { elapsed++; setSeconds(elapsed); if (elapsed >= 58) stop(); } }, 1000);
    } catch (err) {
      release();
      if (alive.current) { setStatus('idle'); setError(err.name === 'NotAllowedError' ? '麦克风权限被拒绝，请在浏览器网站设置中允许访问。' : err.name === 'NotFoundError' ? '未找到麦克风，请连接设备或上传音频。' : '无法开始录音，请检查设备和浏览器权限。'); }
    } finally { locked.current = false; }
  }
  function pause() { recorder.current.pause(); setStatus('paused'); }
  function resume() { recorder.current.resume(); setStatus('recording'); }
  function choose(event) {
    const file = event.target.files?.[0]; event.target.value = '';
    if (!file) return;
    if (file.size > 20 * 1024 * 1024) { setError('请选择 20MB 以内的音频文件。'); return; }
    setError(''); setBlob(file, file.name);
  }
  async function transcribe() {
    if (locked.current || !audio) return;
    locked.current = true; setBusy(true); setError(''); resetTranscript();
    const controller = new AbortController(); request.current = controller;
    try {
      let wav;
      try { wav = await toWav(audio.blob); } catch (err) { throw new Error(err.message.includes('60 秒') ? err.message : '浏览器无法解码此音频，请改用 WAV、MP3 或其他浏览器支持的格式。'); }
      if (!alive.current) return;
      const form = new FormData(); form.append('audio', new File([wav], 'feynman.wav', { type: 'audio/wav' })); form.append('knowledgePointId', id);
      const { data } = await api.post('/audio/transcribe', form, { signal: controller.signal, timeout: 100000 });
      if (alive.current) { setResult(data.result); setDuration(data.duration); saveRequestId.current = crypto.randomUUID(); void getAiEvaluation(data.result); }
    } catch (err) {
      if (alive.current && err.code !== 'ERR_CANCELED') {
        const message = err.response?.data?.msg;
        setError(err.response?.status === 404 && message === '接口或页面不存在'
          ? '当前后端没有音频转录接口，请停止旧后端并在 8th 后端目录运行 npm start。'
          : message || (err.code === 'ECONNABORTED' ? '转录超时，请重试。' : err.message || '上传失败，请检查后端连接。'));
      }
    }
    finally { locked.current = false; if (alive.current) setBusy(false); }
  }
  async function saveAttempt() {
    if (locked.current || evaluationRequest.current || saved || !result.trim()) return;
    locked.current = true; setSaving(true); setError('');
    const controller = new AbortController(); request.current = controller;
    saveRequestId.current ||= crypto.randomUUID();
    try {
      await api.post('/feynman-attempts', { knowledgePointId: id, transcribedText: result, duration, clientRequestId: saveRequestId.current, ...(aiFeedback && { evaluationId: aiFeedback.evaluationId }) }, { signal: controller.signal, timeout: 15000 });
      if (alive.current) { setSaved(true); setHistoryPage(1); setHistoryRevision(value => value + 1); }
    } catch (err) {
      if (alive.current && err.code !== 'ERR_CANCELED') setError(err.response?.data?.msg || '保存失败，请重试；同一份复述重试不会重复保存。');
    } finally { locked.current = false; if (alive.current) setSaving(false); }
  }
  async function getAiEvaluation(text = result) {
    if (!text.trim() || saved || evaluationRequest.current) return;
    const controller = new AbortController(), revision = ++evaluationRevision.current;
    evaluationRequest.current = controller; evaluationRequestId.current ||= crypto.randomUUID();
    setIsEvaluating(true); setAiFeedback(null); setEvaluationError('');
    try {
      const { data } = await api.post('/audio/evaluate', { knowledgePointId: id, transcribedText: text, clientRequestId: evaluationRequestId.current }, { signal: controller.signal, timeout: 180000 });
      if (alive.current && revision === evaluationRevision.current) { setAiFeedback(data); setPoint(value => ({ ...value, ...data.knowledgePoint })); saveRequestId.current = null; }
    } catch (err) {
      if (alive.current && revision === evaluationRevision.current && err.code !== 'ERR_CANCELED') setEvaluationError(err.response?.data?.msg || (err.code === 'ECONNABORTED' ? 'AI 评价超时，请重试。' : '暂时无法获取 AI 反馈，请检查后端连接后重试。'));
    } finally {
      if (alive.current && revision === evaluationRevision.current) { evaluationRequest.current = null; setIsEvaluating(false); }
    }
  }
  function editTranscript(value) { setResult(value); saveRequestId.current = null; setSaved(false); invalidateFeedback(); }
  function downloadTranscript(text) {
    const url = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }));
    const link = document.createElement('a'); link.href = url; link.download = '复述文字.txt'; link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  const active = status !== 'idle';
  const working = busy || saving || isEvaluating;
  const labels = { idle: '准备就绪', requesting: '等待麦克风授权', recording: '正在录音', paused: '已暂停', stopping: '正在生成音频' };
  return <div className="page record-page"><Link className="back-link" to={`/kp/${id}`}>← 返回知识点</Link>
    <div className="library-heading"><div><span className="overline">FEYNMAN / 用自己的话讲清楚</span><h1>{point ? `复述：${point.title}` : '加载知识点…'}</h1><p>试着像教朋友一样，讲清概念、原理和一个例子。</p></div></div>
    {error && <p className="error-banner" role="alert">{error}</p>}
    {point && <><details className="note-paper original-knowledge"><summary>查看原始知识点，准备复述</summary><ContentRenderer content={point.content} format={point.contentFormat} /></details><section className="note-paper recording-panel"><h2>01 / 说出你的理解</h2><p>每段最多 60 秒；录音将在约 58 秒自动停止。也可以选择已有音频。</p>
      <div className={`record-indicator ${status === 'recording' ? 'is-recording' : ''}`} role="status"><span aria-hidden="true">●</span> {labels[status]} <strong>{String(Math.floor(seconds / 60)).padStart(2, '0')}:{String(seconds % 60).padStart(2, '0')}</strong></div>
      <AudioWaveform stream={microphoneStream} paused={status === 'paused'} />
      <div className="record-controls"><button className="button button-primary" disabled={active || working} onClick={start}>开始录音</button>{status === 'paused' ? <button className="button button-light" onClick={resume}>继续录音</button> : <button className="button button-light" disabled={status !== 'recording'} onClick={pause}>暂停</button>}<button className="button button-light" disabled={!['recording', 'paused'].includes(status)} onClick={stop}>停止录音</button></div>
      <label className="audio-upload">或上传已有音频<input type="file" accept="audio/*,.wav,.mp3,.m4a,.ogg,.webm" disabled={active || working} onChange={choose} /></label>
      {audio && <div className="audio-preview"><p>{audio.name}</p><audio controls src={audio.url} /><a className="back-link" href={audio.url} download={audio.blob instanceof File ? audio.name : `复述.${audio.blob.type.includes('mp4') ? 'm4a' : audio.blob.type.includes('ogg') ? 'ogg' : 'webm'}`}>下载音频</a></div>}
    </section><section className="note-paper transcript-panel"><h2>02 / 转成文字，检查理解</h2><p>转录完成后，AI 会自动评价。你也可以直接输入复述；校对后再评价，得到针对当前文字的反馈。</p><button className="button button-primary" disabled={!audio || active || working} onClick={transcribe}>{busy ? '正在处理并转录…' : '上传并转成文字'}</button>
      <label className="transcript-label" htmlFor="transcript-text">复述文字（可校对，最多 10000 字符）</label><textarea id="transcript-text" className="transcript-editor" rows={7} maxLength={10000} placeholder="转录结果会显示在这里，也可以直接写下你对知识点的理解。" value={result} disabled={busy || saving || saved || active} onChange={event => editTranscript(event.target.value)} /><div className="record-controls"><button className="button button-primary" disabled={working || active || saved || !result.trim()} onClick={saveAttempt}>{saving ? '正在保存…' : saved ? '已保存复述' : '保存复述'}</button><button className="button button-light" onClick={() => downloadTranscript(result)} disabled={!result.trim()}>下载复述文字</button></div>{saved && <p className="save-success" role="status">已保存到复述历史{aiFeedback ? '（含本次 AI 反馈）' : ''}，刷新或重新登录后仍可查看。</p>}
    </section><section className="note-paper ai-coach-panel" aria-labelledby="coach-heading"><div className="coach-heading"><div><span className="overline">EXPLAIN / REFLECT / IMPROVE</span><h2 id="coach-heading">03 / AI 教练反馈</h2></div><button className="button button-primary" disabled={working || active || saved || !result.trim() || Boolean(aiFeedback)} onClick={() => getAiEvaluation()}>{isEvaluating ? '正在评价…' : evaluationError ? '重试 AI 评价' : '润色并评价'}</button></div><p className="coach-description">根据原始复述评价理解，再把表达整理清楚。综合分数低于 60 分时，知识点会自动加入复习列表。</p>
      {isEvaluating && <div className="evaluation-loading" role="status"><span className="evaluation-spinner" aria-hidden="true" />AI 教练正在批阅你的复述…<small>可以继续校对文字，再点击评价。</small></div>}
      {evaluationError && <p className="error-banner" role="alert">{evaluationError} 你的复述仍可保存。</p>}
      {aiFeedback ? <><AiFeedback feedback={aiFeedback} onDownload={downloadTranscript} />{aiFeedback.score < 60 && point.reviewList && <p className="review-notice" role="status">本次低于 60 分，已自动加入复习列表。<Link to="/">回知识库查看</Link></p>}</> : !isEvaluating && !evaluationError && <p className="coach-placeholder">先讲出或写下你的理解，再看看哪些概念已经掌握、哪些还需要补充。</p>}
    </section><section className="note-paper attempt-history"><h2>04 / 复述历史</h2><p>保留原始复述和已保存的 AI 反馈，回看自己的进步。</p>
      {historyLoading ? <p role="status">正在加载复述历史…</p> : historyError ? <div role="alert"><p className="error-banner">{historyError}</p><button className="button button-light" onClick={() => setHistoryRevision(value => value + 1)}>重新加载</button></div> : history.length ? <>{history.map(attempt => <article className="attempt-item" key={attempt._id}><div className="attempt-meta"><time dateTime={attempt.createdAt}>{new Date(attempt.createdAt).toLocaleString('zh-CN')}</time>{attempt.duration != null && <span>{attempt.duration.toFixed(1)} 秒</span>}{attempt.aiFeedback && <span className={`history-score ${attempt.aiFeedback.score < 60 ? 'needs-review' : ''}`}>AI 评分 {attempt.aiFeedback.score} / 100</span>}</div><p>{attempt.transcribedText}</p><button className="plain-button" onClick={() => downloadTranscript(attempt.transcribedText)}>下载文字</button>{attempt.aiFeedback && <details className="history-feedback"><summary>查看本次润色与评价</summary><AiFeedback feedback={attempt.aiFeedback} onDownload={downloadTranscript} /></details>}</article>)}<div className="record-controls"><button className="button button-light" disabled={historyPage === 1} onClick={() => setHistoryPage(value => value - 1)}>上一页</button><span>第 {historyPage} 页</span><button className="button button-light" disabled={!hasMore} onClick={() => setHistoryPage(value => value + 1)}>下一页</button></div></> : <p>还没有保存的复述。练习后点击“保存复述”，在这里留下第一次理解。</p>}
    </section></>}
  </div>;
}
