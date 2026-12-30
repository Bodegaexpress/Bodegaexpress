import { useMemo, useState } from 'react';
import { type User } from 'firebase/auth';
import { doc, serverTimestamp, updateDoc, writeBatch } from 'firebase/firestore';
import {
  Bell,
  Bike,
  CalendarDays,
  CheckCircle2,
  Clock,
  ExternalLink,
  Hand,
  LogIn,
  MapPin,
  MessageCircle,
  Navigation,
  Phone,
  Power,
  ShieldAlert,
  Store as StoreIcon,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { formatBs, useBcvRate } from '../lib/bcvRate';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  buildWhatsAppCustomerUrl,
  playOrderAlertChime,
  requestBrowserNotificationPermission,
} from '../lib/notifications';
import { groupOrdersByBatch } from '../lib/orderGroups';
import { calculateLinePrice, formatOrderItemQty } from '../lib/weightPricing';
import {
  formatMoney,
  formatTimestamp,
  ORDER_STATUS_META,
  PAYMENT_METHOD_LABELS,
  sanitizeText,
  BLUEPRINT_LIMITS,
  type Driver,
  type Order,
  type OrderStatus,
  type Store,
} from '../types';
import { EmailVerificationNotice } from './EmailVerificationNotice';
import { OrderLocationChat } from './OrderLocationChat';

interface DriverPortalViewProps {
  user: User | null;
  driverProfile: Driver | null;
  driverLoading: boolean;
  driverAccessError?: 'permission_denied' | 'network' | null;
  stores: Store[];
  availableOrders: Order[];
  myOrders: Order[];
  soundEnabled: boolean;
  onToggleSound: () => void;
  onSignIn: () => Promise<void>;
  onOpenAuth?: (mode: 'login' | 'register') => void;
  onRefreshVerification?: () => Promise<void>;
}

function toLocalDateKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function DriverPortalView({
  user,
  driverProfile,
  driverLoading,
  driverAccessError = null,
  stores,
  availableOrders,
  myOrders,
  soundEnabled,
  onToggleSound,
  onSignIn,
  onOpenAuth,
  onRefreshVerification,
}: DriverPortalViewProps) {
  const [subTab, setSubTab] = useState<'queue' | 'my_day'>('queue');
  const [signInError, setSignInError] = useState('');
  const [actionGroupKey, setActionGroupKey] = useState<string | null>(null);
  const [actionError, setActionError] = useState('');
  const [togglingOnline, setTogglingOnline] = useState(false);
  const [selectedDate, setSelectedDate] = useState<string>(() => toLocalDateKey(new Date()));
  const [notifPermission, setNotifPermission] = useState<NotificationPermission>(
    typeof window !== 'undefined' && 'Notification' in window
      ? Notification.permission
      : 'denied',
  );
  const { bcvRate } = useBcvRate();

  const storeById = useMemo(() => new Map(stores.map((s) => [s.id, s])), [stores]);
  const todayKey = useMemo(() => toLocalDateKey(new Date()), []);

  // Unassigned orders ready to accept (status new/preparing/ready and no driverUid)
  const unassignedOrders = useMemo(
    () =>
      availableOrders.filter(
        (o) =>
          (!o.driverUid || o.driverUid === '') &&
          (o.status === 'new' || o.status === 'preparing' || o.status === 'ready'),
      ),
    [availableOrders],
  );
  const unassignedGroups = useMemo(
    () => groupOrdersByBatch(unassignedOrders),
    [unassignedOrders],
  );

  // This driver's active (in-progress) orders
  const myActiveOrders = useMemo(
    () => myOrders.filter((o) => o.status !== 'delivered' && o.status !== 'cancelled'),
    [myOrders],
  );
  const myActiveGroups = useMemo(
    () => groupOrdersByBatch(myActiveOrders),
    [myActiveOrders],
  );

  // This driver's own deliveries for the selected date (default: today)
  const myDayOrders = useMemo(() => {
    return myOrders.filter((o) => {
      if (o.status !== 'delivered') return false;
      const dt = o.updatedAt?.toDate() || o.acceptedAt?.toDate() || o.createdAt?.toDate() || null;
      if (!dt) return false;
      return toLocalDateKey(dt) === selectedDate;
    });
  }, [myOrders, selectedDate]);

  const myDayGroups = useMemo(() => groupOrdersByBatch(myDayOrders), [myDayOrders]);

  const myDayDeliveryFees = useMemo(
    () =>
      Number(
        myDayOrders.reduce((acc, o) => acc + Number(o.deliveryFee || 0), 0).toFixed(2),
      ),
    [myDayOrders],
  );

  const myDayCashToCollect = useMemo(
    () =>
      Number(
        myDayOrders
          .filter((o) => o.paymentMethod === 'efectivo')
          .reduce((acc, o) => acc + Number(o.totalAmount || 0), 0)
          .toFixed(2),
      ),
    [myDayOrders],
  );

  const myTodayCount = useMemo(() => {
    const todays = myOrders.filter((o) => {
      if (o.status !== 'delivered') return false;
      const dt = o.updatedAt?.toDate() || o.createdAt?.toDate() || null;
      return dt ? toLocalDateKey(dt) === todayKey : false;
    });
    return groupOrdersByBatch(todays).length;
  }, [myOrders, todayKey]);

  const handleEnablePush = async () => {
    const res = await requestBrowserNotificationPermission();
    setNotifPermission(res);
    if (res === 'granted') playOrderAlertChime('new_order');
  };

  const handleDriverSignIn = async () => {
    setSignInError('');
    try {
      await onSignIn();
    } catch (err) {
      const code = (err as { code?: string })?.code;
      if (code === 'auth/popup-blocked') {
        setSignInError('El navegador bloqueó la ventana de Google. Permití las ventanas emergentes.');
      } else if (code === 'auth/popup-closed-by-user') {
        setSignInError('Se cerró la ventana de Google antes de ingresar.');
      } else {
        setSignInError(`No se pudo iniciar sesión${code ? ` (${code})` : ''}.`);
      }
    }
  };

  const isDriverOnline = driverProfile?.isOnline !== false;

  const handleToggleOnline = async () => {
    if (!user || !driverProfile || !driverProfile.isActive) return;
    setActionError('');
    setTogglingOnline(true);
    const nextOnline = !isDriverOnline;
    const emailKey = driverProfile.email.toLowerCase();
    try {
      await updateDoc(doc(db, 'drivers', emailKey), {
        isOnline: nextOnline,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.UPDATE, `drivers/${emailKey}`);
      } catch {
        // Logged above
      }
      setActionError(
        'No se pudo cambiar tu estado de turno. Verificá tu conexión y que las reglas de Firebase estén publicadas.',
      );
    } finally {
      setTogglingOnline(false);
    }
  };

  const handleAcceptGroup = async (groupOrders: Order[], groupKey: string) => {
    if (!user || !driverProfile || !user.email) return;
    setActionError('');
    setActionGroupKey(groupKey);
    try {
      const batch = writeBatch(db);
      const now = serverTimestamp();
      const driverEmail = user.email.toLowerCase();
      const driverName = sanitizeText(driverProfile.name || user.displayName || 'Repartidor', BLUEPRINT_LIMITS.NAME_MAX);

      for (const order of groupOrders) {
        batch.update(doc(db, 'orders', order.id), {
          driverUid: user.uid,
          driverEmail,
          driverName,
          acceptedAt: now,
          updatedAt: now,
        });
      }

      await batch.commit();
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.UPDATE, `orders/${groupOrders[0]?.id || 'batch'}`);
      } catch {
        // Logged above
      }
      setActionError('Otro repartidor tomó este pedido o hubo un error de conexión. Revisá la lista actualizada.');
    } finally {
      setActionGroupKey(null);
    }
  };

  const handleAdvanceGroupStatus = async (
    groupOrders: Order[],
    groupKey: string,
    nextStatus: OrderStatus,
  ) => {
    setActionError('');
    setActionGroupKey(groupKey);
    try {
      const batch = writeBatch(db);
      const now = serverTimestamp();

      let updatedCount = 0;

      for (const order of groupOrders) {
        if (order.status === 'delivered' || order.status === 'cancelled') continue;
        if (
          nextStatus === 'on_the_way' &&
          !['new', 'preparing', 'ready'].includes(order.status)
        ) {
          continue;
        }
        if (nextStatus === 'delivered' && order.status !== 'on_the_way') {
          continue;
        }
        batch.update(doc(db, 'orders', order.id), {
          status: nextStatus,
          updatedAt: now,
        });
        updatedCount += 1;
      }

      if (updatedCount === 0) {
        return;
      }

      await batch.commit();
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.UPDATE, `orders/${groupOrders[0]?.id || 'batch'}`);
      } catch {
        // Logged above
      }
      setActionError('No se pudo actualizar el estado del envío. Verificá tu conexión.');
    } finally {
      setActionGroupKey(null);
    }
  };

  if (!user) {
    return (
      <div className="max-w-2xl mx-auto px-4 sm:px-6 py-14 animate-bx-enter">
        <div className="bg-[#F7F4FF] border border-[#D6CCFF] rounded-2xl p-8 sm:p-10 text-center shadow-sm shadow-[#131642]/5">
          <Bike className="w-10 h-10 text-[#3730A3] mx-auto mb-3" />
          <h1 className="font-display text-2xl font-bold text-[#131642] mb-2">
            Portal de Repartidores
          </h1>
          <p className="text-sm text-[#43426F] max-w-md mx-auto mb-6">
            Ingresá con el correo Google autorizado por el administrador para aceptar envíos en moto y llevar el control de tus entregas del día.
          </p>
          {signInError && (
            <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg p-3 max-w-md mx-auto mb-4 text-left">
              {signInError}
            </p>
          )}
          <div className="flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => void handleDriverSignIn()}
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

  if (driverLoading) {
    return (
      <div className="max-w-3xl mx-auto px-4 py-14 text-center text-sm text-[#5B5988]">
        Verificando tu acceso de repartidor...
      </div>
    );
  }

  if (driverAccessError === 'permission_denied') {
    return (
      <div className="max-w-2xl mx-auto px-4 sm:px-6 py-14 animate-bx-enter">
        <div className="bg-[#F7F4FF] border border-[#D6CCFF] rounded-2xl p-8 sm:p-10 text-center shadow-sm space-y-3">
          <ShieldAlert className="w-10 h-10 text-amber-600 mx-auto" />
          <h1 className="font-display text-xl font-bold text-[#131642]">
            Falta publicar las reglas de repartidores en Firebase
          </h1>
          <p className="text-sm text-[#43426F] max-w-md mx-auto">
            Iniciaste sesión como <strong>{user.email}</strong>, pero Firebase bloqueó la lectura de tu acceso. Pedile al dueño de la flota que publique el archivo <code className="font-mono text-xs bg-[#EDE7FF] px-1 py-0.5 rounded">firestore.rules</code> actualizado en Firebase Console (<strong>Firestore Database → Rules</strong>).
          </p>
        </div>
      </div>
    );
  }

  if (driverAccessError === 'network') {
    return (
      <div className="max-w-2xl mx-auto px-4 sm:px-6 py-14 animate-bx-enter">
        <div className="bg-[#F7F4FF] border border-[#D6CCFF] rounded-2xl p-8 sm:p-10 text-center shadow-sm space-y-4">
          <ShieldAlert className="w-10 h-10 text-amber-600 mx-auto" />
          <h1 className="font-display text-xl font-bold text-[#131642]">
            No se pudo verificar tu acceso por conexión
          </h1>
          <p className="text-sm text-[#43426F] max-w-md mx-auto">
            Revisá tu conexión a internet e intentá recargar la página para cargar los pedidos disponibles.
          </p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="inline-flex items-center gap-2 px-5 py-2.5 bx-gradient-brand bx-gradient-brand-hover text-white text-xs font-semibold rounded-lg"
          >
            Reintentar
          </button>
        </div>
      </div>
    );
  }

  if (!driverProfile || !driverProfile.isActive) {
    return (
      <div className="max-w-2xl mx-auto px-4 sm:px-6 py-14 animate-bx-enter">
        <div className="bg-[#F7F4FF] border border-[#D6CCFF] rounded-2xl p-8 sm:p-10 text-center shadow-sm">
          <ShieldAlert className="w-10 h-10 text-amber-600 mx-auto mb-3" />
          <h1 className="font-display text-xl font-bold text-[#131642] mb-2">
            {driverProfile && !driverProfile.isActive
              ? 'Tu acceso está pausado'
              : 'Correo no autorizado como repartidor'}
          </h1>
          <p className="text-sm text-[#43426F] max-w-md mx-auto">
            Ingresaste como <strong>{user.email}</strong>.{' '}
            {driverProfile && !driverProfile.isActive
              ? 'El administrador pausó temporalmente tu acceso de repartidor. Contactalo para reactivarlo.'
              : 'Pedile al dueño de la flota que agregue exactamente este correo en la sección Repartidores.'}
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-6 sm:py-8 pb-24 md:pb-10 animate-bx-enter space-y-6">
      {/* Driver Header */}
      <div
        className={`text-white rounded-2xl p-5 sm:p-6 border flex flex-col md:flex-row md:items-center justify-between gap-4 transition-colors duration-200 ${
          isDriverOnline
            ? 'bg-[#131642] border-[#2D3282]'
            : 'bg-[#1E2240] border-[#4B507A]'
        }`}
      >
        <div>
          <p
            className={`text-[11px] font-bold uppercase tracking-wider flex items-center gap-1.5 ${
              isDriverOnline ? 'text-[#C6FF00]' : 'text-[#C4B5FD]'
            }`}
          >
            <Bike className="w-3.5 h-3.5" />
            {isDriverOnline
              ? `Activo en turno · ${driverProfile.name}`
              : `Inactivo (fuera de turno) · ${driverProfile.name}`}
          </p>
          <h1 className="font-display text-xl sm:text-2xl font-extrabold mt-1">
            {isDriverOnline
              ? 'Envíos disponibles y mi turno'
              : 'Estás fuera de turno'}
          </h1>
          <p className="text-xs text-[#D6CEFF] mt-1">
            {isDriverOnline
              ? 'Solo ves los pedidos listos para aceptar y tus propias entregas del día.'
              : 'No recibirás alertas ni nuevos pedidos hasta que vuelvas a activarte.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={togglingOnline}
            onClick={() => void handleToggleOnline()}
            aria-pressed={isDriverOnline}
            className={`inline-flex items-center gap-2 px-4 py-2 text-xs font-extrabold rounded-lg transition-all active:scale-[0.98] disabled:opacity-60 shadow-sm whitespace-nowrap shrink-0 ${
              isDriverOnline
                ? 'bg-[#C6FF00] hover:bg-[#D7FF47] text-[#131642]'
                : 'bg-[#2E3466] hover:bg-[#3B4280] text-white border border-[#6E76B8]'
            }`}
          >
            <Power className="w-3.5 h-3.5" />
            {togglingOnline
              ? 'Actualizando...'
              : isDriverOnline
                ? 'Activo · Desactivar'
                : 'Inactivo · Activarme'}
          </button>

          <button
            type="button"
            onClick={onToggleSound}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg bg-[#1B1F54] border border-[#3E4396] text-white hover:bg-[#2D3282] transition-colors"
          >
            {soundEnabled ? (
              <Volume2 className="w-3.5 h-3.5 text-[#C6FF00]" />
            ) : (
              <VolumeX className="w-3.5 h-3.5 text-[#C4B5FD]" />
            )}
            {soundEnabled ? 'Alerta sonora' : 'Silenciado'}
          </button>

          <button
            type="button"
            onClick={() => void handleEnablePush()}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg bg-[#1B1F54] border border-[#3E4396] text-white hover:bg-[#2D3282] transition-colors"
          >
            <Bell className="w-3.5 h-3.5 text-[#C6FF00]" />
            {notifPermission === 'granted' ? 'Alertas activas' : 'Activar alertas'}
          </button>
        </div>
      </div>

      {/* Quick Worker Counters */}
      <div className="grid grid-cols-3 bg-[#F7F4FF] border border-[#D6CCFF] rounded-2xl divide-x divide-[#D6CCFF] shadow-xs text-center">
        <div className="p-4">
          <p className="text-[11px] text-[#5B5988]">
            {isDriverOnline ? 'Disponibles' : 'En pausa'}
          </p>
          <p className="font-mono text-2xl font-extrabold text-[#131642] tabular-nums">
            {isDriverOnline ? unassignedGroups.length : '—'}
          </p>
        </div>
        <div className="p-4">
          <p className="text-[11px] text-[#5B5988]">Mis envíos activos</p>
          <p className="font-mono text-2xl font-extrabold text-[#2D3282] tabular-nums">
            {myActiveGroups.length}
          </p>
        </div>
        <div className="p-4">
          <p className="text-[11px] text-[#365314]">Entregué hoy</p>
          <p className="font-mono text-2xl font-extrabold text-[#3F6212] tabular-nums">
            {myTodayCount}
          </p>
        </div>
      </div>

      {/* Driver Tabs (ONLY Queue + My Day — Zero Admin/Statement access) */}
      <div className="flex flex-wrap items-center gap-1 p-1 bg-[#F7F4FF] border border-[#D6CCFF] rounded-xl w-fit shadow-2xs">
        <button
          type="button"
          onClick={() => setSubTab('queue')}
          className={`px-4 py-2 text-xs font-semibold rounded-lg transition-all whitespace-nowrap ${
            subTab === 'queue'
              ? 'bx-gradient-brand text-white shadow-xs'
              : 'text-[#43426F] hover:text-[#131642] hover:bg-[#EDE7FF]'
          }`}
        >
          Pedidos ({(isDriverOnline ? unassignedGroups.length : 0) + myActiveGroups.length})
        </button>
        <button
          type="button"
          onClick={() => setSubTab('my_day')}
          className={`inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg transition-all whitespace-nowrap ${
            subTab === 'my_day'
              ? 'bx-gradient-brand text-white shadow-xs'
              : 'text-[#43426F] hover:text-[#131642] hover:bg-[#EDE7FF]'
          }`}
        >
          <CalendarDays className={`w-3.5 h-3.5 ${subTab === 'my_day' ? 'text-[#C6FF00]' : 'text-[#4D7C0F]'}`} />
          Mis entregas del día ({myTodayCount})
        </button>
      </div>

      {actionError && (
        <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-xl p-3">
          {actionError}
        </p>
      )}

      {subTab === 'queue' ? (
        <div className="space-y-6">
          {/* Section A: My Accepted Active Deliveries */}
          {myActiveGroups.length > 0 && (
            <section className="space-y-3">
              <h2 className="font-display text-base font-bold text-[#131642] flex items-center gap-2">
                <Bike className="w-4 h-4 text-[#3F6212]" />
                Mis envíos aceptados ({myActiveGroups.length})
              </h2>

              {myActiveGroups.map((group) => {
                const primary = group.primaryOrder;
                const meta = ORDER_STATUS_META[primary.status];
                const isOnWay = group.orders.every((o) => o.status === 'on_the_way');
                const isCash = primary.paymentMethod === 'efectivo';
                const displayOrder: Order = group.isMultiStore
                  ? {
                      ...primary,
                      orderCode: group.groupKey,
                      storeName: group.storeNames.join(' + '),
                      itemsSubtotal: group.combinedItemsSubtotal,
                      deliveryFee: group.combinedDeliveryFee,
                      totalAmount: group.combinedTotalAmount,
                    }
                  : primary;

                return (
                  <div
                    key={group.groupKey}
                    className="bg-[#F7F4FF] border-2 border-[#84CC16] rounded-2xl p-5 shadow-xs space-y-4"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3 pb-3 border-b border-[#D6CCFF]">
                      <div>
                        <div className="flex flex-wrap items-center gap-2 text-xs text-[#5B5988] mb-1">
                          <span className="font-mono font-bold text-[#131642]">
                            #{group.groupKey}
                          </span>
                          {group.isMultiStore && (
                            <span className="px-2 py-0.5 rounded bg-[#131642] text-[#C6FF00] text-[10px] font-bold">
                              Conjunta · {group.storeNames.length} tiendas
                            </span>
                          )}
                          <span>· {formatTimestamp(primary.createdAt)}</span>
                        </div>
                        <h3 className="font-display text-base font-bold text-[#131642]">
                          Retirar en: {group.storeNames.join(' · ')}
                        </h3>
                      </div>

                      <span className={`px-3 py-1 rounded-lg border text-xs font-semibold ${meta.toneClass}`}>
                        {meta.label}
                      </span>
                    </div>

                    {/* Stores Pickup List + Products */}
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                      <div className="space-y-2">
                        <p className="font-bold text-[#131642]">Paradas de retiro</p>
                        {group.orders.map((subOrder) => {
                          const storeObj = storeById.get(subOrder.storeId);
                          return (
                            <div
                              key={subOrder.id}
                              className="bg-[#EDE7FF]/60 border border-[#D6CCFF] rounded-xl p-3 space-y-1.5"
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className="font-bold text-[#131642] inline-flex items-center gap-1">
                                  <StoreIcon className="w-3.5 h-3.5 text-[#2D3282]" />
                                  {subOrder.storeName}
                                </span>
                                {storeObj && (
                                  <span className="text-[11px] text-[#5B5988]">
                                    {storeObj.neighborhood}
                                  </span>
                                )}
                              </div>
                              {subOrder.items.map((it, idx) => (
                                <div key={`${it.productId}-${idx}`} className="flex justify-between text-[#2E2D59]">
                                  <span>
                                    <strong className="font-mono">
                                      {formatOrderItemQty(it.quantity, it.unit)}
                                    </strong>{' '}
                                    {it.name}
                                  </span>
                                  <span className="font-mono tabular-nums">
                                    {formatMoney(calculateLinePrice(it.price, it.quantity))}
                                  </span>
                                </div>
                              ))}
                            </div>
                          );
                        })}
                      </div>

                      {/* Customer Delivery Info */}
                      <div className="bg-[#EDE7FF]/60 border border-[#C4B5FD] rounded-xl p-3.5 space-y-2">
                        <p className="font-bold text-[#131642]">Entregar al cliente</p>
                        <p className="font-semibold text-sm text-[#131642]">{primary.customerName}</p>
                        {primary.customerSector && (
                          <p className="inline-flex items-center gap-1 text-[11px] font-bold text-[#131642] bg-white border border-[#C4B5FD] rounded px-2 py-0.5">
                            <Navigation className="w-3 h-3 text-[#4D7C0F]" />
                            {primary.customerSector}
                          </p>
                        )}
                        <p className="text-[#2E2D59] flex items-start gap-1.5">
                          <MapPin className="w-3.5 h-3.5 text-[#3730A3] shrink-0 mt-0.5" />
                          <span>{primary.customerAddress}</span>
                        </p>
                        {primary.customerCoords && (
                          <a
                            href={`https://maps.google.com/?q=${encodeURIComponent(primary.customerCoords)}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-[11px] font-bold text-[#2D3282] underline underline-offset-2"
                          >
                            Abrir ubicación GPS
                            <ExternalLink className="w-3 h-3" />
                          </a>
                        )}
                        <p className="font-mono text-[#43426F] flex items-center gap-1">
                          <Phone className="w-3 h-3" />
                          {primary.customerPhone}
                        </p>

                        <div className="pt-2 border-t border-[#C4B5FD] space-y-1">
                          <p className="flex justify-between">
                            <span>Tu envío</span>
                            <strong className="font-mono text-[#3F6212]">
                              {formatMoney(group.combinedDeliveryFee)}
                            </strong>
                          </p>
                          <p className="flex justify-between font-bold text-[#131642]">
                            <span>{isCash ? 'Cobrar en efectivo' : `Pagado (${PAYMENT_METHOD_LABELS[primary.paymentMethod]})`}</span>
                            <span className="font-mono">
                              {formatMoney(group.combinedTotalAmount)}
                              {isCash && bcvRate ? ` (${formatBs(group.combinedTotalAmount, bcvRate)})` : ''}
                            </span>
                          </p>
                        </div>

                        {primary.customerNotes && (
                          <p className="text-[11px] bg-amber-50 border border-amber-200 text-amber-900 rounded-lg p-2">
                            Nota: {primary.customerNotes}
                          </p>
                        )}
                      </div>
                    </div>

                    {/* Chat with Customer */}
                    <OrderLocationChat
                      orderId={primary.id}
                      orderCode={group.groupKey}
                      customerId={primary.customerId}
                      user={user}
                      isAdmin={false}
                      isDriver={true}
                      driverDisplayName={driverProfile.name}
                      order={displayOrder}
                    />

                    {/* Action Buttons */}
                    <div className="pt-3 border-t border-[#D6CCFF] flex flex-wrap items-center justify-between gap-2">
                      <a
                        href={buildWhatsAppCustomerUrl(displayOrder)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold bg-[#F7F4FF] border border-[#C4B5FD] text-[#131642] rounded-lg hover:bg-[#EDE7FF]"
                      >
                        <MessageCircle className="w-3.5 h-3.5 text-[#3730A3]" />
                        WhatsApp al cliente
                        <ExternalLink className="w-3 h-3" />
                      </a>

                      <div className="flex flex-wrap items-center gap-2">
                        {!isOnWay ? (
                          <button
                            type="button"
                            disabled={actionGroupKey === group.groupKey}
                            onClick={() =>
                              void handleAdvanceGroupStatus(group.orders, group.groupKey, 'on_the_way')
                            }
                            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold bg-[#131642] text-white rounded-lg hover:bg-[#1E225B] disabled:opacity-50"
                          >
                            <Bike className="w-3.5 h-3.5 text-[#C6FF00]" />
                            {actionGroupKey === group.groupKey ? 'Actualizando...' : 'Retiré, salgo en moto'}
                          </button>
                        ) : (
                          <button
                            type="button"
                            disabled={actionGroupKey === group.groupKey}
                            onClick={() =>
                              void handleAdvanceGroupStatus(group.orders, group.groupKey, 'delivered')
                            }
                            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold bx-gradient-brand bx-gradient-brand-hover text-white rounded-lg disabled:opacity-50"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5 text-[#C6FF00]" />
                            {actionGroupKey === group.groupKey ? 'Confirmando...' : 'Confirmar entrega'}
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </section>
          )}

          {/* Section B: Available Unassigned Orders */}
          <section className="space-y-3">
            <h2 className="font-display text-base font-bold text-[#131642] flex items-center gap-2">
              <Hand className="w-4 h-4 text-[#2D3282]" />
              {isDriverOnline
                ? `Pedidos disponibles para aceptar (${unassignedGroups.length})`
                : 'Pedidos disponibles (en pausa)'}
            </h2>

            {!isDriverOnline ? (
              <div className="bg-[#F7F4FF] border border-[#C4B5FD] rounded-2xl p-8 sm:p-10 text-center space-y-3">
                <Power className="w-9 h-9 text-[#5B5988] mx-auto" />
                <p className="font-semibold text-[#131642]">Estás marcado como inactivo</p>
                <p className="text-xs text-[#43426F] max-w-md mx-auto">
                  Mientras estés fuera de turno no recibirás alertas ni verás la cola de nuevos envíos.
                  {myActiveGroups.length > 0
                    ? ' Tus envíos ya aceptados siguen arriba para que puedas completarlos.'
                    : ''}
                </p>
                <button
                  type="button"
                  disabled={togglingOnline}
                  onClick={() => void handleToggleOnline()}
                  className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#C6FF00] hover:bg-[#D7FF47] text-[#131642] text-xs font-extrabold rounded-lg shadow-sm transition-all disabled:opacity-60"
                >
                  <Power className="w-3.5 h-3.5" />
                  {togglingOnline ? 'Activando...' : 'Activarme y ver pedidos'}
                </button>
              </div>
            ) : unassignedGroups.length === 0 ? (
              <div className="bg-[#F7F4FF] border border-[#D6CCFF] rounded-2xl p-10 text-center text-sm text-[#5B5988]">
                <Bike className="w-9 h-9 text-[#8B7CE8] mx-auto mb-2" />
                <p className="font-semibold text-[#131642]">No hay pedidos libres ahora mismo</p>
                <p className="text-xs mt-1">
                  Cuando el administrador confirme la tarifa de un nuevo pedido, aparecerá aquí con alerta sonora para aceptarlo.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {unassignedGroups.map((group) => {
                  const primary = group.primaryOrder;
                  const meta = ORDER_STATUS_META[primary.status];

                  return (
                    <div
                      key={group.groupKey}
                      className="bg-[#F7F4FF] border border-[#D6CCFF] rounded-2xl p-5 flex flex-col justify-between gap-4 shadow-xs"
                    >
                      <div className="space-y-2.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-1.5 text-xs">
                            <span className="font-mono font-bold text-[#131642]">
                              #{group.groupKey}
                            </span>
                            {group.isMultiStore && (
                              <span className="px-2 py-0.5 rounded bg-[#131642] text-[#C6FF00] text-[10px] font-bold">
                                {group.storeNames.length} tiendas
                              </span>
                            )}
                          </div>
                          <span className={`px-2 py-0.5 rounded border text-[11px] font-semibold ${meta.toneClass}`}>
                            {meta.shortLabel}
                          </span>
                        </div>

                        <div>
                          <p className="text-sm font-bold text-[#131642]">
                            {group.storeNames.join(' · ')}
                          </p>
                          <p className="text-xs text-[#43426F] mt-0.5 flex items-center gap-1">
                            <MapPin className="w-3.5 h-3.5 text-[#4D7C0F] shrink-0" />
                            <span>
                              {primary.customerSector ? <strong>{primary.customerSector} — </strong> : null}
                              {primary.customerAddress}
                            </span>
                          </p>
                        </div>

                        <div className="flex items-center justify-between text-xs bg-[#EDE7FF]/70 border border-[#C4B5FD] rounded-xl px-3 py-2">
                          <span className="text-[#43426F]">Tarifa del envío</span>
                          <span className="font-mono text-sm font-extrabold text-[#3F6212]">
                            {formatMoney(group.combinedDeliveryFee)}
                          </span>
                        </div>
                      </div>

                      <button
                        type="button"
                        disabled={actionGroupKey === group.groupKey}
                        onClick={() => void handleAcceptGroup(group.orders, group.groupKey)}
                        className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 bx-gradient-brand bx-gradient-brand-hover text-white text-sm font-bold rounded-xl shadow-xs transition-all disabled:opacity-50"
                      >
                        <Hand className="w-4 h-4 text-[#C6FF00]" />
                        {actionGroupKey === group.groupKey ? 'Aceptando...' : 'Aceptar envío'}
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      ) : (
        /* SUB-TAB 2: ONLY THIS DRIVER'S OWN DAILY DELIVERIES */
        <div className="space-y-4">
          <div className="bg-[#F7F4FF] border border-[#D6CCFF] rounded-2xl p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-base font-bold text-[#131642]">
                Mi historial del día
              </h2>
              <p className="text-xs text-[#5B5988]">
                Solo se muestran las entregas completadas por vos en la fecha elegida.
              </p>
            </div>

            <div className="flex items-center gap-2">
              <input
                type="date"
                value={selectedDate}
                max={todayKey}
                onChange={(e) => {
                  if (e.target.value) setSelectedDate(e.target.value);
                }}
                aria-label="Seleccionar fecha de mis entregas"
                className="px-3 py-1.5 text-xs font-mono font-bold bg-white border border-[#C4B5FD] rounded-lg text-[#131642]"
              />
              {selectedDate !== todayKey && (
                <button
                  type="button"
                  onClick={() => setSelectedDate(todayKey)}
                  className="px-3 py-1.5 text-xs font-bold bg-[#131642] text-[#C6FF00] rounded-lg"
                >
                  Hoy
                </button>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="bg-[#F7F4FF] border border-[#D6CCFF] rounded-2xl p-4">
              <p className="text-[11px] font-bold uppercase text-[#5B5988]">Entregas realizadas</p>
              <p className="font-mono text-2xl font-extrabold text-[#131642] mt-1">
                {myDayGroups.length}
              </p>
            </div>
            <div className="bg-[#ECFCCB] border border-[#84CC16] rounded-2xl p-4">
              <p className="text-[11px] font-bold uppercase text-[#365314]">Envíos realizados ($)</p>
              <p className="font-mono text-2xl font-extrabold text-[#131642] mt-1">
                {formatMoney(myDayDeliveryFees)}
              </p>
            </div>
            <div className="bg-[#EDE7FF] border border-[#A78BFA] rounded-2xl p-4">
              <p className="text-[11px] font-bold uppercase text-[#2D3282]">Efectivo cobrado en mano</p>
              <p className="font-mono text-2xl font-extrabold text-[#131642] mt-1">
                {formatMoney(myDayCashToCollect)}
              </p>
              <p className="text-[10px] text-[#43426F] mt-0.5">
                Para rendir al administrador al cerrar turno
              </p>
            </div>
          </div>

          <div className="bg-[#F7F4FF] border border-[#D6CCFF] rounded-2xl overflow-hidden shadow-xs">
            <div className="px-5 py-3.5 bg-[#EDE7FF]/70 border-b border-[#D6CCFF]">
              <h3 className="font-display text-sm font-bold text-[#131642]">
                Entregas completadas ({myDayGroups.length})
              </h3>
            </div>

            {myDayGroups.length === 0 ? (
              <div className="p-10 text-center text-sm text-[#5B5988]">
                <Clock className="w-8 h-8 text-[#8B7CE8] mx-auto mb-2" />
                No tenés entregas completadas en esta fecha.
              </div>
            ) : (
              <div className="divide-y divide-[#E3DBFF]">
                {myDayGroups.map((group) => {
                  const primary = group.primaryOrder;
                  const deliveredDt = primary.updatedAt?.toDate() || primary.createdAt?.toDate();
                  return (
                    <div
                      key={group.groupKey}
                      className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
                    >
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono font-bold text-[#131642]">
                            #{group.groupKey}
                          </span>
                          {group.isMultiStore && (
                            <span className="px-1.5 py-0.5 rounded bg-[#131642] text-[#C6FF00] text-[10px] font-bold">
                              Conjunta ({group.storeNames.length})
                            </span>
                          )}
                          <span className="text-[#5B5988]">
                            {deliveredDt
                              ? new Intl.DateTimeFormat('es', {
                                  hour: '2-digit',
                                  minute: '2-digit',
                                }).format(deliveredDt)
                              : '--:--'}
                          </span>
                        </div>
                        <p className="font-bold text-[#131642]">
                          {group.storeNames.join(' · ')} → {primary.customerName}
                        </p>
                        <p className="text-[#43426F]">
                          {primary.customerSector ? `${primary.customerSector} — ` : ''}
                          {primary.customerAddress}
                        </p>
                      </div>

                      <div className="flex items-center gap-4 shrink-0">
                        <div className="text-right">
                          <p className="text-[10px] text-[#5B5988]">Medio</p>
                          <p className="font-semibold text-[#131642]">
                            {PAYMENT_METHOD_LABELS[primary.paymentMethod]}
                          </p>
                        </div>
                        <div className="text-right">
                          <p className="text-[10px] text-[#365314]">Envío</p>
                          <p className="font-mono text-sm font-extrabold text-[#3F6212]">
                            {formatMoney(group.combinedDeliveryFee)}
                          </p>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
