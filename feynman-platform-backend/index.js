const express = require('express');
const cors = require('cors');
const mongoose = require('mongoose');
const path = require('path');
const fs = require('fs');
const { mongoOptions } = require('./config/mongo');
const User = require('./models/User');
const KnowledgePoint = require('./models/KnowledgePoint');
const FeynmanAttempt = require('./models/FeynmanAttempt');
const FeynmanEvaluation = require('./models/FeynmanEvaluation');
const QuizQuestion = require('./models/QuizQuestion');

const app = express();
app.use(cors({ origin: ['http://localhost:5173', 'http://127.0.0.1:5173'] }));
app.use(express.json({ limit: '512kb' }));
app.get('/api/health', (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.status(mongoose.connection.readyState === 1 ? 200 : 503).json({
    service: 'feynman-platform-15th',
    database: mongoose.connection.readyState === 1 ? 'connected' : 'unavailable',
  });
});

// 第二次课的地址继续可用，方便原有客户端过渡。
const users = require('./routes/users');
app.use('/api/users', users);
app.use('/api', users);
app.use('/api/knowledge-points', require('./routes/knowledgePoints'));
app.use('/api/audio', require('./routes/audio'));
app.use('/api/audio', require('./routes/evaluation'));
app.use('/api/feynman-attempts', require('./routes/feynmanAttempts'));
app.use('/api/ai', require('./routes/ai'));
app.use('/api/knowledge-base', require('./routes/knowledgeBase'));
app.use('/api/graph', require('./routes/graph'));
app.use('/api/sync', require('./routes/sync'));
app.use('/api/training', require('./routes/training'));

// 第十五课：生产 PWA 与 API 同源，手机不会把 localhost 当作自己的后端。
// 旧版第二课页面仍可通过 /legacy/ 使用。
app.use('/legacy', express.static(path.join(__dirname, 'public')));
const frontendDist = path.resolve(__dirname, '../feynman-platform-frontend/dist');
app.use(express.static(frontendDist));
app.get('/{*page}', (req, res, next) => {
  if (req.path === '/api' || req.path.startsWith('/api/') || path.extname(req.path)) return next();
  const index = path.join(frontendDist, 'index.html');
  if (fs.existsSync(index)) return res.sendFile(index);
  return next();
});
app.use(express.static(path.join(__dirname, 'public')));
app.use((req, res) => res.status(404).json({ msg: '接口或页面不存在' }));

app.use((err, req, res, next) => {
  if (err.name === 'VersionError') return res.status(409).json({ msg: '知识点已有更新，请重新加载后再编辑' });
  if (err.name === 'MulterError') return res.status(err.code === 'LIMIT_FILE_SIZE' ? 413 : 400).json({ msg: err.code === 'LIMIT_FILE_SIZE' ? '音频不能超过 2MB' : '请使用 audio 字段上传一个音频文件，并提供 knowledgePointId' });
  if (err.code === 11000) {
    const msg = err.keyPattern?.email ? 'Email already exists' : 'Username already exists';
    return res.status(400).json({ msg });
  }
  if (err.type === 'entity.parse.failed') return res.status(400).json({ msg: '请求体不是有效的 JSON' });
  if (err.type === 'entity.too.large') return res.status(413).json({ msg: '请求体过大' });
  if (err.name === 'ValidationError') return res.status(400).json({ msg: '提交的数据无效' });
  console.error('请求处理失败：', err.message);
  res.status(500).json({ msg: 'Server Error' });
});

async function start() {
  require('dotenv').config({ path: path.join(__dirname, '.env'), quiet: true });
  if (!process.env.MONGO_URI) throw new Error('请先在 .env 中设置 MONGO_URI');
  if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32) {
    throw new Error('请先在 .env 中设置至少 32 字符的 JWT_SECRET');
  }

  await mongoose.connect(process.env.MONGO_URI, mongoOptions(process.env.MONGO_URI));
  await User.init();
  await KnowledgePoint.init();
  await FeynmanAttempt.init();
  await FeynmanEvaluation.init();
  await QuizQuestion.init();
  await require('./models/TrainingSession').init();
  console.log('MongoDB connected successfully! 数据库索引初始化完成。');

  const port = Number(process.env.PORT || 3000);
  await new Promise((resolve, reject) => {
    const server = app.listen(port, () => {
      console.log(`费曼学习平台：http://localhost:${port}`);
      console.log('停止服务：Ctrl+C');
      resolve();
    });
    server.on('error', reject);
  });
}

if (require.main === module) {
  start().catch(async err => {
    console.error(err.code === 'EADDRINUSE'
      ? '端口已被占用，请停止旧服务器后重试。'
      : `启动失败：${err.message}`);
    await mongoose.disconnect();
    process.exitCode = 1;
  });
}

module.exports = app;
