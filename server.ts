import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import fs from 'fs';
import http from 'http';
import nodemailer from 'nodemailer';
import path from 'path';

interface FirebaseConfigFile {
  apiKey?: string;
}

interface NotifyOrderItem {
  name?: string;
  unit?: string;
  quantity?: number;
  price?: number;
}

interface NotifyOrderBody {
  eventType?: 'new_order' | 'payment_proof';
  orderCode?: string;
  storeName?: string;
  customerName?: string;
  customerPhone?: string;
  customerSector?: string;
  customerAddress?: string;
  customerCoords?: string;
  customerNotes?: string;
  paymentMethod?: string;
  paymentReference?: string;
  hasReceiptCapture?: boolean;
  itemsSubtotal?: number;
  deliveryFee?: number;
  totalAmount?: number;
  items?: NotifyOrderItem[];
}

const DEFAULT_ADMIN_EMAIL = 'montrene2023@gmail.com';
const PORT = Number(process.env.PORT || 3000);

function loadFirebaseApiKey(): string {
  const envKey = process.env.FIREBASE_API_KEY?.trim() || process.env.VITE_FIREBASE_API_KEY?.trim();
  if (envKey) return envKey;
  try {
    const configPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
    const raw = fs.readFileSync(configPath, 'utf8');
    const parsed = JSON.parse(raw) as FirebaseConfigFile;
    return typeof parsed.apiKey === 'string' ? parsed.apiKey : '';
  } catch {
    return '';
  }
}

const FIREBASE_API_KEY = loadFirebaseApiKey();

function sanitizeText(value: unknown, maxLen: number): string {
  if (typeof value !== 'string') return '';
  return value.trim().replace(/\s+/g, ' ').slice(0, maxLen);
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatMoney(amount: number): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  return `$${safe.toFixed(safe % 1 === 0 ? 0 : 2)}`;
}

async function verifyFirebaseIdToken(
  idToken: string,
): Promise<{ uid: string; email: string; emailVerified: boolean } | null> {
  if (!FIREBASE_API_KEY || !idToken) return null;

  try {
    const response = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(FIREBASE_API_KEY)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken }),
      },
    );
    if (!response.ok) return null;
    const data = (await response.json()) as {
      users?: Array<{ localId?: string; email?: string; emailVerified?: boolean }>;
    };
    const user = data.users?.[0];
    if (!user?.localId) return null;
    return {
      uid: user.localId,
      email: user.email || '',
      emailVerified: Boolean(user.emailVerified),
    };
  } catch {
    return null;
  }
}

// Simple per-user sliding window rate limiter (max 12 email alerts / 10 minutes)
const rateBuckets = new Map<string, number[]>();
function isRateLimited(uid: string): boolean {
  const now = Date.now();
  const windowMs = 10 * 60 * 1000;
  const recent = (rateBuckets.get(uid) || []).filter((ts) => now - ts < windowMs);
  if (recent.length >= 12) {
    rateBuckets.set(uid, recent);
    return true;
  }
  recent.push(now);
  rateBuckets.set(uid, recent);
  return false;
}

