// 配置好千帆后手动运行。共三次真实模型请求，会使用服务额度。
// 只发送公开示例，不读写用户数据或数据库。
const path = require('node:path');
require('dotenv').config({ path: path.join(__dirname, '../.env'), quiet: true });
const quiz = require('../services/quiz');
const content = '闭包是函数与其词法环境的组合。内部函数可以访问定义时的外部变量；即使外部函数已经返回，只要闭包仍引用该环境，相关变量就仍可访问。';
(async () => {
  try {
    const choice = await quiz.generateQuestion(content, 'single-choice', '基础');
    console.log(`单选题生成通过：${choice.question}`);
    const short = await quiz.generateQuestion(content, 'short-answer', '中等');
    console.log(`简答题生成通过：${short.question}`);
    const result = await quiz.gradeAnswer({ ...short, originalContent: content }, '闭包保存函数定义时的词法环境，外部函数结束后仍可访问被引用的变量。');
    console.log(`简答题评判通过：${result.isCorrect ? '正确' : '需复习'}；${result.explanation}`);
  } catch (err) {
    console.error(err.status ? `真实千帆测评未通过：${err.message}` : '真实千帆测评未通过：服务异常');
    process.exitCode = 1;
  }
})();
