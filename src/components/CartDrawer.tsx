import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { type User } from 'firebase/auth';
import { doc, serverTimestamp, setDoc } from 'firebase/firestore';
import {
  Bike,
  CheckCircle2,
  Edit3,
  ExternalLink,
  LocateFixed,
  Lock,
  LogIn,
  MapPin,
  MessageCircle,
  MessageSquare,
  Minus,
  Phone,
  Plus,
  Scale,
  ShoppingCart,
  Trash2,
  User as UserIcon,
  Wallet,
  X,
} from 'lucide-react';
import {
  isCompleteSavedProfile,
  readCheckoutDraft,
  readGuestProfile,
  readSavedProfile,
  writeCheckoutDraft,
  writeGuestProfile,
  writeSavedProfile,
  type CheckoutDraft,
  type SavedCustomerProfile,
} from '../lib/customerProfile';
import { formatBcvRate, formatBs, useBcvRate } from '../lib/bcvRate';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { buildWhatsAppAdminCoordUrl, notifyAdminOrderByEmail } from '../lib/notifications';
import { buildOrderCode, formatMultiStoreNote } from '../lib/orderGroups';
import {
  BLUEPRINT_LIMITS,
  formatMoney,
  PAYMENT_METHOD_LABELS,
  sanitizeText,
  type CartItem,
  type OperatorConfig,
  type Order,
  type PaymentMethod,
  type Store,
} from '../types';
import {
  calculateLinePrice,
  formatWeightKg,
  isSoldByWeight,
  WEIGHT_STEP_KG,
} from '../lib/weightPricing';
import { type AuthModalMode } from './AuthModal';
import { EmailVerificationNotice } from './EmailVerificationNotice';
import { ProductVisual } from './ProductVisual';
import { WeightPickerModal } from './WeightPickerModal';

interface CartDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  cart: CartItem[];
  stores: Store[];
  user: User | null;
  customerOrders: Order[];
  operatorConfig: OperatorConfig | null;
  onOpenAuth: (mode: AuthModalMode) => void;
  onSignInGoogle: () => Promise<void>;
  onRefreshVerification: () => Promise<void>;
  onUpdateQty: (productId: string, delta: number) => void;
  onSetCartQty: (product: CartItem['product'], qty: number) => void;
  onClearCart: () => void;
  onOrderSuccess: (orderCode: string) => void;
  profileRefreshKey?: number;
}



