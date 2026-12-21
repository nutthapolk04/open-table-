import { createApp } from 'vue'
import { createPinia } from 'pinia'
import './style.css'
import './styles/ordering.css'
import App from './App.vue'
import router from './router'
import { i18n } from './locales'

document.documentElement.lang = i18n.global.locale.value

const app = createApp(App)
app.use(createPinia())
app.use(i18n)
app.use(router)
app.mount('#app')
