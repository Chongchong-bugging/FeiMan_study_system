// 千帆在本项目只负责 Embedding（第十次课要求）；聊天、流式、评价与出题已改走 DeepSeek。
// V2: Bearer API Key；课程旧版: API Key + Secret Key -> OAuth Token。
// 原生 fetch，服务端凭证不返回前端或写入日志。
let cachedToken, pendingToken;
function serviceError(message, status = 502, details = {}) { return Object.assign(new Error(message), { status, ...details }); }

function configuration() {
  const key = process.env.QIANFAN_API_KEY?.trim();
  const secret = process.env.QIANFAN_SECRET_KEY?.trim();
  if (!key) throw serviceError('尚未配置千帆，请在后端 .env 中填写 QIANFAN_API_KEY；课程旧版应用还需 QIANFAN_SECRET_KEY', 503);
  const version = process.env.QIANFAN_API_VERSION || (secret ? 'v1' : 'v2');
  if (!['v1', 'v2'].includes(version)) throw serviceError('QIANFAN_API_VERSION 应为 v1 或 v2', 503);
  if (version === 'v1' && !secret) throw serviceError('旧版千帆还需配置 QIANFAN_SECRET_KEY', 503);
  return { key, secret, version };
}

async function requestJson(url, options, timeout = 60000) {
  try {
    const response = await fetch(url, { ...options, signal: options.signal ? AbortSignal.any([options.signal, AbortSignal.timeout(timeout)]) : AbortSignal.timeout(timeout) });
    if ([401, 403].includes(response.status)) throw serviceError('千帆鉴权或模型权限不足，请检查凭证、API 版本及模型开通状态', 503, { code: 'authentication', retryable: false });
    if (response.status === 429) throw serviceError('千帆调用频率或额度受限，请稍后重试并检查服务额度', 429, { code: 'rate_limit', retryable: true });
    if (!response.ok) throw serviceError('千帆请求失败，请检查模型名称、服务权限和余额后重试', 502, { code: response.status >= 500 ? 'upstream_unavailable' : 'invalid_request', retryable: response.status >= 500 });
    return await response.json();
  } catch (err) {
    if (options.signal?.aborted) throw options.signal.reason;
    if (err.status) throw err;
    if (['TimeoutError', 'AbortError'].includes(err.name)) throw serviceError('AI 请求超时，请稍后重试', 504, { code: 'timeout', retryable: true });
    if (err instanceof SyntaxError) throw serviceError('千帆返回了无法解析的数据，请稍后重试', 502, { code: 'invalid_response', retryable: false });
    throw serviceError('无法连接千帆，请检查网络和 aip.baidubce.com / qianfan.baidubce.com 的域名解析后重试', 502, { code: 'network', retryable: true });
  }
}

async function accessToken(config) {
  const { key, secret } = config;
  if (cachedToken?.key === key && cachedToken.secret === secret && cachedToken.expires > Date.now()) return cachedToken.value;
  if (pendingToken?.key === key && pendingToken.secret === secret) return pendingToken.promise;
  const pending = { key, secret };
  pending.promise = (async () => {
    const result = await requestJson('https://aip.baidubce.com/oauth/2.0/token', {
      method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ grant_type: 'client_credentials', client_id: key, client_secret: secret })
    }, 15000);
    if (typeof result.access_token !== 'string' || !result.access_token) throw serviceError('千帆 OAuth 鉴权失败，请检查 API Key、Secret Key 和模型权限', 503);
    cachedToken = { key, secret, value: result.access_token, expires: Date.now() + Math.max(0, Number(result.expires_in || 0) - 60) * 1000 };
    return result.access_token;
  })().finally(() => { if (pendingToken === pending) pendingToken = null; });
  pendingToken = pending;
  return pending.promise;
}
module.exports = { configuration, requestJson, accessToken, serviceError, invalidateToken: () => { cachedToken = null; } };