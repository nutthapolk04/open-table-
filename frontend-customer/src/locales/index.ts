import { createI18n } from 'vue-i18n'
import en from './en'
import th from './th'

export type Locale = 'th' | 'en'
const STORAGE_KEY = 'table-ordering-locale'

function initialLocale(): Locale {
    try {
        const saved = localStorage.getItem(STORAGE_KEY)
        if (saved === 'th' || saved === 'en') return saved
    } catch { /* storage unavailable */ }
    return 'th'
}

export const i18n = createI18n({
    legacy: false,
    locale: initialLocale(),
    fallbackLocale: 'en',
    messages: { en, th },
})

export function setLocale(l: Locale): void {
    i18n.global.locale.value = l
    document.documentElement.lang = l
    try { localStorage.setItem(STORAGE_KEY, l) } catch { /* ignore */ }
}
