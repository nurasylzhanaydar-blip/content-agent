/**
 * Starts the background scheduler when the Next.js server boots.
 * The agent keeps working while nobody is in the office, as long as the server runs.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const g = globalThis as unknown as { schedulerStarted?: boolean };
  if (g.schedulerStarted) return;
  g.schedulerStarted = true;

  const cron = (await import("node-cron")).default;
  const { runNightShift, publishDuePosts } = await import("./lib/autopilot");
  const tz = process.env.TZ || "Asia/Almaty";
  const nightly = process.env.AUTOPILOT_CRON || "0 2 * * *";

  cron.schedule(nightly, () => void runNightShift(), { timezone: tz });
  cron.schedule("* * * * *", () => void publishDuePosts(), { timezone: tz });
  console.log(`[autopilot] night shift "${nightly}" (${tz}); Telegram publisher every minute`);
}
