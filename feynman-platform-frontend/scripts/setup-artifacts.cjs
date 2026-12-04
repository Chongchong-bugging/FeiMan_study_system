const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const root = path.resolve(__dirname, '..');
const packagePath = path.join(root, 'package.json');
const pkg = JSON.parse(fs.readFileSync(packagePath, 'utf8'));
pkg.description = '《大前端与AI实战》第十五次课：Electron 桌面端与 PWA';
pkg.main = 'electron/main.cjs';
pkg.author = 'Feynman Learning';
pkg.scripts = { ...pkg.scripts,
  'build:desktop': 'vite build --mode desktop',
  'electron:install': 'cross-env electron_config_cache=.electron-cache node node_modules/electron/install.js',
  'electron:dev': 'npm run electron:install && concurrently --kill-others --success first "npm run dev" "wait-on http-get://127.0.0.1:5173 && cross-env ELECTRON_START_URL=http://127.0.0.1:5173 electron ."',
  'electron:start': 'electron .',
  'electron:pack': 'npm run electron:install && npm run build:desktop && node scripts/run-builder.cjs --dir',
  'electron:build': 'npm run electron:install && npm run build:desktop && node scripts/run-builder.cjs --win portable --x64',
  'electron:installer': 'npm run electron:install && npm run build:desktop && node scripts/run-builder.cjs --win nsis --x64',
  'check:deployment': 'node scripts/check-deployment.mjs',
};
pkg.build = {
  appId: 'com.feynman.learning', productName: 'Feynman Learning Platform',
  asar: true, npmRebuild: false, electronDist: 'node_modules/electron/dist',
  directories: { output: 'release' },
  files: ['dist-electron/**/*', 'electron/**/*', 'public/pwa-512x512.png', 'package.json', '!node_modules/**/*'],
  artifactName: 'Feynman-Learning-${version}-${arch}.${ext}',
  win: { target: ['portable'], icon: 'public/app.ico', signAndEditExecutable: false },
  mac: { target: ['dmg'], category: 'public.app-category.education' },
  linux: { target: ['AppImage'], category: 'Education', icon: 'public/pwa-512x512.png' },
  nsis: { oneClick: false, allowToChangeInstallationDirectory: true, artifactName: 'Feynman-Learning-Setup-${version}-${arch}.${ext}' },
};
fs.writeFileSync(packagePath, JSON.stringify(pkg, null, 2) + '\n');
const publicDir = path.join(root, 'public'); fs.mkdirSync(publicDir, { recursive: true });
function crc32(bytes) { let crc = 0xffffffff; for (const byte of bytes) { crc ^= byte; for (let n = 0; n < 8; n++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0); } return (crc ^ 0xffffffff) >>> 0; }
function chunk(name, data) { const tag = Buffer.from(name); const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(Buffer.concat([tag, data]))); return Buffer.concat([len, tag, data, crc]); }
function icon(size) {
  const raw = Buffer.alloc((size * 4 + 1) * size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const u = x / size, v = y / size;
    // 沿用界面的 f. 标识；maskable 内容位于中心安全区。
    const letter = (u > .39 && u < .465 && v > .31 && v < .73) || (u > .40 && u < .61 && v > .30 && v < .37) || (u > .33 && u < .565 && v > .44 && v < .505);
    const dot = Math.hypot(u - .62, v - .685) < .045;
    const color = letter || dot ? [255, 254, 248, 255] : [41, 72, 60, 255];
    const offset = y * (size * 4 + 1) + 1 + x * 4;
    raw.set(color, offset);
  }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(size); ihdr.writeUInt32BE(size, 4); ihdr[8] = 8; ihdr[9] = 6;
  return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
for (const [filename, size] of [['pwa-192x192.png',192],['pwa-512x512.png',512],['pwa-maskable-512x512.png',512],['apple-touch-icon.png',180]]) fs.writeFileSync(path.join(publicDir, filename), icon(size));
const png = icon(256), ico = Buffer.alloc(22); ico.writeUInt16LE(1, 2); ico.writeUInt16LE(1, 4); ico.writeUInt16LE(1, 10); ico.writeUInt16LE(32, 12); ico.writeUInt32LE(png.length, 14); ico.writeUInt32LE(22, 18);
fs.writeFileSync(path.join(publicDir, 'app.ico'), Buffer.concat([ico, png]));
fs.writeFileSync(path.join(publicDir, 'favicon.svg'), '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect width="100" height="100" rx="22" fill="#29483c"/><path d="M39 73V31h22v7H47v8h10v7H47v20zm-6-27h6v7h-6z" fill="#fffef8"/><circle cx="65" cy="69" r="5" fill="#fffef8"/></svg>');
console.log('已配置桌面打包与原生图标');
