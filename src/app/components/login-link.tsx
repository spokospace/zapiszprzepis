'use client'

import type { ReactNode } from 'react'
import { loginPath } from '@/lib/login-redirect'
import { isModifiedClick } from './modified-click'

/**
 * "Zaloguj się" that comes back to `next` after logging in. The href is plain `/login`, which
 * the edge cache shares between guests: a crawler that ignores robots.txt follows it, and a
 * `/login?next=…` per recipe gave it a thousand addresses to render (2026-11-27: 646 ended in
 * error 1102). A click carries `next`, as the guest's heart does; a new tab opens plain `/login`.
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
