/**
 * Wraps an async job so it only ever runs one at a time. Calls made while a run is in progress
 * share a single follow-up run (forced if any of them asked for it), so a request made
 * mid-run is never dropped and repeated clicks never pile up a queue.
 */
export function coalesced(work: (force: boolean) => Promise<void>): (force?: boolean) => Promise<void> {
  let running: Promise<void> | null = null
  let queued: Promise<void> | null = null
  let queuedForce = false

  const start = (force: boolean): Promise<void> => {
    const run = work(force).finally(() => {
      if (running === run) running = null
    })
    running = run
    return run
  }

  return (force = false) => {
    if (!running) return start(force)
    queuedForce ||= force
    queued ??= running.then(() => {
      const useForce = queuedForce
      queued = null
      queuedForce = false
      return start(useForce)
    })
    return queued
  }
}
