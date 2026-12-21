import { createApp } from 'vue'
import { createPinia } from 'pinia'
import { ConfigProvider, Dropdown, Menu, Select, message } from 'ant-design-vue'
import 'ant-design-vue/dist/reset.css'
import '@fontsource/plus-jakarta-sans/500.css'
import '@fontsource/plus-jakarta-sans/600.css'
import '@fontsource/plus-jakarta-sans/700.css'
import '@fontsource/instrument-sans/400.css'
import '@fontsource/instrument-sans/500.css'
import '@fontsource/instrument-sans/600.css'
import '@fontsource/jetbrains-mono/400.css'
import '@fontsource/jetbrains-mono/500.css'
import '@erj/shared/styles/tokens.css'
import './styles/global.css'
import App from './App.vue'

// 避开 38px 顶部标题栏，避免 Toast 遮挡中央搜索框
message.config({ top: '48px', maxCount: 2 })

const app = createApp(App)
app.use(createPinia())
app.use(ConfigProvider)
app.use(Dropdown)
app.use(Menu)
app.use(Select)
app.mount('#app')
