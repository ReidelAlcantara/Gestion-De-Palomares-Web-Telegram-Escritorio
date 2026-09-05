import * as React from "react"

const MOBILE_BREAKPOINT = 768

// matchMedia es un sistema externo: useSyncExternalStore es el patrón
// recomendado (suscripción + snapshot) — sin setState síncrono en effects
// y con valor inicial correcto desde el primer render del cliente.
function subscribe(callback: () => void) {
  const mql = window.matchMedia(`(max-width: ${MOBILE_BREAKPOINT - 1}px)`)
  mql.addEventListener("change", callback)
  return () => mql.removeEventListener("change", callback)
}

function getSnapshot() {
  return window.innerWidth < MOBILE_BREAKPOINT
}

function getServerSnapshot() {
  return false
}

export function useIsMobile() {
  return React.useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot)
}
