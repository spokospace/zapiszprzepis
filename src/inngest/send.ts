import { getInngestSecondary, inngest } from './client'
import { firstDispatchKey } from './dispatch-key'

export type RecipeExtractData = Record<string, unknown>

/** Which Inngest account accepted a recipe/extract event. */
export type InngestAccount = 'primary' | 'secondary'

/**
 * Sends `recipe/extract` to the primary Inngest account. When the primary
 * refuses the event and a secondary account is configured, the same event goes
 * to the secondary instead. Returns the account that accepted it, so the caller
 * can record it on the share row — the throttle watchdog (#580 phase 3) looks
 * for pending shares that went to the primary. Throws only when no account
 * accepted it, so callers keep their existing "mark the share failed" handling.
 *
 * Every event carries a `dispatchKey`, the function's idempotency key (#380): a
 * caller re-sending a share on purpose passes its own (`retryDispatchKey`);
 * otherwise it is the share's first dispatch.
 */
export async function sendRecipeExtract(input: RecipeExtractData): Promise<InngestAccount> {
  const data = { ...input, dispatchKey: input.dispatchKey ?? firstDispatchKey(Number(input.shareId)) }
  try {
    await inngest.send({ name: 'recipe/extract', data })
    return 'primary'
  } catch (error) {
    const fallback = getInngestSecondary()
    if (!fallback) throw error
    console.error('[inngest] primary refused recipe/extract, trying secondary:', error)
    await fallback.send({ name: 'recipe/extract', data })
    return 'secondary'
  }
}
