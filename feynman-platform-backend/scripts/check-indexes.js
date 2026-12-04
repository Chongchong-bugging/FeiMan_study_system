// 只读检查真实 MongoDB 索引：不自动建集合、建索引或修改学习记录。
// 输出模型、索引字段和检查结果，不输出数据库地址与凭证。
const path = require('node:path');
const { mongoOptions } = require('../config/mongo');
const mongoose = require('mongoose');
require('dotenv').config({ path: path.join(__dirname, '../.env'), quiet: true });
mongoose.set('autoIndex', false);
mongoose.set('autoCreate', false);
const models = ['User', 'KnowledgePoint', 'FeynmanAttempt', 'FeynmanEvaluation', 'QuizQuestion'].map(name => require(`../models/${name}`));
const sameKeys = (left, right) => JSON.stringify(Object.entries(left)) === JSON.stringify(Object.entries(right));
// SRV/DNS 阶段未必受驱动的 serverSelectionTimeoutMS 限制，给 CLI 整体设上限。
const deadline = setTimeout(() => {
  console.error('索引只读检查超时：无法及时连接 MongoDB，请检查网络、DNS 和访问权限；未修改数据库。');
  process.exit(1);
}, 25000);

(async () => {
  try {
    if (!process.env.MONGO_URI) throw new Error('missing_configuration');
    await mongoose.connect(process.env.MONGO_URI, mongoOptions(process.env.MONGO_URI, { autoIndex: false, autoCreate: false }));
    let missing = 0, checked = 0;
    for (const model of models) {
      let indexes;
      try { indexes = await model.collection.listIndexes({ maxTimeMS: 5000 }).toArray(); }
      catch (err) { if (err.code !== 26) throw err; indexes = []; }
      for (const [keys, options] of model.schema.indexes()) {
        checked++;
        const exists = indexes.some(index => sameKeys(index.key, keys) && Boolean(index.unique) === Boolean(options.unique) && !index.sparse && !index.partialFilterExpression && !index.hidden);
        if (!exists) missing++;
        console.log(`${exists ? '已建立' : '待建立'}：${model.modelName} ${JSON.stringify(keys)}${options.unique ? '（唯一）' : ''}`);
      }
    }
    console.log(`检查完成：${checked} 个声明索引，${missing} 个待建立。`);
    if (missing) { console.log('重启第十次课后端会尝试建立缺失索引；若失败，请检查数据库权限或唯一键冲突。'); process.exitCode = 1; }
  } catch (err) {
    console.error(`索引只读检查未完成：${err.name}${err.code ? ` (${err.code})` : ''}。请检查 MongoDB 配置、网络和访问权限；未修改数据库。`);
    process.exitCode = 1;
  } finally { await mongoose.disconnect(); clearTimeout(deadline); }
})();
