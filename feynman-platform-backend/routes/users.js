const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const User = require('../models/User');
const auth = require('../middleware/auth');
const requireDatabase = require('../middleware/database');
const { buildAccountStats } = require('../services/accountStats');

const router = express.Router();
const validEmail = email => email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
const issueToken = user => jwt.sign({ user: { id: user.id } }, process.env.JWT_SECRET, { expiresIn: '5h' });

router.post('/register', requireDatabase, async (req, res) => {
  const { username, email, password } = req.body || {};
  if (typeof username !== 'string' || typeof email !== 'string' || typeof password !== 'string') {
    return res.status(400).json({ msg: '用户名、邮箱和密码必须填写，并且必须是字符串' });
  }

  const cleanUsername = username.trim();
  const cleanEmail = email.trim().toLowerCase();
  if (!cleanUsername || cleanUsername.length > 50) {
    return res.status(400).json({ msg: '用户名长度应为 1～50 个字符' });
  }
  if (!validEmail(cleanEmail)) return res.status(400).json({ msg: '请输入有效的邮箱地址' });
  if (password.length < 8 || Buffer.byteLength(password, 'utf8') > 72) {
    return res.status(400).json({ msg: '密码至少 8 个字符，且 UTF-8 长度不能超过 72 字节' });
  }

  if (await User.findOne({ email: cleanEmail })) return res.status(400).json({ msg: 'Email already exists' });
  if (await User.findOne({ username: cleanUsername })) return res.status(400).json({ msg: 'Username already exists' });

  const user = await User.create({
    username: cleanUsername,
    email: cleanEmail,
    password: await bcrypt.hash(password, 10)
  });
  res.status(201).json({
    msg: 'User registered successfully',
    token: issueToken(user),
    user: { id: user.id, username: user.username, email: user.email }
  });
});

router.post('/login', requireDatabase, async (req, res) => {
  const { email, password } = req.body || {};
  if (typeof email !== 'string' || typeof password !== 'string' || !password) {
    return res.status(400).json({ msg: '请填写邮箱和密码' });
  }
  const cleanEmail = email.trim().toLowerCase();
  if (!validEmail(cleanEmail)) return res.status(400).json({ msg: '请输入有效的邮箱地址' });
  if (Buffer.byteLength(password, 'utf8') > 72) return res.status(400).json({ msg: '密码过长，请缩短后重试' });

  const user = await User.findOne({ email: cleanEmail }).select('+password');
  if (!user || !await bcrypt.compare(password, user.password)) {
    return res.status(401).json({ msg: '邮箱或密码错误' });
  }
  res.json({
    msg: 'User logged in successfully',
    token: issueToken(user),
    user: { id: user.id, username: user.username, email: user.email }
  });
});

// 当前登录账号的资料。前端拿不到 username/email 时用它补全，避免只显示“已登录”。
router.get('/me', auth, requireDatabase, async (req, res, next) => {
  try {
    const user = await User.findById(req.user.id).select('username email');
    if (!user) return res.status(404).json({ msg: '账号不存在或已注销' });
    res.json({ id: user.id, username: user.username, email: user.email });
  } catch (err) { next(err); }
});

// 个人中心的账号资料汇总：把散在五张表里的学习数据一次算出来给前端。
router.get('/me/stats', auth, requireDatabase, async (req, res, next) => {
  try {
    const user = await User.findById(req.user.id).select('username email createdAt');
    if (!user) return res.status(404).json({ msg: '账号不存在或已注销' });
    const stats = await buildAccountStats(user.id);
    res.json({
      profile: { id: user.id, username: user.username, email: user.email, createdAt: user.createdAt || null },
      ...stats,
    });
  } catch (err) { next(err); }
});

// 改用户名。只允许改用户名；邮箱变更需要验证邮件，本项目没有邮件通道，故不开放。
router.patch('/me', auth, requireDatabase, async (req, res, next) => {
  try {
    const { username } = req.body || {};
    if (typeof username !== 'string') return res.status(400).json({ msg: '用户名必须是字符串' });
    const cleanUsername = username.trim();
    if (!cleanUsername || cleanUsername.length > 50) {
      return res.status(400).json({ msg: '用户名长度应为 1～50 个字符' });
    }
    const user = await User.findById(req.user.id).select('username email');
    if (!user) return res.status(404).json({ msg: '账号不存在或已注销' });
    if (user.username === cleanUsername) {
      return res.json({ id: user.id, username: user.username, email: user.email });
    }
    // 先查一次给出友好提示；并发下仍可能撞唯一索引，save 时再兜一次 11000。
    if (await User.findOne({ username: cleanUsername, _id: { $ne: user._id } }).select('_id')) {
      return res.status(409).json({ msg: '用户名已被占用，换一个吧' });
    }
    user.username = cleanUsername;
    try {
      await user.save();
    } catch (err) {
      if (err && err.code === 11000) return res.status(409).json({ msg: '用户名已被占用，换一个吧' });
      throw err;
    }
    res.json({ id: user.id, username: user.username, email: user.email });
  } catch (err) { next(err); }
});

router.put('/me/password', auth, requireDatabase, async (req, res, next) => {
  try {
    const { currentPassword, newPassword } = req.body || {};
    if (typeof currentPassword !== 'string' || typeof newPassword !== 'string' || !currentPassword) {
      return res.status(400).json({ msg: '请填写当前密码和新密码' });
    }
    if (newPassword.length < 8 || Buffer.byteLength(newPassword, 'utf8') > 72) {
      return res.status(400).json({ msg: '新密码至少 8 个字符，且 UTF-8 长度不能超过 72 字节' });
    }
    if (currentPassword === newPassword) return res.status(400).json({ msg: '新密码不能与当前密码相同' });

    const user = await User.findById(req.user.id).select('+password');
    if (!user) return res.status(404).json({ msg: '账号不存在或已注销' });
    if (!await bcrypt.compare(currentPassword, user.password)) {
      return res.status(403).json({ msg: '当前密码不正确' });
    }
    user.password = await bcrypt.hash(newPassword, 10);
    await user.save();
    // 已签发的 token 仍然有效（无状态 JWT），这里只提示前端本次无需重新登录。
    res.json({ msg: '密码已更新' });
  } catch (err) { next(err); }
});

module.exports = router;
