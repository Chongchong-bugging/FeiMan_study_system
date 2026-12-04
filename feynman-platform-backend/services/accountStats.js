const mongoose = require('mongoose');
const KnowledgePoint = require('../models/KnowledgePoint');
const FeynmanAttempt = require('../models/FeynmanAttempt');
const FeynmanEvaluation = require('../models/FeynmanEvaluation');
const QuizQuestion = require('../models/QuizQuestion');
const TrainingSession = require('../models/TrainingSession');
const { buildKnowledgeGraph } = require('./knowledgeGraph');

const DAY = 24 * 60 * 60 * 1000;
// 固定按 +08:00 折算日期键：容器里 TZ 通常是 UTC，不固定偏移会让"今天"错位 8 小时。
const LOCAL_OFFSET = 8 * 60 * 60 * 1000;
const ACTIVITY_DAYS = 30;

const dayKey = value => new Date(new Date(value).getTime() + LOCAL_OFFSET).toISOString().slice(0, 10);
const round = value => (value === null || value === undefined || Number.isNaN(value) ? null : Math.round(value));

// 聚合里 $avg 会跳过缺失字段；老记录的 feedback 没有 dimensionScores 时返回 null 而不是 0。
async function feynmanStats(owner) {
  const [attempts, rows] = await Promise.all([
    FeynmanAttempt.countDocuments({ user: owner }),
    FeynmanEvaluation.aggregate([
      { $match: { user: owner } },
      {
        $group: {
          _id: null,
          count: { $sum: 1 },
          score: { $avg: '$feedback.score' },
          accuracy: { $avg: '$feedback.dimensionScores.accuracy' },
          completeness: { $avg: '$feedback.dimensionScores.completeness' },
          logic: { $avg: '$feedback.dimensionScores.logic' },
          fluency: { $avg: '$feedback.dimensionScores.fluency' },
        },
      },
    ]),
  ]);
  const row = rows[0] || {};
  return {
    attempts,
    evaluations: row.count || 0,
    averageScore: round(row.score),
    dimensions: {
      accuracy: round(row.accuracy),
      completeness: round(row.completeness),
      logic: round(row.logic),
      fluency: round(row.fluency),
    },
  };
}

async function quizStats(owner) {
  const [answered, correct] = await Promise.all([
    QuizQuestion.countDocuments({ user: owner, result: { $ne: null } }),
    QuizQuestion.countDocuments({ user: owner, 'result.isCorrect': true }),
  ]);
  return { answered, correct, accuracy: answered ? Math.round((correct / answered) * 100) : null };
}

async function trainingStats(owner) {
  const [total, rows] = await Promise.all([
    TrainingSession.countDocuments({ user: owner }),
    TrainingSession.aggregate([
      { $match: { user: owner, status: 'completed' } },
      { $group: { _id: null, count: { $sum: 1 }, turns: { $avg: { $size: '$turns' } } } },
    ]),
  ]);
  const row = rows[0] || {};
  const completed = row.count || 0;
  return { total, completed, active: total - completed, averageTurns: round(row.turns) };
}

function noteStats(points) {
  const counts = { not_started: 0, in_progress: 0, mastered: 0 };
  let review = 0;
  for (const point of points) {
    if (counts[point.status] !== undefined) counts[point.status] += 1;
    if (point.reviewList === true) review += 1;
  }
  const graph = buildKnowledgeGraph(points);
  const degree = new Map(graph.nodes.map(node => [node.id, 0]));
  for (const link of graph.links) {
    degree.set(link.source, (degree.get(link.source) || 0) + 1);
    degree.set(link.target, (degree.get(link.target) || 0) + 1);
  }
  return {
    total: points.length, ...counts, review,
    links: graph.links.length,
    isolated: [...degree.values()].filter(value => value === 0).length,
  };
}

// 三十天活跃度：四类记录合并计数，用来画出"我最近到底在学还是在躺"。
function buildActivity(dates) {
  const today = Date.now();
  const days = [];
  const buckets = new Map();
  for (let offset = ACTIVITY_DAYS - 1; offset >= 0; offset -= 1) {
    const date = dayKey(today - offset * DAY);
    const entry = { date, count: 0 };
    days.push(entry);
    buckets.set(date, entry);
  }
  for (const value of dates) {
    const entry = buckets.get(dayKey(value));
    if (entry) entry.count += 1;
  }
  let streak = 0;
  for (let index = days.length - 1; index >= 0; index -= 1) {
    // 今天还没学习不算断签，从昨天开始回溯。
    if (index === days.length - 1 && days[index].count === 0) continue;
    if (days[index].count === 0) break;
    streak += 1;
  }
  return { days, currentStreak: streak, activeDays: days.filter(day => day.count > 0).length };
}

async function buildAccountStats(userId) {
  const owner = new mongoose.Types.ObjectId(String(userId));
  const [points, feynman, quiz, training, attempts, quizzes, sessions] = await Promise.all([
    KnowledgePoint.find({ user: owner }).select('title content contentFormat status reviewList createdAt').lean(),
    feynmanStats(owner),
    quizStats(owner),
    trainingStats(owner),
    FeynmanAttempt.find({ user: owner }).select('createdAt').lean(),
    QuizQuestion.find({ user: owner }).select('createdAt').lean(),
    TrainingSession.find({ user: owner }).select('createdAt').lean(),
  ]);
  const dates = [points, attempts, quizzes, sessions]
    .flat()
    .map(item => item.createdAt)
    .filter(Boolean)
    .map(value => new Date(value).getTime());
  return { notes: noteStats(points), feynman, quiz, training, activity: buildActivity(dates) };
}

module.exports = { buildAccountStats, ACTIVITY_DAYS };