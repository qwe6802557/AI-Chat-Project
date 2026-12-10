<template>
  <svg
    :width="width"
    :height="height"
    :viewBox="`0 0 ${width} ${height}`"
    fill="none"
    class="mini-sparkline-svg"
    role="img"
    :aria-label="ariaLabel"
  >
    <defs>
      <linearGradient :id="strokeGradId" x1="0" y1="0" :x2="width" y2="0" gradientUnits="userSpaceOnUse">
        <stop offset="0%" :stop-color="strokeStart" />
        <stop offset="100%" :stop-color="strokeEnd" />
      </linearGradient>
      <linearGradient :id="areaGradId" x1="0" y1="0" x2="0" :y2="height" gradientUnits="userSpaceOnUse">
        <stop offset="0%" :stop-color="strokeEnd" stop-opacity="0.24" />
        <stop offset="100%" :stop-color="strokeStart" stop-opacity="0.01" />
      </linearGradient>
    </defs>

    <path v-if="showArea && areaPath" :d="areaPath" :fill="`url(#${areaGradId})`" />

    <path
      v-if="linePath"
      :d="linePath"
      :stroke="`url(#${strokeGradId})`"
      :stroke-width="strokeWidth"
      stroke-linecap="round"
      stroke-linejoin="round"
    />

    <g v-if="showDots">
      <circle
        v-for="(pt, idx) in coords"
        :key="idx"
        :cx="pt.x"
        :cy="pt.y"
        :r="idx === coords.length - 1 ? 3.2 : 2.3"
        :fill="idx === coords.length - 1 ? strokeStart : '#FFFFFF'"
        :stroke="idx === coords.length - 1 ? '#FFFFFF' : strokeStart"
        stroke-width="1.5"
      />
    </g>
  </svg>
</template>

<script setup lang="ts">
import { computed, useId } from 'vue'

defineOptions({
  name: 'MiniSparkline',
})

const props = withDefaults(
  defineProps<{
    values: number[]
    width?: number
    height?: number
    strokeStart?: string
    strokeEnd?: string
    strokeWidth?: number
    showDots?: boolean
    showArea?: boolean
    ariaLabel?: string
  }>(),
  {
    width: 148,
    height: 44,
    strokeStart: '#2563EB',
    strokeEnd: '#38BDF8',
    strokeWidth: 2,
    showDots: true,
    showArea: true,
    ariaLabel: '近期趋势折线图',
  },
)

const uid = useId()
const strokeGradId = `spark-stroke-${uid}`
const areaGradId = `spark-area-${uid}`

const PAD_X = 6
const PAD_Y = 7

const coords = computed(() => {
  const series = props.values.length >= 2 ? props.values : [0, 0]
  const min = Math.min(...series)
  const max = Math.max(...series)
  const span = max - min
  const innerW = Math.max(1, props.width - PAD_X * 2)
  const innerH = Math.max(1, props.height - PAD_Y * 2)

  return series.map((val, idx) => {
    const x = PAD_X + (innerW * idx) / (series.length - 1)
    const normalized = span === 0 ? 0.5 : (val - min) / span
    const y = PAD_Y + innerH * (1 - normalized)
    return {
      x: Number(x.toFixed(2)),
      y: Number(y.toFixed(2)),
    }
  })
})

const linePath = computed(() => {
  const pts = coords.value
  if (pts.length < 2) return ''
  let d = `M ${pts[0]!.x} ${pts[0]!.y}`
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i]!
    const p1 = pts[i + 1]!
    const cx = Number(((p0.x + p1.x) / 2).toFixed(2))
    d += ` C ${cx} ${p0.y}, ${cx} ${p1.y}, ${p1.x} ${p1.y}`
  }
  return d
})

const areaPath = computed(() => {
  const pts = coords.value
  if (!linePath.value || pts.length < 2) return ''
  const first = pts[0]!
  const last = pts[pts.length - 1]!
  const baseY = props.height - 2
  return `${linePath.value} L ${last.x} ${baseY} L ${first.x} ${baseY} Z`
})
</script>

<style scoped>
.mini-sparkline-svg {
  display: block;
  overflow: visible;
}
</style>
