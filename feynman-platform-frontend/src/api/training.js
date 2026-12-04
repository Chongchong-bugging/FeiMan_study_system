import api from './axios.js';
import { readSSE } from './rag.js';
export async function sendTrainingTurn(id, input, { signal, onEvent }) {
  const token = localStorage.getItem('token'), base = api.defaults.baseURL.replace(/\/$/, '');
  const response = await fetch(new URL(`${base}/training/sessions/${id}/turns/stream`, window.location.origin), {
    method: 'POST', signal, headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream', Authorization: `Bearer ${token || ''}` }, body: JSON.stringify(input),
  });
  if (response.status === 401 && token === localStorage.getItem('token')) window.dispatchEvent(new Event('auth-expired'));
  if (!response.ok) { const data = await response.json().catch(() => ({})); throw new Error(data.msg || '无法提交训练回答'); }
  if (!response.headers.get('content-type')?.includes('text/event-stream')) throw new Error('训练服务未返回有效回答流');
  let ended = false;
  for await (const { event, data } of readSSE(response.body, signal)) {
    if (event === 'error') throw new Error(data.msg || '训练中断');
    onEvent(event, data);
    if (event === 'done') { ended = true; break; }
  }
  if (!ended) throw new Error('连接中断，回答已保留；可重试或恢复云端记录');
}
