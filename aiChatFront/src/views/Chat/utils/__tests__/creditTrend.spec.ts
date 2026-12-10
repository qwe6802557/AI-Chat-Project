import { describe, expect, it } from 'vitest'
import { buildSevenDayCreditTrend, computeRemainingCreditPercent } from '../creditTrend'

describe('creditTrend', () => {
  it('computes exact remaining credit percentage clamped between 0 and 100', () => {
    expect(
      computeRemainingCreditPercent({ total: 10000, consumed: 7550, remaining: 2450, reserved: 0 }),
    ).toBe(24.5)
    expect(
      computeRemainingCreditPercent({ total: 0, consumed: 0, remaining: 0, reserved: 0 }),
    ).toBe(0)
    expect(
      computeRemainingCreditPercent({ total: 1000, consumed: 0, remaining: 1200, reserved: 0 }),
    ).toBe(100)
  })

  it('derives 7 daily balance snapshots walking backward from current remaining balance', () => {
    const now = new Date('2026-12-10T12:00:00.000Z')
    const snapshots = buildSevenDayCreditTrend(
      [
        {
          id: '1',
          type: 'capture',
          title: '对话消耗',
          description: '',
          amount: -200,
          balanceAfter: 2450,
          createdAt: '2026-12-10T08:00:00.000Z',
        },
        {
          id: '2',
          type: 'capture',
          title: '生图消耗',
          description: '',
          amount: -100,
          balanceAfter: 2650,
          createdAt: '2026-12-08T10:00:00.000Z',
        },
      ],
      2450,
      now,
    )

    expect(snapshots).toHaveLength(7)
    expect(snapshots[6]).toBe(2450)
    expect(snapshots[5]).toBe(2650)
    expect(snapshots[4]).toBe(2650)
    expect(snapshots[3]).toBe(2750)
    expect(snapshots[0]).toBe(2750)
  })
})
