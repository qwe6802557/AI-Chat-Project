import { defineConfig } from '@playwright/test'

/**
 * ERJ Code Electron 真实桌面打包产物端到端（E2E）测试配置
 * 直接驱动 win-unpacked/ERJ Code.exe（或开发版 Electron），串行单窗口验证主进程、UtilityProcess 与 node-pty
 */
export default defineConfig({
  testDir: './e2e',
  timeout: 75_000,
  expect: {
    timeout: 15_000,
  },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: 'list',
  outputDir: 'node_modules/.cache/playwright-results',
})
