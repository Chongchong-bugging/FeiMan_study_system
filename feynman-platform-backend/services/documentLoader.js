const path = require('node:path');
const { serviceError } = require('./deepseek');
function loadTextFile(file) {
  if (!file) throw serviceError('请通过 file 字段上传一个 TXT 或 Markdown 文件', 400);
  // 浏览器上传的文件名有时是 UTF-8 字节经 latin1 解码；只在修复无损时转换。
  let name = file.originalname.replace(/\\/g, '/').split('/').at(-1);
  if (/^[\u0000-\u00ff]+$/.test(name)) {
    try { name = new TextDecoder('utf-8', { fatal: true }).decode(Buffer.from(name, 'latin1')); } catch { /* 保留原文件名 */ }
  }
  const extension = path.extname(name).toLowerCase();
  if (!['.txt', '.md', '.markdown'].includes(extension)) throw serviceError('只支持 TXT 或 Markdown 文件', 400);
  let content;
  try {
    const encoding = file.buffer[0] === 0xff && file.buffer[1] === 0xfe ? 'utf-16le' : file.buffer[0] === 0xfe && file.buffer[1] === 0xff ? 'utf-16be' : 'utf-8';
    content = new TextDecoder(encoding, { fatal: true }).decode(file.buffer).replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  } catch { throw serviceError('文件编码无法读取，请另存为 UTF-8 后上传', 400); }
  if (/[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(content)) throw serviceError('文件包含二进制或控制字符，请上传纯文本', 400);
  if (!content.trim() || content.length > 50000) throw serviceError('文件正文应为 1～50,000 个字符', 400);
  return { title: name.slice(0, -extension.length).slice(0, 200) || '导入的文档', content, contentFormat: 'markdown' };
}
module.exports = { loadTextFile };
