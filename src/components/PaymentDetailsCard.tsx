import { useState } from 'react';
import { Building2, Check, Copy, Smartphone, Wallet } from 'lucide-react';
import { formatBs, formatBsPlain } from '../lib/bcvRate';
import {
  buildPagoMovilCopyAll,
  buildPagoMovilRows,
  extractBankCode,
  extractBankDisplayName,
  hasPagoMovilData,
  parseGenericPaymentLines,
  parsePagoMovil,
  type PagoMovilDetails,
  type PaymentFieldRow,
} from '../lib/paymentDetails';
import {
  formatMoney,
  PAYMENT_METHOD_LABELS,
  type PaymentMethod,
} from '../types';

interface PaymentDetailsCardProps {
  method: PaymentMethod;
  rawDetail?: string;
  pagoMovilOverride?: PagoMovilDetails;
  totalAmountUsd?: number;
  bcvRate?: number | null;
  preview?: boolean;
}

export function PaymentDetailsCard({
  method,
  rawDetail = '',
  pagoMovilOverride,
  totalAmountUsd,
  bcvRate,
  preview = false,
}: PaymentDetailsCardProps) {
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const handleCopy = async (id: string, value: string) => {
    if (!value) return;
    try {
      await navigator.clipboard.writeText(value);
    } catch {
      // Clipboard may be blocked in restricted iframe contexts
    }
    setCopiedId(id);
    window.setTimeout(() => {
      setCopiedId((curr) => (curr === id ? null : curr));
    }, 1800);
  };

  const isPagoMovil = method === 'pago_movil';
  const pmDetails = isPagoMovil
    ? pagoMovilOverride || parsePagoMovil(rawDetail)
    : null;

  const rows: PaymentFieldRow[] = isPagoMovil
    ? pmDetails
      ? buildPagoMovilRows(pmDetails)
      : []
    : parseGenericPaymentLines(rawDetail);

  const hasContent = isPagoMovil
    ? Boolean(pmDetails && hasPagoMovilData(pmDetails))
    : rows.length > 0;

  if (!hasContent) {
    return null;
  }

  const bankCode = pmDetails ? extractBankCode(pmDetails.bank) : '';
  const bankName = pmDetails ? extractBankDisplayName(pmDetails.bank) : '';
  const showBsAmount =
    typeof totalAmountUsd === 'number' &&
    totalAmountUsd > 0 &&
    typeof bcvRate === 'number' &&
    bcvRate > 0;
  const amountBsPlain =
    showBsAmount && typeof totalAmountUsd === 'number' && typeof bcvRate === 'number'
      ? formatBsPlain(totalAmountUsd, bcvRate)
      : undefined;

  const copyAllPayload = isPagoMovil && pmDetails
    ? buildPagoMovilCopyAll(pmDetails, amountBsPlain)
    : [
        ...rows.map((r) => (r.label.startsWith('Dato ') ? r.value : `${r.label}: ${r.value}`)),
        ...(amountBsPlain ? [`Monto: Bs. ${amountBsPlain}`] : []),
      ].join('\n');

  const MethodIcon = isPagoMovil
    ? Smartphone
    : method === 'transferencia'
      ? Building2
      : Wallet;

  return (
    <div className="rounded-2xl bg-[#131642] text-white overflow-hidden shadow-md shadow-[#131642]/15">
      {/* Accent bar matching brand 60-30-10 */}
      <div className="h-1 w-full bx-volt-strip" aria-hidden="true" />

      {/* Header */}
      <div className="px-4 sm:px-5 py-3.5 flex items-center justify-between gap-3 border-b border-white/10">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-9 h-9 rounded-xl bg-white/10 flex items-center justify-center shrink-0">
            <MethodIcon className="w-4.5 h-4.5 text-[#C6FF00]" />
          </div>
          <div className="min-w-0">
            <p className="font-display text-sm sm:text-base font-bold leading-tight text-white truncate">
              {PAYMENT_METHOD_LABELS[method]}
            </p>
            <p className="text-[11px] text-[#D6CEFF] truncate">
              {isPagoMovil && (bankName || bankCode)
                ? [bankName, bankCode].filter(Boolean).join(' · ')
                : 'Tocá cada dato para copiarlo al instante'}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => void handleCopy('all', copyAllPayload)}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-xs font-semibold text-white transition-all duration-150 active:scale-[0.97] whitespace-nowrap shrink-0 min-h-[34px]"
        >
          {copiedId === 'all' ? (
            <>
              <Check className="w-3.5 h-3.5 text-[#C6FF00]" />
              Copiado
            </>
          ) : (
            <>
              <Copy className="w-3.5 h-3.5 text-[#C6FF00]" />
              Copiar todo
            </>
          )}
        </button>
      </div>

      {/* Individual structured 1-tap copy rows */}
      <div className="divide-y divide-white/10 px-4 sm:px-5">
        {rows.map((row) => {
          const isCopied = copiedId === row.id;
          return (
            <div
              key={row.id}
              className="py-3 flex items-center justify-between gap-3"
            >
              <div className="min-w-0">
                <span className="block text-[11px] text-[#C4B5FD] leading-snug">
                  {row.label}
                </span>
                <span
                  className={`block text-sm sm:text-[15px] font-semibold text-white break-words leading-snug ${
                    row.mono ? 'font-mono tabular-nums tracking-tight' : ''
                  }`}
                >
                  {row.value}
                </span>
              </div>

              <button
                type="button"
                onClick={() => void handleCopy(row.id, row.copyValue)}
                aria-label={`Copiar ${row.label}`}
                className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-bold transition-all duration-150 active:scale-[0.96] whitespace-nowrap shrink-0 min-h-[36px] ${
                  isCopied
                    ? 'bg-[#C6FF00] text-[#131642]'
                    : 'bg-white/10 hover:bg-white/18 text-[#EDE7FF]'
                }`}
              >
                {isCopied ? (
                  <>
                    <Check className="w-3.5 h-3.5" />
                    Copiado
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5 text-[#C6FF00]" />
                    Copiar
                  </>
                )}
              </button>
            </div>
          );
        })}
      </div>

      {/* Highlighted amount strip */}
      {typeof totalAmountUsd === 'number' && totalAmountUsd > 0 && (
        <div className="px-4 sm:px-5 py-3.5 bg-[#0D1033] border-t border-white/10 flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <span className="block text-[11px] text-[#C4B5FD]">
              {showBsAmount ? 'Monto exacto en Bolívares (BCV)' : 'Total a pagar'}
            </span>
            <div className="flex items-baseline gap-2.5 flex-wrap">
              {showBsAmount && typeof bcvRate === 'number' ? (
                <>
                  <span className="font-mono text-lg sm:text-xl font-extrabold text-[#C6FF00] tabular-nums">
                    {formatBs(totalAmountUsd, bcvRate)}
                  </span>
                  <span className="font-mono text-xs text-[#D6CEFF] tabular-nums">
                    ({formatMoney(totalAmountUsd)})
                  </span>
                </>
              ) : (
                <span className="font-mono text-lg sm:text-xl font-extrabold text-[#C6FF00] tabular-nums">
                  {formatMoney(totalAmountUsd)}
                </span>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {showBsAmount && amountBsPlain && (
              <button
                type="button"
                onClick={() => void handleCopy('amount-bs', amountBsPlain)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#C6FF00] hover:bg-[#D7FF47] text-[#131642] text-xs font-extrabold transition-all duration-150 active:scale-[0.96] whitespace-nowrap min-h-[38px]"
              >
                {copiedId === 'amount-bs' ? (
                  <>
                    <Check className="w-3.5 h-3.5" />
                    Bs. copiado
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    Copiar Bs.
                  </>
                )}
              </button>
            )}
            <button
              type="button"
              onClick={() => void handleCopy('amount-usd', String(totalAmountUsd))}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-white/10 hover:bg-white/20 text-white text-xs font-semibold transition-all duration-150 active:scale-[0.96] whitespace-nowrap min-h-[38px]"
            >
              {copiedId === 'amount-usd' ? (
                <>
                  <Check className="w-3.5 h-3.5 text-[#C6FF00]" />
                  USD copiado
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5 text-[#C6FF00]" />
                  Copiar USD
                </>
              )}
            </button>
          </div>
        </div>
      )}

      {/* Subtle 3-step micro-guide */}
      {!preview && (
        <div className="px-4 sm:px-5 py-2.5 bg-white/[0.04] border-t border-white/10 text-[11px] text-[#D6CEFF] flex flex-wrap items-center justify-center gap-x-2 gap-y-1">
          <span>1. Copiá cada dato</span>
          <span aria-hidden="true" className="text-[#C6FF00]">·</span>
          <span>2. Pagá desde tu banco</span>
          <span aria-hidden="true" className="text-[#C6FF00]">·</span>
          <span>3. Subí el capture abajo</span>
        </div>
      )}
    </div>
  );
}
