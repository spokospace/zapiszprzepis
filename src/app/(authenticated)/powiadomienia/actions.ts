'use server'

import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { requireUser } from '@/lib/supabase/server'
import { NOTIFICATIONS_PATH, recipePath } from '@/lib/routes'
import { getInProgress } from '@/lib/notifications'
import { inProgressSignature, type InProgressPoll } from '@/lib/notifications-poll'

/**
 * The /powiadomienia poll (#668): while a card is "W trakcie", the page asks
 * only for the signed-in user's pending shares (one query) and refreshes the
 * whole page — header, bell, feed — only when the answer changed. Signed-in
 * only (requireUser); the query is scoped to the user by `user_id` and RLS.
 */
export async function pollInProgress(): Promise<InProgressPoll> {
  const { supabase, user } = await requireUser()
  const items = await getInProgress(supabase, user.id)
  return items === null ? null : { signature: inProgressSignature(items) }
}

/**
 * "Otwórz przepis" on a Gotowe card (E01-S15): mark the recipe read — it moves
 * from "Nowe" to "Wcześniej" and stops counting on the bell — then open it.
 * Every unread share of that recipe is marked, because the page shows one card
 * per recipe (a link shared twice, or repointed by a merge) and the badge
 * counts per recipe too. A form post, so it works without JS. RLS scopes the
 * update to the user's own shares; `read_at is null` keeps the first-opened
 * time. The slug comes from public_recipes (the recipe may be someone else's,
 * in Ulubione); a recipe that is gone sends the user back to the list.
 */
export async function openReadyShare(formData: FormData): Promise<void> {
  const shareId = Number(formData.get('shareId'))
  if (!Number.isInteger(shareId) || shareId <= 0) redirect(NOTIFICATIONS_PATH)

  const { supabase, user } = await requireUser()

  const { data: share } = await supabase
    .from('recipe_shares')
    .select('recipe_id')
    .eq('id', shareId)
    .eq('user_id', user.id)
    .eq('status', 'completed')
    .maybeSingle()
  const recipeId = share?.recipe_id
  if (!recipeId) redirect(NOTIFICATIONS_PATH)

  const [{ error }, { data: recipe }] = await Promise.all([
    supabase
      .from('recipe_shares')
      .update({ read_at: new Date().toISOString() })
      .eq('user_id', user.id)
      .eq('status', 'completed')
      .eq('recipe_id', recipeId)
      .is('read_at', null),
    supabase.from('public_recipes').select('slug').eq('id', recipeId).maybeSingle(),
  ])
  if (error) console.error('[notifications] Failed to mark share read:', error)

  revalidatePath('/', 'layout')
  redirect(recipe?.slug ? recipePath(recipe.slug) : NOTIFICATIONS_PATH)
}

/**
 * "Usuń przeczytane" (E01-S15): hide read ready recipes. The rows are kept
 * (cleared_at), because the S03a merge rollback restores shares from them.
 */
export async function clearReadShares(): Promise<void> {
  const { supabase, user } = await requireUser()
  const { error } = await supabase
    .from('recipe_shares')
    .update({ cleared_at: new Date().toISOString() })
    .eq('user_id', user.id)
    .eq('status', 'completed')
    .not('read_at', 'is', null)
    .is('cleared_at', null)
  if (error) console.error('[notifications] Failed to clear read shares:', error)

  revalidatePath('/', 'layout')
}
