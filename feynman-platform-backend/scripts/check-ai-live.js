// 使用当前 .env 做一次真实千帆调用；只发送公开的示例概念，不读取用户知识点。
const path = require('node:path');
require('dotenv').config({ path: path.join(__dirname, '../.env'), quiet: true });
const qianfan = require('../services/qianfan');
(async () => {
  try {
    const result = await qianfan.evaluate('闭包是函数与其词法环境的组合。函数可以访问定义时的外部变量，即使外部函数已经返回。', '嗯，闭包就是里面的函数还能用外面的变量，外面函数结束后也能用。');
    console.log(`真实千帆调用通过：润色、评价、优点、改进建议与评分字段有效，综合 ${result.score} 分。`);
  } catch (err) {
    console.error(err.status ? `真实千帆调用未通过：${err.message}` : '真实千帆调用未通过：服务异常'); process.exitCode = 1;
  }
})();