async function sendEmailNotification(params: {
  to: string;
  subject: string;
  text: string;
  html: string;
}): Promise<{ sent: boolean; provider?: string; reason?: string }> {
  const resendKey = process.env.RESEND_API_KEY?.trim();
  if (resendKey) {
    const fromAddr = process.env.EMAIL_FROM?.trim() || 'BODEGA EXPRESS <onboarding@resend.dev>';
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${resendKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: fromAddr,
        to: [params.to],
        subject: params.subject,
        text: params.text,
        html: params.html,
      }),
    });

    if (!res.ok) {
      const errBody = await res.text();
      console.error('Resend API error:', res.status, errBody);
      return { sent: false, provider: 'resend', reason: 'provider_error' };
    }
    return { sent: true, provider: 'resend' };
  }

  const smtpUser = process.env.SMTP_USER?.trim();
  const smtpPass = process.env.SMTP_PASS?.trim();
  if (smtpUser && smtpPass) {
    const smtpHost = process.env.SMTP_HOST?.trim() || 'smtp.gmail.com';
    const smtpPort = Number(process.env.SMTP_PORT || 465);
    const transporter = nodemailer.createTransport({
      host: smtpHost,
      port: smtpPort,
      secure: smtpPort === 465,
      auth: {
        user: smtpUser,
        pass: smtpPass,
      },
    });

    const fromAddr = process.env.EMAIL_FROM?.trim() || `"BODEGA EXPRESS" <${smtpUser}>`;
    await transporter.sendMail({
      from: fromAddr,
      to: params.to,
      subject: params.subject,
      text: params.text,
      html: params.html,
    });

    return { sent: true, provider: 'smtp' };
  }

  return { sent: false, reason: 'email_provider_not_configured' };
}

function cleanEnvSecret(value: string | undefined): string {
  return (value || '').trim().replace(/^['"]|['"]$/g, '').trim();
}

async function sendTelegramNotification(
  htmlMessage: string,
): Promise<{ sent: boolean; reason?: string }> {
  const botToken = cleanEnvSecret(process.env.TELEGRAM_BOT_TOKEN);
  const chatId = cleanEnvSecret(process.env.TELEGRAM_CHAT_ID);
  if (!botToken || !chatId) {
    return { sent: false, reason: 'telegram_not_configured' };
  }

  const response = await fetch(
    `https://api.telegram.org/bot${encodeURIComponent(botToken)}/sendMessage`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: chatId,
        text: htmlMessage,
        parse_mode: 'HTML',
        disable_web_page_preview: true,
      }),
    },
  );

  if (!response.ok) {
    const errText = await response.text();
    console.error('Telegram API error:', response.status, errText);
    return { sent: false, reason: 'telegram_provider_error' };
  }

  return { sent: true };
}

