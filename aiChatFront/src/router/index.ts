import {
  createRouter,
  createWebHashHistory,
  createWebHistory,
  type Router,
  type RouterHistory,
} from 'vue-router'
import { useAuthStore } from '@/stores'

export const isElectronFileProtocol = (): boolean => {
  return typeof window !== 'undefined' && window.location.protocol === 'file:'
}

export const createAppRouter = (history?: RouterHistory): Router => {
  const resolvedHistory =
    history ??
    (isElectronFileProtocol()
      ? createWebHashHistory()
      : createWebHistory(import.meta.env.BASE_URL))

  const router = createRouter({
    history: resolvedHistory,
    routes: [
      {
        path: '/',
        name: 'landing',
        component: () => import('../views/Landing/index.vue'),
        meta: {
          title: '免费开放的全栈 AI 协同工作台',
          requiresAuth: false,
        },
      },
      {
        path: '/login',
        name: 'login',
        component: () => import('../views/Login/index.vue'),
        meta: {
          title: '登录',
          requiresAuth: false,
        },
      },
      {
        path: '/register',
        name: 'register',
        component: () => import('../views/Register/index.vue'),
        meta: {
          title: '注册账号',
          requiresAuth: false,
        },
      },
      {
        path: '/forgot-password',
        name: 'forgot-password',
        component: () => import('../views/ForgotPassword/index.vue'),
        meta: {
          title: '找回密码',
          requiresAuth: false,
        },
      },
      {
        path: '/oauth/callback',
        name: 'oauth-callback',
        component: () => import('../views/OAuth/Callback.vue'),
        meta: {
          title: '第三方授权登录',
          requiresAuth: false,
        },
      },
      {
        path: '/oauth/mock-auth',
        name: 'oauth-mock-auth',
        component: () => import('../views/OAuth/MockAuthorize.vue'),
        meta: {
          title: 'QQ 登录模拟授权',
          requiresAuth: false,
        },
      },
      {
        path: '/_workbench',
        redirect: '/chat',
        meta: {
          requiresAuth: true,
        },
        component: () => import('../layouts/MainLayout.vue'),
        children: [
          {
            path: '/chat',
            name: 'chat',
            component: () => import('../views/Chat/index.vue'),
            meta: {
              title: 'ERJ Chat',
              requiresAuth: true,
            },
          },
          {
            path: '/models',
            name: 'models',
            component: () => import('../views/Models/index.vue'),
            meta: {
              title: '模型广场',
              requiresAuth: true,
            },
          },
          {
            path: '/image',
            name: 'image',
            component: () => import('../views/Image/index.vue'),
            meta: {
              title: '灵感生图',
              requiresAuth: true,
            },
          },
          {
            path: '/video',
            name: 'video',
            component: () => import('../views/Video/index.vue'),
            meta: {
              title: 'AI 视频控制台',
              requiresAuth: true,
            },
          },
          {
            path: '/voice',
            name: 'voice',
            component: () => import('../views/Voice/index.vue'),
            meta: {
              title: 'AI 语音控制台',
              requiresAuth: true,
            },
          },
          {
            path: '/knowledge',
            name: 'knowledge',
            component: () => import('../views/KnowledgeBase/index.vue'),
            meta: {
              title: 'RAG 知识库管理',
              requiresAuth: true,
            },
          },
          {
            path: '/workflow',
            name: 'workflow',
            component: () => import('../views/Workflow/index.vue'),
            meta: {
              title: '智能编排与链路观测',
              requiresAuth: true,
            },
          },
        ],
      },
      {
        path: '/account',
        name: 'account',
        component: () => import('../views/Account/index.vue'),
        meta: {
          title: '个人账户中心',
          requiresAuth: true,
        },
      },
      {
        path: '/:pathMatch(.*)*',
        name: 'not-found',
        redirect: () => {
          const authStore = useAuthStore()
          if (!authStore.token) {
            authStore.initFromStorage()
          } else {
            authStore.purgeExpiredSession()
          }
          return authStore.isAuthenticated ? { name: 'chat' } : { name: 'landing' }
        },
      },
    ],
  })

  router.beforeEach((to, _from, next) => {
    if (to.meta.title === 'ERJ Chat') {
      document.title = 'ERJ Chat'
    } else if (to.meta.title) {
      document.title = `${to.meta.title} - ERJ Chat`
    } else {
      document.title = 'ERJ Chat'
    }

    const authStore = useAuthStore()

    if (!authStore.token) {
      authStore.initFromStorage()
    } else {
      authStore.purgeExpiredSession()
    }

    if (to.name === 'landing') {
      if (authStore.isAuthenticated) {
        next({ name: 'chat' })
        return
      }
      // Electron file:// 桌面端免营销落地页，未登录直接进入登录屏
      if (isElectronFileProtocol()) {
        next({ name: 'login' })
        return
      }
      next()
      return
    }

    if (to.meta.requiresAuth && !authStore.isAuthenticated) {
      next({ name: 'login', query: { redirect: to.fullPath } })
    } else if (
      (to.name === 'login' || to.name === 'register' || to.name === 'forgot-password') &&
      authStore.isAuthenticated
    ) {
      next({ name: 'chat' })
    } else {
      next()
    }
  })

  return router
}

const router = createAppRouter()

export default router
