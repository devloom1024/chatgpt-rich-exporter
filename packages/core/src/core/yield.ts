// Cooperative main-thread yield helper for breaking up long tasks (> 50ms).
// Uses native scheduler.yield() when available (Chromium 129+, Firefox 142+),
// falling back to setTimeout(..., 0) on Safari / WKWebView / older runtimes.

export const LONG_TASK_BUDGET_MS = 50;

export async function yieldToMain(): Promise<void> {
  const maybeScheduler = (globalThis as { scheduler?: { yield?: () => Promise<void> } }).scheduler;
  if (maybeScheduler && typeof maybeScheduler.yield === "function") {
    await maybeScheduler.yield();
    return;
  }
  await new Promise<void>((resolve) => setTimeout(resolve, 0));
}
