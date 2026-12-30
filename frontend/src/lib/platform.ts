export const isAndroid = /Android/i.test(navigator.userAgent)
// iPadOS reports itself as a Mac, but only iPads have a touch screen.
export const isIos =
  /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Mac/.test(navigator.userAgent) && navigator.maxTouchPoints > 1)

/** Opened from the home screen instead of a browser tab. */
export const isStandalone = () => matchMedia('(display-mode: standalone)').matches
