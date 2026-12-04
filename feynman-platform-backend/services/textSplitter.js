// 原生实现：500 字符上限、50 字符重叠，保留可追溯的正文偏移。
const { serviceError } = require('./deepseek');
const STRATEGIES = ['recursive', 'character', 'markdown'];

function plainText(content, format = 'markdown') {
  let text = content.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  if (format === 'html') {
    text = text.replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, '')
      .replace(/<br\s*\/?\s*>|<\/(?:p|div|li|h[1-6]|tr|blockquote)>/gi, '\n')
      .replace(/<[^>]*>/g, '').replace(/&nbsp;/gi, ' ').replace(/&lt;/gi, '<')
      .replace(/&gt;/gi, '>').replace(/&quot;/gi, '"').replace(/&#39;|&apos;/gi, "'")
      .replace(/&#(x[0-9a-f]+|\d+);/gi, (_, code) => {
        const value = code[0].toLowerCase() === 'x' ? parseInt(code.slice(1), 16) : Number(code);
        return value > 0 && value <= 0x10ffff ? String.fromCodePoint(value) : '';
      }).replace(/&amp;/gi, '&');
  }
  return text.trim();
}

function splitText(content, { strategy = 'recursive', contentFormat = 'markdown', chunkSize = 500, chunkOverlap = 50, metadata = {} } = {}) {
  if (typeof content !== 'string' || !content.trim() || content.length > 50000) throw serviceError('正文长度应为 1～50,000 个字符', 400);
  if (!STRATEGIES.includes(strategy)) throw serviceError('分割策略应为 recursive、character 或 markdown', 400);
  if (!['markdown', 'html'].includes(contentFormat)) throw serviceError('内容格式无效', 400);
  if (!Number.isInteger(chunkSize) || chunkSize < 100 || chunkSize > 1000 || !Number.isInteger(chunkOverlap) || chunkOverlap < 0 || chunkOverlap >= chunkSize / 2) throw serviceError('分块大小应为 100～1,000，重叠应小于分块大小的一半', 400);
  const text = plainText(content, contentFormat), chunks = [];
  if (!text) throw serviceError('正文没有可索引的文字', 400);
  const headings = [];
  let fenced = false, cursor = 0;
  for (const line of text.split('\n')) {
    if (/^\s*(```|~~~)/.test(line)) fenced = !fenced;
    const match = !fenced && /^(#{1,6})\s+(.+)/.exec(line);
    if (match) headings.push({ offset: cursor, level: match[1].length, title: match[2].trim() });
    cursor += line.length + 1;
  }
  let start = 0;
  while (start < text.length) {
    let end = Math.min(start + chunkSize, text.length);
    if (end < text.length && strategy !== 'character') {
      const minimum = start + Math.ceil(chunkSize / 2);
      const heading = strategy === 'markdown' && headings.filter(h => h.offset >= minimum && h.offset < end).at(-1);
      if (heading) end = heading.offset;
      else {
        // 递归降级：优先段落，其次换行、句末、空格，最后固定长度。
        for (const separator of ['\n\n', '\n', '。', '！', '？', '. ', '! ', '? ', ' ']) {
          const index = text.lastIndexOf(separator, end - separator.length);
          if (index >= minimum) { end = index + separator.length; break; }
        }
      }
    }
    if (end < text.length && /[\uD800-\uDBFF]/.test(text[end - 1])) end--;
    const raw = text.slice(start, end), pageContent = raw.trim();
    const actualStart = start + raw.length - raw.trimStart().length;
    const path = [];
    for (const h of headings) {
      if (h.offset > actualStart) break;
      path.length = h.level - 1; path[h.level - 1] = h.title;
    }
    if (pageContent) chunks.push({ pageContent, metadata: { ...metadata, chunkIndex: chunks.length, start: actualStart, end: actualStart + pageContent.length, ...(strategy === 'markdown' && { heading: path.filter(Boolean).join(' / ') }) } });
    if (end === text.length) break;
    const next = Math.max(start + 1, end - chunkOverlap);
    start = next < text.length && /[\uDC00-\uDFFF]/.test(text[next]) ? next + 1 : next;
  }
  return { strategy, chunkSize, chunkOverlap, textLength: text.length, chunks };
}

module.exports = { plainText, splitText, STRATEGIES };