export function CartDrawer({
  isOpen,
  onClose,
  cart,
  stores,
  user,
  customerOrders,
  operatorConfig,
  onOpenAuth,
  onSignInGoogle,
  onRefreshVerification,
  onUpdateQty,
  onSetCartQty,
  onClearCart,
  onOrderSuccess,
  profileRefreshKey = 0,
}: CartDrawerProps) {
  const [editingWeightItem, setEditingWeightItem] = useState<CartItem | null>(null);
  const [initialDraft] = useState<CheckoutDraft>(() => readCheckoutDraft());
  const [customerName, setCustomerName] = useState(
    initialDraft.customerName || user?.displayName || '',
  );
  const [customerPhone, setCustomerPhone] = useState(initialDraft.customerPhone || '');
  const [customerSector, setCustomerSector] = useState(initialDraft.customerSector || '');
  const [customerAddress, setCustomerAddress] = useState(initialDraft.customerAddress || '');
  const [customerCoords, setCustomerCoords] = useState(initialDraft.customerCoords || '');
  const [locatingGps, setLocatingGps] = useState(false);
  const [gpsStatus, setGpsStatus] = useState('');
  const [initialChatMessage, setInitialChatMessage] = useState(
    initialDraft.initialChatMessage || '',
  );
  const [customerNotes, setCustomerNotes] = useState(initialDraft.customerNotes || '');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>(
    initialDraft.paymentMethod || 'pago_movil',
  );
  const [editingSavedDetails, setEditingSavedDetails] = useState(false);
  const [showOptionalNotes, setShowOptionalNotes] = useState(false);
  const [profileVersion, setProfileVersion] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState('');
  const [googleSigningIn, setGoogleSigningIn] = useState(false);
  const [googleError, setGoogleError] = useState('');
  const { bcvRate } = useBcvRate();

  const hydratedUidRef = useRef<string | null>(null);
  const userEditedFieldsRef = useRef(false);

  const latestOrderWithDetails = useMemo(
    () =>
      customerOrders.find(
        (o) =>
          o.customerName &&
          o.customerPhone &&
          o.customerSector &&
          o.customerAddress,
      ) || null,
    [customerOrders],
  );

  const savedProfile = useMemo<SavedCustomerProfile | null>(() => {
    if (!user || !user.emailVerified) return null;
    const localSaved = readSavedProfile(user.uid);
    if (isCompleteSavedProfile(localSaved)) {
      return localSaved;
    }
    const guestSaved = readGuestProfile();
    if (isCompleteSavedProfile(guestSaved)) {
      return guestSaved;
    }
    if (latestOrderWithDetails) {
      return {
        customerName: latestOrderWithDetails.customerName,
        customerPhone: latestOrderWithDetails.customerPhone,
        customerSector: latestOrderWithDetails.customerSector || '',
        customerAddress: latestOrderWithDetails.customerAddress,
        customerCoords: latestOrderWithDetails.customerCoords || '',
        paymentMethod: latestOrderWithDetails.paymentMethod,
      };
    }
    return null;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user, latestOrderWithDetails, profileVersion, profileRefreshKey]);

  const hasSavedProfile = Boolean(savedProfile);

  const latestQuotedFeeForSector = useMemo(() => {
    const cleanSec = (customerSector || savedProfile?.customerSector || '').trim().toLowerCase();
    if (!cleanSec) return null;
    const matched = customerOrders.find(
      (o) =>
        o.deliveryFee > 0 &&
        o.status !== 'cancelled' &&
        (o.customerSector || '').trim().toLowerCase() === cleanSec,
    );
    return matched ? matched.deliveryFee : null;
  }, [customerOrders, customerSector, savedProfile]);

  // Re-sync fields when user explicitly updates profile via onboarding modal
  useEffect(() => {
    if (profileRefreshKey === 0) return;
    const updated = (user ? readSavedProfile(user.uid) : null) || readGuestProfile();
    if (!updated) return;
    if (updated.customerName) setCustomerName(updated.customerName);
    if (updated.customerPhone) setCustomerPhone(updated.customerPhone);
    if (updated.customerSector) setCustomerSector(updated.customerSector);
    if (updated.customerAddress) setCustomerAddress(updated.customerAddress);
    if (updated.customerCoords) setCustomerCoords(updated.customerCoords);
    userEditedFieldsRef.current = false;
    setEditingSavedDetails(false);
  }, [profileRefreshKey, user]);

  // Hydrate checkout details when a returning verified user opens CartDrawer or orders load
  useEffect(() => {
    if (!user || !user.emailVerified) {
      hydratedUidRef.current = null;
      userEditedFieldsRef.current = false;
      setEditingSavedDetails(false);
      return;
    }

    if (savedProfile && (!userEditedFieldsRef.current || hydratedUidRef.current !== user.uid)) {
      setCustomerName(savedProfile.customerName);
      setCustomerPhone(savedProfile.customerPhone);
      setCustomerSector(savedProfile.customerSector);
      setCustomerAddress(savedProfile.customerAddress);
      setCustomerCoords(savedProfile.customerCoords || '');
      if (savedProfile.paymentMethod) {
        setPaymentMethod(savedProfile.paymentMethod);
      }
      writeSavedProfile(user.uid, savedProfile);
      hydratedUidRef.current = user.uid;
      setEditingSavedDetails(false);
      return;
    }

    if (hydratedUidRef.current !== user.uid) {
      hydratedUidRef.current = user.uid;
      const guestSaved = readGuestProfile();
      if (guestSaved) {
        if (guestSaved.customerName && !customerName) setCustomerName(guestSaved.customerName);
        if (guestSaved.customerPhone && !customerPhone) setCustomerPhone(guestSaved.customerPhone);
        if (guestSaved.customerSector && !customerSector) setCustomerSector(guestSaved.customerSector);
        if (guestSaved.customerAddress && !customerAddress) setCustomerAddress(guestSaved.customerAddress);
        if (guestSaved.customerCoords && !customerCoords) setCustomerCoords(guestSaved.customerCoords);
      } else if (user.displayName && !customerName) {
        setCustomerName(user.displayName);
      }
    }
  }, [user, savedProfile, customerName, customerPhone, customerSector, customerAddress, customerCoords]);

  useEffect(() => {
    writeCheckoutDraft({
      customerName,
      customerPhone,
      customerSector,
      customerAddress,
      customerCoords,
      initialChatMessage,
      customerNotes,
      paymentMethod,
    });
  }, [
    customerName,
    customerPhone,
    customerSector,
    customerAddress,
    customerCoords,
    initialChatMessage,
    customerNotes,
    paymentMethod,
  ]);

  const storeById = useMemo(() => new Map(stores.map((s) => [s.id, s])), [stores]);

  const cartGroups = useMemo(() => {
    const map = new Map<string, CartItem[]>();
    const orderOfStoreIds: string[] = [];
    for (const item of cart) {
      const sid = item.product.storeId;
      const existing = map.get(sid);
      if (existing) {
        existing.push(item);
      } else {
        map.set(sid, [item]);
        orderOfStoreIds.push(sid);
      }
    }
    return orderOfStoreIds.map((storeId) => {
      const items = map.get(storeId) || [];
      const storeObj = storeById.get(storeId) || null;
      const subtotal = Number(
        items
          .reduce((acc, it) => acc + calculateLinePrice(it.product.price, it.quantity), 0)
          .toFixed(2),
      );
      return { storeId, store: storeObj, items, subtotal };
    });
  }, [cart, storeById]);

  const isMultiStore = cartGroups.length > 1;
  const closedStoreGroup = cartGroups.find((g) => !g.store || !g.store.isOpen) || null;
  const editingWeightStore = editingWeightItem
    ? storeById.get(editingWeightItem.product.storeId) || null
    : null;

  if (!isOpen) return null;

  const itemsSubtotal = Number(
    cart.reduce((acc, item) => acc + calculateLinePrice(item.product.price, item.quantity), 0).toFixed(2),
  );
  const estimatedOtherAppMarkup = itemsSubtotal * 0.25;

  const handleShareGps = () => {
    setGpsStatus('');
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setGpsStatus('Tu navegador no admite ubicación GPS automática. Podés escribir tu sector y referencias en el chat.');
      return;
    }

    setLocatingGps(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const coords = `${pos.coords.latitude.toFixed(6)},${pos.coords.longitude.toFixed(6)}`;
        setCustomerCoords(coords);
        setGpsStatus('Ubicación GPS lista para enviar al administrador.');
        setLocatingGps(false);
      },
      () => {
        setGpsStatus('No pudimos obtener el GPS. Escribí tu sector y usá el chat de ubicación.');
        setLocatingGps(false);
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 },
    );
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setFormError('');

    if (!user) {
      setFormError('Iniciá sesión con Google en 1 clic para confirmar tu pedido.');
      return;
    }
    if (cart.length === 0 || cartGroups.length === 0) return;
    if (closedStoreGroup) {
      setFormError(
        `${closedStoreGroup.store ? closedStoreGroup.store.name : 'Uno de los comercios'} acaba de cerrar y no está recibiendo pedidos. Quitá sus productos para continuar.`,
      );
      return;
    }

    const cleanName = sanitizeText(customerName || user.displayName || '', BLUEPRINT_LIMITS.NAME_MAX);
    const cleanPhone = sanitizeText(customerPhone, BLUEPRINT_LIMITS.PHONE_MAX);
    const cleanSector = sanitizeText(customerSector, BLUEPRINT_LIMITS.SECTOR_MAX);
    const cleanAddress = sanitizeText(customerAddress, BLUEPRINT_LIMITS.ADDRESS_MAX);
    const cleanCoords = sanitizeText(customerCoords, BLUEPRINT_LIMITS.COORDS_MAX);
    const cleanNotes = sanitizeText(customerNotes, BLUEPRINT_LIMITS.NOTES_MAX);
    const cleanChatMsg = sanitizeText(initialChatMessage, BLUEPRINT_LIMITS.MESSAGE_MAX);

    if (cleanName.length < BLUEPRINT_LIMITS.NAME_MIN) {
      setFormError('Ingresá tu nombre completo (mínimo 2 caracteres).');
      return;
    }
    if (cleanPhone.length < BLUEPRINT_LIMITS.PHONE_MIN) {
      setFormError('Ingresá un teléfono o WhatsApp válido para avisarte al llegar.');
      return;
    }
    if (cleanSector.length < BLUEPRINT_LIMITS.SECTOR_MIN) {
      setFormError('Indicá tu sector o barrio para que el administrador calcule tu tarifa ($1, $2, $3 o $5).');
      return;
    }
    if (cleanAddress.length < BLUEPRINT_LIMITS.ADDRESS_MIN) {
      setFormError('Ingresá la dirección exacta de entrega.');
      return;
    }

    setSubmitting(true);
    const timestamp = Date.now();
    const baseCode = `BM-${String(timestamp).slice(-4)}`;
    const subtotalFixed = Number(itemsSubtotal.toFixed(2));
    const combinedItemsForEmail: Order['items'] = [];
    let lastAttemptedOrderId = '';

    try {
      for (let idx = 0; idx < cartGroups.length; idx++) {
        const group = cartGroups[idx];
        const storeObj = group.store;
        if (!storeObj) continue;

        const orderId = `ord_${timestamp}_${idx}_${Math.random().toString(36).slice(2, 6)}`;
        lastAttemptedOrderId = orderId;
        const orderCode = buildOrderCode(baseCode, idx, cartGroups.length);
        const groupSubtotal = Number(group.subtotal.toFixed(2));
        const cleanStoreName = sanitizeText(storeObj.name, BLUEPRINT_LIMITS.NAME_MAX);
        const groupNotes = formatMultiStoreNote(
          cleanNotes,
          baseCode,
          cartGroups.length,
          BLUEPRINT_LIMITS.NOTES_MAX,
        );
        const boundedItems = group.items.slice(0, BLUEPRINT_LIMITS.MAX_ORDER_ITEMS).map((c) => ({
          productId: c.product.id,
          name: sanitizeText(c.product.name, BLUEPRINT_LIMITS.NAME_MAX),
          unit: sanitizeText(c.product.unit, BLUEPRINT_LIMITS.UNIT_MAX),
          price: Number(c.product.price),
          quantity: c.quantity,
        }));

        await setDoc(doc(db, 'orders', orderId), {
          orderCode,
          storeId: storeObj.id,
          storeName: cleanStoreName,
          merchantUid: storeObj.merchantUid || '',
          customerId: user.uid,
          customerName: cleanName,
          customerPhone: cleanPhone,
          customerAddress: cleanAddress,
          customerSector: cleanSector,
          customerCoords: cleanCoords,
          customerNotes: groupNotes,
          paymentMethod,
          items: boundedItems,
          itemsSubtotal: groupSubtotal,
          deliveryFee: 0,
          totalAmount: groupSubtotal,
          status: 'quoting',
          merchantNotified: false,
          paymentReference: '',
          paymentReceiptPhoto: '',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });

        for (const item of boundedItems) {
          combinedItemsForEmail.push({
            ...item,
            name: isMultiStore
              ? sanitizeText(`[${cleanStoreName}] ${item.name}`, BLUEPRINT_LIMITS.NAME_MAX)
              : item.name,
          });
        }

        // Attach the customer's optional initial location chat message to the primary order
        if (idx === 0 && cleanChatMsg.length > 0) {
          const msgId = `msg_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
          try {
            await setDoc(doc(db, 'orders', orderId, 'messages', msgId), {
              orderId,
              customerId: user.uid,
              senderId: user.uid,
              senderName: cleanName,
              senderRole: 'customer',
              text: cleanChatMsg,
              createdAt: serverTimestamp(),
            });
          } catch (chatErr) {
            console.error('Error sending initial order chat message:', chatErr);
          }
        }
      }

      try {
        const idToken = await user.getIdToken();
        const combinedStoreName = isMultiStore
          ? sanitizeText(
              `${cartGroups.length} tiendas: ${cartGroups.map((g) => g.store?.name || 'Tienda').join(' + ')}`,
              BLUEPRINT_LIMITS.NAME_MAX,
            )
          : sanitizeText(cartGroups[0]?.store?.name || '', BLUEPRINT_LIMITS.NAME_MAX);
        void notifyAdminOrderByEmail(idToken, {
          eventType: 'new_order',
          orderCode: baseCode,
          storeName: combinedStoreName,
          customerName: cleanName,
          customerPhone: cleanPhone,
          customerSector: cleanSector,
          customerAddress: cleanAddress,
          customerCoords: cleanCoords,
          customerNotes: formatMultiStoreNote(
            cleanNotes,
            baseCode,
            cartGroups.length,
            BLUEPRINT_LIMITS.NOTES_MAX,
          ),
          paymentMethod: PAYMENT_METHOD_LABELS[paymentMethod] || paymentMethod,
          itemsSubtotal: subtotalFixed,
          deliveryFee: 0,
          totalAmount: subtotalFixed,
          items: combinedItemsForEmail.slice(0, BLUEPRINT_LIMITS.MAX_ORDER_ITEMS),
        });
      } catch {
        // Non-blocking notification
      }

      const latestProfile = {
        customerName: cleanName,
        customerPhone: cleanPhone,
        customerSector: cleanSector,
        customerAddress: cleanAddress,
        customerCoords: cleanCoords,
        paymentMethod,
      };
      writeSavedProfile(user.uid, latestProfile);
      writeGuestProfile(latestProfile);
      setProfileVersion((v) => v + 1);
      userEditedFieldsRef.current = false;
      setEditingSavedDetails(false);
      setShowOptionalNotes(false);
      setInitialChatMessage('');
      setCustomerNotes('');
      onClearCart();
      onOrderSuccess(baseCode);
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.CREATE, `orders/${lastAttemptedOrderId || 'batch'}`);
      } catch {
        // Structured error already logged by handleFirestoreError
      }
      setFormError(
        'No pudimos registrar tu pedido en este momento. Verificá tu conexión o que tu correo esté verificado e intentá nuevamente.',
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-stretch justify-end bg-[#131642]/50 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label="Carrito de compras"
      onClick={onClose}
    >
      <div
        className="w-full sm:max-w-md bg-[#F7F4FF] h-[92dvh] sm:h-full rounded-t-3xl sm:rounded-none flex flex-col shadow-2xl border-t sm:border-t-0 sm:border-l border-[#D6CCFF] overflow-hidden animate-bx-enter"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="hidden sm:block h-1 w-full bx-gradient-brand" aria-hidden="true" />
        <div className="sm:hidden pt-2.5 pb-1 flex justify-center bg-[#EDE7FF]/40" aria-hidden="true">
          <span className="w-10 h-1.5 rounded-full bg-[#C9BDFF]" />
        </div>
        {/* Drawer Header */}
        <div className="px-4 sm:px-6 py-3.5 sm:py-4 border-b border-[#D6CCFF] bg-[#EDE7FF]/40 flex items-center justify-between">
          <div>
            <h2 className="font-display text-lg font-bold text-[#131642]">Tu carrito</h2>
            {cartGroups.length > 0 && (
              <p className="text-xs text-[#2D3282] font-medium mt-0.5">
                {isMultiStore
                  ? `${cartGroups.length} tiendas en tu carrito · Un solo pago`
                  : `${cartGroups[0].store?.name || 'Comercio'} · Precio real de tienda`}
              </p>
            )}
          </div>
          <button
            onClick={onClose}
            aria-label="Cerrar carrito"
            className="w-10 h-10 sm:w-9 sm:h-9 rounded-lg flex items-center justify-center text-[#5B5988] hover:bg-[#DDD5FF] hover:text-[#131642] transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Drawer Content */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-5 sm:space-y-6">
          {cart.length === 0 || cartGroups.length === 0 ? (
            <div className="py-16 text-center">
              <ShoppingCart className="w-10 h-10 text-[#8B7CE8] mx-auto mb-3" />
              <p className="font-display text-base font-semibold text-[#131642] mb-1">
                Tu carrito está vacío
              </p>
              <p className="text-sm text-[#5B5988] max-w-xs mx-auto">
                Sumá productos de una o varias tiendas al mismo carrito y pagá todo junto en un solo envío.
              </p>
            </div>
          ) : (
            <>
              {/* Line Items Grouped by Store */}
              <div className="space-y-4 border-b border-[#D6CCFF] pb-4">
                {cartGroups.map((group) => {
                  const groupStoreClosed = !group.store || !group.store.isOpen;
                  return (
                    <div
                      key={group.storeId}
                      className={`rounded-xl border overflow-hidden ${
                        groupStoreClosed
                          ? 'border-red-300 bg-red-50/40'
                          : 'border-[#C9BDFF] bg-[#F7F4FF]'
                      }`}
                    >
                      <div className="px-3 py-2 bg-[#EDE7FF]/80 border-b border-[#D6CCFF] flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-[#131642] truncate">
                            {group.store?.name || 'Comercio'}
                          </p>
                          {groupStoreClosed && (
                            <p className="text-[11px] font-semibold text-red-700">
                              Local cerrado — quitá estos productos para enviar
                            </p>
                          )}
                        </div>
                        <span className="font-mono text-xs font-bold text-[#2D3282] tabular-nums shrink-0">
                          {formatMoney(group.subtotal)}
                        </span>
                      </div>

                      <div className="divide-y divide-[#E3DBFF] px-3">
                        {group.items.map((item) => {
                          const { product, quantity } = item;
                          const byWeight = isSoldByWeight(product, group.store?.category);
                          const step = byWeight ? WEIGHT_STEP_KG : 1;
                          const willRemove = byWeight
                            ? quantity <= WEIGHT_STEP_KG + 0.001
                            : quantity <= 1;

                          return (
                            <div key={product.id} className="py-2.5 flex items-center justify-between gap-2.5">
                              <div className="flex items-center gap-2.5 min-w-0 flex-1">
                                <div className="w-12 h-12 rounded-xl overflow-hidden bg-[#EDE7FF] border border-[#C9BDFF] shrink-0">
                                  <ProductVisual
                                    imageKey={product.imageKey}
                                    customPhoto={product.customPhoto}
                                    category={product.category}
                                    name={product.name}
                                    unit={product.unit}
                                    compact
                                  />
                                </div>
                                <div className="min-w-0">
                                  <p className="text-sm font-medium text-[#131642] truncate">
                                    {product.name}
                                  </p>
                                  <p className="text-xs text-[#5B5988] font-mono tabular-nums">
                                    {formatMoney(product.price)} {byWeight ? '/ kg' : `· ${product.unit}`}
                                  </p>
                                  {byWeight && (
                                    <button
                                      type="button"
                                      onClick={() => setEditingWeightItem(item)}
                                      className="mt-1 inline-flex items-center gap-1 text-[11px] font-semibold text-[#2D3282] hover:text-[#3F6212] underline underline-offset-2"
                                    >
                                      <Scale className="w-3 h-3" />
                                      Cambiar peso ({formatWeightKg(quantity)})
                                    </button>
                                  )}
                                </div>
                              </div>
                              <div className="flex items-center gap-2 shrink-0">
                                <div className="inline-flex items-center border border-[#C4B5FD] rounded-lg bg-[#EDE7FF]">
                                  <button
                                    type="button"
                                    onClick={() => onUpdateQty(product.id, -step)}
                                    aria-label={`Restar ${product.name}`}
                                    className="w-9 h-9 sm:w-7 sm:h-7 flex items-center justify-center text-[#131642] hover:bg-[#F7F4FF] rounded-l-lg"
                                  >
                                    {willRemove ? (
                                      <Trash2 className="w-3.5 h-3.5 text-red-600" />
                                    ) : (
                                      <Minus className="w-3.5 h-3.5" />
                                    )}
                                  </button>
                                  {byWeight ? (
                                    <button
                                      type="button"
                                      onClick={() => setEditingWeightItem(item)}
                                      title="Cambiar peso"
                                      className="min-w-[3.2rem] px-1 text-center text-[11px] font-mono font-bold text-[#131642] tabular-nums hover:text-[#2D3282]"
                                    >
                                      {formatWeightKg(quantity)}
                                    </button>
                                  ) : (
                                    <span className="w-6 text-center text-xs font-mono font-semibold text-[#131642] tabular-nums">
                                      {quantity}
                                    </span>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() => onUpdateQty(product.id, step)}
                                    aria-label={`Sumar ${product.name}`}
                                    className="w-9 h-9 sm:w-7 sm:h-7 flex items-center justify-center text-[#131642] hover:bg-[#F7F4FF] rounded-r-lg"
                                  >
                                    <Plus className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                                <span className="text-sm font-mono font-semibold text-[#131642] tabular-nums w-16 text-right">
                                  {formatMoney(calculateLinePrice(product.price, quantity))}
                                </span>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Price Transparency Breakdown */}
              <div className="bg-[#EDE7FF]/70 border border-[#C4B5FD]/80 rounded-xl p-4 space-y-2.5 text-sm">
                <div className="flex items-center justify-between text-[#43426F]">
                  <span>
                    {isMultiStore
                      ? `Productos (${cartGroups.length} tiendas)`
                      : 'Productos (100% para el comercio)'}
                  </span>
                  <span className="font-mono tabular-nums text-[#131642]">
                    {formatMoney(itemsSubtotal)}
                  </span>
                </div>
                <div className="flex items-center justify-between text-[#43426F]">
                  <span className="inline-flex items-center gap-1.5">
                    <Bike className="w-3.5 h-3.5 text-[#4D7C0F]" />
                    Envío en moto según sector
                  </span>
                  <span className="font-mono text-xs font-semibold text-[#2D3282]">
                    $1, $2, $3 o $5 (a cotizar)
                  </span>
                </div>
                <div className="pt-2.5 border-t border-[#C4B5FD] space-y-1">
                  <div className="flex items-center justify-between font-semibold text-[#131642] text-base">
                    <span>Subtotal productos</span>
                    <span className="font-mono tabular-nums">{formatMoney(itemsSubtotal)}</span>
                  </div>
                  {bcvRate && (
                    <div className="flex items-center justify-between text-xs text-[#2D3282]">
                      <span>Ref. BCV ({formatBcvRate(bcvRate)})</span>
                      <span className="font-mono font-bold tabular-nums text-[#131642]">
                        ≈ {formatBs(itemsSubtotal, bcvRate)}
                      </span>
                    </div>
                  )}
                </div>
                <p className="text-xs text-[#43426F] leading-relaxed">
                  Al enviar tu pedido compartís tu sector o ubicación GPS. El administrador asignará la tarifa exacta ($1, $2, $3 o $5) y podrás escribir referencias en el chat.
                </p>
                <p className="text-xs text-[#3F6212] font-medium pt-0.5 flex items-center gap-1.5">
                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                  <span>
                    Ahorrás aprox. {formatMoney(estimatedOtherAppMarkup)} frente a apps que cobran recargo por producto.
                  </span>
                </p>
              </div>

              {/* Checkout Form */}
              {!user ? (
                <div className="bg-[#F7F4FF] border border-[#C4B5FD] rounded-xl p-5 text-center space-y-3">
                  <p className="text-sm font-medium text-[#131642]">
                    Creá tu cuenta o ingresá para enviar tu pedido
                  </p>
                  <p className="text-xs text-[#5B5988]">
                    Ingresá en 1 clic con Google o registrate con tu correo para recibir tu tarifa de envío y chatear en vivo.
                  </p>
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
                            setGoogleError('El navegador bloqueó la ventana emergente de Google. Permití ventanas emergentes e intentá nuevamente.');
                          } else if (code === 'auth/popup-closed-by-user') {
                            setGoogleError('Se cerró la ventana de Google antes de completar el registro.');
                          } else {
                            setGoogleError(`No se pudo iniciar con Google${code ? ` (${code})` : ''}.`);
                          }
                        })
                        .finally(() => setGoogleSigningIn(false));
                    }}
                    className="w-full inline-flex items-center justify-center gap-2 px-3 py-2.5 bx-gradient-brand bx-gradient-brand-hover text-white text-xs font-semibold rounded-lg transition-all disabled:opacity-60"
                  >
                    <LogIn className="w-3.5 h-3.5" />
                    {googleSigningIn ? 'Conectando con Google...' : 'Continuar con Google (1 clic)'}
                  </button>

                  {googleError && (
                    <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg p-2.5 text-left leading-relaxed">
                      {googleError}
                    </p>
                  )}

                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => onOpenAuth('register')}
                      className="inline-flex items-center justify-center gap-1.5 px-3 py-2 bg-[#EDE7FF] border border-[#C4B5FD] text-[#131642] text-xs font-semibold rounded-lg hover:bg-[#DDD5FF] transition-colors"
                    >
                      Registrarme con correo
                    </button>
                    <button
                      type="button"
                      onClick={() => onOpenAuth('login')}
                      className="inline-flex items-center justify-center gap-1.5 px-3 py-2 bg-[#131642] text-white text-xs font-semibold rounded-lg hover:bg-[#131642] transition-colors"
                    >
                      <LogIn className="w-3.5 h-3.5" />
                      Ya tengo cuenta
                    </button>
                  </div>
                </div>
              ) : !user.emailVerified ? (
                <EmailVerificationNotice
                  user={user}
                  onRefreshVerification={onRefreshVerification}
                  compact
                />
              ) : (
                <form id="checkout-form" onSubmit={handleSubmit} className="space-y-4">
                  {/* Returning Buyer Saved Summary vs First-Time/Edit Form */}
                  {hasSavedProfile && !editingSavedDetails ? (
                    <div className="bg-[#EDE7FF]/80 border border-[#C4B5FD] rounded-xl p-3.5 space-y-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold text-[#131642] inline-flex items-center gap-1.5">
                          <CheckCircle2 className="w-4 h-4 text-[#4D7C0F] shrink-0" />
                          Datos de entrega guardados
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            userEditedFieldsRef.current = true;
                            setEditingSavedDetails(true);
                          }}
                          className="inline-flex items-center gap-1 text-xs font-semibold text-[#2D3282] hover:text-[#131642] underline underline-offset-2 py-1"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                          Cambiar datos
                        </button>
                      </div>

                      <div className="bg-[#F7F4FF] border border-[#D6CCFF] rounded-lg p-3 space-y-1.5 text-xs text-[#2E2D59]">
                        <p className="flex items-center gap-2 font-semibold text-[#131642]">
                          <UserIcon className="w-3.5 h-3.5 text-[#3730A3] shrink-0" />
                          <span className="truncate">{customerName}</span>
                        </p>
                        <p className="flex items-center gap-2">
                          <Phone className="w-3.5 h-3.5 text-[#4D7C0F] shrink-0" />
                          <span className="font-mono">{customerPhone}</span>
                        </p>
                        <p className="flex items-start gap-2">
                          <MapPin className="w-3.5 h-3.5 text-[#4D7C0F] shrink-0 mt-0.5" />
                          <span>
                            <strong className="text-[#131642]">{customerSector}</strong> — {customerAddress}
                          </span>
                        </p>
                        {customerCoords && (
                          <p className="flex items-center gap-2 text-[11px] text-[#3F6212] font-medium">
                            <LocateFixed className="w-3.5 h-3.5 shrink-0" />
                            <span>Ubicación GPS guardada ({customerCoords})</span>
                          </p>
                        )}
                      </div>

                      {latestQuotedFeeForSector !== null ? (
                        <p className="text-[11px] text-[#365314] font-medium">
                          Tarifa habitual en tu sector: <strong className="font-mono">{formatMoney(latestQuotedFeeForSector)}</strong> (el administrador la confirma al recibir).
                        </p>
                      ) : (
                        <p className="text-[11px] text-[#5B5988]">
                          Solo elegí tu método de pago abajo y enviá tu pedido en segundos.
                        </p>
                      )}
                    </div>
                  ) : (
                    <div className="space-y-3.5">
                      {hasSavedProfile && editingSavedDetails && (
                        <div className="flex items-center justify-between gap-2 bg-[#EDE7FF] border border-[#C4B5FD] rounded-lg px-3 py-2 text-xs">
                          <span className="font-semibold text-[#131642]">Editando tus datos guardados</span>
                          <button
                            type="button"
                            onClick={() => {
                              const cleanN = sanitizeText(customerName, BLUEPRINT_LIMITS.NAME_MAX);
                              const cleanP = sanitizeText(customerPhone, BLUEPRINT_LIMITS.PHONE_MAX);
                              const cleanS = sanitizeText(customerSector, BLUEPRINT_LIMITS.SECTOR_MAX);
                              const cleanA = sanitizeText(customerAddress, BLUEPRINT_LIMITS.ADDRESS_MAX);
                              if (
                                cleanN.length < BLUEPRINT_LIMITS.NAME_MIN ||
                                cleanP.length < BLUEPRINT_LIMITS.PHONE_MIN ||
                                cleanS.length < BLUEPRINT_LIMITS.SECTOR_MIN ||
                                cleanA.length < BLUEPRINT_LIMITS.ADDRESS_MIN
                              ) {
                                setFormError('Completá nombre, teléfono, sector y dirección antes de guardar.');
                                return;
                              }
                              setFormError('');
                              writeSavedProfile(user.uid, {
                                customerName: cleanN,
                                customerPhone: cleanP,
                                customerSector: cleanS,
                                customerAddress: cleanA,
                                customerCoords: sanitizeText(customerCoords, BLUEPRINT_LIMITS.COORDS_MAX),
                                paymentMethod,
                              });
                              setProfileVersion((v) => v + 1);
                              userEditedFieldsRef.current = false;
                              setEditingSavedDetails(false);
                            }}
                            className="font-semibold text-[#3F6212] hover:text-[#131642] underline underline-offset-2"
                          >
                            Guardar y ocultar
                          </button>
                        </div>
                      )}

                      <div>
                        <label className="block text-xs font-medium text-[#2E2D59] mb-1">
                          Tu nombre
                        </label>
                        <input
                          type="text"
                          required
                          value={customerName}
                          onChange={(e) => {
                            userEditedFieldsRef.current = true;
                            setCustomerName(e.target.value);
                          }}
                          placeholder="Ej. Laura Gómez"
                          maxLength={BLUEPRINT_LIMITS.NAME_MAX}
                          className="w-full px-3 py-2 text-sm border border-[#C4B5FD] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#84CC16]/25 focus:border-[#2D3282]"
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-medium text-[#2E2D59] mb-1">
                          Teléfono / WhatsApp (para avisarte cuando llega la moto)
                        </label>
                        <input
                          type="tel"
                          required
                          value={customerPhone}
                          onChange={(e) => {
                            userEditedFieldsRef.current = true;
                            setCustomerPhone(e.target.value);
                          }}
                          placeholder="Ej. +58 412 555 1234"
                          maxLength={BLUEPRINT_LIMITS.PHONE_MAX}
                          className="w-full px-3 py-2 text-sm border border-[#C4B5FD] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#84CC16]/25 focus:border-[#2D3282]"
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-medium text-[#2E2D59] mb-1">
                          Sector o zona (para asignar envío de $1, $2, $3 o $5)
                        </label>
                        <input
                          type="text"
                          required
                          value={customerSector}
                          onChange={(e) => {
                            userEditedFieldsRef.current = true;
                            setCustomerSector(e.target.value);
                          }}
                          placeholder="Ej. Sector Centro / Urb. Las Acacias / Zona Norte"
                          maxLength={BLUEPRINT_LIMITS.SECTOR_MAX}
                          className="w-full px-3 py-2 text-sm border border-[#C4B5FD] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#84CC16]/25 focus:border-[#2D3282]"
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-medium text-[#2E2D59] mb-1">
                          Dirección exacta y piso/casa
                        </label>
                        <input
                          type="text"
                          required
                          value={customerAddress}
                          onChange={(e) => {
                            userEditedFieldsRef.current = true;
                            setCustomerAddress(e.target.value);
                          }}
                          placeholder="Ej. Av. Bolívar, Casa 4 / Piso 2"
                          maxLength={BLUEPRINT_LIMITS.ADDRESS_MAX}
                          className="w-full px-3 py-2 text-sm border border-[#C4B5FD] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#84CC16]/25 focus:border-[#2D3282]"
                        />
                      </div>

                      {/* Share GPS Location */}
                      <div className="bg-[#EDE7FF]/70 border border-[#C4B5FD] rounded-lg p-3 space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-medium text-[#131642] flex items-center gap-1.5">
                            <MapPin className="w-3.5 h-3.5 text-[#3730A3]" />
                            Ubicación GPS (opcional)
                          </span>
                          {customerCoords && (
                            <button
                              type="button"
                              onClick={() => {
                                userEditedFieldsRef.current = true;
                                setCustomerCoords('');
                                setGpsStatus('');
                              }}
                              className="text-[11px] text-[#5B5988] hover:text-[#131642] underline"
                            >
                              Quitar GPS
                            </button>
                          )}
                        </div>

                        <button
                          type="button"
                          onClick={() => {
                            userEditedFieldsRef.current = true;
                            handleShareGps();
                          }}
                          disabled={locatingGps}
                          className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 text-xs font-medium bg-[#F7F4FF] border border-[#C4B5FD] text-[#131642] rounded-lg hover:bg-[#DDD5FF]/70 transition-colors disabled:opacity-60"
                        >
                          <LocateFixed className="w-3.5 h-3.5 text-[#4D7C0F]" />
                          {locatingGps
                            ? 'Obteniendo ubicación...'
                            : customerCoords
                              ? `Ubicación guardada (${customerCoords})`
                              : 'Compartir mi ubicación GPS actual'}
                        </button>

                        {gpsStatus && (
                          <p className="text-[11px] text-[#365314]">{gpsStatus}</p>
                        )}
                      </div>
                    </div>
                  )}

                  <div>
                    <label className="block text-xs font-medium text-[#2E2D59] mb-1.5">
                      <span className="inline-flex items-center gap-1.5">
                        <Wallet className="w-3.5 h-3.5 text-[#3730A3]" />
                        Método de pago único (productos + envío a una misma cuenta)
                      </span>
                    </label>
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                      {(
                        [
                          'pago_movil',
                          'transferencia',
                          'zelle',
                          'binance',
                          ...(operatorConfig?.efectivoEnabled !== false ? (['efectivo'] as const) : []),
                        ] as PaymentMethod[]
                      ).map((method) => (
                        <button
                          key={method}
                          type="button"
                          onClick={() => setPaymentMethod(method)}
                          className={`px-3 py-2.5 sm:py-2 text-xs font-semibold rounded-lg border transition-all min-h-[40px] sm:min-h-0 ${
                            paymentMethod === method
                              ? 'bx-gradient-brand text-white border-transparent shadow-xs'
                              : 'bg-[#F7F4FF] text-[#2E2D59] border-[#C4B5FD] hover:bg-[#EDE7FF]'
                          }`}
                        >
                          {PAYMENT_METHOD_LABELS[method]}
                        </button>
                      ))}
                    </div>

                    <div className="mt-2.5 bg-[#EDE7FF] border border-[#C4B5FD] rounded-xl p-3.5 text-xs text-[#2E2D59] space-y-2">
                      <div className="flex items-start gap-2.5">
                        <span className="w-7 h-7 rounded-lg bg-[#131642] text-[#C6FF00] flex items-center justify-center shrink-0 mt-0.5">
                          <Lock className="w-3.5 h-3.5" />
                        </span>
                        <div className="space-y-1 min-w-0">
                          <p className="font-bold text-[#131642]">
                            {paymentMethod === 'efectivo'
                              ? 'Monto final en efectivo al confirmar el delivery'
                              : `Los datos de ${PAYMENT_METHOD_LABELS[paymentMethod]} aparecerán al confirmar el delivery`}
                          </p>
                          <p className="text-[11px] text-[#43426F] leading-relaxed">
                            Ahora solo se registra tu compra de{' '}
                            <strong className="font-mono text-[#131642] tabular-nums">
                              {formatMoney(itemsSubtotal)}
                            </strong>
                            . Apenas la flota asigne el costo del envío ($1–$5), te mostraremos en{' '}
                            <strong className="text-[#131642]">Mis Pedidos</strong> el total exacto
                            (productos + delivery)
                            {paymentMethod === 'efectivo'
                              ? ' para pagar al recibir.'
                              : ` junto con los datos de ${PAYMENT_METHOD_LABELS[paymentMethod]} para pagar y anotar la referencia.`}
                          </p>
                        </div>
                      </div>
                      {operatorConfig?.adminWhatsapp && (
                        <a
                          href={buildWhatsAppAdminCoordUrl(operatorConfig.adminWhatsapp)}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 pt-1 text-[11px] font-semibold text-[#3F6212] hover:text-[#1E225B] underline underline-offset-2"
                        >
                          <MessageCircle className="w-3.5 h-3.5" />
                          Dudas sobre el envío por WhatsApp ({operatorConfig.adminWhatsapp})
                          <ExternalLink className="w-3 h-3" />
                        </a>
                      )}
                    </div>
                  </div>

                  {/* Optional notes & chat reference (compact toggle for returning buyers) */}
                  {hasSavedProfile && !editingSavedDetails && !showOptionalNotes && !customerNotes && !initialChatMessage ? (
                    <button
                      type="button"
                      onClick={() => setShowOptionalNotes(true)}
                      className="text-xs font-medium text-[#2D3282] hover:text-[#131642] underline underline-offset-2"
                    >
                      + Agregar nota para la tienda o indicación extra (opcional)
                    </button>
                  ) : (
                    <div className="space-y-3">
                      <div>
                        <label className="block text-xs font-medium text-[#2E2D59] mb-1">
                          <span className="inline-flex items-center gap-1">
                            <MessageSquare className="w-3.5 h-3.5 text-[#3730A3]" />
                            Describí dónde estás ubicado para el chat (opcional)
                          </span>
                        </label>
                        <textarea
                          rows={2}
                          value={initialChatMessage}
                          onChange={(e) => setInitialChatMessage(e.target.value)}
                          placeholder="Ej. Portón marrón frente a la escuela, a dos cuadras de la avenida..."
                          maxLength={BLUEPRINT_LIMITS.MESSAGE_MAX}
                          className="w-full px-3 py-2 text-sm border border-[#C4B5FD] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#84CC16]/25 focus:border-[#2D3282] resize-none"
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-medium text-[#2E2D59] mb-1">
                          Notas para la tienda (opcional)
                        </label>
                        <textarea
                          rows={2}
                          value={customerNotes}
                          onChange={(e) => setCustomerNotes(e.target.value)}
                          placeholder="Ej. Paltas maduras para hoy, sin cebolla..."
                          maxLength={BLUEPRINT_LIMITS.NOTES_MAX}
                          className="w-full px-3 py-2 text-sm border border-[#C4B5FD] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#84CC16]/25 focus:border-[#2D3282] resize-none"
                        />
                      </div>
                    </div>
                  )}

                  {formError && (
                    <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg p-3">
                      {formError}
                    </p>
                  )}
                </form>
              )}
            </>
          )}
        </div>

        {/* Drawer Footer */}
        {cart.length > 0 && cartGroups.length > 0 && user && user.emailVerified && (
          <div className="p-5 border-t border-[#D6CCFF] bg-[#F7F4FF]">
            <button
              type="submit"
              form="checkout-form"
              disabled={submitting || Boolean(closedStoreGroup)}
              className="w-full py-3 px-4 bx-gradient-brand bx-gradient-brand-hover text-white text-sm font-semibold rounded-lg shadow-sm shadow-[#131642]/15 transition-all disabled:opacity-60 flex items-center justify-between gap-2"
            >
              <span className="truncate">
                {submitting
                  ? 'Enviando pedido...'
                  : closedStoreGroup
                    ? 'Quitá el local cerrado'
                    : isMultiStore
                      ? `Enviar pedido (${cartGroups.length} tiendas)`
                      : 'Enviar pedido y pedir tarifa'}
              </span>
              <span className="font-mono tabular-nums text-[#C6FF00] shrink-0">
                {formatMoney(itemsSubtotal)} + envío
              </span>
            </button>
          </div>
        )}
      </div>

      <WeightPickerModal
        product={editingWeightItem?.product || null}
        store={editingWeightStore}
        initialQty={editingWeightItem?.quantity || 0}
        onClose={() => setEditingWeightItem(null)}
        onConfirm={(prod, qtyKg) => onSetCartQty(prod, qtyKg)}
        onRemove={() => {
          if (editingWeightItem) onSetCartQty(editingWeightItem.product, 0);
        }}
      />
    </div>
  );
}
