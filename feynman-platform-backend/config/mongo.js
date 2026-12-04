const dns = require('node:dns');

// 沿用 12th 的公共 DNS，供 MongoDB 驱动查询 SRV/TXT 记录。
dns.setServers(['119.29.29.29', '223.5.5.5']);

// setServers 不影响系统 dns.lookup；Atlas 节点的地址也要走上述 DNS。
// 只替换地址解析，保留原始主机名、TLS SNI 和驱动默认的证书校验。
function mongoLookup(hostname, options, callback) {
  if (typeof options === 'function') {
    callback = options;
    options = {};
  }
  if (typeof options === 'number') options = { family: options };
  const family = options.family === 6 ? 6 : 4;
  const resolve = family === 6 ? dns.resolve6 : dns.resolve4;
  resolve(hostname, (error, addresses) => {
    if (error) return callback(error);
    if (!addresses.length) {
      const empty = new Error('MongoDB DNS 未返回节点地址');
      empty.code = 'ENODATA';
      return callback(empty);
    }
    if (options.all) return callback(null, addresses.map(address => ({ address, family })));
    callback(null, addresses[0], family);
  });
}

function mongoOptions(uri, overrides = {}) {
  return {
    serverSelectionTimeoutMS: 10000,
    connectTimeoutMS: 10000,
    ...overrides,
    // 本地 MongoDB 保留系统解析，避免影响 localhost 和内网部署。
    ...(uri?.startsWith('mongodb+srv://') ? { lookup: mongoLookup } : {})
  };
}

module.exports = { mongoOptions, mongoLookup };
