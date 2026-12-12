import { fileURLToPath, URL } from 'node:url'
import { defineConfig } from 'vitest/config'
import vue from '@vitejs/plugin-vue'
import electron from 'vite-plugin-electron'

const projectRoot = fileURLToPath(new URL('.', import.meta.url))
const isElectron = process.env.ELECTRON === 'true'

const nativeExternals = ['electron', 'node-pty', '@vscode/ripgrep']

export default defineConfig({
  root: projectRoot,
  base: './',
  plugins: [
    vue(),
    ...(isElectron
      ? [
          electron([
            {
              // Electron 主进程入口
              entry: 'electron/main.ts',
              vite: {
                resolve: {
                  alias: {
                    '@erj/shared': fileURLToPath(
                      new URL('../packages/erj-shared/src', import.meta.url),
                    ),
                  },
                },
                build: {
                  outDir: 'dist-electron',
                  rollupOptions: {
                    external: nativeExternals,
                    output: {
                      entryFileNames: 'main.js',
                    },
                  },
                },
              },
            },
            {
              // 独立 UtilityProcess 本地 Agent 运行时入口
              entry: 'electron/runtime/index.ts',
              onstart() {
                // Runtime 由主进程按需 fork，不单独重启主窗口
              },
              vite: {
                resolve: {
                  alias: {
                    '@erj/shared': fileURLToPath(
                      new URL('../packages/erj-shared/src', import.meta.url),
                    ),
                  },
                },
                build: {
                  outDir: 'dist-electron',
                  rollupOptions: {
                    external: nativeExternals,
                    output: {
                      entryFileNames: 'runtime.js',
                    },
                  },
                },
              },
            },
            {
              // Preload 安全桥接脚本（sandbox: true 下必须通过 rollupOptions.input 输出纯 CommonJS）
              onstart(options) {
                options.reload()
              },
              vite: {
                build: {
                  outDir: 'dist-electron',
                  rollupOptions: {
                    input: 'electron/preload.ts',
                    external: ['electron'],
                    output: {
                      format: 'cjs',
                      inlineDynamicImports: true,
                      entryFileNames: 'preload.cjs',
                      chunkFileNames: '[name].cjs',
                      assetFileNames: '[name].[ext]',
                    },
                  },
                },
              },
            },
          ]),
        ]
      : []),
  ],
  resolve: {
    dedupe: ['vue', 'pinia', 'vue-router'],
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
      '@erj/shared': fileURLToPath(new URL('../packages/erj-shared/src', import.meta.url)),
    },
  },
  server: {
    port: 5174,
    strictPort: true,
    fs: {
      allow: ['..'],
    },
  },
  build: {
    target: false,
    outDir: 'dist',
    emptyOutDir: true,
    sourcemap: false,
    chunkSizeWarningLimit: 1200,
    rollupOptions: {
      output: {
        manualChunks(id: string) {
          const norm = id.replace(/\\/g, '/')
          if (!norm.includes('node_modules')) return undefined
          if (norm.includes('@ant-design/cssinjs')) return 'ant-cssinjs-vendor'
          if (norm.includes('@ant-design')) return 'ant-icons-vendor'
          if (
            norm.includes('ant-design-vue/es/vc-') ||
            norm.includes('ant-design-vue/lib/vc-')
          ) {
            return 'antdv-vc-vendor'
          }
          if (
            norm.includes('ant-design-vue/es/theme') ||
            norm.includes('ant-design-vue/es/style') ||
            norm.includes('ant-design-vue/es/_util')
          ) {
            return 'antdv-theme-vendor'
          }
          if (norm.includes('ant-design-vue')) return 'antdv-core-vendor'
          if (norm.includes('@lezer')) return 'cm-lezer-vendor'
          if (norm.includes('@codemirror/view')) return 'cm-view-vendor'
          if (norm.includes('@codemirror/lang-')) return 'cm-langs-vendor'
          if (norm.includes('@codemirror') || norm.includes('/codemirror/')) {
            return 'cm-core-vendor'
          }
          if (norm.includes('@xterm')) return 'xterm-vendor'
          if (norm.includes('highlight.js/lib/languages')) return 'hljs-langs-vendor'
          if (norm.includes('highlight.js')) return 'hljs-core-vendor'
          if (
            norm.includes('marked') ||
            norm.includes('dompurify') ||
            norm.includes('/diff/')
          ) {
            return 'markdown-diff-vendor'
          }
          if (norm.includes('lucide-vue-next')) return 'icons-vendor'
          if (norm.includes('/axios/')) return 'http-vendor'
          if (
            norm.includes('/vue/') ||
            norm.includes('/@vue/') ||
            norm.includes('/pinia/') ||
            norm.includes('/vue-router/')
          ) {
            return 'vue-vendor'
          }
          return undefined
        },
      },
    },
  },
  test: {
    environment: 'happy-dom',
    globals: true,
    include: ['src/**/*.spec.ts', 'electron/**/*.spec.ts'],
  },
})
