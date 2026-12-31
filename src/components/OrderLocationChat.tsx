import { useEffect, useRef, useState, type FormEvent } from 'react';
import { type User } from 'firebase/auth';
import {
  collection,
  doc,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  Camera,
  ExternalLink,
  Image as ImageIcon,
  MessageCircle,
  MessageSquare,
  Receipt,
  Send,
  X,
} from 'lucide-react';
import { compressImageFileToDataUrl } from '../lib/imageUpload';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { buildWhatsAppAdminCoordUrl } from '../lib/notifications';
import {
  BLUEPRINT_LIMITS,
  formatTimestamp,
  sanitizeText,
  type Order,
  type OrderMessage,
} from '../types';

interface OrderLocationChatProps {
  orderId: string;
  orderCode: string;
  customerId: string;
  user: User;
  isAdmin: boolean;
  isDriver?: boolean;
  driverDisplayName?: string;
  defaultExpanded?: boolean;
  placeholder?: string;
  adminWhatsapp?: string;
  order?: Order;
}

function readChatDraft(orderId: string): { draft: string; paymentRef: string } {
  try {
    const raw = localStorage.getItem(`bx_chat_draft_${orderId}`);
    if (!raw) return { draft: '', paymentRef: '' };
    const parsed = JSON.parse(raw);
    return {
      draft: typeof parsed?.draft === 'string' ? parsed.draft : '',
      paymentRef: typeof parsed?.paymentRef === 'string' ? parsed.paymentRef : '',
    };
  } catch {
    return { draft: '', paymentRef: '' };
  }
}

