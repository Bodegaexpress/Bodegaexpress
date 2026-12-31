export interface PagoMovilDetails {
  bank: string;
  phone: string;
  idDoc: string;
  holder: string;
  extra: string;
}

export interface PaymentFieldRow {
  id: string;
  label: string;
  value: string;
  copyValue: string;
  mono?: boolean;
}

export const VE_BANKS: { code: string; name: string }[] = [
  { code: '0102', name: 'Banco de Venezuela' },
  { code: '0134', name: 'Banesco' },
  { code: '0105', name: 'Banco Mercantil' },
  { code: '0108', name: 'BBVA Provincial' },
  { code: '0172', name: 'Bancamiga' },
  { code: '0191', name: 'BNC (Nacional de Crédito)' },
  { code: '0114', name: 'Bancaribe' },
  { code: '0104', name: 'Venezolano de Crédito' },
  { code: '0151', name: 'BFC Banco Fondo Común' },
  { code: '0163', name: 'Banco del Tesoro' },
  { code: '0174', name: 'Banplus' },
  { code: '0175', name: 'Banco Bicentenario' },
  { code: '0115', name: 'Banco Exterior' },
  { code: '0138', name: 'Banco Plaza' },
  { code: '0156', name: '100% Banco' },
  { code: '0168', name: 'Bancrecer' },
  { code: '0171', name: 'Banco Activo' },
  { code: '0177', name: 'Banfanb' },
];

/**
 * Normalizes line endings and collapses excess spaces inside each line
 * while intentionally preserving user-entered line breaks (\n).
 */
export function sanitizeMultilineText(value: string, maxLen: number): string {
  return value
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) => line.replace(/[ \t]+/g, ' ').trim())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, maxLen);
}

export function extractBankCode(bankText: string): string {
  const match = bankText.match(/\b(0\d{3})\b/);
  return match ? match[1] : '';
}

export function extractBankDisplayName(bankText: string): string {
  return bankText
    .replace(/\b0\d{3}\b/, '')
    .replace(/^[\s\-·:/|]+/, '')
    .trim();
}

export function hasPagoMovilData(d: PagoMovilDetails): boolean {
  return Boolean(d.bank || d.phone || d.idDoc || d.holder || d.extra);
}

/**
 * Serializes structured Pago Móvil fields into a clean newline-separated string
 * compatible with the existing operatorConfig.pagoMovil field (<= maxLen).
 */
export function formatPagoMovilString(
  details: PagoMovilDetails,
  maxLen = 240,
): string {
  const lines: string[] = [];
  const clean = (s: string) => s.replace(/\r?\n/g, ' ').replace(/\s+/g, ' ').trim();

  const bank = clean(details.bank);
  const phone = clean(details.phone);
  const idDoc = clean(details.idDoc);
  const holder = clean(details.holder);
  const extra = clean(details.extra);

  if (bank) lines.push(`Banco: ${bank}`);
  if (phone) lines.push(`Teléfono: ${phone}`);
  if (idDoc) lines.push(`Cédula/RIF: ${idDoc}`);
  if (holder) lines.push(`Titular: ${holder}`);
  if (extra) lines.push(extra);

  return lines.join('\n').slice(0, maxLen);
}

function classifyLegacySegment(
  segment: string,
  target: PagoMovilDetails,
): boolean {
  const s = segment.trim();
  if (!s) return true;

  const lower = s.toLowerCase();

  // Explicit labeled prefixes
  const bankMatch = s.match(/^(?:banco|bank|bco)\s*[:\-]?\s*(.+)$/i);
  if (bankMatch && !target.bank) {
    target.bank = bankMatch[1].trim();
    return true;
  }

  const phoneMatch = s.match(/^(?:tel[eé]fono|tlf|tel|cel|celular|nro|n[uú]mero)\s*[:\-]?\s*(.+)$/i);
  if (phoneMatch && !target.phone) {
    target.phone = phoneMatch[1].trim();
    return true;
  }

  const idMatch = s.match(/^(?:c[eé]dula\s*\/\s*rif|c[eé]dula|rif|c\.?i\.?|doc|documento|dni)\s*[:\-]?\s*(.+)$/i);
  if (idMatch && !target.idDoc) {
    target.idDoc = idMatch[1].trim();
    return true;
  }

  const holderMatch = s.match(/^(?:titular|nombre|beneficiario|a\s+nombre\s+de)\s*[:\-]?\s*(.+)$/i);
  if (holderMatch && !target.holder) {
    target.holder = holderMatch[1].trim();
    return true;
  }

  // Heuristic matches for unlabeled legacy values
  if (!target.phone && /^(?:\+?58[\s\-]?)?0?(?:412|414|424|416|426)[\s\-]?\d{3}[\s\-]?\d{4}$/.test(s)) {
    target.phone = s;
    return true;
  }

  if (!target.idDoc && /^[VEJGPvejgp][\s\-.]?\d{1,2}\.?\d{3}\.?\d{3}(?:[\-\s]?\d)?$/.test(s)) {
    target.idDoc = s.toUpperCase();
    return true;
  }

  if (
    !target.bank &&
    (VE_BANKS.some(
      (b) =>
        lower.includes(b.code) ||
        lower.includes(b.name.toLowerCase()) ||
        (b.code === '0108' && lower.includes('provincial')) ||
        (b.code === '0105' && lower.includes('mercantil')) ||
        (b.code === '0191' && lower.includes('bnc')) ||
        (b.code === '0151' && lower.includes('bfc')) ||
        (b.code === '0163' && lower.includes('tesoro')) ||
        (b.code === '0175' && lower.includes('bicentenario')) ||
        (b.code === '0115' && lower.includes('exterior')) ||
        (b.code === '0138' && lower.includes('plaza')) ||
        (b.code === '0102' && lower.includes('bdv')),
    ) ||
      /^0\d{3}\b/.test(s))
  ) {
    target.bank = s;
    return true;
  }

  return false;
}

