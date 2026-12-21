import type { Table, Tier } from "../stores/pos";

// Remaining buffet time in ms (null = no time limit / à la carte).
export function remainingMsFor(
  table: Pick<Table, "mode" | "startTimeIso" | "tierDuration">,
  now: number,
): number | null {
  if (table.mode !== "BUFFET" || !table.startTimeIso) return null;
  const durationMin = table.tierDuration ?? 90;
  const end = new Date(table.startTimeIso).getTime() + durationMin * 60000;
  return Math.max(0, end - now);
}

export function formatDuration(ms: number): string {
  const totalMin = Math.ceil(ms / 60000);
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  return h > 0 ? `${h}:${String(m).padStart(2, "0")} h` : `${m} min`;
}

export function minutesSince(iso: string, now: number): number {
  return Math.max(0, Math.floor((now - new Date(iso).getTime()) / 60000));
}

export function tierLabel(tier: Tier | undefined): string {
  return tier ? `${tier.name} ฿${tier.price}` : "";
}
