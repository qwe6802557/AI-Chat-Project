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

// Toast 由 global.css 固定至右下角避让区，这里仅控制并发条数与停留时长
message.config({ maxCount: 2, duration: 2.8 })

const app = createApp(App)
app.use(createPinia())
app.use(ConfigProvider)
app.use(Dropdown)
app.use(Menu)
app.use(Select)
app.mount('#app')
