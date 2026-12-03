import { fileURLToPath, URL } from 'node:url'
import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import vueDevTools from 'vite-plugin-vue-devtools'
import electron from 'vite-plugin-electron/simple'

const projectRoot = fileURLToPath(new URL('.', import.meta.url))

// Electron 模式配置
export default defineConfig(({ command }) => ({
  root: projectRoot,
  base: './',
  plugins: [
    vue(),
    ...(command === 'serve' ? [vueDevTools()] : []),
    electron({
      main: {
        // 主进程入口文件
        entry: 'electron/main.ts',
      },
      preload: {
        // 预加载脚本
        input: 'electron/preload.ts',
      },
      // 渲染进程使用 Node.js API
      renderer: {},
    }),
  ],
  resolve: {
    dedupe: ['vue', 'pinia', 'vue-router'],
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url))
    },
  },
  // 开发服务器配置
  server: {
    port: 5173,
    strictPort: false,
  },
  // 构建配置
  build: {
    target: false,
    minify: 'terser',
    outDir: 'dist',
    emptyOutDir: true,
    chunkSizeWarningLimit: 1200,
  },
}))

