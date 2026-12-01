import { afterEach, describe, it, expect, vi } from 'vitest'
import { createElement, type MouseEvent, type ReactElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { LoginLink } from './login-link'

const link = () => LoginLink({ next: '/szukaj?q=dynia', className: 'btn', children: 'Zaloguj się' }) as ReactElement<{
  onClick: (event: MouseEvent<HTMLElement>) => void
}>

function click(init: Partial<MouseEvent<HTMLElement>> = {}) {
  const event = { defaultPrevented: false, button: 0, metaKey: false, ctrlKey: false, shiftKey: false, altKey: false, preventDefault: vi.fn(), ...init }
  link().props.onClick(event as unknown as MouseEvent<HTMLElement>)
  return event
}

describe('LoginLink', () => {
  const assign = vi.fn()
  vi.stubGlobal('window', { location: { assign } })
  afterEach(() => assign.mockReset())

  it('links crawlers to plain /login, nofollow', () => {
    const html = renderToStaticMarkup(createElement(LoginLink, { next: '/przepis/a', children: 'Zaloguj się' }))
    expect(html).toBe('<a href="/login" rel="nofollow">Zaloguj się</a>')
  })

  it('a click goes to /login and back to `next`', () => {
    const event = click()
    expect(event.preventDefault).toHaveBeenCalled()
    expect(assign).toHaveBeenCalledWith('/login?next=%2Fszukaj%3Fq%3Ddynia')
  })

  it('leaves a new-tab click to the browser', () => {
    const event = click({ ctrlKey: true })
    expect(event.preventDefault).not.toHaveBeenCalled()
    expect(assign).not.toHaveBeenCalled()
  })
})
