export function escapeHtml(value: string): string {
  return value.replace(/[&<>"]/g, (c) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;"
  })[c]!);
}
export function localRomeParts(date = new Date()): { date: string; hour: number; minute: number } {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Rome", year: "numeric", month: "2-digit",
    day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23"
  }).formatToParts(date);
  const get = (type: string) => parts.find(p => p.type === type)?.value ?? "00";
  return {
    date: `${get("year")}-${get("month")}-${get("day")}`,
    hour: Number(get("hour")),
    minute: Number(get("minute"))
  };
}
export function briefingSlot(hour: number, minute: number): string | null {
  if (hour === 6 && minute >= 45 && minute < 50) return "0645";
  if (hour === 14 && minute < 5) return "1400";
  if (hour === 19 && minute < 5) return "1900";
  return null;
}
