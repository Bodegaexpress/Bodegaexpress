import type { Order } from '../types';

/**
 * Extracts the shared base code for a multi-store order batch.
 * Example: "BM-4821-1" and "BM-4821-2" -> "BM-4821".
 * Single-store orders like "BM-4821" return "BM-4821".
 */
export function getOrderGroupKey(orderCode: string): string {
  const match = orderCode.match(/^(BM-\d+)-\d+$/i);
  return match ? match[1].toUpperCase() : orderCode;
}

export function isMultiStoreOrderCode(orderCode: string): boolean {
  return /^BM-\d+-\d+$/i.test(orderCode);
}

export interface OrderGroup {
  groupKey: string;
  orders: Order[];
  primaryOrder: Order;
  isMultiStore: boolean;
  storeNames: string[];
  combinedItemsSubtotal: number;
  combinedDeliveryFee: number;
  combinedTotalAmount: number;
  hasQuoting: boolean;
}

/**
 * Groups orders sharing the same multi-store base code so customers pay ONCE
 * and fleet operators can assign a single delivery fee across all stops.
 */
export function groupOrdersByBatch(orders: Order[]): OrderGroup[] {
  const map = new Map<string, Order[]>();
  const orderOfKeys: string[] = [];

  for (const order of orders) {
    const key = getOrderGroupKey(order.orderCode);
    const list = map.get(key);
    if (list) {
      list.push(order);
    } else {
      map.set(key, [order]);
      orderOfKeys.push(key);
    }
  }

  return orderOfKeys.map((groupKey) => {
    const rawOrders = map.get(groupKey) || [];
    // Sort by suffix number ascending (-1, -2, -3...) so primary order is always first
    const sorted = [...rawOrders].sort((a, b) => {
      const idxA = Number(a.orderCode.match(/-(\d+)$/)?.[1] || 0);
      const idxB = Number(b.orderCode.match(/-(\d+)$/)?.[1] || 0);
      if (idxA !== idxB) return idxA - idxB;
      return (a.createdAt?.toMillis() || 0) - (b.createdAt?.toMillis() || 0);
    });

    const primaryOrder = sorted[0];
    const storeNames = Array.from(new Set(sorted.map((o) => o.storeName)));
    const combinedItemsSubtotal = Number(
      sorted.reduce((acc, o) => acc + Number(o.itemsSubtotal || 0), 0).toFixed(2),
    );
    const combinedDeliveryFee = Number(
      sorted.reduce((acc, o) => acc + Number(o.deliveryFee || 0), 0).toFixed(2),
    );
    const combinedTotalAmount = Number(
      sorted.reduce((acc, o) => acc + Number(o.totalAmount || 0), 0).toFixed(2),
    );
    const hasQuoting = sorted.some((o) => o.status === 'quoting');

    return {
      groupKey,
      orders: sorted,
      primaryOrder,
      isMultiStore: sorted.length > 1,
      storeNames,
      combinedItemsSubtotal,
      combinedDeliveryFee,
      combinedTotalAmount,
      hasQuoting,
    };
  });
}

/**
 * Generates a valid Firestore-safe orderCode for single or multi-store checkout.
 * Always stays well within BLUEPRINT_LIMITS (max 20 chars).
 */
export function buildOrderCode(baseCode: string, index: number, totalStores: number): string {
  if (totalStores <= 1) return baseCode;
  return `${baseCode}-${index + 1}`;
}

/** Formats a safe customerNotes value tagging multi-store batches without exceeding maxLen. */
export function formatMultiStoreNote(
  rawNotes: string,
  baseCode: string,
  totalStores: number,
  maxLen: number,
): string {
  if (totalStores <= 1) return rawNotes;
  const tag = `[Compra conjunta #${baseCode} · ${totalStores} tiendas]`;
  if (!rawNotes) return tag.slice(0, maxLen);
  return `${tag} ${rawNotes}`.slice(0, maxLen);
}
