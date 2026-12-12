/* eslint-disable @typescript-eslint/no-require-imports */
const fs = require('node:fs')
const fsp = require('node:fs/promises')
const path = require('node:path')
const resedit = require('resedit')

/**
 * 裁剪 Electron 内置 Chromium 多语言包，仅保留简体中文与美式英语，显著缩减安装包体积
 */
const KEEP_LOCALES = new Set(['zh-CN.pak', 'en-US.pak'])

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

/**
 * 使用纯内存 resedit 写入 Windows 可执行文件图标与 PE 版本元数据
 * 既完整保留 electron-builder 写入的 ELECTRONASAR 完整性校验段，又彻底规避旧版 rcedit-x64.exe 兼容性缺陷
 */
async function patchWindowsExeResources(context) {
  if (context.electronPlatformName !== 'win32') return

  const productFilename = context.packager?.appInfo?.productFilename || 'ERJ Code'
  const version = context.packager?.appInfo?.version || '0.1.0'
  const [major = 0, minor = 1, patch = 0] = version
    .split('.')
    .map((part) => Number.parseInt(part, 10) || 0)

  const exePath = path.join(context.appOutDir, `${productFilename}.exe`)
  const iconPath = path.resolve(__dirname, '..', 'public', 'favicon.ico')
  if (!fs.existsSync(exePath) || !fs.existsSync(iconPath)) {
    console.warn('[afterPack] 未找到目标可执行文件或图标文件，跳过 PE 元数据写入')
    return
  }

  const exeBuf = await fsp.readFile(exePath)
  const exe = resedit.NtExecutable.from(exeBuf)
  const res = resedit.NtExecutableResource.from(exe)

  const versionInfos = resedit.Resource.VersionInfo.fromEntries(res.entries)
  const vi = versionInfos[0]
  const lang = vi?.getAllLanguagesForStringValues()?.[0] || { lang: 1033, codepage: 1200 }

  if (vi) {
    vi.setStringValues(lang, {
      FileDescription: 'ERJ Code',
      ProductName: 'ERJ Code',
      LegalCopyright: 'Copyright © 2026 ERJ Chat',
      InternalName: productFilename,
      OriginalFilename: `${productFilename}.exe`,
      CompanyName: 'ERJ Chat',
      FileVersion: version,
      ProductVersion: version,
    })
    vi.setFileVersion(major, minor, patch, 0, lang.lang)
    vi.setProductVersion(major, minor, patch, 0, lang.lang)
    vi.outputToResourceEntries(res.entries)
  }

  const iconFile = resedit.Data.IconFile.from(await fsp.readFile(iconPath))
  const iconGroups = resedit.Resource.IconGroupEntry.fromEntries(res.entries)
  const groupId = iconGroups[0] ? iconGroups[0].id : 101
  resedit.Resource.IconGroupEntry.replaceIconsForResource(
    res.entries,
    groupId,
    lang.lang,
    iconFile.icons.map((icon) => icon.data),
  )

  res.outputResource(exe)
  const outBuf = Buffer.from(exe.generate())

  let lastError = null
  for (let attempt = 1; attempt <= 6; attempt += 1) {
    try {
      await fsp.writeFile(exePath, outBuf)
      console.log(
        `[afterPack] 已通过 resedit 写入 ${productFilename}.exe 图标与 PE 版本元数据（保留 ELECTRONASAR 校验段）`,
      )
      return
    } catch (err) {
      lastError = err
      if (attempt < 6) {
        await sleep(900)
      }
    }
  }
  throw lastError
}

module.exports = async function afterPack(context) {
  const localesDir = path.join(context.appOutDir, 'locales')
  if (fs.existsSync(localesDir)) {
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

  await patchWindowsExeResources(context)
}
