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
      '@': fileURLToPath(new URL('./src', import.meta.url)),
      '@erj/shared': fileURLToPath(new URL('../packages/erj-shared/src', import.meta.url)),
    },
  },
  // 开发服务器配置
  server: {
    port: 5173,
    strictPort: false,
  },
  // 构建配置（Electron 极致瘦身：关闭 sourcemap、剥离 console/注释并按依赖拆包）
  build: {
    target: false,
    minify: 'terser',
    sourcemap: false,
    reportCompressedSize: false,
    outDir: 'dist',
    emptyOutDir: true,
    chunkSizeWarningLimit: 1200,
    terserOptions: {
      compress: {
        drop_console: true,
        drop_debugger: true,
        passes: 2,
      },
      format: {
        comments: false,
      },
    },
    rollupOptions: {
      output: {
        manualChunks(id: string) {
          if (!id.includes('node_modules')) return undefined
          if (id.includes('@vue-flow')) return 'vue-flow-vendor'
          if (id.includes('@ant-design/icons-vue')) return 'ant-icons-vendor'
          if (id.includes('ant-design-vue')) return 'antdv-vendor'
          if (id.includes('highlight.js')) return 'hljs-vendor'
          if (id.includes('marked') || id.includes('dompurify')) return 'markdown-vendor'
          if (
            id.includes('node_modules/vue/') ||
            id.includes('node_modules/@vue/') ||
            id.includes('node_modules/pinia/') ||
            id.includes('node_modules/vue-router/')
          ) {
            return 'vue-vendor'
          }
          return undefined
        },
      },
    },
  },
}))

