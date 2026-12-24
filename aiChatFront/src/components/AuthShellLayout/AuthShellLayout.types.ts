/** 认证模式标签：登录或注册 */
export type AuthModeTab = 'login' | 'register'

/** AuthShellLayout 布局壳入参 */
export interface AuthShellLayoutProps {
  title: string
  subtitle: string
  showModeTabs?: boolean
  activeTab?: AuthModeTab
}
