import { ref } from 'vue'
import { message } from 'ant-design-vue'

export type MatrixAppIconKey = 'chat' | 'notes' | 'blog' | 'code'

export interface MatrixAppItem {
  id: string
  name: string
  desc: string
  url: string
  current: boolean
  icon: MatrixAppIconKey
}

export const MATRIX_APPS: MatrixAppItem[] = [
  {
    id: 'erj-chat',
    name: 'ERJ Chat',
    desc: '全栈多模态 AI 协同工作台',
    url: 'https://aichat.yanggenbwebsite.site/chat',
    current: true,
    icon: 'chat',
  },
  {
    id: 'cloud-notes',
    name: '囧人云笔记',
    desc: '双链知识库与 Agent 长期大脑',
    url: 'https://notes.yanggenbwebsite.site',
    current: false,
    icon: 'notes',
  },
  {
    id: 'personal-blog',
    name: '个人博客',
    desc: 'Astro 极简技术专栏与作品展厅',
    url: 'https://blog.yanggenbwebsite.site',
    current: false,
    icon: 'blog',
  },
  {
    id: 'erj-code',
    name: 'ERJ Code',
    desc: '桌面端 AI 编程 Agent 工作台',
    url: 'erjcode://open',
    current: false,
    icon: 'code',
  },
]

/**
 * 瑞士极简 3×3 三站生态矩阵应用切换器逻辑
 */
export function useAppMatrixSwitcher() {
  const popoverOpen = ref(false)

  const handleOpenApp = (item: MatrixAppItem) => {
    popoverOpen.value = false
    if (item.current) return
    if (item.url.startsWith('erjcode://')) {
      window.location.href = item.url
      message.info('已尝试通过 erjcode:// 协议唤起本地 ERJ Code 桌面端')
      return
    }
    window.open(item.url, '_blank', 'noopener,noreferrer')
  }

  return {
    popoverOpen,
    apps: MATRIX_APPS,
    handleOpenApp,
  }
}
