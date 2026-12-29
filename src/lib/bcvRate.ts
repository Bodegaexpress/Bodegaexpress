import { useEffect, useState } from 'react';

export interface BcvRateInfo {
  rate: number;
  source: string;
  updatedAt: string;
  fetchedAt: string;
  isStale?: boolean;
}

interface BcvState {
  info: BcvRateInfo | null;
  loading: boolean;
  error: string | null;
}

interface DolarApiResponse {
  promedio?: number;
  fechaActualizacion?: string;
}

interface OpenErApiResponse {
  rates?: { VES?: number };
  time_last_update_utc?: string;
}

const CACHE_KEY = 'bx_bcv_rate_cache_v1';
const MEMORY_TTL_MS = 15 * 60 * 1000;

let sharedState: BcvState = {
  info: readCachedRate(),
  loading: false,
  error: null,
};
let lastFetchTimestamp = 0;
let inFlightPromise: Promise<void> | null = null;
const listeners = new Set<(state: BcvState) => void>();

function notifyListeners() {
  for (const listener of listeners) {
    listener(sharedState);
  }
}

function readCachedRate(): BcvRateInfo | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<BcvRateInfo>;
    if (
      typeof parsed?.rate === 'number' &&
      Number.isFinite(parsed.rate) &&
      parsed.rate > 1
    ) {
      return {
        rate: parsed.rate,
        source: typeof parsed.source === 'string' ? parsed.source : 'BCV Oficial',
        updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : new Date().toISOString(),
        fetchedAt: typeof parsed.fetchedAt === 'string' ? parsed.fetchedAt : new Date().toISOString(),
        isStale: true,
      };
    }
  } catch {
    // Ignore storage access errors
  }
  return null;
}

function saveCachedRate(info: BcvRateInfo) {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify({ ...info, isStale: false }));
  } catch {
    // Ignore storage quota errors
  }
}

async function fetchJsonWithTimeout<T>(url: string, timeoutMs = 5500): Promise<T> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    return (await res.json()) as T;
  } finally {
    window.clearTimeout(timer);
  }
}

async function resolveLatestBcvRate(forceRefresh: boolean): Promise<BcvRateInfo> {
  // 1. Try our own backend proxy first (/api/bcv-rate on Node/Express & Vercel)
  try {
    const qs = forceRefresh ? '?refresh=1' : '';
    const res = await fetchJsonWithTimeout<Partial<BcvRateInfo> & { ok?: boolean }>(
      `/api/bcv-rate${qs}`,
      4500,
    );
    const rate = Number(res?.rate);
    if (res?.ok && Number.isFinite(rate) && rate > 1) {
      return {
        rate: Number(rate.toFixed(4)),
        source: typeof res.source === 'string' ? res.source : 'BCV Oficial',
        updatedAt: typeof res.updatedAt === 'string' ? res.updatedAt : new Date().toISOString(),
        fetchedAt: typeof res.fetchedAt === 'string' ? res.fetchedAt : new Date().toISOString(),
        isStale: false,
      };
    }
  } catch {
    // Fall back directly to CORS-enabled official rate sources
  }

  // 2. Direct fallback: DolarAPI official BCV endpoint (CORS *)
  try {
    const data = await fetchJsonWithTimeout<DolarApiResponse>(
      'https://ve.dolarapi.com/v1/dolares/oficial',
    );
    const rate = Number(data?.promedio);
    if (Number.isFinite(rate) && rate > 1) {
      const nowIso = new Date().toISOString();
      return {
        rate: Number(rate.toFixed(4)),
        source: 'BCV Oficial (dolarapi.com)',
        updatedAt: typeof data.fechaActualizacion === 'string' ? data.fechaActualizacion : nowIso,
        fetchedAt: nowIso,
        isStale: false,
      };
    }
  } catch {
    // Try secondary direct fallback
  }

  // 3. Direct fallback: Open Exchange Rates VES (CORS *)
  const er = await fetchJsonWithTimeout<OpenErApiResponse>(
    'https://open.er-api.com/v6/latest/USD',
  );
  const ves = Number(er?.rates?.VES);
  if (Number.isFinite(ves) && ves > 1) {
    const nowIso = new Date().toISOString();
    let updatedAt = nowIso;
    if (er?.time_last_update_utc) {
      const parsed = new Date(er.time_last_update_utc);
      if (!Number.isNaN(parsed.getTime())) updatedAt = parsed.toISOString();
    }
    return {
      rate: Number(ves.toFixed(4)),
      source: 'Tasa oficial VES (open.er-api.com)',
      updatedAt,
      fetchedAt: nowIso,
      isStale: false,
    };
  }

  throw new Error('No se pudo obtener la tasa BCV en este momento.');
}

