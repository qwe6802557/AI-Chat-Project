/**
 * 灵感生图默认单价常量与本地轻量缓存工具
 * 防止模型配置接口返回前首帧出现错误旧值（10 -> 100）闪跳
 */
export const DEFAULT_IMAGE_UNIT_CREDIT_COST = 100
export const IMAGE_UNIT_COST_CACHE_KEY = 'aichat_image_unit_credit_cost'

export function readCachedImageUnitCreditCost(): number | null {
  try {
    const raw = window.localStorage.getItem(IMAGE_UNIT_COST_CACHE_KEY)
    if (raw === null || raw === '') return null
    const parsed = Number(raw)
    if (Number.isFinite(parsed) && parsed >= 0) {
      return parsed
    }
  } catch {
    // 无痕或受限环境静默跳过
  }
  return null
}

export function writeCachedImageUnitCreditCost(cost: number): void {
  if (!Number.isFinite(cost) || cost < 0) return
  try {
    window.localStorage.setItem(IMAGE_UNIT_COST_CACHE_KEY, String(cost))
  } catch {
    // 无痕或受限环境静默跳过
  }
}
