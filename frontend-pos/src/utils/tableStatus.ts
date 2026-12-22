import type { Table } from "../stores/pos";

export type TableStatus = Table["status"];

/** UPOS manual: ว่าง = green, มีลูกค้า = purple, รอทำความสะอาด = red. Full class names so Tailwind picks them up. */
export const statusStyle: Record<TableStatus, { badge: string; card: string; bar: string; num: string }> = {
  FREE: {
    badge: "bg-free-50 text-free-700 border-free-200",
    card: "bg-white border-free-200",
    bar: "bg-free-600",
    num: "text-free-700",
  },
  OCCUPIED: {
    badge: "bg-busy-50 text-busy-700 border-busy-200",
    card: "bg-busy-50/60 border-busy-200",
    bar: "bg-busy-600",
    num: "text-busy-700",
  },
  CLEANING: {
    badge: "bg-clean-50 text-clean-700 border-clean-200",
    card: "bg-clean-50/60 border-clean-200",
    bar: "bg-clean-600",
    num: "text-clean-700",
  },
};