async function startServer() {
  const app = express();
  const httpServer = http.createServer(app);
  app.use(express.json({ limit: '32kb' }));

  const BCV_CACHE_TTL_MS = 15 * 60 * 1000;
  let bcvCache: {
    expiresAt: number;
    payload: { ok: true; rate: number; source: string; updatedAt: string; fetchedAt: string };
  } | null = null;

  app.get('/api/bcv-rate', async (req: Request, res: Response) => {
    const forceRefresh = req.query.refresh === '1' || req.query.refresh === 'true';
    const now = Date.now();
    if (!forceRefresh && bcvCache && bcvCache.expiresAt > now) {
      res.setHeader('Cache-Control', 'public, s-maxage=900, stale-while-revalidate=3600');
      res.status(200).json(bcvCache.payload);
      return;
    }

    const fetchedAt = new Date().toISOString();
    const fetchWithTimeout = async <T,>(url: string, ms = 5000): Promise<T> => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), ms);
      try {
        const upstream = await fetch(url, {
          signal: controller.signal,
          headers: { Accept: 'application/json' },
        });
        if (!upstream.ok) throw new Error(`HTTP ${upstream.status}`);
        return (await upstream.json()) as T;
      } finally {
        clearTimeout(timer);
      }
    };

    try {
      let payload: { ok: true; rate: number; source: string; updatedAt: string; fetchedAt: string } | null = null;

      try {
        const data = await fetchWithTimeout<{ promedio?: number; fechaActualizacion?: string }>(
          'https://ve.dolarapi.com/v1/dolares/oficial',
        );
        const rate = Number(data?.promedio);
        if (Number.isFinite(rate) && rate > 1) {
          payload = {
            ok: true,
            rate: Number(rate.toFixed(4)),
            source: 'BCV Oficial (dolarapi.com)',
            updatedAt: typeof data.fechaActualizacion === 'string' ? data.fechaActualizacion : fetchedAt,
            fetchedAt,
          };
        }
      } catch {
        // Fallback to secondary source below
      }

      if (!payload) {
        const er = await fetchWithTimeout<{
          rates?: { VES?: number };
          time_last_update_utc?: string;
        }>('https://open.er-api.com/v6/latest/USD');
        const ves = Number(er?.rates?.VES);
        if (Number.isFinite(ves) && ves > 1) {
          let updatedAt = fetchedAt;
          if (er?.time_last_update_utc) {
            const parsed = new Date(er.time_last_update_utc);
            if (!Number.isNaN(parsed.getTime())) updatedAt = parsed.toISOString();
          }
          payload = {
            ok: true,
            rate: Number(ves.toFixed(4)),
            source: 'Tasa oficial VES (open.er-api.com)',
            updatedAt,
            fetchedAt,
          };
        }
      }

      if (!payload) {
        throw new Error('No se pudo obtener la tasa BCV');
      }

      bcvCache = { expiresAt: now + BCV_CACHE_TTL_MS, payload };
      res.setHeader(
        'Cache-Control',
        forceRefresh ? 'no-store' : 'public, s-maxage=900, stale-while-revalidate=3600',
      );
      res.status(200).json(payload);
    } catch (err) {
      if (bcvCache) {
        res.setHeader('Cache-Control', 'no-store');
        res.status(200).json(bcvCache.payload);
        return;
      }
      res.status(502).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Error consultando tasa BCV',
      });
    }
  });

  app.post('/api/notify-order', async (req: Request, res: Response) => {
    const authHeader = req.headers.authorization || '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    if (!token) {
      res.status(401).json({ ok: false, error: 'Missing authorization token' });
      return;
    }

    const verifiedUser = await verifyFirebaseIdToken(token);
    if (!verifiedUser || !verifiedUser.emailVerified) {
      res.status(401).json({ ok: false, error: 'Unauthorized or unverified account' });
      return;
    }

    if (isRateLimited(verifiedUser.uid)) {
      res.status(429).json({ ok: false, error: 'Too many notification requests' });
      return;
    }

    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as NotifyOrderBody;
    const eventType = body.eventType === 'payment_proof' ? 'payment_proof' : 'new_order';
    const orderCode = sanitizeText(body.orderCode, 24);
    const storeName = sanitizeText(body.storeName, 100);
    const customerName = sanitizeText(body.customerName, 100);
    const customerPhone = sanitizeText(body.customerPhone, 40);
    const customerSector = sanitizeText(body.customerSector, 100);
    const customerAddress = sanitizeText(body.customerAddress, 200);
    const customerCoords = sanitizeText(body.customerCoords, 80);
    const customerNotes = sanitizeText(body.customerNotes, 300);
    const paymentMethod = sanitizeText(body.paymentMethod, 40);
    const paymentReference = sanitizeText(body.paymentReference, 80);
    const hasReceiptCapture = Boolean(body.hasReceiptCapture);
    const itemsSubtotal = Number(body.itemsSubtotal || 0);
    const deliveryFee = Number(body.deliveryFee || 0);
    const totalAmount = Number(body.totalAmount || itemsSubtotal);

    if (!orderCode || !storeName || !customerName) {
      res.status(400).json({ ok: false, error: 'Invalid order payload' });
      return;
    }

    const formatQtyLabel = (quantity: number, unit: string): string => {
      const clean = Math.round(quantity * 1000) / 1000;
      const normUnit = unit.trim().toLowerCase();
      const isKg = /^(kg|kg\.|kilo|kilos|1\s*kg\.?|1\s*kilo|por\s*kg|por\s*kilo|\/kg)$/.test(normUnit);
      if (isKg || !Number.isInteger(clean)) {
        const whole = Math.floor(clean);
        const frac = Math.round((clean - whole) * 1000) / 1000;
        if (Math.abs(frac) < 0.001) return `${whole} kg`;
        if (Math.abs(frac - 0.25) < 0.005) return whole === 0 ? '¼ kg' : `${whole}¼ kg`;
        if (Math.abs(frac - 0.5) < 0.005) return whole === 0 ? '½ kg' : `${whole}½ kg`;
        if (Math.abs(frac - 0.75) < 0.005) return whole === 0 ? '¾ kg' : `${whole}¾ kg`;
        if (clean < 1) return `${Math.round(clean * 1000)} g`;
        return `${String(clean).replace('.', ',')} kg`;
      }
      return `${clean}x`;
    };

    const safeItems = Array.isArray(body.items)
      ? body.items.slice(0, 40).map((item) => ({
          name: sanitizeText(item?.name, 100),
          unit: sanitizeText(item?.unit, 32),
          quantity: Math.max(0.05, Math.min(999, Number(item?.quantity || 1))),
          price: Math.max(0, Number(item?.price || 0)),
        }))
      : [];

    const recipientEmail = process.env.ADMIN_ALERT_EMAIL?.trim() || DEFAULT_ADMIN_EMAIL;
    const appUrl = process.env.APP_URL?.trim() || '';

    const subject =
      eventType === 'payment_proof'
        ? `Comprobante enviado - Pedido #${orderCode} (${storeName})`
        : `Nuevo pedido #${orderCode} - ${storeName} (${customerSector || customerName})`;

    const itemLinesText = safeItems
      .map(
        (it) =>
          `- ${formatQtyLabel(it.quantity, it.unit)} ${it.name}${Number.isInteger(it.quantity) && it.unit ? ` (${it.unit})` : ''}: ${formatMoney(Number((it.price * it.quantity).toFixed(2)))}`,
      )
      .join('\n');

    const textLines = [
      eventType === 'payment_proof'
        ? `COMPROBANTE DE PAGO RECIBIDO — BODEGA EXPRESS`
        : `NUEVO PEDIDO RECIBIDO — BODEGA EXPRESS`,
      ``,
      `Pedido: #${orderCode}`,
      `Local: ${storeName}`,
      `Cliente: ${customerName}`,
      customerPhone ? `Teléfono / WhatsApp: ${customerPhone}` : '',
      customerSector ? `Sector: ${customerSector}` : '',
      customerAddress ? `Dirección: ${customerAddress}` : '',
      customerCoords ? `GPS: https://maps.google.com/?q=${encodeURIComponent(customerCoords)}` : '',
      paymentMethod ? `Método de pago: ${paymentMethod}` : '',
      paymentReference ? `Referencia de pago: ${paymentReference}` : '',
      hasReceiptCapture ? `Capture adjunto: Sí (ver en Flota Moto)` : '',
      customerNotes ? `Notas: ${customerNotes}` : '',
      ``,
      itemLinesText ? `Productos:\n${itemLinesText}\n` : '',
      `Subtotal productos: ${formatMoney(itemsSubtotal)}`,
      deliveryFee > 0
        ? `Envío asignado: ${formatMoney(deliveryFee)}`
        : `Envío: Pendiente por cotizar ($1 - $5)`,
      `Total: ${formatMoney(totalAmount)}`,
      appUrl ? `\nAbrir panel Flota Moto: ${appUrl}` : '',
    ]
      .filter(Boolean)
      .join('\n');

    const itemsHtml = safeItems
      .map(
        (it) => `
        <tr>
          <td style="padding:6px 0;border-bottom:1px solid #e0f2fe;color:#0b2545;">
            <strong>${escapeHtml(formatQtyLabel(it.quantity, it.unit))}</strong> ${escapeHtml(it.name)}
            ${Number.isInteger(it.quantity) && it.unit ? `<span style="color:#64748b;">(${escapeHtml(it.unit)})</span>` : ''}
          </td>
          <td style="padding:6px 0;border-bottom:1px solid #e0f2fe;text-align:right;font-family:monospace;color:#0b2545;">
            ${escapeHtml(formatMoney(Number((it.price * it.quantity).toFixed(2))))}
          </td>
        </tr>`,
      )
      .join('');

    const html = `
      <div style="font-family:Arial,Helvetica,sans-serif;background:#f4f9fd;padding:24px;color:#0b2545;">
        <div style="max-width:560px;margin:0 auto;background:#ffffff;border:1px solid #bae6fd;border-radius:14px;overflow:hidden;">
          <div style="background:linear-gradient(135deg,#0369a1,#06b6d4);padding:18px 24px;color:#ffffff;">
            <div style="font-size:12px;letter-spacing:0.06em;text-transform:uppercase;opacity:0.9;">BODEGA EXPRESS</div>
            <h1 style="margin:6px 0 0;font-size:20px;">
              ${eventType === 'payment_proof' ? 'Comprobante de pago recibido' : '¡Nuevo pedido recibido!'} #${escapeHtml(orderCode)}
            </h1>
          </div>
          <div style="padding:20px 24px;font-size:14px;line-height:1.5;">
            <p style="margin:0 0 12px;"><strong>Local:</strong> ${escapeHtml(storeName)}</p>
            <p style="margin:0 0 6px;"><strong>Cliente:</strong> ${escapeHtml(customerName)}</p>
            ${customerPhone ? `<p style="margin:0 0 6px;"><strong>WhatsApp / Tel:</strong> ${escapeHtml(customerPhone)}</p>` : ''}
            ${customerSector ? `<p style="margin:0 0 6px;"><strong>Sector:</strong> ${escapeHtml(customerSector)}</p>` : ''}
            ${customerAddress ? `<p style="margin:0 0 6px;"><strong>Dirección:</strong> ${escapeHtml(customerAddress)}</p>` : ''}
            ${
              customerCoords
                ? `<p style="margin:0 0 6px;"><strong>GPS:</strong> <a href="https://maps.google.com/?q=${encodeURIComponent(customerCoords)}" style="color:#0369a1;">Abrir ubicación en mapa</a></p>`
                : ''
            }
            ${paymentMethod ? `<p style="margin:0 0 6px;"><strong>Método de pago:</strong> ${escapeHtml(paymentMethod)}</p>` : ''}
            ${paymentReference ? `<p style="margin:0 0 6px;color:#0f766e;"><strong>Referencia:</strong> ${escapeHtml(paymentReference)}</p>` : ''}
            ${hasReceiptCapture ? `<p style="margin:0 0 6px;color:#0f766e;"><strong>Capture adjunto:</strong> Sí (visible en Flota Moto)</p>` : ''}
            ${customerNotes ? `<p style="margin:10px 0 0;padding:10px;background:#fefce8;border:1px solid #fde68a;border-radius:8px;"><strong>Notas:</strong> ${escapeHtml(customerNotes)}</p>` : ''}

            ${
              itemsHtml
                ? `<table style="width:100%;border-collapse:collapse;margin-top:16px;font-size:13px;">${itemsHtml}</table>`
                : ''
            }

            <div style="margin-top:16px;padding:12px 14px;background:#f0f9ff;border:1px solid #bae6fd;border-radius:10px;">
              <div style="display:flex;justify-content:space-between;">
                <span>Subtotal productos: <strong>${escapeHtml(formatMoney(itemsSubtotal))}</strong></span>
              </div>
              <div style="margin-top:4px;">
                <span>Envío: <strong>${deliveryFee > 0 ? escapeHtml(formatMoney(deliveryFee)) : 'Pendiente por asignar ($1 - $5)'}</strong></span>
              </div>
              <div style="margin-top:6px;font-size:16px;color:#0369a1;">
                <strong>Total: ${escapeHtml(formatMoney(totalAmount))}</strong>
              </div>
            </div>

            ${
              appUrl
                ? `<div style="margin-top:20px;text-align:center;">
                    <a href="${escapeHtml(appUrl)}" style="display:inline-block;padding:10px 20px;background:#0369a1;color:#ffffff;text-decoration:none;border-radius:8px;font-weight:bold;">
                      Abrir Flota Moto
                    </a>
                  </div>`
                : ''
            }
          </div>
        </div>
      </div>
    `;

    const telegramItemsText = safeItems
      .map(
        (it) =>
          `• <b>${escapeHtml(formatQtyLabel(it.quantity, it.unit))}</b> ${escapeHtml(it.name)}${Number.isInteger(it.quantity) && it.unit ? ` (${escapeHtml(it.unit)})` : ''} — ${escapeHtml(formatMoney(Number((it.price * it.quantity).toFixed(2))))}`,
      )
      .join('\n');

    const telegramHtml = [
      eventType === 'payment_proof'
        ? `🧾 <b>COMPROBANTE DE PAGO #${escapeHtml(orderCode)}</b>`
        : `🛵 <b>NUEVO PEDIDO #${escapeHtml(orderCode)}</b>`,
      `🏪 <b>Local:</b> ${escapeHtml(storeName)}`,
      `👤 <b>Cliente:</b> ${escapeHtml(customerName)}`,
      customerPhone ? `📱 <b>WhatsApp:</b> ${escapeHtml(customerPhone)}` : '',
      customerSector ? `📍 <b>Sector:</b> ${escapeHtml(customerSector)}` : '',
      customerAddress ? `🏠 <b>Dirección:</b> ${escapeHtml(customerAddress)}` : '',
      customerCoords
        ? `🗺️ <a href="https://maps.google.com/?q=${encodeURIComponent(customerCoords)}">Abrir GPS en mapa</a>`
        : '',
      paymentMethod ? `💳 <b>Pago:</b> ${escapeHtml(paymentMethod)}` : '',
      paymentReference ? `🔖 <b>Referencia:</b> <code>${escapeHtml(paymentReference)}</code>` : '',
      hasReceiptCapture ? `📸 <b>Capture adjunto:</b> Sí (ver en Flota Moto)` : '',
      customerNotes ? `📝 <b>Notas:</b> ${escapeHtml(customerNotes)}` : '',
      telegramItemsText ? `\n<b>Productos:</b>\n${telegramItemsText}` : '',
      `\n<b>Subtotal:</b> ${escapeHtml(formatMoney(itemsSubtotal))}`,
      deliveryFee > 0
        ? `<b>Envío:</b> ${escapeHtml(formatMoney(deliveryFee))}`
        : `<b>Envío:</b> Pendiente por cotizar ($1 - $5)`,
      `<b>Total:</b> ${escapeHtml(formatMoney(totalAmount))}`,
      appUrl ? `\n<a href="${escapeHtml(appUrl)}">Abrir Flota Moto</a>` : '',
    ]
      .filter(Boolean)
      .join('\n');

    try {
      const [emailResult, telegramResult] = await Promise.allSettled([
        sendEmailNotification({
          to: recipientEmail,
          subject,
          text: textLines,
          html,
        }),
        sendTelegramNotification(telegramHtml),
      ]);

      res.status(200).json({
        ok: true,
        email:
          emailResult.status === 'fulfilled'
            ? emailResult.value
            : { sent: false, reason: 'send_failed' },
        telegram:
          telegramResult.status === 'fulfilled'
            ? telegramResult.value
            : { sent: false, reason: 'send_failed' },
      });
    } catch (err) {
      console.error('Failed to send order notifications:', err);
      res.status(200).json({ ok: true, sent: false, reason: 'send_failed' });
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        ws: { server: httpServer },
        hmr: process.env.DISABLE_HMR === 'true' ? false : { server: httpServer },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (req: Request, res: Response) => {
      if (req.path.startsWith('/api/')) {
        res.status(404).json({ error: 'Not found' });
        return;
      }
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`BODEGA EXPRESS server listening on port ${PORT}`);
  });
}

void startServer();
