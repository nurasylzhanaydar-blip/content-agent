/** Time helpers. All schedule times are stored as local wall-clock strings "YYYY-MM-DD HH:MM" in TZ. */

// The office computer's own time zone, unless TZ is set.
export const TIME_ZONE = process.env.TZ || Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Almaty";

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

/**
 * Time of the nightly autopilot run, "HH:MM". AUTOPILOT_TIME wins; an older
 * AUTOPILOT_CRON like "0 2 * * *" is still understood. Default 02:00.
 */
export function nightShiftTime(): string {
  const t = process.env.AUTOPILOT_TIME?.trim();
  if (t && /^\d{1,2}:\d{2}$/.test(t)) return t.padStart(5, "0");
  const cron = process.env.AUTOPILOT_CRON?.trim().split(/\s+/);
  if (cron && /^\d+$/.test(cron[0]) && /^\d+$/.test(cron[1])) {
    return `${cron[1].padStart(2, "0")}:${cron[0].padStart(2, "0")}`;
  }
  return "02:00";
}

/** Time of the daily report, "HH:MM". Default 21:00. */
export function reportTime(): string {
  const t = process.env.REPORT_TIME?.trim();
  return t && /^\d{1,2}:\d{2}$/.test(t) ? t.padStart(5, "0") : "21:00";
}

/** Local "YYYY-MM-DD HH:MM" a number of minutes from now. */
export function localNowPlus(minutes: number): string {
  return localNow(new Date(Date.now() + minutes * 60_000));
}
