import { readFileSync } from 'node:fs'
import { fileURLToPath, URL } from 'node:url'
import { defineConfig } from 'vitest/config'
import vue from '@vitejs/plugin-vue'
import electron from 'vite-plugin-electron'

const projectRoot = fileURLToPath(new URL('.', import.meta.url))
const pkgJson = JSON.parse(
  readFileSync(new URL('./package.json', import.meta.url), 'utf8'),
) as { version?: string }
const APP_VERSION = pkgJson.version || '0.1.0'
const isElectron = process.env.ELECTRON === 'true'

const nativeExternals = ['electron', 'node-pty', '@vscode/ripgrep']

let electronLaunchRequested = false

// 多入口并行构建时 vite-plugin-electron 仅触发最后一个完成入口的 onstart；
// 若次级入口最后完成且尚无 Electron 进程，需补调 startup() 拉起主窗口，后续热更则保持静默。
function startElectronOnceIfNeeded(startup: () => Promise<void>): void {
  const hasElectron = Boolean(
    (process as NodeJS.Process & { electronApp?: unknown }).electronApp,
  )
  if (!hasElectron && !electronLaunchRequested) {
    electronLaunchRequested = true
    void startup()
  }
}

export default defineConfig({
  root: projectRoot,
  base: './',
  define: {
    __APP_VERSION__: JSON.stringify(APP_VERSION),
  },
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
                  target: false,
                  minify: false,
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
              onstart(options) {
                startElectronOnceIfNeeded(options.startup)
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
                  target: false,
                  minify: false,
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
              // SSH 远端 Linux 轻量代理单文件产物（零 electron / node-pty / ripgrep 原生依赖）
              entry: 'electron/remote/remote-runtime.entry.ts',
              onstart(options) {
                startElectronOnceIfNeeded(options.startup)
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
                  target: false,
                  minify: false,
                  rollupOptions: {
                    external: nativeExternals,
                    output: {
                      format: 'es',
                      inlineDynamicImports: true,
                      entryFileNames: 'remote-runtime.mjs',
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
                  target: false,
                  minify: false,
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
          if (norm.includes('ant-design-vue') || norm.includes('@ant-design')) {
            return 'antdv-vendor'
          }
          if (norm.includes('@lezer')) {
            return 'lezer-vendor'
          }
          if (norm.includes('@codemirror/lang-')) {
            return 'codemirror-lang-vendor'
          }
          if (norm.includes('@codemirror') || norm.includes('/codemirror/')) {
            return 'codemirror-vendor'
          }
          if (
            norm.includes('/dayjs/') ||
            norm.includes('/lodash') ||
            norm.includes('/async-validator/') ||
            norm.includes('/@ctrl/tinycolor/') ||
            norm.includes('/@babel/runtime/') ||
            norm.includes('/vue-types/') ||
            norm.includes('/resize-observer-polyfill/')
          ) {
            return 'utils-vendor'
          }
          if (norm.includes('@xterm')) return 'xterm-vendor'
          if (norm.includes('highlight.js')) return 'hljs-vendor'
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
