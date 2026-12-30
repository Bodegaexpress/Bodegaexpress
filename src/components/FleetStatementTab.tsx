import { useMemo, useState } from 'react';
import {
  CalendarDays,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Clock,
  Copy,
  Download,
  ExternalLink,
  FileSpreadsheet,
  MapPin,
  Phone,
  Receipt,
  RefreshCw,
  Store as StoreIcon,
  Wallet,
} from 'lucide-react';
import { formatBcvDate, formatBcvRate, formatBs, useBcvRate } from '../lib/bcvRate';
import { getOrderGroupKey, isMultiStoreOrderCode } from '../lib/orderGroups';
import { calculateLinePrice, formatOrderItemQty } from '../lib/weightPricing';
import {
  formatMoney,
  ORDER_STATUS_META,
  PAYMENT_METHOD_LABELS,
  type Order,
  type PaymentMethod,
  type Store,
} from '../types';

interface FleetStatementTabProps {
  orders: Order[];
  stores: Store[];
  onOpenReceipt: (photoUrl: string) => void;
}

type StatusScope = 'delivered' | 'all' | 'active' | 'cancelled';

/** Returns local YYYY-MM-DD key from a Date object. */
function toLocalDateKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function shiftDateKey(dateKey: string, days: number): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  const dt = new Date(y, (m || 1) - 1, d || 1);
  dt.setDate(dt.getDate() + days);
  return toLocalDateKey(dt);
}

function getOrderDate(order: Order): Date | null {
  if (!order.createdAt) return null;
  try {
    return order.createdAt.toDate();
  } catch {
    return null;
  }
}

function getOrderUpdatedDate(order: Order): Date | null {
  if (!order.updatedAt) return null;
  try {
    return order.updatedAt.toDate();
  } catch {
    return null;
  }
}

function formatLongDate(dateKey: string): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  const dt = new Date(y, (m || 1) - 1, d || 1);
  return new Intl.DateTimeFormat('es', {
    weekday: 'long',
    day: '2-digit',
    month: 'long',
    year: 'numeric',
  }).format(dt);
}

function formatShortChipDate(dateKey: string, todayKey: string, yesterdayKey: string): string {
  if (dateKey === todayKey) return 'Hoy';
  if (dateKey === yesterdayKey) return 'Ayer';
  const [y, m, d] = dateKey.split('-').map(Number);
  const dt = new Date(y, (m || 1) - 1, d || 1);
  return new Intl.DateTimeFormat('es', {
    day: '2-digit',
    month: 'short',
  }).format(dt);
}

function formatExactTime(dt: Date | null): string {
  if (!dt) return '--:--';
  return new Intl.DateTimeFormat('es', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).format(dt);
}

