const { test } = require('node:test');
const assert = require('node:assert/strict');
const dns = require('node:dns');
const mongoose = require('mongoose');
const { mongoLookup, mongoOptions } = require('../config/mongo');

const lookup = options => new Promise((resolve, reject) => {
  mongoLookup('node.example.test', options, (error, address, family) => {
    if (error) reject(error);
    else resolve({ address, family });
  });
});

test('MongoDB DNS：all 模式返回公共 DNS 的全部 IPv4 地址，绕过系统解析', async t => {
  t.mock.method(dns, 'lookup', () => { throw new Error('不能使用系统解析'); });
  t.mock.method(dns, 'resolve4', (host, callback) => {
    assert.equal(host, 'node.example.test');
    callback(null, ['192.0.2.1', '192.0.2.2']);
  });
  assert.deepEqual((await lookup({ all: true })).address, [
    { address: '192.0.2.1', family: 4 },
    { address: '192.0.2.2', family: 4 }
  ]);
  assert.deepEqual(await lookup({ family: 4 }), { address: '192.0.2.1', family: 4 });
});

test('MongoDB DNS：显式 IPv6 请求使用 AAAA 查询', async t => {
  t.mock.method(dns, 'resolve6', (host, callback) => callback(null, ['2001:db8::1']));
  assert.deepEqual(await lookup(6), { address: '2001:db8::1', family: 6 });
});

test('MongoDB DNS：查询失败或空地址不能回退到错误的系统地址', async t => {
  const error = Object.assign(new Error('DNS timeout'), { code: 'ETIMEOUT' });
  t.mock.method(dns, 'resolve4', (host, callback) => callback(error));
  await assert.rejects(lookup({ all: true }), { code: 'ETIMEOUT' });
  dns.resolve4.mock.restore();
  t.mock.method(dns, 'resolve4', (host, callback) => callback(null, []));
  await assert.rejects(lookup({}), { code: 'ENODATA' });
});

test('MongoDB 配置：本地连接保留系统解析与只读检查选项', () => {
  const options = mongoOptions('mongodb://localhost:27017/test', { autoIndex: false, autoCreate: false });
  assert.equal(options.lookup, undefined);
  assert.equal(options.autoIndex, false);
  assert.equal(options.autoCreate, false);
  assert.equal(options.serverSelectionTimeoutMS, 10000);
});

test('MongoDB 配置：驱动接受自定义解析并保留 SRV 的 TLS 校验', () => {
  const uri = 'mongodb+srv://cluster.example.test/test';
  const client = new mongoose.mongo.MongoClient(uri, mongoOptions(uri));
  assert.equal(client.options.lookup, mongoLookup);
  assert.equal(client.options.tls, true);
  assert.notEqual(client.options.rejectUnauthorized, false);
  assert.notEqual(client.options.tlsAllowInvalidCertificates, true);
  assert.notEqual(client.options.tlsAllowInvalidHostnames, true);
  assert.equal(client.options.checkServerIdentity, undefined);
});
