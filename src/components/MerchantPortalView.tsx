import { useEffect, useMemo, useRef, useState } from 'react';
import { type User } from 'firebase/auth';
import {
  collection,
  doc,
  onSnapshot,
  query,
  serverTimestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  Bell,
  BellRing,
  CheckCircle2,
  Clock,
  LogIn,
  PackageCheck,
  Store as StoreIcon,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  playOrderAlertChime,
  requestBrowserNotificationPermission,
  triggerBrowserNotification,
} from '../lib/notifications';
import { calculateLinePrice, formatOrderItemQty } from '../lib/weightPricing';
import {
  formatMoney,
  formatTimestamp,
  ORDER_STATUS_META,
  PAYMENT_METHOD_LABELS,
  type Order,
  type Product,
  type Store,
} from '../types';
import { EmailVerificationNotice } from './EmailVerificationNotice';
import { MerchantProductsTab } from './MerchantProductsTab';

interface MerchantPortalViewProps {
  user: User | null;
  isAdmin: boolean;
  stores: Store[];
  products: Product[];
  adminOrders: Order[];
  onSignIn: () => Promise<void>;
  onOpenAuth?: (mode: 'login' | 'register') => void;
  onRefreshVerification?: () => Promise<void>;
}

export function MerchantPortalView({
  user,
  isAdmin,
  stores,
  products,
  adminOrders,
  onSignIn,
  onOpenAuth,
  onRefreshVerification,
}: MerchantPortalViewProps) {
  const [linkedStoreId, setLinkedStoreId] = useState<string | null>(null);
  const [selectedAdminStoreId, setSelectedAdminStoreId] = useState<string>('');
  const [merchantOrders, setMerchantOrders] = useState<Order[]>([]);
  const [ordersLoading, setOrdersLoading] = useState(false);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [notifPermission, setNotifPermission] = useState<NotificationPermission>(
    typeof window !== 'undefined' && 'Notification' in window
      ? Notification.permission
      : 'denied',
  );
  const [claimingStore, setClaimingStore] = useState(false);
  const [updatingOrderId, setUpdatingOrderId] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<'orders' | 'stock'>('orders');
  const [signInError, setSignInError] = useState('');
  const [linkError, setLinkError] = useState('');
  const [claimError, setClaimError] = useState('');
  const [ordersError, setOrdersError] = useState('');
  const [actionError, setActionError] = useState('');
  const seenOrderIdsRef = useRef<Set<string>>(new Set());
  const initialSnapshotLoadedRef = useRef(false);

  // Discover store assigned to this merchant's verified email
  useEffect(() => {
    if (!user || !user.email || !user.emailVerified || isAdmin) {
      setLinkedStoreId(null);
      setLinkError('');
      return;
    }

    const q = query(
      collection(db, 'merchantLinks'),
      where('merchantEmail', '==', user.email.toLowerCase()),
    );

    const unsub = onSnapshot(
      q,
      (snap) => {
        setLinkError('');
        if (!snap.empty) {
          const link = snap.docs[0].data() as { storeId: string };
          setLinkedStoreId(link.storeId);
        } else {
          setLinkedStoreId(null);
        }
      },
      (err) => {
        console.warn('Merchant link lookup failed:', err.message);
        setLinkedStoreId(null);
        setLinkError('No se pudo verificar el acceso de tu comercio. Verificá tu conexión y las reglas de Firebase.');
      },
    );

    return () => unsub();
  }, [user, isAdmin]);

  // Default selected store for Admin preview
  useEffect(() => {
    if (isAdmin && stores.length > 0 && !selectedAdminStoreId) {
      setSelectedAdminStoreId(stores[0].id);
    }
  }, [isAdmin, stores, selectedAdminStoreId]);

  const activeStoreId = isAdmin ? selectedAdminStoreId : linkedStoreId;
  const activeStore = useMemo(
    () => stores.find((s) => s.id === activeStoreId) || null,
    [stores, activeStoreId],
  );

  // Claim merchantUid on the store automatically or via button if needed
  const handleClaimStore = async () => {
    if (!user || !activeStore || activeStore.merchantUid === user.uid) return;
    setClaimError('');
    setClaimingStore(true);
    try {
      await updateDoc(doc(db, 'stores', activeStore.id), {
        merchantUid: user.uid,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.UPDATE, `stores/${activeStore.id}`);
      } catch {
        // Logged above
      }
      setClaimError(
        'No se pudo vincular tu local. Verificá tu conexión y que las reglas de Firebase estén publicadas.',
      );
    } finally {
      setClaimingStore(false);
    }
  };

  // Subscribe to orders for non-admin linked merchant
  useEffect(() => {
    if (!user || isAdmin || !activeStore || activeStore.merchantUid !== user.uid) {
      setMerchantOrders([]);
      initialSnapshotLoadedRef.current = false;
      return;
    }

    setOrdersLoading(true);
    const q = query(
      collection(db, 'orders'),
      where('merchantUid', '==', user.uid),
    );

    const unsub = onSnapshot(
      q,
      (snap) => {
        const list = snap.docs
          .map((d) => ({ id: d.id, ...d.data() }) as Order)
          .sort((a, b) => (b.createdAt?.toMillis() || 0) - (a.createdAt?.toMillis() || 0));

        if (initialSnapshotLoadedRef.current) {
          for (const ord of list) {
            if (!seenOrderIdsRef.current.has(ord.id) && ord.status === 'new') {
              if (soundEnabled) playOrderAlertChime('new_order');
              triggerBrowserNotification(
                `Nuevo pedido ${ord.orderCode} — ${ord.storeName}`,
                `${ord.customerName} pidió ${ord.items.length} producto(s) por ${formatMoney(ord.itemsSubtotal)}.`,
              );
            }
          }
        }
        seenOrderIdsRef.current = new Set(list.map((o) => o.id));
        initialSnapshotLoadedRef.current = true;

        setOrdersError('');
        setMerchantOrders(list);
        setOrdersLoading(false);
      },
      (err) => {
        const code = (err as { code?: string })?.code;
        console.warn('Merchant orders unavailable (verify firestore.rules are published):', code, err.message);
        setMerchantOrders([]);
        setOrdersLoading(false);
        setOrdersError(
          code === 'permission-denied'
            ? 'No se pudieron leer tus pedidos por permisos de Firestore. Verificá que las reglas actualizadas estén publicadas.'
            : 'No se pudieron cargar los pedidos en este momento. Revisá tu conexión a internet.',
        );
      },
    );

    return () => unsub();
  }, [user, isAdmin, activeStore, soundEnabled]);

  const visibleOrders = useMemo(() => {
    if (isAdmin) {
      return adminOrders.filter((o) => (activeStoreId ? o.storeId === activeStoreId : true));
    }
    return merchantOrders;
  }, [isAdmin, adminOrders, activeStoreId, merchantOrders]);

  const newOrdersCount = useMemo(
    () => visibleOrders.filter((o) => o.status === 'new').length,
    [visibleOrders],
  );

  const storeProducts = useMemo(
    () => products.filter((p) => p.storeId === activeStoreId),
    [products, activeStoreId],
  );

  const handleEnableBrowserNotifications = async () => {
    const result = await requestBrowserNotificationPermission();
    setNotifPermission(result);
    if (result === 'granted') {
      playOrderAlertChime('new_order');
    }
  };

  const handleAdvanceOrder = async (order: Order, nextStatus: 'preparing' | 'ready') => {
    setActionError('');
    setUpdatingOrderId(order.id);
    try {
      await updateDoc(doc(db, 'orders', order.id), {
        status: nextStatus,
        merchantNotified: true,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.UPDATE, `orders/${order.id}`);
      } catch {
        // Logged above
      }
      setActionError('No se pudo actualizar el estado del pedido. Verificá tu conexión y las reglas de Firebase.');
    } finally {
      setUpdatingOrderId(null);
    }
  };

  const handleToggleStoreOpen = async () => {
    if (!activeStore) return;
    try {
      await updateDoc(doc(db, 'stores', activeStore.id), {
        isOpen: !activeStore.isOpen,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.UPDATE, `stores/${activeStore.id}`);
      } catch {
        // Logged above
      }
    }
  };

  const handleMerchantGoogleSignIn = async () => {
    setSignInError('');
    try {
      await onSignIn();
    } catch (err) {
      const code = (err as { code?: string })?.code;
      const host = typeof window !== 'undefined' ? window.location.hostname : '';
      if (code === 'auth/unauthorized-domain') {
        setSignInError(
          `El dominio ${host || 'actual'} aún no está autorizado en tu proyecto de Firebase. Agregalo en Firebase Console → Authentication → Settings → Authorized domains (o probá desde bodegaexpress.vercel.app).`,
        );
      } else if (code === 'auth/popup-blocked') {
        setSignInError('El navegador bloqueó la ventana de Google. Permití las ventanas emergentes e intentá de nuevo.');
      } else if (code === 'auth/popup-closed-by-user') {
        setSignInError('Se cerró la ventana de Google antes de completar el ingreso.');
      } else {
        setSignInError(`No se pudo iniciar sesión con Google${code ? ` (${code})` : ''}.`);
      }
    }
  };

  if (!user) {
    return (
      <div className="max-w-3xl mx-auto px-4 sm:px-6 py-16 animate-bx-enter">
        <div className="bg-[#F7F4FF] border border-[#D6CCFF] rounded-2xl p-10 text-center shadow-sm shadow-[#131642]/5">
          <StoreIcon className="w-10 h-10 text-[#8B7CE8] mx-auto mb-3" />
          <h1 className="font-display text-2xl font-bold text-[#131642] mb-2">
            Panel para Comercios Adheridos
          </h1>
          <p className="text-sm text-[#43426F] max-w-md mx-auto mb-6">
            Ingresá con el correo registrado para tu negocio y administrá tus artículos, precios, fotos y pedidos en vivo.
          </p>
          {signInError && (
            <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg p-3 max-w-md mx-auto mb-4 text-left leading-relaxed">
              {signInError}
            </p>
          )}
          <div className="flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => void handleMerchantGoogleSignIn()}
              className="inline-flex items-center gap-2 px-5 py-2.5 bx-gradient-brand bx-gradient-brand-hover text-white text-sm font-semibold rounded-lg transition-all"
            >
              <LogIn className="w-4 h-4" />
              Ingresar con Google
            </button>
            {onOpenAuth && (
              <button
                type="button"
                onClick={() => onOpenAuth('login')}
                className="inline-flex items-center gap-2 px-5 py-2.5 bg-white border border-[#C4B5FD] text-[#131642] text-sm font-semibold rounded-lg hover:bg-[#EDE7FF] transition-colors"
              >
                Ingresar con correo
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }

  if (!user.emailVerified && onRefreshVerification) {
    return (
      <div className="max-w-2xl mx-auto px-4 sm:px-6 py-14 animate-bx-enter">
        <EmailVerificationNotice
          user={user}
          onRefreshVerification={onRefreshVerification}
        />
      </div>
    );
  }

  if (!isAdmin && !activeStore) {
    return (
      <div className="max-w-3xl mx-auto px-4 sm:px-6 py-16 animate-bx-enter">
        <div className="bg-[#F7F4FF] border border-[#D6CCFF] rounded-2xl p-10 text-center shadow-sm shadow-[#131642]/5 space-y-3">
          <StoreIcon className="w-10 h-10 text-[#8B7CE8] mx-auto" />
          <h1 className="font-display text-xl font-bold text-[#131642]">
            {linkError
              ? 'No pudimos validar el acceso de tu negocio'
              : `Tu correo (${user.email}) aún no está vinculado a un comercio`}
          </h1>
          <p className="text-sm text-[#43426F] max-w-md mx-auto">
            {linkError
              ? linkError
              : 'Pedile al dueño de BODEGA EXPRESS que registre exactamente este correo en la ficha de tu negocio dentro de Flota Moto para gestionar tus artículos y recibir pedidos.'}
          </p>
        </div>
      </div>
    );
  }

  if (!isAdmin && activeStore && activeStore.merchantUid !== user.uid) {
    return (
      <div className="max-w-3xl mx-auto px-4 sm:px-6 py-16 animate-bx-enter">
        <div className="bg-[#F7F4FF] border border-[#D6CCFF] rounded-2xl p-10 text-center shadow-sm shadow-[#131642]/5">
          <PackageCheck className="w-10 h-10 text-[#4D7C0F] mx-auto mb-3" />
          <h1 className="font-display text-xl font-bold text-[#131642] mb-2">
            Vincular {activeStore.name} a tu cuenta
          </h1>
          <p className="text-sm text-[#43426F] max-w-md mx-auto mb-6">
            Confirmá la vinculación por única vez para administrar los productos, precios y fotos de tu local y recibir pedidos en vivo.
          </p>
          {claimError && (
            <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg p-3 max-w-md mx-auto mb-4">
              {claimError}
            </p>
          )}
          <button
            type="button"
            onClick={() => void handleClaimStore()}
            disabled={claimingStore}
            className="px-5 py-2.5 bx-gradient-brand bx-gradient-brand-hover text-white text-sm font-semibold rounded-lg transition-all disabled:opacity-50"
          >
            {claimingStore ? 'Vinculando...' : 'Activar panel de mi comercio'}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-8 animate-bx-enter">
      {/* Header & Controls */}
      <div className="bg-[#F7F4FF] border border-[#D6CCFF] rounded-2xl overflow-hidden shadow-xs mb-6">
        <div className="h-1 w-full bx-gradient-brand" aria-hidden="true" />
        <div className="p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <p className="text-xs font-semibold text-[#3F6212] mb-1">
              {isAdmin ? 'Vista previa de comercio (Modo Operador)' : 'Panel en vivo del comercio'}
            </p>
            <h1 className="font-display text-2xl font-bold text-[#131642]">
              {activeStore ? activeStore.name : 'Seleccioná un comercio'}
            </h1>
            {activeStore && (
              <p className="text-xs text-[#5B5988] mt-1">
                {activeStore.neighborhood} · Tarifa moto {formatMoney(activeStore.deliveryFee)}
              </p>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {isAdmin && stores.length > 0 && (
              <select
                value={selectedAdminStoreId}
                onChange={(e) => setSelectedAdminStoreId(e.target.value)}
                className="px-3 py-2 text-xs font-medium bg-[#EDE7FF] border border-[#C4B5FD] rounded-lg text-[#131642] focus:outline-none focus:ring-2 focus:ring-[#84CC16]/25"
              >
                {stores.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            )}

            <button
              onClick={() => setSoundEnabled((prev) => !prev)}
              className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg border transition-colors ${
                soundEnabled
                  ? 'bg-[#EDE7FF] text-[#131642] border-[#C4B5FD]'
                  : 'bg-[#F7F4FF] text-[#43426F] border-[#C4B5FD]'
              }`}
            >
              {soundEnabled ? <Volume2 className="w-3.5 h-3.5 text-[#4D7C0F]" /> : <VolumeX className="w-3.5 h-3.5" />}
              {soundEnabled ? 'Sonido activo' : 'Sonido silenciado'}
            </button>

            <button
              onClick={() => void handleEnableBrowserNotifications()}
              className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg border transition-colors ${
                notifPermission === 'granted'
                  ? 'bg-[#131642] text-white border-[#131642]'
                  : 'bg-[#F7F4FF] text-[#131642] border-[#C4B5FD] hover:bg-[#EDE7FF]'
              }`}
            >
              <Bell className="w-3.5 h-3.5" />
              {notifPermission === 'granted' ? 'Alertas activadas' : 'Activar alertas push'}
            </button>

            {activeStore && (
              <button
                onClick={() => void handleToggleStoreOpen()}
                className={`px-3 py-2 text-xs font-semibold rounded-lg border transition-colors ${
                  activeStore.isOpen
                    ? 'bg-[#4D7C0F] text-white border-[#3F6212] hover:bg-[#3F6212]'
                    : 'bg-red-50 text-red-700 border-red-200 hover:bg-red-100'
                }`}
              >
                {activeStore.isOpen ? 'Local Abierto' : 'Local Cerrado'}
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Live New Order Alert Banner */}
      {newOrdersCount > 0 && (
        <div className="mb-6 bg-amber-50 border border-amber-300 rounded-xl p-4 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3 text-amber-950">
            <BellRing className="w-5 h-5 text-amber-700 shrink-0" />
            <div className="text-sm">
              <strong className="font-semibold tabular-nums">
                {newOrdersCount === 1
                  ? 'Tenés 1 pedido nuevo esperando confirmación.'
                  : `Tenés ${newOrdersCount} pedidos nuevos esperando confirmación.`}
              </strong>{' '}
              Confirmá el armado para que el repartidor en moto pase a retirarlo.
            </div>
          </div>
          <button
            onClick={() => playOrderAlertChime('new_order')}
            className="px-3 py-1.5 text-xs font-medium bg-[#F7F4FF] border border-amber-300 text-amber-900 rounded-lg hover:bg-amber-100"
          >
            Probar sonido
          </button>
        </div>
      )}

      {/* Sub-navigation Tabs */}
      <div className="flex items-center gap-1 p-1 bg-[#F7F4FF] border border-[#D6CCFF] rounded-xl shadow-2xs w-fit mb-6">
        <button
          onClick={() => setActiveTab('orders')}
          className={`px-4 py-1.5 text-xs font-semibold rounded-lg transition-all ${
            activeTab === 'orders'
              ? 'bx-gradient-brand text-white shadow-xs'
              : 'text-[#43426F] hover:text-[#131642] hover:bg-[#EDE7FF]'
          }`}
        >
          Pedidos recibidos ({visibleOrders.length})
        </button>
        <button
          onClick={() => setActiveTab('stock')}
          className={`px-4 py-1.5 text-xs font-semibold rounded-lg transition-all ${
            activeTab === 'stock'
              ? 'bx-gradient-brand text-white shadow-xs'
              : 'text-[#43426F] hover:text-[#131642] hover:bg-[#EDE7FF]'
          }`}
        >
          Mis productos ({storeProducts.length})
        </button>
      </div>

      {actionError && (
        <div
          role="alert"
          className="mb-4 px-4 py-3 rounded-xl bg-rose-50 border border-rose-200 text-xs font-medium text-rose-800"
        >
          {actionError}
        </div>
      )}

      {activeTab === 'orders' ? (
        ordersError ? (
          <div
            role="alert"
            className="bg-amber-50 border border-amber-200 rounded-xl p-6 text-center text-sm text-amber-900"
          >
            {ordersError}
          </div>
        ) : ordersLoading ? (
          <div className="bg-[#F7F4FF] border border-[#D6CCFF] rounded-xl p-8 text-center text-sm text-[#5B5988]">
            Cargando pedidos en vivo...
          </div>
        ) : visibleOrders.length === 0 ? (
          <div className="bg-[#F7F4FF] border border-[#D6CCFF] rounded-2xl p-12 text-center shadow-xs">
            <Clock className="w-9 h-9 text-[#8B7CE8] mx-auto mb-3" />
            <h2 className="font-display text-lg font-semibold text-[#131642] mb-1">
              Sin pedidos por ahora en {activeStore?.name || 'este local'}
            </h2>
            <p className="text-sm text-[#5B5988]">
              Dejá esta pestaña abierta: cuando un vecino haga un pedido sonará la alerta al instante.
            </p>
          </div>
        ) : (
          <div className="space-y-4">
            {visibleOrders.map((order) => {
              const meta = ORDER_STATUS_META[order.status];
              return (
                <div
                  key={order.id}
                  className="bg-[#F7F4FF] border border-[#D6CCFF] rounded-2xl p-5 sm:p-6 shadow-xs"
                >
                  <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b border-[#D6CCFF]">
                    <div>
                      <div className="flex flex-wrap items-center gap-2 text-xs text-[#5B5988] mb-1">
                        <span className="font-mono font-semibold text-[#131642]">
                          #{order.orderCode}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>{formatTimestamp(order.createdAt)}</span>
                        <span aria-hidden="true">·</span>
                        <span>Cliente: {order.customerName}</span>
                      </div>
                      <p className="text-sm font-medium text-[#131642]">
                        Total productos para tu caja:{' '}
                        <span className="font-mono font-bold text-[#3F6212] tabular-nums">
                          {formatMoney(order.itemsSubtotal)}
                        </span>
                      </p>
                    </div>

                    <span className={`px-3 py-1 rounded-lg border text-xs font-semibold ${meta.toneClass}`}>
                      {meta.shortLabel}
                    </span>
                  </div>

                  <div className="py-4 grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="space-y-1.5">
                      {order.items.map((item, idx) => (
                        <div
                          key={`${item.productId}-${idx}`}
                          className="flex items-center justify-between text-sm"
                        >
                          <span className="text-[#1E225B]">
                            <strong className="font-mono text-[#131642]">
                              {formatOrderItemQty(item.quantity, item.unit)}
                            </strong>{' '}
                            {item.name}{' '}
                            {!Number.isInteger(item.quantity) ? null : (
                              <span className="text-slate-400 text-xs">({item.unit})</span>
                            )}
                          </span>
                          <span className="font-mono tabular-nums text-[#2E2D59]">
                            {formatMoney(calculateLinePrice(item.price, item.quantity))}
                          </span>
                        </div>
                      ))}
                    </div>

                    <div className="bg-[#EDE7FF]/60 border border-[#D6CCFF] rounded-lg p-3.5 text-xs text-[#2E2D59] space-y-1">
                      <p>
                        <strong className="text-[#131642]">Pago:</strong>{' '}
                        {PAYMENT_METHOD_LABELS[order.paymentMethod] || order.paymentMethod}
                      </p>
                      {order.customerNotes && (
                        <p>
                          <strong className="text-[#131642]">Nota del cliente:</strong>{' '}
                          {order.customerNotes}
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="pt-4 border-t border-[#D6CCFF] flex flex-wrap items-center justify-end gap-3">
                    {order.status === 'quoting' && (
                      <span className="text-xs text-[#131642] bg-[#EDE7FF] border border-[#C4B5FD] px-3 py-1.5 rounded-lg">
                        Esperando que Flota Moto asigne la tarifa de envío ($1–$5) al cliente
                      </span>
                    )}
                    {order.status === 'new' && (
                      <button
                        onClick={() => void handleAdvanceOrder(order, 'preparing')}
                        disabled={updatingOrderId === order.id}
                        className="px-4 py-2 bg-[#131642] text-white text-xs font-semibold rounded-lg hover:bg-[#131642] transition-colors disabled:opacity-50"
                      >
                        {updatingOrderId === order.id ? 'Confirmando...' : 'Confirmar y armar bolsa'}
                      </button>
                    )}
                    {order.status === 'preparing' && (
                      <button
                        onClick={() => void handleAdvanceOrder(order, 'ready')}
                        disabled={updatingOrderId === order.id}
                        className="inline-flex items-center gap-1.5 px-4 py-2 bx-gradient-brand bx-gradient-brand-hover text-white text-xs font-semibold rounded-lg transition-all disabled:opacity-50"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        {updatingOrderId === order.id ? 'Actualizando...' : 'Marcar listo para moto'}
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )
      ) : activeStore ? (
        <MerchantProductsTab
          store={activeStore}
          products={storeProducts}
          user={user}
        />
      ) : null}
    </div>
  );
}

// End of MerchantPortalView
