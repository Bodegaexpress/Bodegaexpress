import { useState } from 'react';
import { type User } from 'firebase/auth';
import { doc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import {
  ArrowLeft,
  Bike,
  Camera,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  ExternalLink,
  Lock,
  LogIn,
  MapPin,
  MessageCircle,
  Package,
  Receipt,
  RefreshCw,
  Wallet,
  X,
  XCircle,
} from 'lucide-react';
import {
  formatBcvDate,
  formatBcvRate,
  formatBs,
  formatBsPlain,
  useBcvRate,
} from '../lib/bcvRate';
import { compressImageFileToDataUrl } from '../lib/imageUpload';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { buildWhatsAppAdminCoordUrl, notifyAdminOrderByEmail } from '../lib/notifications';
import { calculateLinePrice, formatOrderItemQty } from '../lib/weightPricing';
import {
  BLUEPRINT_LIMITS,
  formatMoney,
  formatTimestamp,
  ORDER_STATUS_META,
  PAYMENT_METHOD_LABELS,
  sanitizeText,
  type OperatorConfig,
  type Order,
  type OrderStatus,
  type PaymentMethod,
} from '../types';
import { type AuthModalMode } from './AuthModal';
import { EmailVerificationNotice } from './EmailVerificationNotice';
import { OrderLocationChat } from './OrderLocationChat';

interface CustomerOrdersViewProps {
  user: User | null;
  orders: Order[];
  loading: boolean;
  justPlacedOrderCode: string | null;
  operatorConfig: OperatorConfig | null;
  onOpenAuth: (mode: AuthModalMode) => void;
  onSignInGoogle: () => Promise<void>;
  onRefreshVerification: () => Promise<void>;
  onGoBack?: () => void;
  onExploreStores: () => void;
}

const PROGRESS_STEPS: { status: OrderStatus; label: string }[] = [
  { status: 'quoting', label: 'Por cotizar' },
  { status: 'new', label: 'Tarifa lista' },
  { status: 'preparing', label: 'Preparando' },
  { status: 'ready', label: 'Listo' },
  { status: 'on_the_way', label: 'En moto' },
  { status: 'delivered', label: 'Entregado' },
];

const PAYMENT_REF_DRAFTS_KEY = 'bx_payment_ref_drafts_v1';

function readPaymentRefDrafts(): Record<string, string> {
  try {
    const raw = localStorage.getItem(PAYMENT_REF_DRAFTS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, string>) : {};
  } catch {
    return {};
  }
}

export function CustomerOrdersView({
  user,
  orders,
  loading,
  justPlacedOrderCode,
  operatorConfig,
  onOpenAuth,
  onSignInGoogle,
  onRefreshVerification,
  onGoBack,
  onExploreStores,
}: CustomerOrdersViewProps) {
  const [cancellingId, setCancellingId] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [refInputs, setRefInputs] = useState<Record<string, string>>(() => readPaymentRefDrafts());
  const [captureInputs, setCaptureInputs] = useState<Record<string, string>>({});
  const [proofErrors, setProofErrors] = useState<Record<string, string>>({});
  const [savingProofId, setSavingProofId] = useState<string | null>(null);
  const [proofSavedId, setProofSavedId] = useState<string | null>(null);
  const [lightboxPhoto, setLightboxPhoto] = useState<string | null>(null);
  const [googleSigningIn, setGoogleSigningIn] = useState(false);
  const [googleError, setGoogleError] = useState('');
  const { bcvInfo, bcvRate, bcvLoading, refreshBcv } = useBcvRate();

  // Show only active/in-progress orders (hide completed or cancelled history to keep it simple)
  const activeOrders = orders.filter(
    (o) => o.status !== 'delivered' && o.status !== 'cancelled',
  );

  const updateRefInput = (orderId: string, value: string) => {
    setRefInputs((prev) => {
      const next = { ...prev, [orderId]: value };
      try {
        localStorage.setItem(PAYMENT_REF_DRAFTS_KEY, JSON.stringify(next));
      } catch {
        // Ignore storage errors
      }
      return next;
    });
  };

  const handleCopyAccount = async (key: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 2200);
    } catch {
      // Clipboard blocked in restricted iframe
    }
  };

  const getAccountDetail = (method: PaymentMethod): string => {
    if (!operatorConfig) return '';
    if (method === 'pago_movil') return operatorConfig.pagoMovil;
    if (method === 'transferencia') return operatorConfig.transferencia;
    if (method === 'zelle') return operatorConfig.zelle;
    if (method === 'binance') return operatorConfig.binance;
    return '';
  };

  const handleProofCaptureUpload = async (orderId: string, file?: File) => {
    if (!file) return;
    setProofErrors((prev) => ({ ...prev, [orderId]: '' }));
    try {
      const compressed = await compressImageFileToDataUrl(file);
      setCaptureInputs((prev) => ({ ...prev, [orderId]: compressed }));
    } catch (err) {
      setProofErrors((prev) => ({
        ...prev,
        [orderId]: err instanceof Error ? err.message : 'No se pudo procesar la imagen del capture.',
      }));
    }
  };

  const handleSubmitPaymentProof = async (order: Order) => {
    if (!user) return;
    const rawRef = refInputs[order.id] ?? order.paymentReference ?? '';
    const cleanRef = sanitizeText(rawRef, BLUEPRINT_LIMITS.PAYMENT_REF_MAX);
    const capture = captureInputs[order.id] ?? order.paymentReceiptPhoto ?? '';

    if (cleanRef.length < 2 && capture.length < 20) {
      setProofErrors((prev) => ({
        ...prev,
        [order.id]: 'Escribí el número de referencia (mín. 2 caracteres) o subí el capture del comprobante.',
      }));
      return;
    }

    setProofErrors((prev) => ({ ...prev, [order.id]: '' }));
    setSavingProofId(order.id);
    try {
      await updateDoc(doc(db, 'orders', order.id), {
        paymentReference: cleanRef,
        paymentReceiptPhoto: capture,
        updatedAt: serverTimestamp(),
      });

      const msgId = `msg_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      const summaryText =
        cleanRef && capture
          ? `Comprobante enviado (${PAYMENT_METHOD_LABELS[order.paymentMethod]}) · Ref: ${cleanRef}`
          : capture
            ? `Capture del comprobante enviado (${PAYMENT_METHOD_LABELS[order.paymentMethod]})`
            : `Referencia de pago enviada (${PAYMENT_METHOD_LABELS[order.paymentMethod]}): ${cleanRef}`;

      await setDoc(doc(db, 'orders', order.id, 'messages', msgId), {
        orderId: order.id,
        customerId: order.customerId,
        senderId: user.uid,
        senderName: sanitizeText(user.displayName || order.customerName, BLUEPRINT_LIMITS.NAME_MAX) || 'Cliente',
        senderRole: 'customer',
        text: summaryText,
        ...(cleanRef ? { paymentReference: cleanRef } : {}),
        ...(capture.length >= 20 ? { attachmentPhoto: capture } : {}),
        createdAt: serverTimestamp(),
      });

      try {
        const idToken = await user.getIdToken();
        void notifyAdminOrderByEmail(idToken, {
          eventType: 'payment_proof',
          orderCode: order.orderCode,
          storeName: order.storeName,
          customerName: order.customerName,
          customerPhone: order.customerPhone,
          customerSector: order.customerSector,
          customerAddress: order.customerAddress,
          customerCoords: order.customerCoords,
          customerNotes: order.customerNotes,
          paymentMethod: PAYMENT_METHOD_LABELS[order.paymentMethod] || order.paymentMethod,
          paymentReference: cleanRef,
          hasReceiptCapture: capture.length >= 20,
          itemsSubtotal: order.itemsSubtotal,
          deliveryFee: order.deliveryFee,
          totalAmount: order.totalAmount,
          items: order.items,
        });
      } catch {
        // Non-blocking notification
      }

      setRefInputs((prev) => {
        const next = { ...prev };
        delete next[order.id];
        try {
          localStorage.setItem(PAYMENT_REF_DRAFTS_KEY, JSON.stringify(next));
        } catch {
          // Ignore storage errors
        }
        return next;
      });
      setCaptureInputs((prev) => {
        const next = { ...prev };
        delete next[order.id];
        return next;
      });
      setProofSavedId(order.id);
      setTimeout(() => setProofSavedId((curr) => (curr === order.id ? null : curr)), 3000);
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.UPDATE, `orders/${order.id}`);
      } catch {
        // Structured error already logged by handleFirestoreError
      }
      setProofErrors((prev) => ({
        ...prev,
        [order.id]: 'No pudimos guardar el comprobante. Verificá tu conexión e intentá nuevamente.',
      }));
    } finally {
      setSavingProofId(null);
    }
  };

  const handleCancelOrder = async (order: Order) => {
    if (order.status !== 'quoting' && order.status !== 'new') return;
    setCancellingId(order.id);
    try {
      await updateDoc(doc(db, 'orders', order.id), {
        status: 'cancelled',
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `orders/${order.id}`);
    } finally {
      setCancellingId(null);
    }
  };

  const handleBack = onGoBack || onExploreStores;

  if (!user) {
    return (
      <div className="max-w-3xl mx-auto px-4 sm:px-6 py-10 sm:py-14 animate-bx-enter">
        <button
          type="button"
          onClick={handleBack}
          className="inline-flex items-center gap-2 text-sm font-semibold text-[#2D3282] hover:text-[#131642] transition-colors mb-4 py-1"
        >
          <ArrowLeft className="w-4 h-4" />
          Volver a las tiendas
        </button>
        <div className="bg-[#F7F4FF] border border-[#D6CCFF] rounded-2xl p-10 text-center shadow-sm shadow-[#131642]/5">
          <Package className="w-10 h-10 text-[#8B7CE8] mx-auto mb-3" />
          <h1 className="font-display text-2xl font-bold text-[#131642] mb-2">
            Seguimiento de tus pedidos
          </h1>
          <p className="text-sm text-[#43426F] max-w-md mx-auto mb-6">
            Ingresá con Google o con tu correo para compartir tu ubicación por chat, ver tu tarifa de envío asignada y seguir tu moto en vivo.
          </p>
          {googleError && (
            <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg p-3 max-w-md mx-auto mb-4 text-left leading-relaxed">
              {googleError}
            </p>
          )}
          <div className="flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              disabled={googleSigningIn}
              onClick={() => {
                setGoogleError('');
                setGoogleSigningIn(true);
                void onSignInGoogle()
                  .catch((err) => {
                    const code = (err as { code?: string })?.code;
                    const host = typeof window !== 'undefined' ? window.location.hostname : '';
                    if (code === 'auth/unauthorized-domain') {
                      setGoogleError(
                        `El dominio ${host || 'actual'} no está autorizado en Firebase Authentication → Settings → Authorized domains.`,
                      );
                    } else if (code === 'auth/popup-blocked') {
                      setGoogleError('El navegador bloqueó la ventana emergente de Google. Permití ventanas emergentes e intentá de nuevo.');
                    } else if (code === 'auth/popup-closed-by-user') {
                      setGoogleError('Se cerró la ventana de Google antes de completar el ingreso.');
                    } else {
                      setGoogleError(`No se pudo iniciar con Google${code ? ` (${code})` : ''}.`);
                    }
                  })
                  .finally(() => setGoogleSigningIn(false));
              }}
              className="inline-flex items-center gap-2 px-5 py-2.5 bx-gradient-brand bx-gradient-brand-hover text-white text-sm font-semibold rounded-lg transition-all disabled:opacity-60"
            >
              <LogIn className="w-4 h-4" />
              {googleSigningIn ? 'Conectando...' : 'Continuar con Google'}
            </button>
            <button
              onClick={() => onOpenAuth('register')}
              className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#EDE7FF] border border-[#C4B5FD] text-[#131642] text-sm font-semibold rounded-lg hover:bg-[#DDD5FF] transition-colors"
            >
              Registrarme con correo
            </button>
            <button
              onClick={() => onOpenAuth('login')}
              className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#131642] text-white text-sm font-medium rounded-lg hover:bg-[#131642] transition-colors"
            >
              Iniciar sesión
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (!user.emailVerified) {
    return (
      <div className="max-w-2xl mx-auto px-4 sm:px-6 py-10 sm:py-14">
        <button
          type="button"
          onClick={handleBack}
          className="inline-flex items-center gap-2 text-sm font-semibold text-[#2D3282] hover:text-[#131642] transition-colors mb-4 py-1"
        >
          <ArrowLeft className="w-4 h-4" />
          Volver a las tiendas
        </button>
        <EmailVerificationNotice
          user={user}
          onRefreshVerification={onRefreshVerification}
        />
      </div>
    );
  }

  return (
    <div className="max-w-5xl mx-auto px-3.5 sm:px-6 py-6 sm:py-8 pb-24 md:pb-8 animate-bx-enter">
      <div className="mb-3">
        <button
          type="button"
          onClick={handleBack}
          className="inline-flex items-center gap-2 text-sm font-semibold text-[#2D3282] hover:text-[#131642] transition-colors py-1.5 min-h-[40px]"
        >
          <ArrowLeft className="w-4 h-4" />
          Volver atrás
        </button>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-4 mb-6">
        <div>
          <h1 className="font-display text-2xl font-extrabold text-[#131642] tracking-tight">
            {activeOrders.length > 1 ? 'Pedidos en curso' : 'Mi pedido actual'}
          </h1>
          <p className="text-sm text-[#43426F] mt-1">
            Aquí ves únicamente tu pedido en curso: tarifa de envío ($1–$5), referencia de pago y chat en vivo.
          </p>
        </div>
        <button
          onClick={onExploreStores}
          className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-semibold text-[#1E225B] bg-[#F7F4FF] border border-[#C4B5FD] rounded-xl hover:bg-[#EDE7FF] transition-colors"
        >
          <ArrowLeft className="w-4 h-4" />
          Ver todas las tiendas
        </button>
      </div>

      {justPlacedOrderCode && activeOrders.length > 0 && (
        <div className="mb-6 bg-[#ECFCCB] border border-[#BEF264] rounded-xl p-4 flex flex-wrap items-center justify-between gap-3 text-[#1A2E05]">
          <div className="flex items-center gap-3 min-w-0 flex-1">
            <CheckCircle2 className="w-5 h-5 text-[#4D7C0F] shrink-0" />
            <div className="text-sm">
              <strong className="font-semibold">Pedido {justPlacedOrderCode} enviado.</strong>{' '}
              Usá el chat de abajo si querés dar más referencias de dónde estás ubicado mientras el administrador asigna tu tarifa de envío.
            </div>
          </div>
          <button
            type="button"
            onClick={handleBack}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-[#F7F4FF] border border-[#A3E635] text-[#131642] text-xs font-semibold rounded-lg hover:bg-[#D9F99D]/60 transition-colors shrink-0"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Volver a la tienda
          </button>
        </div>
      )}

      {loading ? (
        <div className="space-y-4">
          {[1, 2].map((i) => (
            <div key={i} className="bg-[#F7F4FF] border border-[#D6CCFF] rounded-xl p-6 animate-pulse space-y-3">
              <div className="h-4 w-40 bg-[#DDD5FF] rounded" />
              <div className="h-5 w-64 bg-[#DDD5FF] rounded" />
            </div>
          ))}
        </div>
      ) : activeOrders.length === 0 ? (
        <div className="bg-[#F7F4FF] border border-[#D6CCFF] rounded-2xl p-12 text-center shadow-xs">
          <Bike className="w-10 h-10 text-[#8B7CE8] mx-auto mb-3" />
          <h2 className="font-display text-lg font-semibold text-[#131642] mb-1">
            No tenés pedidos en curso
          </h2>
          <p className="text-sm text-[#43426F] mb-6">
            Cuando hagas un pedido, aquí mismo verás la tarifa de envío, la referencia de pago y el chat en vivo.
          </p>
          <button
            onClick={onExploreStores}
            className="px-5 py-2.5 bx-gradient-brand bx-gradient-brand-hover text-white text-sm font-semibold rounded-lg transition-all"
          >
            Explorar comercios
          </button>
        </div>
      ) : (
        <div className="space-y-5">
          {activeOrders.map((order) => {
            const meta = ORDER_STATUS_META[order.status];
            const activeStepIndex = PROGRESS_STEPS.findIndex((s) => s.status === order.status);
            const isQuoting = order.status === 'quoting';

            return (
              <div
                key={order.id}
                className="bg-[#F7F4FF] border border-[#D6CCFF] rounded-2xl overflow-hidden shadow-xs"
              >
                <div className="p-5 sm:p-6 border-b border-[#D6CCFF] flex flex-wrap items-center justify-between gap-4">
                  <div>
                    <div className="flex flex-wrap items-center gap-2 text-xs text-[#5B5988] mb-1">
                      <span className="font-mono font-semibold text-[#131642]">
                        #{order.orderCode}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{formatTimestamp(order.createdAt)}</span>
                      <span aria-hidden="true">·</span>
                      <span>
                        {PAYMENT_METHOD_LABELS[order.paymentMethod] || order.paymentMethod}
                      </span>
                    </div>
                    <h2 className="font-display text-lg font-bold text-[#131642]">
                      {order.storeName}
                    </h2>
                  </div>

                  <div className={`px-3 py-1.5 rounded-lg border text-xs font-semibold ${meta.toneClass}`}>
                    {meta.label}
                  </div>
                </div>

                {isQuoting && (
                  <div className="px-5 sm:px-6 py-3.5 bg-[#EDE7FF] border-b border-[#C4B5FD] flex flex-wrap items-center justify-between gap-3 text-xs text-[#131642]">
                    <span>
                      Tu pedido fue recibido. El administrador está revisando tu sector ({order.customerSector || 'informado'}) para sumarte la comisión de envío ($1–$5) y calcular tu total completo.
                    </span>
                    {operatorConfig?.adminWhatsapp && (
                      <a
                        href={buildWhatsAppAdminCoordUrl(operatorConfig.adminWhatsapp, order)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 bx-gradient-brand bx-gradient-brand-hover text-white font-semibold rounded-lg transition-all shrink-0"
                      >
                        <MessageCircle className="w-3.5 h-3.5" />
                        Acordar envío por WhatsApp
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    )}
                  </div>
                )}

                {/* Progress Stepper */}
                {order.status !== 'cancelled' && (
                  <div className="px-4 sm:px-6 py-3.5 sm:py-4 bg-[#EDE7FF]/40 border-b border-[#D6CCFF]">
                    <div className="grid grid-cols-3 sm:grid-cols-6 gap-2.5 sm:gap-2">
                      {PROGRESS_STEPS.map((step, idx) => {
                        const reached = activeStepIndex >= idx;
                        return (
                          <div key={step.status} className="flex flex-col gap-1.5">
                            <div
                              className={`h-1.5 rounded-full transition-colors ${
                                reached ? 'bx-gradient-brand' : 'bg-[#DDD5FF]'
                              }`}
                            />
                            <span
                              className={`text-[11px] font-medium truncate ${
                                reached ? 'text-[#131642] font-semibold' : 'text-slate-400'
                              }`}
                            >
                              {step.label}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                <div className="p-5 sm:p-6 space-y-5">
                  <div className="grid grid-cols-1 md:grid-cols-12 gap-6">
                    <div className="md:col-span-7 space-y-2">
                      <p className="text-xs font-semibold text-[#1E225B] mb-2">Detalle de compra</p>
                      {order.items.map((item, idx) => (
                        <div
                          key={`${item.productId}-${idx}`}
                          className="flex items-center justify-between text-sm text-[#2E2D59]"
                        >
                          <span>
                            <strong className="font-mono text-[#131642]">
                              {formatOrderItemQty(item.quantity, item.unit)}
                            </strong>{' '}
                            {item.name}{' '}
                            {!Number.isInteger(item.quantity) ? null : (
                              <span className="text-slate-400">({item.unit})</span>
                            )}
                          </span>
                          <span className="font-mono tabular-nums text-[#131642]">
                            {formatMoney(calculateLinePrice(item.price, item.quantity))}
                          </span>
                        </div>
                      ))}
                    </div>

                    <div className="md:col-span-5 bg-[#EDE7FF]/60 border border-[#C4B5FD]/80 rounded-xl p-4 space-y-2 text-xs">
                      <div className="flex justify-between text-[#43426F]">
                        <span>Subtotal tienda</span>
                        <span className="font-mono tabular-nums text-[#131642]">
                          {formatMoney(order.itemsSubtotal)}
                        </span>
                      </div>
                      <div className="flex justify-between text-[#43426F]">
                        <span>Envío en moto</span>
                        {isQuoting ? (
                          <span className="font-medium text-[#2D3282]">Por asignar ($1–$5)</span>
                        ) : (
                          <span className="font-mono tabular-nums text-[#3F6212] font-semibold">
                            {formatMoney(order.deliveryFee)}
                          </span>
                        )}
                      </div>
                      <div className="pt-2 border-t border-[#C4B5FD] space-y-1">
                        <div className="flex justify-between text-sm font-bold text-[#131642]">
                          <span>{isQuoting ? 'Subtotal actual' : 'Total a pagar'}</span>
                          <span className="font-mono tabular-nums">{formatMoney(order.totalAmount)}</span>
                        </div>
                        {bcvRate && (
                          <div className="flex justify-between items-baseline text-[11px] text-[#2D3282]">
                            <span>Ref. BCV ({formatBcvRate(bcvRate)})</span>
                            <span className="font-mono font-bold tabular-nums text-[#131642]">
                              ≈ {formatBs(order.totalAmount, bcvRate)}
                            </span>
                          </div>
                        )}
                      </div>
                      {order.customerSector && (
                        <div className="pt-2 text-[#43426F] flex items-start gap-1.5">
                          <MapPin className="w-3.5 h-3.5 mt-0.5 shrink-0 text-[#4D7C0F]" />
                          <span>Sector: {order.customerSector}</span>
                        </div>
                      )}
                      <div className="text-[#5B5988] flex items-start gap-1.5">
                        <Clock className="w-3.5 h-3.5 mt-0.5 shrink-0 text-[#3730A3]" />
                        <span>Entrega en {order.customerAddress}</span>
                      </div>
                    </div>
                  </div>

                  {/* Locked Payment Notice while waiting for delivery fee */}
                  {isQuoting && order.status !== 'cancelled' && (
                    <div className="bg-[#EDE7FF] border border-dashed border-[#8B7CE8] rounded-xl p-4 flex items-start gap-3">
                      <span className="w-9 h-9 rounded-xl bg-[#131642] text-[#C6FF00] flex items-center justify-center shrink-0 mt-0.5">
                        <Lock className="w-4 h-4" />
                      </span>
                      <div className="space-y-1 text-xs min-w-0">
                        <p className="font-bold text-[#131642]">
                          {order.paymentMethod === 'efectivo'
                            ? 'Total final bloqueado hasta confirmar el delivery'
                            : `Datos de ${PAYMENT_METHOD_LABELS[order.paymentMethod]} bloqueados hasta confirmar el delivery`}
                        </p>
                        <p className="text-[#43426F] leading-relaxed">
                          Por ahora solo se muestra tu compra de{' '}
                          <strong className="font-mono text-[#131642] tabular-nums">
                            {formatMoney(order.itemsSubtotal)}
                          </strong>
                          . En cuanto la flota asigne el costo del envío ($1–$5), aquí mismo se abrirán automáticamente
                          {order.paymentMethod === 'efectivo'
                            ? ' tu monto total exacto a pagar al recibir.'
                            : ` los datos de ${PAYMENT_METHOD_LABELS[order.paymentMethod]} con el total completo (productos + delivery) para pagar y anotar tu referencia.`}
                        </p>
                      </div>
                    </div>
                  )}

                  {/* Unlocked Single-Account Payment Details automatically shown once fee is assigned */}
                  {!isQuoting && order.status !== 'cancelled' && (
                    <div className="rounded-xl overflow-hidden border-2 border-[#84CC16] bg-[#F7F4FF] shadow-sm shadow-[#131642]/10">
                      <div className="bg-[#131642] px-4 py-3 text-white flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <Wallet className="w-4 h-4 text-[#C6FF00] shrink-0" />
                          <span className="text-xs sm:text-sm font-bold">
                            Paso 1 · Realizá el pago ({PAYMENT_METHOD_LABELS[order.paymentMethod]})
                          </span>
                        </div>
                        <span className="font-mono text-sm font-extrabold text-[#C6FF00] tabular-nums">
                          Total: {formatMoney(order.totalAmount)}
                        </span>
                      </div>

                      <div className="p-4 space-y-3">
                        {/* Crystal-clear total math breakdown */}
                        <div className="grid grid-cols-3 gap-2 text-center bg-[#ECFCCB] border border-[#BEF264] rounded-xl p-2.5 text-xs">
                          <div>
                            <p className="text-[#365314] text-[11px]">Productos</p>
                            <p className="font-mono font-bold text-[#131642] text-sm tabular-nums">
                              {formatMoney(order.itemsSubtotal)}
                            </p>
                          </div>
                          <div className="border-x border-[#BEF264]">
                            <p className="text-[#365314] text-[11px]">Delivery</p>
                            <p className="font-mono font-bold text-[#3F6212] text-sm tabular-nums">
                              +{formatMoney(order.deliveryFee)}
                            </p>
                          </div>
                          <div>
                            <p className="text-[#365314] text-[11px] font-semibold">Total a pagar</p>
                            <p className="font-mono font-extrabold text-[#131642] text-sm tabular-nums">
                              {formatMoney(order.totalAmount)}
                            </p>
                          </div>
                        </div>

                        {/* Automatic BCV Rate → Bolívares Conversion Panel */}
                        <div className="bg-[#131642] border border-[#2D3282] rounded-xl p-3.5 text-white space-y-2">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="text-[11px] font-bold uppercase tracking-wide text-[#C6FF00]">
                              Monto en Bolívares (Tasa BCV del día)
                            </span>
                            <button
                              type="button"
                              disabled={bcvLoading}
                              onClick={() => void refreshBcv()}
                              className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#D6CEFF] hover:text-[#C6FF00] disabled:opacity-50 transition-colors"
                            >
                              <RefreshCw className={`w-3 h-3 ${bcvLoading ? 'animate-spin' : ''}`} />
                              {bcvLoading ? 'Actualizando...' : 'Actualizar tasa'}
                            </button>
                          </div>

                          {bcvRate ? (
                            <>
                              <div className="flex flex-wrap items-baseline justify-between gap-2">
                                <span className="font-mono text-xl sm:text-2xl font-extrabold text-[#C6FF00] tabular-nums">
                                  {formatBs(order.totalAmount, bcvRate)}
                                </span>
                                <span className="text-[11px] text-[#D6CEFF] font-mono">
                                  1 $ = {formatBcvRate(bcvRate)}
                                  {bcvInfo?.updatedAt ? ` · ${formatBcvDate(bcvInfo.updatedAt)}` : ''}
                                </span>
                              </div>
                              <div className="grid grid-cols-3 gap-2 pt-2 border-t border-white/10 text-[11px] text-[#D6CEFF]">
                                <div>
                                  <span className="block opacity-80">Productos</span>
                                  <span className="font-mono font-semibold text-white tabular-nums">
                                    {formatBs(order.itemsSubtotal, bcvRate)}
                                  </span>
                                </div>
                                <div className="border-x border-white/10 px-2">
                                  <span className="block opacity-80">Delivery</span>
                                  <span className="font-mono font-semibold text-[#C6FF00] tabular-nums">
                                    +{formatBs(order.deliveryFee, bcvRate)}
                                  </span>
                                </div>
                                <div className="text-right">
                                  <span className="block opacity-80">Total Bs.</span>
                                  <span className="font-mono font-bold text-[#C6FF00] tabular-nums">
                                    {formatBs(order.totalAmount, bcvRate)}
                                  </span>
                                </div>
                              </div>
                              {bcvInfo?.isStale && (
                                <p className="text-[10px] text-amber-300">
                                  Mostrando última tasa BCV guardada sin conexión. Tocá “Actualizar tasa” al recuperar internet.
                                </p>
                              )}
                            </>
                          ) : (
                            <p className="text-xs text-[#D6CEFF]">
                              {bcvLoading
                                ? 'Consultando la tasa oficial BCV del día...'
                                : 'No pudimos consultar la tasa BCV en este momento. Tocá “Actualizar tasa” para reintentar.'}
                            </p>
                          )}
                        </div>

                        {order.paymentMethod === 'efectivo' ? (
                          <p className="text-xs text-[#2E2D59]">
                            Abonás el total completo de{' '}
                            <strong className="font-mono text-[#131642]">{formatMoney(order.totalAmount)}</strong>
                            {bcvRate ? (
                              <>
                                {' '}
                                (<strong className="font-mono text-[#131642]">{formatBs(order.totalAmount, bcvRate)}</strong>{' '}
                                a tasa BCV)
                              </>
                            ) : null}{' '}
                            en efectivo al recibir el pedido.
                          </p>
                        ) : (
                          <div className="space-y-2.5">
                            {getAccountDetail(order.paymentMethod) ? (
                              <div className="bg-[#EDE7FF] border border-[#C4B5FD] rounded-xl p-3.5 space-y-2.5">
                                <p className="text-xs sm:text-sm font-medium text-[#131642] whitespace-pre-wrap break-words leading-relaxed">
                                  {getAccountDetail(order.paymentMethod)}
                                </p>
                                <div className="flex flex-wrap items-center gap-2">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      void handleCopyAccount(
                                        `${order.id}-${order.paymentMethod}`,
                                        getAccountDetail(order.paymentMethod),
                                      )
                                    }
                                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-bold bg-[#131642] text-white rounded-lg hover:bg-[#1E225B] shrink-0"
                                  >
                                    {copiedKey === `${order.id}-${order.paymentMethod}` ? (
                                      <>
                                        <Check className="w-3.5 h-3.5 text-[#C6FF00]" />
                                        Datos copiados
                                      </>
                                    ) : (
                                      <>
                                        <Copy className="w-3.5 h-3.5 text-[#C6FF00]" />
                                        Copiar datos
                                      </>
                                    )}
                                  </button>

                                  {bcvRate && (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        void handleCopyAccount(
                                          `${order.id}-amount-bs`,
                                          formatBsPlain(order.totalAmount, bcvRate),
                                        )
                                      }
                                      className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-bold bg-[#C6FF00] text-[#131642] rounded-lg hover:bg-[#D7FF47] shrink-0"
                                    >
                                      {copiedKey === `${order.id}-amount-bs` ? (
                                        <>
                                          <Check className="w-3.5 h-3.5" />
                                          Bolívares copiados
                                        </>
                                      ) : (
                                        <>
                                          <Copy className="w-3.5 h-3.5" />
                                          Copiar {formatBs(order.totalAmount, bcvRate)}
                                        </>
                                      )}
                                    </button>
                                  )}

                                  <button
                                    type="button"
                                    onClick={() =>
                                      void handleCopyAccount(
                                        `${order.id}-amount`,
                                        String(order.totalAmount),
                                      )
                                    }
                                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-bold bg-[#F7F4FF] border border-[#C4B5FD] text-[#131642] rounded-lg hover:bg-[#DDD5FF] shrink-0"
                                  >
                                    {copiedKey === `${order.id}-amount` ? (
                                      <>
                                        <Check className="w-3.5 h-3.5 text-[#3F6212]" />
                                        USD copiado
                                      </>
                                    ) : (
                                      <>
                                        <Copy className="w-3.5 h-3.5" />
                                        Copiar {formatMoney(order.totalAmount)}
                                      </>
                                    )}
                                  </button>
                                </div>
                              </div>
                            ) : (
                              <div className="bg-amber-50 border border-amber-200 rounded-xl p-3 text-xs text-amber-900 space-y-2">
                                <p>
                                  El administrador todavía no cargó los datos de{' '}
                                  <strong>{PAYMENT_METHOD_LABELS[order.paymentMethod]}</strong> en Flota Moto.
                                  Solicitalos por el chat de abajo o WhatsApp para completar tu pago de{' '}
                                  <strong className="font-mono">{formatMoney(order.totalAmount)}</strong>.
                                </p>
                                {operatorConfig?.adminWhatsapp && (
                                  <a
                                    href={buildWhatsAppAdminCoordUrl(operatorConfig.adminWhatsapp, order)}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="inline-flex items-center gap-1.5 px-3 py-1.5 bx-gradient-brand text-white font-semibold rounded-lg"
                                  >
                                    <MessageCircle className="w-3.5 h-3.5" />
                                    Pedir datos por WhatsApp
                                    <ExternalLink className="w-3 h-3" />
                                  </a>
                                )}
                              </div>
                            )}

                            {/* Show any other configured accounts in case customer prefers another option */}
                            {operatorConfig && (
                              <div className="flex flex-wrap gap-2 text-[11px] text-[#43426F]">
                                {(['pago_movil', 'transferencia', 'zelle', 'binance'] as PaymentMethod[])
                                  .filter((m) => m !== order.paymentMethod && Boolean(getAccountDetail(m)))
                                  .map((altMethod) => (
                                    <div
                                      key={altMethod}
                                      className="bg-[#EDE7FF]/70 border border-[#C4B5FD] rounded-md px-2.5 py-1.5"
                                    >
                                      <strong className="text-[#131642]">{PAYMENT_METHOD_LABELS[altMethod]}:</strong>{' '}
                                      <span>{getAccountDetail(altMethod)}</span>
                                    </div>
                                  ))}
                              </div>
                            )}
                          </div>
                        )}

                        {operatorConfig?.paymentNotes && (
                          <p className="text-[11px] text-[#131642]">{operatorConfig.paymentNotes}</p>
                        )}

                      {/* In-App Payment Reference & Capture Uploader */}
                      {order.paymentMethod !== 'efectivo' && (
                        <div className="bg-[#F7F4FF] border border-[#C4B5FD] rounded-lg p-3.5 space-y-3">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="text-xs font-semibold text-[#131642] flex items-center gap-1.5">
                              <Receipt className="w-3.5 h-3.5 text-[#3730A3]" />
                              Paso 2 · Anotá la referencia y subí tu capture
                            </span>
                            {(order.paymentReference || order.paymentReceiptPhoto) && (
                              <span className="text-[11px] font-semibold text-[#3F6212]">
                                Comprobante cargado
                              </span>
                            )}
                          </div>

                          {(order.paymentReference || order.paymentReceiptPhoto) && (
                            <div className="flex flex-wrap items-center gap-3 bg-[#ECFCCB]/70 border border-[#BEF264] rounded-lg p-2.5 text-xs">
                              {order.paymentReceiptPhoto && (
                                <button
                                  type="button"
                                  onClick={() => setLightboxPhoto(order.paymentReceiptPhoto || null)}
                                  className="w-12 h-12 rounded-md border border-[#A3E635] bg-[#F7F4FF] overflow-hidden shrink-0"
                                >
                                  <img
                                    src={order.paymentReceiptPhoto}
                                    alt="Capture enviado"
                                    className="w-full h-full object-cover"
                                  />
                                </button>
                              )}
                              <div className="min-w-0 flex-1">
                                {order.paymentReference && (
                                  <p className="font-mono font-semibold text-[#131642]">
                                    Referencia: {order.paymentReference}
                                  </p>
                                )}
                                <p className="text-[11px] text-[#365314]">
                                  Ya quedó visible para el administrador en este pedido y en el chat.
                                </p>
                              </div>
                            </div>
                          )}

                          {order.status !== 'delivered' && (
                            <div className="space-y-2.5">
                              <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center">
                                <div className="sm:col-span-6">
                                    <input
                                      type="text"
                                      value={refInputs[order.id] ?? order.paymentReference ?? ''}
                                      onChange={(e) => updateRefInput(order.id, e.target.value)}
                                      maxLength={BLUEPRINT_LIMITS.PAYMENT_REF_MAX}
                                      placeholder="Nro. de referencia del pago (ej. 123456)"
                                      className="w-full px-3 py-2 text-xs font-mono border border-[#C4B5FD] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#84CC16]/25 focus:border-[#2D3282]"
                                    />
                                </div>

                                <div className="sm:col-span-3">
                                  <label className="w-full cursor-pointer inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium bg-[#EDE7FF] border border-[#C4B5FD] text-[#131642] rounded-lg hover:bg-[#DDD5FF] transition-colors">
                                    <Camera className="w-3.5 h-3.5 text-[#2D3282] shrink-0" />
                                    <span className="truncate">
                                      {captureInputs[order.id] || order.paymentReceiptPhoto
                                        ? 'Cambiar capture'
                                        : 'Subir capture'}
                                    </span>
                                    <input
                                      type="file"
                                      accept="image/*"
                                      className="hidden"
                                      onChange={(e) => {
                                        const file = e.target.files?.[0];
                                        void handleProofCaptureUpload(order.id, file);
                                        e.target.value = '';
                                      }}
                                    />
                                  </label>
                                </div>

                                <div className="sm:col-span-3">
                                  <button
                                    type="button"
                                    disabled={savingProofId === order.id}
                                    onClick={() => void handleSubmitPaymentProof(order)}
                                    className="w-full px-3 py-2 bx-gradient-brand bx-gradient-brand-hover text-white text-xs font-semibold rounded-lg transition-all disabled:opacity-50"
                                  >
                                    {savingProofId === order.id ? 'Enviando...' : 'Enviar comprobante'}
                                  </button>
                                </div>
                              </div>

                              {captureInputs[order.id] && (
                                <div className="flex items-center gap-2 text-[11px] text-[#43426F]">
                                  <img
                                    src={captureInputs[order.id]}
                                    alt="Vista previa de capture"
                                    className="w-10 h-10 rounded object-cover border border-[#C4B5FD]"
                                  />
                                  <span>Capture seleccionado listo para guardar y enviar al chat.</span>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setCaptureInputs((prev) => ({ ...prev, [order.id]: '' }))
                                    }
                                    className="text-red-700 hover:underline ml-auto"
                                  >
                                    Quitar
                                  </button>
                                </div>
                              )}

                              {proofErrors[order.id] && (
                                <p className="text-[11px] text-red-700">{proofErrors[order.id]}</p>
                              )}
                              {proofSavedId === order.id && (
                                <p className="text-[11px] text-[#3F6212] font-semibold">
                                  Comprobante y referencia enviados al administrador.
                                </p>
                              )}
                            </div>
                          )}
                        </div>
                      )}

                      {operatorConfig?.adminWhatsapp && (
                        <div className="pt-1 flex justify-end">
                          <a
                            href={buildWhatsAppAdminCoordUrl(operatorConfig.adminWhatsapp, order)}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#4D7C0F] text-white text-xs font-semibold rounded-lg hover:bg-[#3F6212] transition-colors"
                          >
                            <MessageCircle className="w-3.5 h-3.5" />
                            También enviar por WhatsApp
                            <ExternalLink className="w-3 h-3" />
                          </a>
                        </div>
                      )}
                      </div>
                    </div>
                  )}

                  {/* Real-time Location Chat */}
                  {order.status !== 'cancelled' && (
                    <OrderLocationChat
                      orderId={order.id}
                      orderCode={order.orderCode}
                      customerId={order.customerId}
                      user={user}
                      isAdmin={false}
                      defaultExpanded={isQuoting}
                      adminWhatsapp={operatorConfig?.adminWhatsapp}
                      order={order}
                    />
                  )}
                </div>

                {(order.status === 'quoting' || order.status === 'new') && (
                  <div className="px-5 sm:px-6 py-3 bg-[#EDE7FF]/40 border-t border-[#D6CCFF] flex justify-end">
                    <button
                      onClick={() => void handleCancelOrder(order)}
                      disabled={cancellingId === order.id}
                      className="inline-flex items-center gap-1.5 text-xs font-medium text-red-700 hover:text-red-800 disabled:opacity-50"
                    >
                      <XCircle className="w-3.5 h-3.5" />
                      {cancellingId === order.id ? 'Cancelando...' : 'Cancelar pedido'}
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {lightboxPhoto && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#131642]/75 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          onClick={() => setLightboxPhoto(null)}
        >
          <div
            className="relative max-w-lg w-full bg-[#F7F4FF] rounded-2xl p-3 shadow-2xl border border-[#D6CCFF]"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => setLightboxPhoto(null)}
              aria-label="Cerrar comprobante"
              className="absolute top-3 right-3 w-8 h-8 rounded-full bg-[#131642] text-white flex items-center justify-center hover:bg-[#131642]"
            >
              <X className="w-4 h-4" />
            </button>
            <img
              src={lightboxPhoto}
              alt="Comprobante ampliado"
              className="w-full max-h-[78vh] object-contain rounded-xl"
            />
          </div>
        </div>
      )}
    </div>
  );
}
