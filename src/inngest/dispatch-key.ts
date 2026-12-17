// The idempotency key of a `recipe/extract` event (#380). The function skips an
// event whose `dispatchKey` it has already run in the last 24 hours, so a
// duplicate send of one share (an SDK send retried after a network error) runs
// once. It is not the bare share id: „Ponów” and the staff retry deliberately
// re-send the same share, and those must run, so each deliberate re-send gets a
// key of its own. Kept free of imports so the Worker cron and the staff panel
// can build events without pulling in the Inngest client.

/** The key of a share's first dispatch (adding a link, a refresh's new share). */
export function firstDispatchKey(shareId: number): string {
  return String(shareId)
}

/** A fresh key for a deliberate re-send of a share („Ponów”, staff retry). */
export function retryDispatchKey(shareId: number, now: number = Date.now()): string {
  return `${shareId}:retry:${now}`
}

/**
 * The key of the watchdog's re-send to the secondary account (#580 phase 3).
 * Stable, so a share the watchdog sends twice (its PATCH failed) runs once there.
 */
export function failoverDispatchKey(shareId: number): string {
  return `${shareId}:failover`
}
