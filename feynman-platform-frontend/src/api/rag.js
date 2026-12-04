import apiClient from './axios';

export async function* readSSE(body, signal) {
  if (!body) throw new Error('浏览器未收到回答流，请重试');
  const reader = body.getReader(), decoder = new TextDecoder();
  let buffer = '';
  const parse = frame => {
    const lines = frame.split(/\r?\n/);
    const data = lines.filter(line => line.startsWith('data:')).map(line => line.slice(5).replace(/^ /, '')).join('\n');
    if (!data) return null;
    try { return { event: lines.find(line => line.startsWith('event:'))?.slice(6).trim() || 'message', data: JSON.parse(data) }; }
    catch { throw new Error('回答数据格式异常，请重试'); }
  };
  try {
    while (true) {
      signal?.throwIfAborted();
      const { done, value } = await reader.read();
      buffer += done ? decoder.decode() : decoder.decode(value, { stream: true });
      let match;
      while ((match = /\r?\n\r?\n/.exec(buffer))) {
        const frame = buffer.slice(0, match.index); buffer = buffer.slice(match.index + match[0].length);
        if (frame.length > 262144) throw new Error('回答数据过大，请缩小问题范围');
        const item = parse(frame); if (item) yield item;
      }
      if (buffer.length > 262144) throw new Error('回答数据过大，请缩小问题范围');
      if (done) { const item = parse(buffer); if (item) yield item; break; }
    }
  } finally { await reader.cancel().catch(() => {}); reader.releaseLock(); }
}

export async function askRag(question, { stream, signal, onEvent, history = [] }) {
  if (!stream) {
    const { data } = await apiClient.post('/ai/rag-qa', { question, history }, { signal, timeout: 95000 });
    onEvent('sources', { sources: data.sources, grounded: data.grounded }); onEvent('done', data); return;
  }
  const base = apiClient.defaults.baseURL.replace(/\/$/, '');
  const response = await fetch(new URL(`${base}/ai/rag-qa/stream`, window.location.origin), {
    method: 'POST', signal, headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream', Authorization: `Bearer ${localStorage.getItem('token') || ''}` }, body: JSON.stringify({ question, history }),
  });
  if (response.status === 401) window.dispatchEvent(new Event('auth-expired'));
  if (!response.ok) {
    const data = await response.json().catch(() => ({})); throw new Error(data.msg || '无法开始回答，请稍后重试');
  }
  if (!response.headers.get('content-type')?.includes('text/event-stream')) throw new Error('未收到流式回答，请关闭流式显示后重试');
  let ended = false;
  for await (const item of readSSE(response.body, signal)) {
    if (item.event === 'error') throw new Error(item.data.msg || '回答中断，请重试');
    onEvent(item.event, item.data);
    if (item.event === 'done') { ended = true; break; }
  }
  if (!ended) throw new Error('回答连接中断，已收到的内容可能不完整，请重试');
}
