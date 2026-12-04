// 只读检查：继承第九次课的 DNS / MongoDB 配置，不修改用户资料或建立测试账号。
const assert = require('node:assert/strict');
const path = require('node:path');
const dns = require('node:dns');
require('dotenv').config({ path: path.join(__dirname, '../.env'), quiet: true });
const mongoose = require('mongoose');
const { mongoOptions } = require('../config/mongo');
require('../index');
(async () => {
  try {
    assert.deepEqual(dns.getServers(), ['119.29.29.29', '223.5.5.5']);
    await mongoose.connect(process.env.MONGO_URI, mongoOptions(process.env.MONGO_URI));
    const result = await mongoose.connection.db.command({ ping: 1 }); assert.equal(result.ok, 1);
    console.log('只读检查通过：DNS 与 9th 一致，真实 MongoDB 连接及 ping 正常。');
  } catch (err) {
    console.error(`数据库只读检查未通过：${err.name}${err.code ? ` (${err.code})` : ''}`); process.exitCode = 1;
  } finally { await mongoose.disconnect(); }
})();
