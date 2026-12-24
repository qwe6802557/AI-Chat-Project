import { useRouter } from 'vue-router'
import type { AuthModeTab, AuthShellLayoutProps } from './AuthShellLayout.types'

/**
 * 认证页布局壳环境探测与登录/注册路由切换逻辑
 */
export function useAuthShellLayout(props: AuthShellLayoutProps) {
  const router = useRouter()

  // Electron file:// 运行环境没有 Web 营销着陆页，隐藏返回首页入口
  const isElectron =
    typeof window !== 'undefined' && window.location.protocol === 'file:'

  const switchMode = (target: AuthModeTab) => {
    if (props.activeTab === target) return
    void router.push(target === 'login' ? '/login' : '/register')
  }

  return {
    isElectron,
    switchMode,
  }
}
