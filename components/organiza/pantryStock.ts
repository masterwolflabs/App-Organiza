/** 🛒 Cuánto queda en la bodega al marcar «✓ Comprado». Si no se indicó cuánto se compra, queda siempre SOBRE el mínimo. */
export function restock(p: { stock: number; min: number; buy_qty: number | null }): number {
  return p.stock + (p.buy_qty ?? Math.max(1, p.min, p.min - p.stock + 1));
}
