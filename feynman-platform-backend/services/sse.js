// UTF-8 解码保持跨包字符；SSE 帧和 data 行可以横跨任意网络包。
async function* readSSE(body, signal) {
  if (!body) throw new Error('Missing response body');
  const reader = body.getReader(), decoder = new TextDecoder();
  let buffer = '';
  function parse(frame) {
    const lines = frame.split(/\r?\n/);
    const data = lines.filter(line => line.startsWith('data:')).map(line => line.slice(5).replace(/^ /, '')).join('\n');
    return data ? { event: lines.find(line => line.startsWith('event:'))?.slice(6).trim() || 'message', data } : null;
  }
  try {
    while (true) {
      signal?.throwIfAborted();
      const { done, value } = await reader.read();
      buffer += done ? decoder.decode() : decoder.decode(value, { stream: true });
      let match;
      while ((match = /\r?\n\r?\n/.exec(buffer))) {
        const frame = buffer.slice(0, match.index); buffer = buffer.slice(match.index + match[0].length);
        if (frame.length > 262144) throw new Error('SSE frame too large');
        const item = parse(frame); if (item) yield item;
      }
      if (buffer.length > 262144) throw new Error('SSE frame too large');
      if (done) { const item = parse(buffer); if (item) yield item; break; }
    }
  } finally { await reader.cancel().catch(() => {}); reader.releaseLock(); }
}
module.exports = { readSSE };