function formatExactDateTime(dt: Date | null): string {
  if (!dt) return 'Recién';
  return new Intl.DateTimeFormat('es', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(dt);
}

function csvEscape(value: string | number): string {
  const str = String(value ?? '');
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function FleetStatementTab({
  orders,
  stores,
  onOpenReceipt,
}: FleetStatementTabProps) {
  const todayKey = useMemo(() => toLocalDateKey(new Date()), []);
  const yesterdayKey = useMemo(() => shiftDateKey(todayKey, -1), [todayKey]);

  const [selectedDate, setSelectedDate] = useState<string>(todayKey);
  const [statusScope, setStatusScope] = useState<StatusScope>('all');
  const [storeFilter, setStoreFilter] = useState<string>('all');
  const [expandedOrderIds, setExpandedOrderIds] = useState<Record<string, boolean>>({});
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const { bcvInfo, bcvRate, bcvLoading, refreshBcv } = useBcvRate();

  // Build quick-jump chips for recent days that have orders
  const activeDateKeys = useMemo(() => {
    const counts = new Map<string, number>();
    for (const order of orders) {
      const dt = getOrderDate(order);
      if (!dt) continue;
      const key = toLocalDateKey(dt);
      counts.set(key, (counts.get(key) || 0) + 1);
    }
    const sorted = Array.from(counts.entries())
      .sort((a, b) => b[0].localeCompare(a[0]))
      .slice(0, 10);
    return sorted;
  }, [orders]);

  // Orders placed on selectedDate (sorted oldest -> newest or newest -> oldest; newest first like bank statement)
  const dayOrders = useMemo(() => {
    return orders
      .filter((order) => {
        const dt = getOrderDate(order);
        if (!dt) return false;
        return toLocalDateKey(dt) === selectedDate;
      })
      .sort((a, b) => {
        const ta = getOrderDate(a)?.getTime() || 0;
        const tb = getOrderDate(b)?.getTime() || 0;
        return tb - ta;
      });
  }, [orders, selectedDate]);

  const filteredOrders = useMemo(() => {
    return dayOrders.filter((order) => {
      if (storeFilter !== 'all' && order.storeId !== storeFilter) return false;
      if (statusScope === 'delivered') return order.status === 'delivered';
      if (statusScope === 'cancelled') return order.status === 'cancelled';
      if (statusScope === 'active') {
        return order.status !== 'delivered' && order.status !== 'cancelled';
      }
      return true;
    });
  }, [dayOrders, storeFilter, statusScope]);

  // For accounting totals, always exclude cancelled orders when scope is 'all'
  const countableOrders = useMemo(() => {
    if (statusScope === 'cancelled') return filteredOrders;
    return filteredOrders.filter((o) => o.status !== 'cancelled');
  }, [filteredOrders, statusScope]);

  const totals = useMemo(() => {
    const productsToPayStores = Number(
      countableOrders.reduce((acc, o) => acc + Number(o.itemsSubtotal || 0), 0).toFixed(2),
    );
    const deliveryCommission = Number(
      countableOrders.reduce((acc, o) => acc + Number(o.deliveryFee || 0), 0).toFixed(2),
    );
    const totalCollected = Number(
      countableOrders.reduce((acc, o) => acc + Number(o.totalAmount || 0), 0).toFixed(2),
    );
    return {
      productsToPayStores,
      deliveryCommission,
      totalCollected,
      orderCount: countableOrders.length,
    };
  }, [countableOrders]);

  const deliveredCountToday = useMemo(
    () => dayOrders.filter((o) => o.status === 'delivered').length,
    [dayOrders],
  );
  const activeCountToday = useMemo(
    () => dayOrders.filter((o) => o.status !== 'delivered' && o.status !== 'cancelled').length,
    [dayOrders],
  );
  const cancelledCountToday = useMemo(
    () => dayOrders.filter((o) => o.status === 'cancelled').length,
    [dayOrders],
  );

  // Per-store settlement summary ("cuadre con cada negocio")
  const storeBreakdown = useMemo(() => {
    const map = new Map<
      string,
      {
        storeId: string;
        storeName: string;
        ordersCount: number;
        productsTotal: number;
        deliveryTotal: number;
        collectedTotal: number;
        orderCodes: string[];
      }
    >();

    for (const o of countableOrders) {
      const existing = map.get(o.storeId) || {
        storeId: o.storeId,
        storeName: o.storeName,
        ordersCount: 0,
        productsTotal: 0,
        deliveryTotal: 0,
        collectedTotal: 0,
        orderCodes: [],
      };
      existing.ordersCount += 1;
      existing.productsTotal = Number((existing.productsTotal + Number(o.itemsSubtotal || 0)).toFixed(2));
      existing.deliveryTotal = Number((existing.deliveryTotal + Number(o.deliveryFee || 0)).toFixed(2));
      existing.collectedTotal = Number((existing.collectedTotal + Number(o.totalAmount || 0)).toFixed(2));
      existing.orderCodes.push(`#${o.orderCode}`);
      map.set(o.storeId, existing);
    }

    return Array.from(map.values()).sort((a, b) => b.productsTotal - a.productsTotal);
  }, [countableOrders]);

  // Payment method breakdown
  const paymentBreakdown = useMemo(() => {
    const map = new Map<PaymentMethod, { count: number; total: number }>();
    for (const o of countableOrders) {
      const cur = map.get(o.paymentMethod) || { count: 0, total: 0 };
      cur.count += 1;
      cur.total = Number((cur.total + Number(o.totalAmount || 0)).toFixed(2));
      map.set(o.paymentMethod, cur);
    }
    return Array.from(map.entries()).sort((a, b) => b[1].total - a[1].total);
  }, [countableOrders]);

  const toggleExpand = (orderId: string) => {
    setExpandedOrderIds((prev) => ({ ...prev, [orderId]: !prev[orderId] }));
  };

  const handleCopy = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      window.setTimeout(() => {
        setCopiedKey((prev) => (prev === key ? null : prev));
      }, 2200);
    } catch {
      // Clipboard unavailable
    }
  };

  const buildDaySummaryText = (): string => {
    const lines: string[] = [
      `*ESTADO DE CUENTA — BODEGA EXPRESS*`,
      `Fecha: ${formatLongDate(selectedDate)}`,
      `Pedidos contabilizados: ${totals.orderCount}`,
      ``,
      `Total cobrado a clientes: ${formatMoney(totals.totalCollected)}`,
      `Total a pagar a comercios: ${formatMoney(totals.productsToPayStores)}`,
      `Tu comisión delivery: ${formatMoney(totals.deliveryCommission)}`,
    ];

    if (storeBreakdown.length > 0) {
      lines.push(``, `*CUADRE POR COMERCIO:*`);
      for (const s of storeBreakdown) {
        lines.push(
          `• ${s.storeName} (${s.ordersCount}): Pagar ${formatMoney(s.productsTotal)} | Envío ${formatMoney(s.deliveryTotal)} | Total ${formatMoney(s.collectedTotal)}`,
        );
      }
    }

    if (filteredOrders.length > 0) {
      lines.push(``, `*DETALLE DE MOVIMIENTOS:*`);
      for (const o of filteredOrders) {
        const dt = getOrderDate(o);
        lines.push(
          `• ${formatExactTime(dt)} | #${o.orderCode} | ${o.storeName} | ${o.customerName} (${o.customerSector || o.customerAddress}) | Productos ${formatMoney(o.itemsSubtotal)} + Envío ${formatMoney(o.deliveryFee)} = ${formatMoney(o.totalAmount)} | ${PAYMENT_METHOD_LABELS[o.paymentMethod] || o.paymentMethod}${o.paymentReference ? ` Ref: ${o.paymentReference}` : ''} | ${ORDER_STATUS_META[o.status].shortLabel}`,
        );
      }
    }

    return lines.join('\n');
  };

  const buildStoreSettlementText = (s: (typeof storeBreakdown)[number]): string => {
    return [
      `*CUADRE DIARIO — ${s.storeName}*`,
      `Fecha: ${formatLongDate(selectedDate)}`,
      `Pedidos (${s.ordersCount}): ${s.orderCodes.join(', ')}`,
      `Monto total de productos a transferir: *${formatMoney(s.productsTotal)}*`,
    ].join('\n');
  };

  const handleDownloadCsv = () => {
    const headers = [
      'Fecha y Hora Pedido',
      'Hora Entrega/Actualizacion',
      'Codigo',
      'Estado',
      'Comercio',
      'Repartidor',
      'Cliente',
      'Telefono',
      'Sector',
      'Direccion',
      'GPS',
      'Metodo Pago',
      'Referencia Pago',
      'Productos',
      'Pagar a Comercio ($)',
      'Comision Delivery ($)',
      'Total Cobrado ($)',
    ];

    const rows = filteredOrders.map((o) => {
      const createdDt = getOrderDate(o);
      const updatedDt = getOrderUpdatedDate(o);
      const itemsText = o.items
        .map((it) => `${formatOrderItemQty(it.quantity, it.unit)} ${it.name}`)
        .join(' | ');
      return [
        formatExactDateTime(createdDt),
        o.status === 'delivered' ? formatExactDateTime(updatedDt) : '',
        o.orderCode,
        ORDER_STATUS_META[o.status].shortLabel,
        o.storeName,
        o.driverName || 'Administrador',
        o.customerName,
        o.customerPhone,
        o.customerSector || '',
        o.customerAddress,
        o.customerCoords || '',
        PAYMENT_METHOD_LABELS[o.paymentMethod] || o.paymentMethod,
        o.paymentReference || '',
        itemsText,
        Number(o.itemsSubtotal || 0).toFixed(2),
        Number(o.deliveryFee || 0).toFixed(2),
        Number(o.totalAmount || 0).toFixed(2),
      ]
        .map(csvEscape)
        .join(',');
    });

    const summaryRow = [
      '',
      '',
      '',
      'TOTALES (sin cancelados)',
      '',
      '',
      '',
      '',
      '',
      '',
      '',
      '',
      '',
      `${totals.orderCount} pedidos`,
      totals.productsToPayStores.toFixed(2),
      totals.deliveryCommission.toFixed(2),
      totals.totalCollected.toFixed(2),
    ]
      .map(csvEscape)
      .join(',');

    // UTF-8 BOM so Microsoft Excel / Google Sheets preserve Spanish accents
    const csvContent = `\uFEFF${[headers.map(csvEscape).join(','), ...rows, summaryRow].join('\n')}`;
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `estado-de-cuenta-${selectedDate}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      {/* Date Navigation Bar (Bank Statement Header) */}
      <div className="bg-[#131642] text-white rounded-2xl p-5 sm:p-6 shadow-md border border-[#2D3282]">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-wider text-[#C6FF00] flex items-center gap-1.5">
              <FileSpreadsheet className="w-3.5 h-3.5" />
              Solo dueño de la flota · Control diario privado
            </p>
            <h2 className="font-display text-xl sm:text-2xl font-extrabold mt-1 capitalize">
              {formatLongDate(selectedDate)}
            </h2>
            <p className="text-xs text-[#D6CEFF] mt-1">
              Seleccioná cualquier fecha para revisar cobros, pagar a cada negocio y separar tu comisión de delivery.
            </p>
            {bcvRate && (
              <div className="mt-2 inline-flex flex-wrap items-center gap-2 text-[11px] bg-[#1B1F54] border border-[#3E4396] rounded-lg px-2.5 py-1">
                <span className="text-[#C6FF00] font-bold">BCV hoy:</span>
                <span className="font-mono font-bold text-white">1 $ = {formatBcvRate(bcvRate)}</span>
                {bcvInfo?.updatedAt && (
                  <span className="text-[#C4B5FD]">({formatBcvDate(bcvInfo.updatedAt)})</span>
                )}
                <button
                  type="button"
                  disabled={bcvLoading}
                  onClick={() => void refreshBcv()}
                  className="inline-flex items-center gap-1 text-[#C6FF00] hover:underline disabled:opacity-50"
                >
                  <RefreshCw className={`w-3 h-3 ${bcvLoading ? 'animate-spin' : ''}`} />
                  Refrescar
                </button>
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setSelectedDate((prev) => shiftDateKey(prev, -1))}
              aria-label="Día anterior"
              className="w-9 h-9 rounded-lg bg-[#1B1F54] hover:bg-[#2D3282] border border-[#3E4396] flex items-center justify-center text-white transition-colors"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>

            <label className="relative inline-flex items-center">
              <CalendarDays className="w-4 h-4 text-[#C6FF00] absolute left-3 pointer-events-none" />
              <input
                type="date"
                value={selectedDate}
                max={todayKey}
                onChange={(e) => {
                  if (e.target.value) setSelectedDate(e.target.value);
                }}
                aria-label="Seleccionar fecha del estado de cuenta"
                className="pl-9 pr-3 py-2 text-xs font-mono font-bold bg-[#1B1F54] border border-[#C6FF00]/60 rounded-lg text-white focus:outline-none focus:ring-2 focus:ring-[#C6FF00]/40 scheme-dark"
              />
            </label>

            <button
              type="button"
              disabled={selectedDate >= todayKey}
              onClick={() => setSelectedDate((prev) => shiftDateKey(prev, 1))}
              aria-label="Día siguiente"
              className="w-9 h-9 rounded-lg bg-[#1B1F54] hover:bg-[#2D3282] border border-[#3E4396] flex items-center justify-center text-white transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
            >
              <ChevronRight className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={() => setSelectedDate(todayKey)}
              className={`px-3 py-2 text-xs font-bold rounded-lg transition-colors ${
                selectedDate === todayKey
                  ? 'bg-[#C6FF00] text-[#131642]'
                  : 'bg-[#1B1F54] text-[#EDE7FF] border border-[#3E4396] hover:bg-[#2D3282]'
              }`}
            >
              Hoy
            </button>
            <button
              type="button"
              onClick={() => setSelectedDate(yesterdayKey)}
              className={`px-3 py-2 text-xs font-bold rounded-lg transition-colors ${
                selectedDate === yesterdayKey
                  ? 'bg-[#C6FF00] text-[#131642]'
                  : 'bg-[#1B1F54] text-[#EDE7FF] border border-[#3E4396] hover:bg-[#2D3282]'
              }`}
            >
              Ayer
            </button>
          </div>
        </div>

        {/* Quick Jump Chips for Days With Activity */}
        {activeDateKeys.length > 0 && (
          <div className="mt-4 pt-3.5 border-t border-white/10 flex flex-wrap items-center gap-2">
            <span className="text-[11px] font-medium text-[#C4B5FD]">Días con pedidos:</span>
            {activeDateKeys.map(([key, count]) => (
              <button
                key={key}
                type="button"
                onClick={() => setSelectedDate(key)}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold transition-all ${
                  selectedDate === key
                    ? 'bg-[#C6FF00] text-[#131642] font-bold'
                    : 'bg-[#1B1F54] text-[#EDE7FF] border border-[#3E4396] hover:border-[#C6FF00]/60'
                }`}
              >
                <span>{formatShortChipDate(key, todayKey, yesterdayKey)}</span>
                <span className="font-mono opacity-80">({count})</span>
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Bank Statement KPI Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className="bg-[#F7F4FF] border border-[#D6CCFF] rounded-2xl p-4 sm:p-5 shadow-xs">
          <p className="text-[11px] font-bold uppercase tracking-wide text-[#5B5988]">
            Total cobrado (Clientes)
          </p>
          <p className="font-mono text-2xl font-extrabold text-[#131642] tabular-nums mt-1">
            {formatMoney(totals.totalCollected)}
          </p>
          {bcvRate && (
            <p className="font-mono text-xs font-semibold text-[#2D3282] tabular-nums">
              ≈ {formatBs(totals.totalCollected, bcvRate)}
            </p>
          )}
          <p className="text-[11px] text-[#43426F] mt-1">
            Entró en tus cuentas / efectivo
          </p>
        </div>

        <div className="bg-[#EDE7FF] border border-[#A78BFA] rounded-2xl p-4 sm:p-5 shadow-xs">
          <p className="text-[11px] font-bold uppercase tracking-wide text-[#2D3282]">
            Pagar a comercios (Productos)
          </p>
          <p className="font-mono text-2xl font-extrabold text-[#131642] tabular-nums mt-1">
            {formatMoney(totals.productsToPayStores)}
          </p>
          {bcvRate && (
            <p className="font-mono text-xs font-semibold text-[#2D3282] tabular-nums">
              ≈ {formatBs(totals.productsToPayStores, bcvRate)}
            </p>
          )}
          <p className="text-[11px] text-[#2E2D59] mt-1">
            100% para los {storeBreakdown.length}{' '}
            {storeBreakdown.length === 1 ? 'negocio' : 'negocios'}
          </p>
        </div>

        <div className="bg-[#ECFCCB] border-2 border-[#84CC16] rounded-2xl p-4 sm:p-5 shadow-xs">
          <p className="text-[11px] font-bold uppercase tracking-wide text-[#365314]">
            Tu comisión delivery (Ganancia)
          </p>
          <p className="font-mono text-2xl font-extrabold text-[#131642] tabular-nums mt-1">
            {formatMoney(totals.deliveryCommission)}
          </p>
          {bcvRate && (
            <p className="font-mono text-xs font-semibold text-[#365314] tabular-nums">
              ≈ {formatBs(totals.deliveryCommission, bcvRate)}
            </p>
          )}
          <p className="text-[11px] text-[#3F6212] font-semibold mt-1">
            Dinero que queda para vos
          </p>
        </div>

        <div className="bg-[#F7F4FF] border border-[#D6CCFF] rounded-2xl p-4 sm:p-5 shadow-xs flex flex-col justify-between">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-wide text-[#5B5988]">
              Pedidos contabilizados
            </p>
            <p className="font-mono text-2xl font-extrabold text-[#131642] tabular-nums mt-1">
              {totals.orderCount}
            </p>
          </div>
          <p className="text-[11px] text-[#43426F] mt-1">
            {deliveredCountToday} entregados · {activeCountToday} en curso · {cancelledCountToday} cancel.
          </p>
        </div>
      </div>

      {/* Filters + Export Controls */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex flex-wrap items-center gap-1 p-1 bg-[#F7F4FF] border border-[#D6CCFF] rounded-xl">
            {(
              [
                { id: 'all', label: `Todos (${dayOrders.length})` },
                { id: 'delivered', label: `Entregados (${deliveredCountToday})` },
                { id: 'active', label: `En curso (${activeCountToday})` },
                { id: 'cancelled', label: `Cancelados (${cancelledCountToday})` },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setStatusScope(opt.id)}
                className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-all whitespace-nowrap ${
                  statusScope === opt.id
                    ? 'bx-gradient-brand text-white shadow-xs'
                    : 'text-[#43426F] hover:text-[#131642] hover:bg-[#EDE7FF]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <select
            value={storeFilter}
            onChange={(e) => setStoreFilter(e.target.value)}
            aria-label="Filtrar por comercio"
            className="px-3 py-2 text-xs font-semibold bg-[#F7F4FF] border border-[#C4B5FD] rounded-xl text-[#131642] focus:outline-none focus:ring-2 focus:ring-[#84CC16]/25"
          >
            <option value="all">Todos los comercios</option>
            {stores.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={dayOrders.length === 0}
            onClick={() => void handleCopy('day-summary', buildDaySummaryText())}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold rounded-xl bg-[#F7F4FF] border border-[#C4B5FD] text-[#131642] hover:bg-[#EDE7FF] disabled:opacity-45 transition-colors"
          >
            {copiedKey === 'day-summary' ? (
              <>
                <Check className="w-3.5 h-3.5 text-[#3F6212]" />
                Resumen copiado
              </>
            ) : (
              <>
                <Copy className="w-3.5 h-3.5 text-[#2D3282]" />
                Copiar resumen del día
              </>
            )}
          </button>

          <button
            type="button"
            disabled={filteredOrders.length === 0}
            onClick={handleDownloadCsv}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold rounded-xl bx-gradient-brand bx-gradient-brand-hover text-white shadow-xs disabled:opacity-45 transition-all"
          >
            <Download className="w-3.5 h-3.5 text-[#C6FF00]" />
            Descargar Excel (.csv)
          </button>
        </div>
      </div>

      {/* Payment Method Breakdown Strip */}
      {paymentBreakdown.length > 0 && (
        <div className="bg-[#F7F4FF] border border-[#D6CCFF] rounded-2xl p-4 flex flex-wrap items-center gap-3">
          <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#131642]">
            <Wallet className="w-3.5 h-3.5 text-[#3F6212]" />
            Por método de pago:
          </span>
          {paymentBreakdown.map(([method, info]) => (
            <div
              key={method}
              className="px-3 py-1 rounded-lg bg-[#EDE7FF] border border-[#C4B5FD] text-xs text-[#131642]"
            >
              <span className="font-semibold">{PAYMENT_METHOD_LABELS[method] || method}:</span>{' '}
              <span className="font-mono font-bold tabular-nums">{formatMoney(info.total)}</span>{' '}
              <span className="text-[#5B5988]">({info.count})</span>
            </div>
          ))}
        </div>
      )}

      {/* Per-Store Reconciliation ("Cuadre por negocio") */}
      {storeBreakdown.length > 0 && (
        <div className="bg-[#F7F4FF] border border-[#D6CCFF] rounded-2xl overflow-hidden shadow-xs">
          <div className="px-5 py-3.5 bg-[#EDE7FF]/70 border-b border-[#D6CCFF] flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-display text-sm font-bold text-[#131642] flex items-center gap-2">
              <StoreIcon className="w-4 h-4 text-[#2D3282]" />
              Cuadre por comercio (cuánto pagarle a cada negocio)
            </h3>
            <span className="text-[11px] font-medium text-[#5B5988]">
              Cancelados excluidos del cálculo
            </span>
          </div>

          <div className="divide-y divide-[#E3DBFF]">
            {storeBreakdown.map((s) => (
              <div
                key={s.storeId}
                className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="min-w-0">
                  <p className="text-sm font-bold text-[#131642] truncate">{s.storeName}</p>
                  <p className="text-[11px] text-[#5B5988]">
                    {s.ordersCount} {s.ordersCount === 1 ? 'pedido' : 'pedidos'} ·{' '}
                    <span className="font-mono">{s.orderCodes.join(', ')}</span>
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-4 text-xs shrink-0">
                  <div>
                    <p className="text-[10px] text-[#5B5988]">Pagar al negocio</p>
                    <p className="font-mono font-extrabold text-sm text-[#131642] tabular-nums">
                      {formatMoney(s.productsTotal)}
                    </p>
                  </div>
                  <div>
                    <p className="text-[10px] text-[#5B5988]">Tu envío</p>
                    <p className="font-mono font-bold text-sm text-[#3F6212] tabular-nums">
                      +{formatMoney(s.deliveryTotal)}
                    </p>
                  </div>
                  <div>
                    <p className="text-[10px] text-[#5B5988]">Cobrado</p>
                    <p className="font-mono font-bold text-sm text-[#2D3282] tabular-nums">
                      {formatMoney(s.collectedTotal)}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleCopy(`store-${s.storeId}`, buildStoreSettlementText(s))}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#EDE7FF] hover:bg-[#DDD5FF] border border-[#C4B5FD] text-[11px] font-bold text-[#131642] transition-colors"
                  >
                    {copiedKey === `store-${s.storeId}` ? (
                      <>
                        <Check className="w-3 h-3 text-[#3F6212]" />
                        Copiado
                      </>
                    ) : (
                      <>
                        <Copy className="w-3 h-3" />
                        Copiar cuadre
                      </>
                    )}
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Bank Statement Transaction Ledger */}
      <div className="bg-[#F7F4FF] border border-[#D6CCFF] rounded-2xl overflow-hidden shadow-xs">
        <div className="px-5 py-3.5 bg-[#EDE7FF]/70 border-b border-[#D6CCFF] flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-display text-sm font-bold text-[#131642]">
            Movimientos detallados del día ({filteredOrders.length})
          </h3>
          <span className="text-[11px] text-[#5B5988]">
            Ordenados del más reciente al más antiguo
          </span>
        </div>

        {filteredOrders.length === 0 ? (
          <div className="p-10 text-center text-sm text-[#5B5988]">
            <CalendarDays className="w-8 h-8 text-[#8B7CE8] mx-auto mb-2" />
            <p className="font-semibold text-[#131642]">
              No hay pedidos registrados para esta fecha y filtro.
            </p>
            <p className="text-xs mt-1">
              Probá eligiendo otro día arriba o cambiando el filtro de estado a “Todos”.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-[#E3DBFF]">
            {filteredOrders.map((order) => {
              const createdDt = getOrderDate(order);
              const updatedDt = getOrderUpdatedDate(order);
              const meta = ORDER_STATUS_META[order.status];
              const isExpanded = Boolean(expandedOrderIds[order.id]);
              const isCancelled = order.status === 'cancelled';

              return (
                <div
                  key={order.id}
                  className={`p-4 sm:p-5 transition-colors ${
                    isCancelled ? 'bg-red-50/35 opacity-80' : 'hover:bg-[#EDE7FF]/35'
                  }`}
                >
                  <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
                    {/* Left: Exact Time, Code, Store, Customer & Delivery Address */}
                    <div className="space-y-1.5 min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span className="inline-flex items-center gap-1 font-mono font-bold text-[#131642] bg-[#EDE7FF] border border-[#C4B5FD] px-2 py-0.5 rounded-md">
                          <Clock className="w-3 h-3 text-[#2D3282]" />
                          {formatExactTime(createdDt)}
                        </span>
                        <span className="font-mono font-extrabold text-[#131642]">
                          #{order.orderCode}
                        </span>
                        {isMultiStoreOrderCode(order.orderCode) && (
                          <span className="px-1.5 py-0.5 rounded bg-[#131642] text-[#C6FF00] text-[10px] font-bold">
                            Conjunta #{getOrderGroupKey(order.orderCode)}
                          </span>
                        )}
                        {order.driverName && (
                          <span className="px-1.5 py-0.5 rounded bg-[#ECFCCB] border border-[#A3E635] text-[#1A2E05] text-[10px] font-bold">
                            Moto: {order.driverName}
                          </span>
                        )}
                        <span className={`px-2 py-0.5 rounded-md border text-[11px] font-semibold ${meta.toneClass}`}>
                          {meta.shortLabel}
                        </span>
                        <span className="text-[#5B5988] font-medium">
                          · {PAYMENT_METHOD_LABELS[order.paymentMethod] || order.paymentMethod}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                        <span className="text-sm font-bold text-[#131642]">{order.storeName}</span>
                        <span className="text-xs text-[#43426F]">→ {order.customerName}</span>
                        {order.customerPhone && (
                          <span className="inline-flex items-center gap-1 text-[11px] font-mono text-[#5B5988]">
                            <Phone className="w-3 h-3" />
                            {order.customerPhone}
                          </span>
                        )}
                      </div>

                      <div className="flex flex-wrap items-start gap-x-3 gap-y-1 text-xs text-[#43426F]">
                        <span className="inline-flex items-start gap-1">
                          <MapPin className="w-3.5 h-3.5 text-[#3F6212] shrink-0 mt-0.5" />
                          <span>
                            {order.customerSector ? <strong>{order.customerSector} — </strong> : null}
                            {order.customerAddress}
                          </span>
                        </span>
                        {order.customerCoords && (
                          <a
                            href={`https://maps.google.com/?q=${encodeURIComponent(order.customerCoords)}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-[11px] font-bold text-[#2D3282] hover:text-[#3F6212] underline underline-offset-2 shrink-0"
                          >
                            Ver GPS
                            <ExternalLink className="w-3 h-3" />
                          </a>
                        )}
                      </div>

                      {/* Exact Delivered Timestamp + Payment Ref / Capture */}
                      <div className="flex flex-wrap items-center gap-2 pt-0.5 text-[11px]">
                        {order.status === 'delivered' && updatedDt && (
                          <span className="text-[#365314] font-semibold">
                            Entregado: {formatExactDateTime(updatedDt)}
                          </span>
                        )}
                        {order.paymentReference && (
                          <span className="inline-flex items-center gap-1 font-mono font-semibold text-[#131642] bg-[#ECFCCB] border border-[#BEF264] px-2 py-0.5 rounded-md">
                            <Receipt className="w-3 h-3 text-[#3F6212]" />
                            Ref: {order.paymentReference}
                          </span>
                        )}
                        {order.paymentReceiptPhoto && (
                          <button
                            type="button"
                            onClick={() => {
                              if (order.paymentReceiptPhoto) onOpenReceipt(order.paymentReceiptPhoto);
                            }}
                            className="inline-flex items-center gap-1 font-semibold text-[#2D3282] hover:underline"
                          >
                            Ver capture
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Right: Bank Ledger Amounts */}
                    <div className="flex flex-wrap sm:flex-nowrap items-center gap-3 sm:gap-5 shrink-0 bg-[#EDE7FF]/55 border border-[#D6CCFF] rounded-xl px-3.5 py-2.5">
                      <div className="text-right">
                        <p className="text-[10px] text-[#5B5988]">Negocio</p>
                        <p className="font-mono text-sm font-bold text-[#131642] tabular-nums">
                          {formatMoney(order.itemsSubtotal)}
                        </p>
                      </div>
                      <div className="text-right border-l border-[#C4B5FD] pl-3 sm:pl-4">
                        <p className="text-[10px] text-[#365314]">Tu envío</p>
                        <p className="font-mono text-sm font-bold text-[#3F6212] tabular-nums">
                          +{formatMoney(order.deliveryFee)}
                        </p>
                      </div>
                      <div className="text-right border-l border-[#C4B5FD] pl-3 sm:pl-4">
                        <p className="text-[10px] text-[#2D3282] font-semibold">Cobrado</p>
                        <p className="font-mono text-sm font-extrabold text-[#131642] tabular-nums">
                          {formatMoney(order.totalAmount)}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => toggleExpand(order.id)}
                        className="ml-1 inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#F7F4FF] border border-[#C4B5FD] text-[11px] font-bold text-[#131642] hover:bg-[#DDD5FF] transition-colors"
                      >
                        {isExpanded ? (
                          <>
                            Ocultar
                            <ChevronUp className="w-3.5 h-3.5" />
                          </>
                        ) : (
                          <>
                            Detalle
                            <ChevronDown className="w-3.5 h-3.5" />
                          </>
                        )}
                      </button>
                    </div>
                  </div>

                  {/* Expandable Product List */}
                  {isExpanded && (
                    <div className="mt-3 pt-3 border-t border-[#D6CCFF] bg-[#F7F4FF] rounded-xl p-3.5 space-y-1.5 text-xs">
                      <p className="font-bold text-[#131642] mb-1">
                        Productos del pedido ({order.items.length}):
                      </p>
                      {order.items.map((item, idx) => (
                        <div
                          key={`${item.productId}-${idx}`}
                          className="flex items-center justify-between text-[#2E2D59]"
                        >
                          <span>
                            <strong className="font-mono text-[#131642]">
                              {formatOrderItemQty(item.quantity, item.unit)}
                            </strong>{' '}
                            {item.name}
                            {Number.isInteger(item.quantity) ? ` (${item.unit})` : ''}
                          </span>
                          <span className="font-mono tabular-nums text-[#131642]">
                            {formatMoney(calculateLinePrice(item.price, item.quantity))}
                          </span>
                        </div>
                      ))}
                      {order.customerNotes && (
                        <p className="pt-2 text-[11px] text-[#43426F]">
                          <strong>Nota del cliente:</strong> {order.customerNotes}
                        </p>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
