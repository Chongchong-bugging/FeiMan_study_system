let cachedToken;
let pendingToken;
function serviceError(message, status = 502) { const error = new Error(message); error.status = status; return error; }
async function requestJson(url, options) {
  try {
    const response = await fetch(url, { ...options, signal: AbortSignal.timeout(30000) });
    if (!response.ok) throw serviceError('百度语音服务暂时不可用，请稍后重试');
    return await response.json();
  } catch (err) {
    if (err.status) throw err;
    throw serviceError('无法连接百度语音服务，请检查网络和域名解析后重试');
  }
}
async function getToken() {
  const key = process.env.BAIDU_API_KEY, secret = process.env.BAIDU_SECRET_KEY;
  if (!key || !secret) throw serviceError('尚未配置百度语音识别，请在后端 .env 中填写 BAIDU_API_KEY 和 BAIDU_SECRET_KEY', 503);
  if (cachedToken?.key === key && cachedToken.secret === secret && cachedToken.expires > Date.now()) return cachedToken.value;
  if (!pendingToken) {
    pendingToken = (async () => {
      const result = await requestJson('https://aip.baidubce.com/oauth/2.0/token', {
        method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ grant_type: 'client_credentials', client_id: key, client_secret: secret })
      });
      if (!result.access_token) throw serviceError('百度鉴权失败，请检查应用凭证和语音识别权限', 503);
      cachedToken = { key, secret, value: result.access_token, expires: Date.now() + Math.max(0, Number(result.expires_in || 0) - 60) * 1000 };
      return result.access_token;
    })().finally(() => { pendingToken = null; });
  }
  return pendingToken;
}
async function transcribe(buffer, userId) {
  for (let attempt = 0; attempt < 2; attempt++) {
    const token = await getToken();
    const result = await requestJson('https://vop.baidu.com/server_api', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ format: 'wav', rate: 16000, channel: 1, cuid: userId, token, dev_pid: 1537, speech: buffer.toString('base64'), len: buffer.length })
    });
    if ([110, 111, 3302].includes(result.err_no)) {
      cachedToken = null;
      if (!attempt) continue;
      throw serviceError('百度鉴权失败，请检查语音识别权限', 503);
    }
    if (result.err_no === 0 && Array.isArray(result.result) && result.result.some(text => typeof text === 'string' && text.trim())) return result.result.join('\n');
    if ([3301, 3307].includes(result.err_no)) throw serviceError('没有识别出清晰语音，请换一个音频重试', 422);
    throw serviceError(`百度语音识别失败（错误码 ${result.err_no ?? '未知'}），请检查服务额度、权限和音频`);
  }
}
module.exports = { transcribe };
