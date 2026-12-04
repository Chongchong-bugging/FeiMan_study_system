// 不相信文件后缀：读取 RIFF chunk，验证百度短语音要求。
function validateWav(buffer) {
  const fail = () => { const err = new Error('请上传 60 秒以内、16kHz、单声道、16-bit PCM 编码的 WAV 文件'); err.status = 400; throw err; };
  if (buffer.length < 44 || buffer.toString('ascii', 0, 4) !== 'RIFF' || buffer.toString('ascii', 8, 12) !== 'WAVE') fail();
  if (buffer.readUInt32LE(4) + 8 !== buffer.length) fail();
  let format, data;
  for (let offset = 12; offset + 8 <= buffer.length;) {
    const name = buffer.toString('ascii', offset, offset + 4), size = buffer.readUInt32LE(offset + 4), start = offset + 8;
    if (start + size > buffer.length) fail();
    if (name === 'fmt ') {
      if (size < 16) fail();
      format = { codec: buffer.readUInt16LE(start), channels: buffer.readUInt16LE(start + 2), rate: buffer.readUInt32LE(start + 4), bytes: buffer.readUInt32LE(start + 8), block: buffer.readUInt16LE(start + 12), bits: buffer.readUInt16LE(start + 14) };
    }
    if (name === 'data') data = size;
    offset = start + size + (size % 2);
  }
  if (!format || format.codec !== 1 || format.channels !== 1 || format.rate !== 16000 || format.bits !== 16 || format.bytes !== 32000 || format.block !== 2 || !data || data % 2 || data > 60 * 32000) fail();
  return data / 32000;
}
module.exports = { validateWav };
