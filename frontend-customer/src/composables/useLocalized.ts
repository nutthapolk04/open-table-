import { useI18n } from 'vue-i18n'

/** Picks the Thai or English variant of a name based on the active locale. */
export function useLocalized() {
  const { locale } = useI18n()
  return (en: string, th?: string | null): string => (locale.value === 'th' && th ? th : en)
}
