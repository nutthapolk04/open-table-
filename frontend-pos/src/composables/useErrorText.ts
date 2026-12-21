import { useI18n } from "vue-i18n";
import { parseApiError } from "../utils/api-error";

// Turns backend error codes into localised, cashier-friendly messages.
export function useErrorText() {
  const { t, te } = useI18n();
  return (err: unknown): string => {
    const info = parseApiError(err);
    const key = `errors.${info.code}`;
    return te(key) ? t(key) : info.message;
  };
}
