'use client'

import type { ReactNode } from 'react'
import { loginPath } from '@/lib/login-redirect'
import { isModifiedClick } from './modified-click'

/**
 * "Zaloguj się" that comes back to `next` after logging in. The href is plain `/login`, one
 * address the edge cache shares between guests, so a crawler cannot multiply it per page.
 * A click carries `next`, as the guest's heart does; a new tab opens plain `/login`.
 */
export function LoginLink({ next, className, children }: { next: string; className?: string; children: ReactNode }) {
  return (
    <a
      href="/login"
      rel="nofollow"
      className={className}
      onClick={(event) => {
        if (isModifiedClick(event)) return
        event.preventDefault()
        window.location.assign(loginPath(next))
      }}
    >
      {children}
    </a>
  )
}
