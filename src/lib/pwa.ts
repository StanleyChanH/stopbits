/** PWA install prompt plumbing. The `beforeinstallprompt` event can only be captured once, so
 *  it is parked here and consumed by whichever component wants to show the button. */
type InstallEvent = Event & {
  prompt: () => Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>
}

let deferred: InstallEvent | null = null
const listeners = new Set<(e: InstallEvent | null) => void>()

export function watchInstallPrompt(): () => void {
  const onPrompt = (e: Event) => {
    e.preventDefault()
    deferred = e as InstallEvent
    listeners.forEach((l) => l(deferred))
  }
  const onAppInstalled = () => {
    deferred = null
    listeners.forEach((l) => l(null))
  }
  window.addEventListener('beforeinstallprompt', onPrompt)
  window.addEventListener('appinstalled', onAppInstalled)
  return () => {
    window.removeEventListener('beforeinstallprompt', onPrompt)
    window.removeEventListener('appinstalled', onAppInstalled)
  }
}

export function onInstallChange(cb: (e: InstallEvent | null) => void): () => void {
  listeners.add(cb)
  cb(deferred)
  return () => {
    listeners.delete(cb)
  }
}

export async function promptInstall(): Promise<void> {
  if (!deferred) return
  await deferred.prompt()
  await deferred.userChoice
  deferred = null
  listeners.forEach((l) => l(null))
}

export function registerServiceWorker(): void {
  if (!('serviceWorker' in navigator)) return
  if (import.meta.env.DEV) return // keep dev servers honest: no cache in development
  window.addEventListener('load', () => {
    navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`).catch(() => {
      /* offline support simply won't be available */
    })
  })
}
