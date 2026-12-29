import type { IncomingMessage, ServerResponse } from 'http';

interface BcvPayload {
  ok: true;
  rate: number;
  source: string;
  updatedAt: string;
  fetchedAt: string;
}

interface DolarApiResponse {
  promedio?: number;
  fechaActualizacion?: string;
}

interface OpenErApiResponse {
  rates?: { VES?: number };
  time_last_update_utc?: string;
}

type VercelRequest = IncomingMessage & { query?: Record<string, string | string[]> };

const CACHE_TTL_MS = 15 * 60 * 1000;
let memoryCache: { expiresAt: number; payload: BcvPayload } | null = null;

async function fetchJsonWithTimeout<T>(url: string, timeoutMs = 5000): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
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
    clearTimeout(timer);
  }
}

async function fetchLatestBcvRate(): Promise<BcvPayload> {
  const fetchedAt = new Date().toISOString();

  // Primary source: DolarAPI official BCV Venezuela endpoint
  try {
    const data = await fetchJsonWithTimeout<DolarApiResponse>(
      'https://ve.dolarapi.com/v1/dolares/oficial',
    );
    const rate = Number(data?.promedio);
    if (Number.isFinite(rate) && rate > 1) {
      return {
        ok: true,
        rate: Number(rate.toFixed(4)),
        source: 'BCV Oficial (dolarapi.com)',
        updatedAt: typeof data.fechaActualizacion === 'string' ? data.fechaActualizacion : fetchedAt,
        fetchedAt,
      };
    }
  } catch {
    // Fall through to secondary source
  }

  // Secondary source: Open Exchange Rates (official VES rate)
  const fallback = await fetchJsonWithTimeout<OpenErApiResponse>(
    'https://open.er-api.com/v6/latest/USD',
  );
  const ves = Number(fallback?.rates?.VES);
  if (Number.isFinite(ves) && ves > 1) {
    let updatedAt = fetchedAt;
    if (fallback?.time_last_update_utc) {
      const parsed = new Date(fallback.time_last_update_utc);
      if (!Number.isNaN(parsed.getTime())) {
        updatedAt = parsed.toISOString();
      }
    }
    return {
      ok: true,
      rate: Number(ves.toFixed(4)),
      source: 'Tasa oficial VES (open.er-api.com)',
      updatedAt,
      fetchedAt,
    };
  }

  throw new Error('No se pudo obtener la tasa BCV desde las fuentes disponibles');
}

function sendJson(res: ServerResponse, statusCode: number, body: unknown, cacheHeader: string) {
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', cacheHeader);
  res.end(JSON.stringify(body));
}

export default async function handler(req: VercelRequest, res: ServerResponse) {
  if (req.method && req.method !== 'GET') {
    sendJson(res, 405, { ok: false, error: 'Method not allowed' }, 'no-store');
    return;
  }

  const rawUrl = req.url || '';
  const forceRefresh =
    rawUrl.includes('refresh=1') ||
    rawUrl.includes('refresh=true') ||
    req.query?.refresh === '1';

  const now = Date.now();
  if (!forceRefresh && memoryCache && memoryCache.expiresAt > now) {
    sendJson(
      res,
      200,
      memoryCache.payload,
      'public, s-maxage=900, stale-while-revalidate=3600',
    );
    return;
  }

  try {
    const payload = await fetchLatestBcvRate();
    memoryCache = {
      expiresAt: now + CACHE_TTL_MS,
      payload,
    };
    sendJson(
      res,
      200,
      payload,
      forceRefresh ? 'no-store' : 'public, s-maxage=900, stale-while-revalidate=3600',
    );
  } catch (err) {
    if (memoryCache) {
      sendJson(res, 200, memoryCache.payload, 'no-store');
      return;
    }
    sendJson(
      res,
      502,
      {
        ok: false,
        error: err instanceof Error ? err.message : 'Error consultando la tasa BCV',
      },
      'no-store',
    );
  }
}