export function OrderLocationChat({
  orderId,
  orderCode,
  customerId,
  user,
  isAdmin,
  isDriver = false,
  driverDisplayName,
  defaultExpanded = false,
  placeholder,
  adminWhatsapp,
  order,
}: OrderLocationChatProps) {
  const [expanded, setExpanded] = useState(defaultExpanded);
  const [messages, setMessages] = useState<OrderMessage[]>([]);
  const [loading, setLoading] = useState(false);
  const [initialChatDraft] = useState(() => readChatDraft(orderId));
  const [draft, setDraft] = useState(initialChatDraft.draft);
  const [paymentRefDraft, setPaymentRefDraft] = useState(initialChatDraft.paymentRef);
  const [captureDraft, setCaptureDraft] = useState('');
  const [uploadError, setUploadError] = useState('');
  const [lightboxPhoto, setLightboxPhoto] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const listEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    try {
      if (!draft && !paymentRefDraft) {
        localStorage.removeItem(`bx_chat_draft_${orderId}`);
      } else {
        localStorage.setItem(
          `bx_chat_draft_${orderId}`,
          JSON.stringify({ draft, paymentRef: paymentRefDraft }),
        );
      }
    } catch {
      // Ignore storage errors
    }
  }, [orderId, draft, paymentRefDraft]);

  useEffect(() => {
    if (defaultExpanded) {
      setExpanded(true);
    }
  }, [defaultExpanded]);

  useEffect(() => {
    if (!expanded) return;

    setLoading(true);
    const isStaff = isAdmin || isDriver;
    const messagesRef = collection(db, 'orders', orderId, 'messages');
    const q = isStaff
      ? messagesRef
      : query(messagesRef, where('customerId', '==', user.uid));

    const unsub = onSnapshot(
      q,
      (snap) => {
        const list = snap.docs
          .map((d) => ({ id: d.id, ...d.data() }) as OrderMessage)
          .sort((a, b) => (a.createdAt?.toMillis() || 0) - (b.createdAt?.toMillis() || 0));
        setMessages(list);
        setLoading(false);
      },
      (err) => {
        const code = (err as { code?: string })?.code;
        console.warn('Order chat messages unavailable:', code, err.message);
        setMessages([]);
        setLoading(false);
        setUploadError(
          code === 'permission-denied'
            ? 'No se pudieron leer los mensajes del chat por permisos de Firestore.'
            : 'No se pudieron cargar los mensajes del chat. Verificá tu conexión.',
        );
      },
    );

    return () => unsub();
  }, [expanded, orderId, isAdmin, isDriver, user.uid]);

  useEffect(() => {
    if (expanded && messages.length > 0) {
      listEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }, [expanded, messages.length]);

  const handleCaptureSelect = async (file?: File) => {
    if (!file) return;
    setUploadError('');
    try {
      const compressed = await compressImageFileToDataUrl(file);
      setCaptureDraft(compressed);
    } catch (err) {
      setUploadError(
        err instanceof Error ? err.message : 'No se pudo procesar el capture del comprobante.',
      );
    }
  };

  const handleSend = async (e: FormEvent) => {
    e.preventDefault();
    setUploadError('');
    const cleanText = sanitizeText(draft, BLUEPRINT_LIMITS.MESSAGE_MAX);
    const cleanRef = sanitizeText(paymentRefDraft, BLUEPRINT_LIMITS.PAYMENT_REF_MAX);
    const hasCapture = captureDraft.length >= 20;

    if ((!cleanText && !cleanRef && !hasCapture) || sending) return;

    const finalText =
      cleanText ||
      (hasCapture && cleanRef
        ? `Comprobante de pago enviado · Ref: ${cleanRef}`
        : hasCapture
          ? 'Comprobante / capture de pago enviado'
          : `Referencia de pago: ${cleanRef}`);

    setSending(true);
    const messageId = `msg_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const senderRole: OrderMessage['senderRole'] = isAdmin
      ? 'admin'
      : isDriver
        ? 'driver'
        : 'customer';
    const senderName = sanitizeText(
      isAdmin
        ? 'Flota Bodega Express'
        : isDriver
          ? driverDisplayName || user.displayName || 'Repartidor'
          : user.displayName || 'Cliente',
      BLUEPRINT_LIMITS.NAME_MAX,
    );

    try {
      await setDoc(doc(db, 'orders', orderId, 'messages', messageId), {
        orderId,
        customerId,
        senderId: user.uid,
        senderName: senderName || (isAdmin ? 'Flota Moto' : isDriver ? 'Repartidor' : 'Cliente'),
        senderRole,
        text: finalText,
        ...(cleanRef ? { paymentReference: cleanRef } : {}),
        ...(hasCapture ? { attachmentPhoto: captureDraft } : {}),
        createdAt: serverTimestamp(),
      });

      // Also sync payment proof to parent order document if customer attached reference/capture
      if (
        !isAdmin &&
        !isDriver &&
        order &&
        order.status !== 'delivered' &&
        order.status !== 'cancelled' &&
        (cleanRef.length >= 2 || hasCapture)
      ) {
        try {
          await updateDoc(doc(db, 'orders', orderId), {
            paymentReference: cleanRef.length >= 2 ? cleanRef : order.paymentReference || '',
            paymentReceiptPhoto: hasCapture ? captureDraft : order.paymentReceiptPhoto || '',
            updatedAt: serverTimestamp(),
          });
        } catch (orderErr) {
          try {
            handleFirestoreError(orderErr, OperationType.UPDATE, `orders/${orderId}`);
          } catch {
            // Logged above; keep chat message as sent
          }
          setUploadError('El mensaje se envió, pero no se pudo actualizar la referencia en el pedido.');
        }
      }

      setDraft('');
      setPaymentRefDraft('');
      setCaptureDraft('');
      try {
        localStorage.removeItem(`bx_chat_draft_${orderId}`);
      } catch {
        // Ignore storage errors
      }
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.CREATE, `orders/${orderId}/messages/${messageId}`);
      } catch {
        // Structured error already logged by handleFirestoreError
      }
      setUploadError('No se pudo enviar el mensaje. Verificá tu conexión e intentá nuevamente.');
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="border border-[#C4B5FD] rounded-xl bg-[#EDE7FF]/40 overflow-hidden">
      <button
        type="button"
        onClick={() => setExpanded((prev) => !prev)}
        className="w-full px-4 py-3 flex items-center justify-between text-left hover:bg-[#DDD5FF]/50 transition-colors"
      >
        <div className="flex items-center gap-2">
          <MessageSquare className="w-4 h-4 text-[#2D3282] shrink-0" />
          <span className="text-xs font-semibold text-[#131642]">
            Chat de ubicación y comprobantes · Pedido #{orderCode}
          </span>
        </div>
        <span className="text-xs font-semibold text-[#3F6212]">
          {expanded ? 'Ocultar chat' : 'Abrir chat en vivo'}
        </span>
      </button>

      {expanded && (
        <div className="border-t border-[#C4B5FD] bg-[#F7F4FF]">
          {!isAdmin && !isDriver && adminWhatsapp && (
            <div className="px-4 py-2.5 bg-[#EDE7FF] border-b border-[#D6CCFF] flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] text-[#131642]">
                ¿Preferís coordinar el envío o enviar el comprobante por WhatsApp?
              </span>
              <a
                href={buildWhatsAppAdminCoordUrl(adminWhatsapp, order)}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-[#4D7C0F] text-white text-[11px] font-semibold rounded-md hover:bg-[#3F6212] transition-colors"
              >
                <MessageCircle className="w-3 h-3" />
                Acordar por WhatsApp ({adminWhatsapp})
                <ExternalLink className="w-3 h-3" />
              </a>
            </div>
          )}

          <div className="max-h-72 overflow-y-auto p-4 space-y-2.5">
            {loading ? (
              <p className="text-xs text-slate-400 text-center py-4">Cargando mensajes...</p>
            ) : messages.length === 0 ? (
              <p className="text-xs text-[#5B5988] text-center py-4">
                {isAdmin
                  ? 'Todavía no hay mensajes. Podés pedirle referencias exactas al cliente o confirmar su tarifa y pago.'
                  : isDriver
                    ? 'Todavía no hay mensajes. Escribile al cliente para avisar que vas en camino o pedir referencias.'
                    : 'Escribí dónde estás ubicado, anotá tu número de referencia o enviá el capture de tu pago por aquí.'}
              </p>
            ) : (
              messages.map((msg) => {
                const isOwn = msg.senderId === user.uid;
                return (
                  <div
                    key={msg.id}
                    className={`flex flex-col ${isOwn ? 'items-end' : 'items-start'}`}
                  >
                    <div
                      className={`max-w-[85%] rounded-xl px-3.5 py-2 text-xs leading-relaxed ${
                        msg.senderRole === 'admin'
                          ? 'bg-[#131642] text-white shadow-xs'
                          : msg.senderRole === 'driver'
                            ? 'bg-[#ECFCCB] text-[#1A2E05] border border-[#A3E635]'
                            : 'bg-[#EDE7FF] text-[#131642] border border-[#C4B5FD]'
                      }`}
                    >
                      <div className="flex items-center gap-2 text-[10px] opacity-75 mb-0.5">
                        <span className="font-semibold">
                          {msg.senderRole === 'admin'
                            ? 'Administrador Flota'
                            : msg.senderRole === 'driver'
                              ? `Repartidor · ${msg.senderName}`
                              : msg.senderName}
                        </span>
                        <span>·</span>
                        <span>{formatTimestamp(msg.createdAt)}</span>
                      </div>

                      {msg.paymentReference && (
                        <div className="mt-1 mb-1.5 inline-flex items-center gap-1.5 px-2 py-0.5 rounded bg-[#F7F4FF]/95 text-[#131642] border border-[#A78BFA] font-mono text-[11px] font-semibold">
                          <Receipt className="w-3 h-3 text-[#3F6212]" />
                          Ref: {msg.paymentReference}
                        </div>
                      )}

                      <p className="whitespace-pre-wrap break-words">{msg.text}</p>

                      {msg.attachmentPhoto && (
                        <button
                          type="button"
                          onClick={() => setLightboxPhoto(msg.attachmentPhoto || null)}
                          className="mt-2 block rounded-lg overflow-hidden border border-[#C4B5FD] bg-[#F7F4FF] hover:opacity-95 transition-opacity"
                        >
                          <img
                            src={msg.attachmentPhoto}
                            alt="Capture del comprobante"
                            className="max-h-44 w-auto object-contain"
                          />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })
            )}
            <div ref={listEndRef} />
          </div>

          <form
            onSubmit={handleSend}
            className="p-3 border-t border-[#D6CCFF] bg-[#EDE7FF]/40 space-y-2"
          >
            {!isAdmin && !isDriver && (
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative flex-1 min-w-[160px]">
                  <Receipt className="w-3.5 h-3.5 text-[#3730A3] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={paymentRefDraft}
                    onChange={(e) => setPaymentRefDraft(e.target.value)}
                    maxLength={BLUEPRINT_LIMITS.PAYMENT_REF_MAX}
                    placeholder="Nro. de referencia del pago (opcional)"
                    className="w-full pl-8 pr-2.5 py-1.5 text-xs font-mono bg-[#F7F4FF] border border-[#C4B5FD] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#84CC16]/25 focus:border-[#2D3282]"
                  />
                </div>

                <label className="cursor-pointer inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-[#F7F4FF] border border-[#C4B5FD] text-[#131642] rounded-lg hover:bg-[#EDE7FF] transition-colors shrink-0">
                  <Camera className="w-3.5 h-3.5 text-[#2D3282]" />
                  <span>{captureDraft ? 'Cambiar capture' : 'Subir capture'}</span>
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      void handleCaptureSelect(file);
                      e.target.value = '';
                    }}
                  />
                </label>
              </div>
            )}

            {captureDraft && (
              <div className="flex items-center gap-2.5 bg-[#F7F4FF] border border-[#C4B5FD] rounded-lg p-2">
                <div className="w-12 h-12 rounded border border-[#C4B5FD] overflow-hidden bg-[#EDE7FF] shrink-0 flex items-center justify-center">
                  <img
                    src={captureDraft}
                    alt="Capture listo para enviar"
                    className="w-full h-full object-cover"
                  />
                </div>
                <div className="flex-1 min-w-0 text-[11px] text-[#2E2D59]">
                  <p className="font-semibold text-[#365314] flex items-center gap-1">
                    <ImageIcon className="w-3 h-3" />
                    Capture listo para enviar
                  </p>
                  <p className="text-[#5B5988]">Presioná Enviar para adjuntarlo en el chat.</p>
                </div>
                <button
                  type="button"
                  onClick={() => setCaptureDraft('')}
                  aria-label="Quitar capture"
                  className="p-1 text-slate-400 hover:text-red-700"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            )}

            {uploadError && (
              <p className="text-[11px] text-red-700">{uploadError}</p>
            )}

            <div className="flex items-center gap-2">
              <input
                type="text"
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                maxLength={BLUEPRINT_LIMITS.MESSAGE_MAX}
                placeholder={
                  placeholder ||
                  (isAdmin
                    ? 'Escribí al cliente (ej. envío asignado en $2, pago verificado)...'
                    : isDriver
                      ? 'Escribile al cliente (ej. ya retiré tu pedido, estoy saliendo)...'
                      : 'Describí dónde estás ubicado o agregá una nota del pago...')
                }
                className="flex-1 px-3 py-2 text-xs bg-[#F7F4FF] border border-[#C4B5FD] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#84CC16]/25 focus:border-[#2D3282]"
              />
              <button
                type="submit"
                disabled={sending || (!draft.trim() && !paymentRefDraft.trim() && !captureDraft)}
                aria-label="Enviar mensaje"
                className="inline-flex items-center gap-1.5 px-3.5 py-2 bx-gradient-brand bx-gradient-brand-hover text-white text-xs font-semibold rounded-lg transition-all disabled:opacity-50 shrink-0"
              >
                <Send className="w-3.5 h-3.5" />
                <span>{sending ? 'Enviando...' : 'Enviar'}</span>
              </button>
            </div>
          </form>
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
              aria-label="Cerrar vista previa"
              className="absolute top-3 right-3 w-8 h-8 rounded-full bg-[#131642] text-white flex items-center justify-center hover:bg-[#131642]"
            >
              <X className="w-4 h-4" />
            </button>
            <img
              src={lightboxPhoto}
              alt="Comprobante de pago ampliado"
              className="w-full max-h-[78vh] object-contain rounded-xl"
            />
          </div>
        </div>
      )}
    </div>
  );
}
