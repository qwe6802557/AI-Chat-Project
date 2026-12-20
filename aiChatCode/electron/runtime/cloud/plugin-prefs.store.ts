import crypto from 'node:crypto'
import fsp from 'node:fs/promises'
import path from 'node:path'
import type { PluginPrefsState, SharedPptStylePreference } from '../../ipc/protocol'

const PREFS_FILE_NAME = 'plugin-prefs.json'

const DEFAULT_ENABLED_PLUGINS = ['erj-ppt']

const DEFAULT_PPT_STYLE: SharedPptStylePreference = {
  theme: 'editorial_cobalt',
  visualMode: 'editorial',
  density: 'executive',
  includeSpeakerNotes: true,
}

function createDefaultState(): PluginPrefsState {
  return {
    enabledPluginIds: [...DEFAULT_ENABLED_PLUGINS],
    pptStyle: { ...DEFAULT_PPT_STYLE },
    updatedAt: Date.now(),
  }
}

/**
 * 插件中心用户级偏好存储（原子写入 <userData>/plugin-prefs.json）
 */
export class PluginPrefsStore {
  private readonly filePath: string
  private cache: PluginPrefsState | null = null

  constructor(private readonly storageDir: string) {
    this.filePath = path.join(storageDir, PREFS_FILE_NAME)
  }

  private async ensureLoaded(): Promise<PluginPrefsState> {
    if (this.cache) return this.cache
    try {
      const raw = await fsp.readFile(this.filePath, 'utf8')
      const parsed = JSON.parse(raw) as Partial<PluginPrefsState>
      if (parsed && typeof parsed === 'object') {
        const enabledPluginIds = Array.isArray(parsed.enabledPluginIds)
          ? Array.from(
              new Set(
                parsed.enabledPluginIds
                  .map((id) => String(id).trim())
                  .filter(Boolean),
              ),
            )
          : [...DEFAULT_ENABLED_PLUGINS]
        const pptStyle: SharedPptStylePreference = {
          ...DEFAULT_PPT_STYLE,
          ...(parsed.pptStyle && typeof parsed.pptStyle === 'object' ? parsed.pptStyle : {}),
        }
        this.cache = {
          enabledPluginIds,
          pptStyle,
          updatedAt: typeof parsed.updatedAt === 'number' ? parsed.updatedAt : Date.now(),
        }
        return this.cache
      }
    } catch {
      // 文件不存在或无法解析时初始化默认状态
    }
    this.cache = createDefaultState()
    return this.cache
  }

  private async flush(): Promise<void> {
    const data = await this.ensureLoaded()
    await fsp.mkdir(this.storageDir, { recursive: true })
    const tmpPath = `${this.filePath}.tmp.${crypto.randomUUID().slice(0, 8)}`
    await fsp.writeFile(tmpPath, JSON.stringify(data, null, 2), 'utf8')
    await fsp.rename(tmpPath, this.filePath)
  }

  async getPrefs(): Promise<PluginPrefsState> {
    const state = await this.ensureLoaded()
    return {
      enabledPluginIds: [...state.enabledPluginIds],
      pptStyle: { ...state.pptStyle },
      updatedAt: state.updatedAt,
    }
  }

  async updatePrefs(patch: {
    enabledPluginIds?: string[]
    pptStyle?: SharedPptStylePreference
  }): Promise<PluginPrefsState> {
    const current = await this.ensureLoaded()
    const nextEnabled =
      patch.enabledPluginIds !== undefined
        ? Array.from(
            new Set(
              patch.enabledPluginIds
                .map((id) => String(id).trim())
                .filter(Boolean),
            ),
          )
        : [...current.enabledPluginIds]

    const nextStyle: SharedPptStylePreference =
      patch.pptStyle !== undefined
        ? {
            ...current.pptStyle,
            ...patch.pptStyle,
          }
        : { ...current.pptStyle }

    if (nextStyle.customAccentHex === '') {
      delete nextStyle.customAccentHex
    }
    if (nextStyle.brandLogoId === '') {
      delete nextStyle.brandLogoId
    }
    if (nextStyle.brandName === '') {
      delete nextStyle.brandName
    }

    this.cache = {
      enabledPluginIds: nextEnabled,
      pptStyle: nextStyle,
      updatedAt: Date.now(),
    }
    await this.flush()
    return this.getPrefs()
  }
}
