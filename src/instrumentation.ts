export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { startSchedule } = await import("@/lib/schedule");
    startSchedule();
  }
}
