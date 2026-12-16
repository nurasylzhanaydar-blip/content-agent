/**
 * Starts the AI office when the Next.js server boots: task queue, folder watchers,
 * support bots, night shift and daily report. The agents keep working without a
 * person as long as the server runs.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { startOffice } = await import("./lib/office");
  startOffice();
}
