/**
 * UI feature switches. Code behind a switch stays in the repo; flip to `true` to show it again.
 */
export const FEATURES = {
  /** "ขอเข้าร่วมโต๊ะ" panel + sidebar badge for late-phone join requests. */
  joinRequestsPanel: true,
  /** "รายการบิล" page (list, reprint, void) + its sidebar icon. */
  billsPage: false,
  /** "บิล (Bill)" tab in settings (VAT, service charge, receipt header). */
  billSettingsTab: false,
  /** "เมนูและหมวดหมู่" settings tab: placeholder only, UPOS owns the menu. */
  menuEditorTab: false,
} as const;
