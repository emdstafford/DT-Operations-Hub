// Company-wide data-quality hold, separate from the 95% supervisor review rule.
// Do not round a score up across the safety cutoff.
export const DAILY_COMPANY_SAFETY_FLOOR = 90;
export type DailyQuality = { held: boolean; reason: string; completionPercent: number | null; trackingPercent: number | null };
export function dailyQuality(day: unknown, tracking?: unknown): DailyQuality {
  const d = day as {loadCount?: unknown; totalStops?: unknown; completedStops?: unknown; incompleteStops?: unknown} | null;
  const isCount = (n: unknown): n is number => typeof n === "number" && Number.isSafeInteger(n) && n >= 0;
  const trackingPercent = typeof tracking === "number" && Number.isFinite(tracking) && tracking >= 0 && tracking <= 100 ? tracking : null;
  if (!d || !isCount(d.loadCount) || d.loadCount === 0 || !isCount(d.totalStops) || d.totalStops === 0 ||
      !isCount(d.completedStops) || !isCount(d.incompleteStops) || d.completedStops + d.incompleteStops !== d.totalStops) {
    return {held:true,reason:"Missing or inconsistent daily stop data",completionPercent:null,trackingPercent};
  }
  const completionPercent = d.completedStops / d.totalStops * 100;
  const reasons: string[] = [];
  if (completionPercent < DAILY_COMPANY_SAFETY_FLOOR) reasons.push("Company completion " + completionPercent.toFixed(2) + "% is below the 90% safety floor");
  if (trackingPercent !== null && trackingPercent < DAILY_COMPANY_SAFETY_FLOOR) reasons.push("FourKites workbook tracking " + trackingPercent.toFixed(2) + "% is below the 90% safety floor");
  return {held:reasons.length > 0,reason:reasons.join("; "),completionPercent,trackingPercent};
}
export function snapshotQuality(snapshot: unknown, day: string): DailyQuality {
  const d = snapshot as {daily?: Array<{key?: string}>; sourceVerification?: {trackingPercent?: unknown}} | null;
  const row = Array.isArray(d?.daily) ? d.daily.find(entry => entry?.key === day) : null;
  return dailyQuality(row, d?.sourceVerification?.trackingPercent);
}