/**
 * Parses either structured multi-line Pago Móvil strings or legacy single-line
 * strings separated by "·", "|", "/", or newlines.
 */
export function parsePagoMovil(raw: string): PagoMovilDetails {
  const result: PagoMovilDetails = {
    bank: '',
    phone: '',
    idDoc: '',
    holder: '',
    extra: '',
  };

  if (!raw || !raw.trim()) return result;

  // Split by newlines first; if only one line, also split by common separators
  const hasNewlines = raw.includes('\n');
  const rawSegments = hasNewlines
    ? raw.split(/\r?\n/)
    : raw.split(/\s*[·|]\s*|\s+\/\s+/);

  const leftovers: string[] = [];

  for (const seg of rawSegments) {
    const trimmed = seg.trim();
    if (!trimmed) continue;
    // Also tolerate " · " inside a line if user pasted inline details
    if (hasNewlines && (trimmed.includes('·') || trimmed.includes('|'))) {
      const subParts = trimmed.split(/\s*[·|]\s*/);
      for (const sub of subParts) {
        if (!classifyLegacySegment(sub, result)) {
          leftovers.push(sub.trim());
        }
      }
      continue;
    }

    if (!classifyLegacySegment(trimmed, result)) {
      leftovers.push(trimmed);
    }
  }

  if (leftovers.length > 0) {
    result.extra = leftovers.join(' · ');
  }

  return result;
}

export function buildPagoMovilRows(details: PagoMovilDetails): PaymentFieldRow[] {
  const rows: PaymentFieldRow[] = [];

  if (details.bank) {
    const code = extractBankCode(details.bank);
    rows.push({
      id: 'bank',
      label: 'Banco',
      value: details.bank,
      copyValue: code || details.bank,
      mono: Boolean(code),
    });
  }

  if (details.phone) {
    const cleanPhone = details.phone.replace(/[\s\-()]/g, '');
    rows.push({
      id: 'phone',
      label: 'Teléfono',
      value: details.phone,
      copyValue: cleanPhone || details.phone,
      mono: true,
    });
  }

  if (details.idDoc) {
    const cleanDoc = details.idDoc.replace(/[\s.]/g, '');
    rows.push({
      id: 'idDoc',
      label: 'Cédula / RIF',
      value: details.idDoc,
      copyValue: cleanDoc || details.idDoc,
      mono: true,
    });
  }

  if (details.holder) {
    rows.push({
      id: 'holder',
      label: 'Titular',
      value: details.holder,
      copyValue: details.holder,
      mono: false,
    });
  }

  if (details.extra) {
    rows.push({
      id: 'extra',
      label: 'Nota',
      value: details.extra,
      copyValue: details.extra,
      mono: false,
    });
  }

  return rows;
}

export function buildPagoMovilCopyAll(
  details: PagoMovilDetails,
  amountBsPlain?: string,
): string {
  const lines: string[] = [];
  if (details.bank) lines.push(`Banco: ${details.bank}`);
  if (details.phone) lines.push(`Teléfono: ${details.phone}`);
  if (details.idDoc) lines.push(`Cédula/RIF: ${details.idDoc}`);
  if (details.holder) lines.push(`Titular: ${details.holder}`);
  if (details.extra) lines.push(details.extra);
  if (amountBsPlain) lines.push(`Monto: Bs. ${amountBsPlain}`);
  return lines.join('\n');
}

/**
 * Splits Transferencia, Zelle, or Binance strings into clean labeled rows
 * preserving explicit line breaks and separating "Etiqueta: valor" pairs.
 */
export function parseGenericPaymentLines(raw: string): PaymentFieldRow[] {
  if (!raw || !raw.trim()) return [];
  const hasNewlines = raw.includes('\n');
  const parts = hasNewlines
    ? raw.split(/\r?\n/)
    : raw.split(/\s*[·|]\s*/);

  const rows: PaymentFieldRow[] = [];
  parts.forEach((part, idx) => {
    const trimmed = part.trim();
    if (!trimmed) return;
    const colonIdx = trimmed.indexOf(':');
    if (colonIdx > 0 && colonIdx <= 20) {
      const label = trimmed.slice(0, colonIdx).trim();
      const val = trimmed.slice(colonIdx + 1).trim();
      if (val) {
        rows.push({
          id: `line-${idx}`,
          label,
          value: val,
          copyValue: val,
          mono: /\d{4,}/.test(val) || val.includes('@'),
        });
        return;
      }
    }
    rows.push({
      id: `line-${idx}`,
      label: `Dato ${rows.length + 1}`,
      value: trimmed,
      copyValue: trimmed,
      mono: /\d{4,}/.test(trimmed) || trimmed.includes('@'),
    });
  });

  return rows;
}
