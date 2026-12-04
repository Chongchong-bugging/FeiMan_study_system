const path = require('node:path');
const { spawn } = require('node:child_process');
const root = path.resolve(__dirname, '..');
const builder = path.join(path.dirname(require.resolve('electron-builder/package.json')), 'cli.js');
const child = spawn(process.execPath, [builder, ...process.argv.slice(2)], {
  cwd: root, stdio: 'inherit',
  // 部分解压工具切换工作目录，缓存必须使用绝对路径。
  env: { ...process.env, ELECTRON_BUILDER_CACHE: path.join(root, '.builder-cache') },
});
child.on('error', error => { console.error(error.message); process.exitCode = 1; });
child.on('exit', code => { process.exitCode = code ?? 1; });
