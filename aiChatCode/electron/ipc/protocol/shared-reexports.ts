import type {
  SharedBrandLogoInfo,
  SharedBrandPresetSummary,
  SharedBrandPresetsResponse,
  SharedCodeMemoryRecallResponse,
  SharedCoreProfile,
  SharedDailyMemoryPage,
  SharedKnowledgeBaseSummary,
  SharedKnowledgeChunkContext,
  SharedKnowledgeDocumentSummary,
  SharedMemoryCategory,
  SharedMemoryItem,
  SharedMemorySource,
  SharedPptStylePreference,
  SharedPresentationEditorData,
  SharedPresentationSlidesSummary,
  SharedPresentationSummary,
  SharedPresentationThemeId,
  SharedPresentationThemeSummary,
  SharedRagChunkHit,
} from '@erj/shared'

export type {
  SharedBrandLogoInfo,
  SharedBrandPresetSummary,
  SharedBrandPresetsResponse,
  SharedCodeMemoryRecallResponse,
  SharedCoreProfile,
  SharedDailyMemoryPage,
  SharedKnowledgeBaseSummary,
  SharedKnowledgeChunkContext,
  SharedKnowledgeDocumentSummary,
  SharedMemoryCategory,
  SharedMemoryItem,
  SharedMemorySource,
  SharedPptStylePreference,
  SharedPresentationEditorData,
  SharedPresentationSlidesSummary,
  SharedPresentationSummary,
  SharedPresentationThemeId,
  SharedPresentationThemeSummary,
  SharedRagChunkHit,
}

/**
 * 插件中心用户级偏好（控制显式插件开关与 PPT 默认视觉风格）
 */
export interface PluginPrefsState {
  enabledPluginIds: string[]
  pptStyle: SharedPptStylePreference
  updatedAt: number
}
