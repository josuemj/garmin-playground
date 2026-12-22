type ScrollMetrics = { scrollHeight: number; scrollTop: number; clientHeight: number };

/** ¿El usuario está a `px` o menos del final del scroll? Con contenido más corto que la vista siempre es true. */
export function nearBottom({ scrollHeight, scrollTop, clientHeight }: ScrollMetrics, px: number): boolean {
  return scrollHeight - scrollTop - clientHeight <= px;
}

/** ¿Sigue pegado al final? Solo se suelta si scrollTop bajó: un evento rezagado del scroll propio llega con el hilo ya más alto, sin que el usuario suba. */
export function nextPinned(pinned: boolean, lastTop: number, m: ScrollMetrics, px: number): boolean {
  if (nearBottom(m, px)) return true;
  return m.scrollTop < lastTop ? false : pinned;
}
