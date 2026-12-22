import { createApp } from "vue";
import { createPinia } from "pinia";
import { createI18n } from "vue-i18n";
import "./style.css";
import App from "./App.vue";
import router from "./router";
import en from "./locales/en";
import th from "./locales/th";
import billsKitchenEn from "./locales/bills-kitchen.en";
import billsKitchenTh from "./locales/bills-kitchen.th";
import receiptEn from "./locales/receipt.en";
import receiptTh from "./locales/receipt.th";
import { unlockAudioOnFirstGesture } from "./utils/beep";

const i18n = createI18n({
  legacy: false,
  locale: "th",
  fallbackLocale: "en",
  // bills-kitchen.*: bill list / void / kitchen admin screens (kept apart so they can be edited separately)
  messages: {
    en: { ...en, ...billsKitchenEn, ...receiptEn },
    th: { ...th, ...billsKitchenTh, ...receiptTh },
  },
});

const app = createApp(App);
app.use(createPinia());
app.use(router);
app.use(i18n);
unlockAudioOnFirstGesture();
app.mount("#app");
