import { computed, ref } from 'vue'
import { useRouter } from 'vue-router'
import { message } from 'ant-design-vue'
import { getCloudNotesBinding } from '@/api/cloud-notes'

export interface CloudNotesMountToggleProps {
  enabled: boolean
  disabled?: boolean
}

export interface CloudNotesMountToggleEmit {
  (e: 'update:enabled', value: boolean): void
}

/**
 * 对话工具栏「挂载我的云笔记」开关逻辑
 * 首次开启时按需校验云笔记绑定状态；未绑定时展开引导弹层直达账户中心绑定页
 */
export function useCloudNotesMountToggle(
  props: CloudNotesMountToggleProps,
  emit: CloudNotesMountToggleEmit,
) {
  const router = useRouter()
  const guidePopoverOpen = ref(false)
  const checkingBinding = ref(false)
  const verifiedBound = ref<boolean | null>(null)

  const tooltipText = computed(() =>
    props.enabled
      ? '已挂载个人云笔记（每轮自动 1024 维混合检索 + 双链深读，点击关闭）'
      : '挂载我的云笔记（实时检索最新非加密笔记与双链上下文，无需双份上传）',
  )

  const handleToggleClick = async () => {
    if (props.disabled || checkingBinding.value) return

    if (props.enabled) {
      emit('update:enabled', false)
      return
    }

    if (verifiedBound.value === true) {
      emit('update:enabled', true)
      return
    }

    checkingBinding.value = true
    try {
      const res = await getCloudNotesBinding()
      const isBoundAndEnabled = Boolean(
        res.data?.bound && res.data?.binding?.isEnabled,
      )
      verifiedBound.value = isBoundAndEnabled
      if (!isBoundAndEnabled) {
        guidePopoverOpen.value = true
        return
      }
      emit('update:enabled', true)
      message.success('已挂载个人云笔记，对话将实时检索最新非加密笔记')
    } catch {
      guidePopoverOpen.value = true
    } finally {
      checkingBinding.value = false
    }
  }

  const handleGoBinding = () => {
    guidePopoverOpen.value = false
    verifiedBound.value = null
    void router.push({ path: '/account', query: { tab: 'cloud-notes' } })
  }

  return {
    guidePopoverOpen,
    checkingBinding,
    tooltipText,
    handleToggleClick,
    handleGoBinding,
  }
}
