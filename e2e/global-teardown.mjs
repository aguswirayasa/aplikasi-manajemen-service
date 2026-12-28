import { request } from "@playwright/test";

function isConnectionRefused(error) {
  const message = String(error);
  return message.includes("ECONNREFUSED") || message.includes("ECONNRESET") || message.includes("connect refused");
}

export default async function globalTeardown(config) {
  const baseURL = config.projects?.[0]?.use?.baseURL ?? "https://127.0.0.1:3211";
  const context = await request.newContext({ baseURL, ignoreHTTPSErrors: true });
  try {
    const response = await context.get("/__e2e-done");
    if (response.status() !== 204) throw new Error(`E2E server shutdown endpoint returned ${response.status()}`);
    for (let attempt = 0; attempt < 120; attempt += 1) {
      try {
        await context.get("/__e2e-ready");
      } catch (error) {
        if (isConnectionRefused(error)) return;
        throw error;
      }
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    throw new Error("E2E server did not finish cleanup within 6 seconds");
  } catch (error) {
    // webServer may already have stopped the process after a fatal worker failure.
    if (!isConnectionRefused(error)) throw error;
  } finally {
    await context.dispose();
  }
}
