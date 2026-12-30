// The "Odśwież przepis" queue step, shared by the server action and the
// refresh script: one pending share plus one forced `recipe/extract` event.
import type { SupabaseClient } from '@supabase/supabase-js'
import type { RecipeExtractData } from '@/inngest/send'
import { firstDispatchKey } from '@/inngest/dispatch-key'
import { detectSourceType } from './detect-source-type'

/**
 * Queues a forced re-extraction of `sourceUrl` for `userId`. `recipeId` names the
 * row to overwrite, so a link with several dishes refreshes only that dish. Returns
 * the share id, or null when no share row could be made. A share whose event never
 * queued is failed, not left pending to block re-adding its link (#382).
 */
export async function queueRecipeRefresh(
  supabase: SupabaseClient,
  sendExtract: (data: RecipeExtractData) => Promise<unknown>,
  { userId, sourceUrl, recipeId }: { userId: string; sourceUrl: string; recipeId: number },
): Promise<number | null> {
  const { data: share } = await supabase
    .from('recipe_shares')
    .insert({ user_id: userId, shared_url: sourceUrl, share_intent: { url: sourceUrl }, status: 'pending', attempts: 0 })
    .select()
    .single()
  if (!share) return null
  try {
    await sendExtract({
      shareId: share.id,
      sharedUrl: sourceUrl,
      sourceType: detectSourceType(sourceUrl),
      userId,
      force: true,
      recipeId,
      // Set here, not only in sendRecipeExtract: the refresh script sends with the bare client (#380).
      dispatchKey: firstDispatchKey(share.id),
    })
  } catch (error) {
    console.error('[refresh] Failed to trigger re-extraction:', error)
    await supabase
      .from('recipe_shares')
      .update({ status: 'failed', error_message: 'Failed to queue extraction' })
      .eq('id', share.id)
  }
  return share.id
}
