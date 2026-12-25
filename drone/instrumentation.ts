/**
 * Runs once when the server process starts, before it takes requests: open the
 * photo store so a bad data directory is reported at start-up rather than on the
 * first upload, and print where the wall and the upload endpoint can be reached.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { announceStation } = await import("./lib/photos/startup");
  await announceStation();
}
