import type { RecentCreditLedgerItem, UserCredits } from '@/types/user'

const DAY_MS = 86_400_000

/**
 * 计算剩余积分占累计获取积分的真实百分比（0~100）
 */
export const computeRemainingCreditPercent = (credits: UserCredits): number => {
  const total = Number(credits.total || 0)
  const remaining = Number(credits.remaining || 0)
  if (total <= 0 || remaining <= 0) {
    return 0
  }
  return Math.min(100, Math.max(0, Number(((remaining / total) * 100).toFixed(1))))
}

/**
 * 基于真实积分流水回推近 7 日每日余额快照（由旧到新共 7 点）
 */
export const buildSevenDayCreditTrend = (
  items: RecentCreditLedgerItem[],
  remainingBalance: number,
  now: Date = new Date(),
): number[] => {
  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()
  const dailyDeltas = new Array<number>(7).fill(0)

  for (const item of items) {
    const ts = new Date(item.createdAt).getTime()
    if (!Number.isFinite(ts)) continue
    const dayStart = new Date(
      new Date(ts).getFullYear(),
      new Date(ts).getMonth(),
      new Date(ts).getDate(),
    ).getTime()
    const daysAgo = Math.round((todayStart - dayStart) / DAY_MS)
    if (daysAgo >= 0 && daysAgo < 7) {
      const idx = 6 - daysAgo
      dailyDeltas[idx] = (dailyDeltas[idx] ?? 0) + Number(item.amount || 0)
    }
  }

  const snapshots = new Array<number>(7).fill(0)
  let cursor = Math.max(0, Number(remainingBalance || 0))
  snapshots[6] = cursor

  for (let i = 6; i > 0; i--) {
    cursor = Math.max(0, cursor - (dailyDeltas[i] ?? 0))
    snapshots[i - 1] = cursor
  }

  return snapshots
}
