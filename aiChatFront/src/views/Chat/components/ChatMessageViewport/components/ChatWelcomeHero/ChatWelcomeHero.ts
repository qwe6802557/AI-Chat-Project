import chatWelcomeCoreSculpture from '@/assets/visuals/chat-welcome-core.webp'
import { WELCOME_SUGGESTIONS } from '../../ChatMessageViewport.types'

/** ChatWelcomeHero 组件属性 */
export interface ChatWelcomeHeroProps {
  loading: boolean
}

/** 封装欢迎页光学棱镜展示资源与引导卡片点击逻辑 */
export function useChatWelcomeHero(
  props: ChatWelcomeHeroProps,
  onPromptClick: (prompt: string) => void,
) {
  const handlePromptClick = (prompt: string) => {
    if (props.loading) return
    onPromptClick(prompt)
  }

  return {
    chatWelcomeCoreSculpture,
    welcomeSuggestions: WELCOME_SUGGESTIONS,
    handlePromptClick,
  }
}