export function refreshBcvRate(forceRefresh = false): Promise<void> {
  if (inFlightPromise) return inFlightPromise;

  const now = Date.now();
  if (
    !forceRefresh &&
    sharedState.info &&
    !sharedState.info.isStale &&
    now - lastFetchTimestamp < MEMORY_TTL_MS
  ) {
    return Promise.resolve();
  }

  sharedState = {
    ...sharedState,
    loading: true,
    error: null,
  };
  notifyListeners();

  inFlightPromise = resolveLatestBcvRate(forceRefresh)
    .then((info) => {
      lastFetchTimestamp = Date.now();
      saveCachedRate(info);
      sharedState = {
        info,
        loading: false,
        error: null,
      };
    })
    .catch((err) => {
      const cached = sharedState.info || readCachedRate();
      sharedState = {
        info: cached ? { ...cached, isStale: true } : null,
        loading: false,
        error: err instanceof Error ? err.message : 'No se pudo consultar la tasa BCV.',
      };
    })
    .finally(() => {
      inFlightPromise = null;
      notifyListeners();
    });

  return inFlightPromise;
}

/** Shared hook that automatically fetches and caches today's official BCV rate. */
export function useBcvRate() {
  const [state, setState] = useState<BcvState>(sharedState);

  useEffect(() => {
    listeners.add(setState);
    // Sync in case sharedState changed before effect ran
    setState(sharedState);
    void refreshBcvRate(false);

    return () => {
      listeners.delete(setState);
    };
  }, []);

  return {
    bcvInfo: state.info,
    bcvRate: state.info?.rate ?? null,
    bcvLoading: state.loading,
    bcvError: state.error,
    refreshBcv: () => refreshBcvRate(true),
  };
}

export function usdToBs(usdAmount: number, rate: number): number {
  const safeUsd = Number.isFinite(usdAmount) ? usdAmount : 0;
  const safeRate = Number.isFinite(rate) && rate > 0 ? rate : 0;
  return Number((safeUsd * safeRate).toFixed(2));
}

/** Formats a USD amount converted to Bolívares in Venezuelan notation (e.g. "Bs. 14.250,73"). */
export function formatBs(usdAmount: number, rate: number): string {
  const bs = usdToBs(usdAmount, rate);
  return `Bs. ${new Intl.NumberFormat('es-VE', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(bs)}`;
}

/** Formats the Bs. numeric value with comma decimal (ready to paste into Pago Móvil apps). */
export function formatBsPlain(usdAmount: number, rate: number): string {
  return usdToBs(usdAmount, rate).toFixed(2).replace('.', ',');
}

/** Formats the BCV rate nicely (e.g. "950,05 Bs./$"). */
export function formatBcvRate(rate: number): string {
  return `${new Intl.NumberFormat('es-VE', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(rate)} Bs./$`;
}

/** Formats the BCV update timestamp in Venezuelan short date format. */
export function formatBcvDate(isoString: string): string {
  try {
    const dt = new Date(isoString);
    if (Number.isNaN(dt.getTime())) return '';
    return new Intl.DateTimeFormat('es-VE', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
    }).format(dt);
  } catch {
    return '';
  }
}
