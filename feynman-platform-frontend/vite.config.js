import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  const desktop = mode === 'desktop';
  const proxy = { '/api': { target: env.API_PROXY_TARGET || 'http://127.0.0.1:3000', changeOrigin: true } };
  return {
    define: { __DESKTOP_BUILD__: JSON.stringify(desktop) },
    plugins: [react(), ...(!desktop ? [VitePWA({
      registerType: 'prompt', injectRegister: false,
      includeAssets: ['favicon.svg', 'apple-touch-icon.png'],
      manifest: {
        id: '/', name: '费曼学习平台', short_name: '费曼',
        description: '记录、解释、验证，让每一次学习留下自己的思考。',
        lang: 'zh-CN', start_url: '/', scope: '/', display: 'standalone',
        background_color: '#f5f5f0', theme_color: '#f5f5f0',
        icons: [
          { src: '/pwa-192x192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: '/pwa-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
          { src: '/pwa-maskable-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        // 只缓存界面、字体、地球贴图及懒加载模块，不缓存私人 API、音频或 JWT。
        globPatterns: ['**/*.{js,css,html,ico,png,jpg,jpeg,svg,woff,woff2,ttf}'],
        maximumFileSizeToCacheInBytes: 8 * 1024 * 1024,
        navigateFallback: '/index.html',
        navigateFallbackDenylist: [/^\/api(?:\/|$)/, /^\/legacy(?:\/|$)/],
        cleanupOutdatedCaches: true,
        clientsClaim: true,
      },
    })] : [])],
    build: { outDir: desktop ? 'dist-electron' : 'dist' },
    server: { host: '127.0.0.1', port: 5173, strictPort: true, proxy },
    preview: { host: '127.0.0.1', port: 4173, strictPort: true, proxy },
  };
});
