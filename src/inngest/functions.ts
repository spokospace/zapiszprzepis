import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { inngest } from './client'
import { SUPABASE_URL, getSuabaseServiceRoleKey } from '@/lib/env'
import { recordApiUsage } from '@/lib/api-usage'
import { revalidateRecipeCaches } from '@/lib/recipe-cache'
import { workersAiTranscriber } from '@/lib/transcribe-audio'
import {
  runExtractRecipe,
  storeCoverAndGallery,
  storeStepImages,
  type ExtractRecipeEvent,
} from './run-extract-recipe'

/** How long after its send a share may still be written by the sender (see failStillPendingShare). */
const SENDER_WRITE_MARGIN_MS = 60_000

/** Attempts of one step: the first run plus `retries`. */
const RETRIES = 3

/**
 * The function's flow control (#380), exported so a test can pin it.
 *
 * - `idempotency`: an event whose `dispatchKey` already ran in the last 24 hours
 *   is skipped, so a share sent twice runs once. The key is the share id for a
 *   first dispatch and a fresh one for a deliberate re-send („Ponów”, staff
 *   retry, the failover watchdog) — see `dispatch-key.ts`; keyed on the bare
 *   share id, „Ponów” would be dropped for a day.
 * - `concurrency`: at most 2 extractions of one user run at once, the rest wait
 *   in the queue (none is dropped). One person pasting a batch of links then
 *   cannot hold every slot of the account while others' shares wait, and 2
 *   still lets a second link start while the first one's photos archive.
 */
export const EXTRACT_RECIPE_OPTIONS = {
  id: 'extract-recipe',
  retries: RETRIES,
  idempotency: 'event.data.dispatchKey',
  concurrency: [{ key: 'event.data.userId', limit: 2 }],
  triggers: { event: 'recipe/extract' },
} as const

/** The slice of Inngest's `step` tool the job uses, so a test can drive it. */
interface JobStep {
  run<T>(id: string, fn: () => Promise<T> | T): Promise<unknown>
}

/**
 * The slugs of the recipes a run wrote, for their own cache tags. `0` is a share that
 * saved nothing. A failed read costs only freshness, so it logs and the cache TTL bounds it.
 */
async function writtenSlugs(supabase: SupabaseClient, ids: number[]): Promise<string[]> {
  const wanted = [...new Set(ids.filter((id) => id > 0))]
  if (wanted.length === 0) return []
  const { data, error } = await supabase.from('recipes').select('slug').in('id', wanted)
  if (error) {
    console.error('[extract-recipe] slug lookup failed:', error.message)
    return []
  }
  return (data ?? []).map((row: { slug: string }) => row.slug)
}

export async function extractRecipeJob({
  event,
  step,
  attempt = 0,
  maxAttempts = RETRIES + 1,
}: {
  event: { data: unknown }
  step: JobStep
  /** Zero-based attempt of the step running now (Inngest counts each step's retries). */
  attempt?: number
  maxAttempts?: number
}) {
  const supabase = createClient(SUPABASE_URL, getSuabaseServiceRoleKey(), {
    auth: { autoRefreshToken: false, persistSession: false },
  })
  // Each step is a Worker invocation of its own, with its own subrequest and
  // time budget, and Inngest retries a failed step alone. One invocation for
  // all of it ran out after uploading a photo-heavy page's images, before the
  // row got their URLs — and each of the retries redid the LLM extraction.
  const { images, ...result } = (await step.run('extract', () => {
    // Inngest meters runs and steps, so count each attempt of the extract step (a
    // retry counts again). Inside the step, not the handler: the handler body runs
    // once per step of a run and would count the same run several times.
    recordApiUsage(supabase, { service: 'inngest', model: 'extract-recipe' })
    return runExtractRecipe(event.data as ExtractRecipeEvent, {
      fetch,
      supabase,
      deferImages: true,
      transcribe: workersAiTranscriber() ?? undefined,
      // A retriable failure before the last attempt leaves the share pending (#380).
      finalAttempt: attempt + 1 >= maxAttempts,
    })
  })) as Awaited<ReturnType<typeof runExtractRecipe>>
  // The recipe row is written (inserted, refreshed or gap-filled) and the share is
  // complete, so the cached public lists and recipe pages must show it now, not
  // after the TTL (#445). A share that only settled on a saved recipe wrote
  // nothing public; purging then costs one re-read. Its own step so a retry of a
  // later step does not repeat it, and inside the /api/inngest request so
  // revalidateTag has Next's context. Only these recipes are purged, not every page.
  const written = [result.recipeId, ...(images ?? []).map((job) => job.recipeId)]
  const revalidateWritten = async () => revalidateRecipeCaches(...(await writtenSlugs(supabase, written)))
  await step.run('revalidate-recipe-caches', revalidateWritten)
  if (images) {
    // One job per recipe the link saved (several dishes of one page, phase 2).
    for (const [i, job] of images.entries()) {
      await step.run(`archive-cover-gallery-${i}`, () => storeCoverAndGallery(supabase, job))
      await step.run(`archive-step-images-${i}`, () => storeStepImages(supabase, job))
    }
    // The archived cover and step photos replace the source URLs on the rows.
    await step.run('revalidate-recipe-caches-after-images', revalidateWritten)
  }
  return result
}

/**
 * The backstop for a run that ended without its last attempt marking the share:
 * killed past the Worker's limits, or failed outside the extraction's own catch.
 * Only a share still `pending` from this event is failed: a completed share (a
 * later photo step failed) keeps its recipe, and one „Ponów” reset well after
 * this event was sent belongs to the new run. The margin covers the sender's
 * own write right after the send (it records the Inngest account).
 */
export async function failStillPendingShare(
  supabase: SupabaseClient,
  failed: { data?: unknown; ts?: number },
  message: string,
): Promise<void> {
  const shareId = Number((failed.data as { shareId?: unknown } | null | undefined)?.shareId)
  if (!Number.isInteger(shareId) || shareId <= 0) return
  let update = supabase
    .from('recipe_shares')
    .update({ status: 'failed', error_message: message })
    .eq('id', shareId)
    .eq('status', 'pending')
  if (failed.ts) update = update.lte('updated_at', new Date(failed.ts + SENDER_WRITE_MARGIN_MS).toISOString())
  const { error } = await update
  if (error) console.error('[extract-recipe] onFailure could not fail share', shareId, error.message)
}

export const extractRecipe = inngest.createFunction(
  {
    ...EXTRACT_RECIPE_OPTIONS,
    concurrency: [...EXTRACT_RECIPE_OPTIONS.concurrency],
    onFailure: async ({ event, error }) => {
      const supabase = createClient(SUPABASE_URL, getSuabaseServiceRoleKey(), {
        auth: { autoRefreshToken: false, persistSession: false },
      })
      await failStillPendingShare(supabase, event.data.event, error.message)
    },
  },
  extractRecipeJob,
)
