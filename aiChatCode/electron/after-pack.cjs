/* eslint-disable @typescript-eslint/no-require-imports */
const fs = require('node:fs')
const path = require('node:path')

/**
 * 裁剪 Electron 内置 Chromium 多语言包，仅保留简体中文与美式英语，显著缩减安装包体积
 */
const KEEP_LOCALES = new Set(['zh-CN.pak', 'en-US.pak'])

module.exports = async function afterPack(context) {
  const localesDir = path.join(context.appOutDir, 'locales')
  if (!fs.existsSync(localesDir)) {
    return
  }

  let removedCount = 0
  let savedBytes = 0
  for (const entry of fs.readdirSync(localesDir)) {
    if (!entry.endsWith('.pak') || KEEP_LOCALES.has(entry)) {
      continue
    }
    const targetPath = path.join(localesDir, entry)
    const stat = fs.statSync(targetPath)
    fs.unlinkSync(targetPath)
    removedCount += 1
    savedBytes += stat.size
  }

  const savedMb = (savedBytes / (1024 * 1024)).toFixed(2)
  console.log(
    `[afterPack] 已裁剪 ${removedCount} 个冗余语言包，释放 ${savedMb} MB 未压缩体积（保留: ${Array.from(KEEP_LOCALES).join(', ')}）`,
  )
}
