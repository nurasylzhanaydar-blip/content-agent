/**
 * Starts the background scheduler when the Next.js server boots.
 * The agent keeps working while nobody is in the office, as long as the server runs.
 * A plain timer is used (no cron library) so the build needs no symlinks on Windows.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const g = globalThis as unknown as { schedulerStarted?: boolean };
  if (g.schedulerStarted) return;
  g.schedulerStarted = true;

  const { runNightShift, publishDuePosts } = await import("./lib/autopilot");
  const { localNow, nightShiftTime } = await import("./lib/time");
  const nightAt = nightShiftTime();
  let lastNightRun = "";

  setInterval(() => {
    const now = localNow(); // "YYYY-MM-DD HH:MM"
    const [date, time] = now.split(" ");
    // Run once per day, at or after the configured time (also catches up after a restart;
    // the night shift skips brands whose posts for tomorrow already exist).
    if (time >= nightAt && lastNightRun !== date) {
      lastNightRun = date;
      void runNightShift();
    }
    void publishDuePosts();
  }, 60_000).unref();

  console.log(`[autopilot] night shift daily at ${nightAt} (${process.env.TZ || "Asia/Almaty"}); Telegram publisher every minute`);
}
