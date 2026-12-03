import { useSyncExternalStore, type ComponentProps, type MouseEvent } from 'react'

function subscribe(onChange: () => void) {
  window.addEventListener('popstate', onChange)
  return () => window.removeEventListener('popstate', onChange)
}

export const usePath = () => useSyncExternalStore(subscribe, () => location.pathname)

export function go(path: string) {
  history.pushState(null, '', path)
  window.dispatchEvent(new PopStateEvent('popstate'))
}

export function Link({ to, ...props }: { to: string } & ComponentProps<'a'>) {
  function onClick(event: MouseEvent) {
    // Leave new-tab and new-window clicks to the browser.
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey) return
    event.preventDefault()
    go(to)
  }
  return <a href={to} onClick={onClick} {...props} />
}
