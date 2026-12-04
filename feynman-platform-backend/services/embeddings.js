const { configuration, requestJson, accessToken, serviceError, invalidateToken } = require('./qianfan');

function siliconflowConfig() {
  const key = process.env.SILICONFLOW_API_KEY?.trim();
  if (!key) return null;
  const model = process.env.SILICONFLOW_EMBEDDING_MODEL?.trim() || 'BAAI/bge-m3';
  if (!/^sk-[A-Za-z0-9_-]{20,}$/.test(key)) throw serviceError('硅基流动 API Key 配置无效', 503);
  if (!/^[A-Za-z0-9_./-]{1,100}$/.test(model)) throw serviceError('Embedding 模型配置无效', 503);
  return { key, model, endpoint: 'https://api.siliconflow.cn/v1/embeddings', signature: `siliconflow:${model}` };
}

function embeddingConfig() {
  const config = configuration(false);
  // V2 默认长上下文模型，避免 500 中文字符超过 Embedding-V1 的 384 token 上限。
  const model = process.env.QIANFAN_EMBEDDING_MODEL?.trim() || 'qwen3-embedding-0.6b';
  const endpoint = process.env.QIANFAN_EMBEDDING_LEGACY_MODEL?.trim() || 'embedding-v1';
  if (![model, endpoint].every(value => /^[a-zA-Z0-9_.-]{1,100}$/.test(value))) throw serviceError('Embedding 模型配置无效', 503);
  return { ...config, model, endpoint, signature: `qianfan:${config.version}:${config.version === 'v2' ? model : endpoint}` };
}

function status() {
  try {
    const sf = siliconflowConfig();
    if (sf) return { configured: true, provider: 'siliconflow', model: sf.model, version: 'openai-v1', signature: sf.signature };
    const config = embeddingConfig();
    return { configured: true, provider: 'qianfan', model: config.model, version: config.version, signature: config.signature };
  } catch (err) { return { configured: false, message: err.message }; }
}

async function requestSiliconFlow(url, options, timeout = 60000) {
  try {
    const response = await fetch(url, { ...options, signal: options.signal ? AbortSignal.any([options.signal, AbortSignal.timeout(timeout)]) : AbortSignal.timeout(timeout) });
    if ([401, 403].includes(response.status)) throw serviceError('硅基流动鉴权失败，请检查 API Key', 503, { code: 'authentication', retryable: false });
    if (response.status === 429) throw serviceError('硅基流动调用频率受限，请稍后重试', 429, { code: 'rate_limit', retryable: true });
    if (!response.ok) throw serviceError(`硅基流动请求失败（${response.status}），请检查模型名称和账户状态`, 502, { code: response.status >= 500 ? 'upstream_unavailable' : 'invalid_request', retryable: response.status >= 500 });
    return await response.json();
  } catch (err) {
    if (options.signal?.aborted) throw options.signal.reason;
    if (err.status) throw err;
    if (['TimeoutError', 'AbortError'].includes(err.name)) throw serviceError('Embedding 请求超时，请稍后重试', 504, { code: 'timeout', retryable: true });
    if (err instanceof SyntaxError) throw serviceError('Embedding 服务返回了无法解析的数据', 502, { code: 'invalid_response', retryable: false });
    throw serviceError('无法连接 Embedding 服务，请检查网络后重试', 502, { code: 'network', retryable: true });
  }
}

function validateVectors(data, count) {
  if (!Array.isArray(data) || data.length !== count) throw serviceError('向量服务返回的向量数量不正确');
  const ordered = Array(count);
  for (const item of data) {
    if (!Number.isInteger(item.index) || item.index < 0 || item.index >= count || ordered[item.index]) throw serviceError('向量服务返回的向量序号无效');
    const v = item.embedding;
    if (!Array.isArray(v) || !v.length || v.length > 16384 || !v.every(Number.isFinite) || !v.some(n => n !== 0)) throw serviceError('向量服务返回了无效的向量');
    ordered[item.index] = v;
  }
  if (ordered.some(v => v.length !== ordered[0].length)) throw serviceError('向量服务返回的向量维度不一致');
  return ordered;
}
async function embedDocuments(texts, { signal } = {}) {
  if (!Array.isArray(texts) || !texts.length || !texts.every(t => typeof t === 'string' && t.trim() && t.length <= 1000)) throw serviceError('每个待向量化文本应为 1～1,000 个字符', 400);
  const vectors = [];
  const sf = siliconflowConfig();
  if (sf) {
    for (let start = 0; start < texts.length; start += 16) {
      const input = texts.slice(start, start + 16);
      const response = await requestSiliconFlow(sf.endpoint, {
        method: 'POST', signal, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${sf.key}` },
        body: JSON.stringify({ model: sf.model, input })
      });
      if (response.error || !Array.isArray(response.data)) throw serviceError('硅基流动向量化失败，请检查模型名称和返回数据');
      vectors.push(...validateVectors(response.data, input.length));
    }
    if (vectors.some(v => v.length !== vectors[0].length)) throw serviceError('硅基流动不同批次返回的向量维度不一致');
    return { vectors, signature: sf.signature, dimension: vectors[0].length };
  }
  const config = embeddingConfig();
  const batchSize = [config.model, config.endpoint].includes('tao-8k') || config.endpoint === 'tao_8k' ? 1 : 16;
  for (let start = 0; start < texts.length; start += batchSize) {
    const input = texts.slice(start, start + batchSize);
    let response;
    if (config.version === 'v2') {
      response = await requestJson('https://qianfan.baidubce.com/v2/embeddings', {
        method: 'POST', signal, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${config.key}` },
        body: JSON.stringify({ model: config.model, input })
      });
    } else {
      for (let attempt = 0; attempt < 2; attempt++) {
        const token = await accessToken(config);
        const url = new URL(`https://aip.baidubce.com/rpc/2.0/ai_custom/v1/wenxinworkshop/embeddings/${config.endpoint}`);
        url.searchParams.set('access_token', token);
        response = await requestJson(url.toString(), { method: 'POST', signal, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ input }) });
        if (![110, 111].includes(response.error_code)) break;
        invalidateToken();
        if (attempt) throw serviceError('千帆 Token 鉴权失败，请检查凭证和模型权限', 503);
      }
    }
    if (response.error || response.error_code) throw serviceError('千帆向量化失败，请检查 Embedding 模型权限、凭证和额度');
    vectors.push(...validateVectors(response.data, input.length));
  }
  if (vectors.some(v => v.length !== vectors[0].length)) throw serviceError('千帆不同批次返回的向量维度不一致');
  return { vectors, signature: config.signature, dimension: vectors[0].length };
}
module.exports = { embedDocuments, status, validateVectors };
