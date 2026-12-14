import { describe, it, expect } from 'vitest'
import { finishedMessage, inProgressSignature, pollNeedsRefresh } from './notifications-poll'
import type { NotificationsResult } from './notifications'

const ok = (over: Partial<Extract<NotificationsResult, { status: 'ok' }>>): NotificationsResult => ({
  status: 'ok',
  problems: [],
  inProgress: [],
  ready: [],
  ...over,
})
const ready = (id: number, title: string) => ({ id, url: 'u', domain: 'd', slug: 's', title, at: '', read: false })

describe('finishedMessage', () => {
  it('names the one recipe that finished', () => {
    expect(finishedMessage([7], ok({ ready: [ready(7, 'Sernik')] }))).toBe('Przepis gotowy: Sernik.')
  })

  it('counts several finished recipes', () => {
    expect(finishedMessage([7, 8], ok({ ready: [ready(7, 'A'), ready(8, 'B')] }))).toBe('Gotowe przepisy: 2.')
  })

  it('says when one failed', () => {
    const problems = [{ id: 7, url: 'u', domain: 'd', reason: 'r', at: '' }]
    expect(finishedMessage([7], ok({ problems }))).toContain('Nie udało się dodać przepisu')
  })

  it('stays silent for cards that were not in progress, on the first render and on errors', () => {
    expect(finishedMessage([7], ok({ ready: [ready(3, 'Stary')] }))).toBe('')
    expect(finishedMessage([], ok({ ready: [ready(7, 'Sernik')] }))).toBe('')
    expect(finishedMessage([7], { status: 'error' })).toBe('')
  })
})

describe('inProgressSignature', () => {
  it('lists the cards in order and marks the slow ones', () => {
    expect(inProgressSignature([])).toBe('')
    expect(inProgressSignature([{ id: 8, slow: false }, { id: 5, slow: true }])).toBe('8,5s')
  })
})

describe('pollNeedsRefresh', () => {
  const shown = inProgressSignature([{ id: 8, slow: false }, { id: 5, slow: false }])

  it('does not refresh while the "W trakcie" set is unchanged', () => {
    expect(pollNeedsRefresh(shown, { signature: '8,5' })).toBe(false)
  })

  it('refreshes when a card finished, failed or went stale (left the set)', () => {
    expect(pollNeedsRefresh(shown, { signature: '8' })).toBe(true)
    expect(pollNeedsRefresh(shown, { signature: '' })).toBe(true)
  })

  it('refreshes when a card turned slow', () => {
    expect(pollNeedsRefresh(shown, { signature: '8,5s' })).toBe(true)
  })

  it('refreshes when a new card appeared', () => {
    expect(pollNeedsRefresh(shown, { signature: '9,8,5' })).toBe(true)
  })

  it('does not refresh when the check failed', () => {
    expect(pollNeedsRefresh(shown, null)).toBe(false)
  })
})
