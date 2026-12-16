/** Time helpers. All schedule times are stored as local wall-clock strings "YYYY-MM-DD HH:MM" in TZ. */

export const TIME_ZONE = process.env.TZ || "Asia/Almaty";

export function localDate(d = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: TIME_ZONE }).format(d); // YYYY-MM-DD
}

export function localNow(d = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: TIME_ZONE,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(d);
  return `${localDate(d)} ${parts}`;
}

export function tomorrowLocalDate(): string {
  return localDate(new Date(Date.now() + 24 * 60 * 60 * 1000));
}

/** Adds hours to "HH:MM", clamped to 23:59. */
export function addHours(hhmm: string, hours: number): string {
  const [h, m] = hhmm.split(":").map(Number);
  const total = Math.min((h || 0) * 60 + (m || 0) + hours * 60, 23 * 60 + 59);
  return `${String(Math.floor(total / 60)).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
}
