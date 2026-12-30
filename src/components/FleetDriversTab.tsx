import { useMemo, useState, type FormEvent } from 'react';
import { type User } from 'firebase/auth';
import { deleteDoc, doc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import {
  Check,
  Copy,
  ExternalLink,
  Mail,
  MessageCircle,
  PauseCircle,
  Phone,
  PlayCircle,
  Plus,
  Trash2,
  UserCheck,
  Users,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  BLUEPRINT_LIMITS,
  formatMoney,
  sanitizeText,
  type Driver,
  type Order,
} from '../types';

interface FleetDriversTabProps {
  user: User;
  drivers: Driver[];
  orders: Order[];
}

const EMAIL_RE = /^[a-zA-Z0-9._%+\-]+@[a-zA-Z0-9.\-]+\.[a-zA-Z]{2,}$/;

function toLocalDateKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function FleetDriversTab({ user, drivers, orders }: FleetDriversTabProps) {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');
  const [actionError, setActionError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const [confirmDeleteEmail, setConfirmDeleteEmail] = useState<string | null>(null);
  const [copiedEmail, setCopiedEmail] = useState<string | null>(null);

  const todayKey = useMemo(() => toLocalDateKey(new Date()), []);

  const statsByDriverEmail = useMemo(() => {
    const map = new Map<
      string,
      { activeCount: number; deliveredTodayCount: number; deliveredTodayFees: number; totalDeliveredCount: number }
    >();

    for (const order of orders) {
      const driverKey = (order.driverEmail || '').toLowerCase();
      if (!driverKey) continue;
      const cur = map.get(driverKey) || {
        activeCount: 0,
        deliveredTodayCount: 0,
        deliveredTodayFees: 0,
        totalDeliveredCount: 0,
      };

      if (order.status !== 'delivered' && order.status !== 'cancelled') {
        cur.activeCount += 1;
      } else if (order.status === 'delivered') {
        cur.totalDeliveredCount += 1;
        const dt = order.updatedAt?.toDate() || order.createdAt?.toDate() || null;
        if (dt && toLocalDateKey(dt) === todayKey) {
          cur.deliveredTodayCount += 1;
          cur.deliveredTodayFees = Number(
            (cur.deliveredTodayFees + Number(order.deliveryFee || 0)).toFixed(2),
          );
        }
      }
      map.set(driverKey, cur);
    }
    return map;
  }, [orders, todayKey]);

  const handleAddDriver = async (e: FormEvent) => {
    e.preventDefault();
    setFormError('');
    setSuccessMsg('');

    const cleanName = sanitizeText(name, BLUEPRINT_LIMITS.NAME_MAX);
    const cleanEmail = sanitizeText(email, BLUEPRINT_LIMITS.EMAIL_MAX).toLowerCase();
    const cleanPhone = sanitizeText(phone, BLUEPRINT_LIMITS.PHONE_MAX);

    if (cleanName.length < 2) {
      setFormError('Ingresá el nombre del repartidor (mínimo 2 caracteres).');
      return;
    }
    if (!EMAIL_RE.test(cleanEmail)) {
      setFormError('Ingresá un correo Gmail o email válido (ej. carlos@gmail.com).');
      return;
    }

    const exists = drivers.some((d) => d.email.toLowerCase() === cleanEmail);
    if (exists) {
      setFormError('Ese correo ya está registrado en tu equipo de repartidores.');
      return;
    }

    setSaving(true);
    try {
      await setDoc(doc(db, 'drivers', cleanEmail), {
        name: cleanName,
        email: cleanEmail,
        phone: cleanPhone,
        isActive: true,
        isOnline: true,
        addedBy: user.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setName('');
      setEmail('');
      setPhone('');
      setSuccessMsg(
        `¡Listo! ${cleanName} ya puede entrar con ${cleanEmail} en la pestaña "Repartidor".`,
      );
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.CREATE, `drivers/${cleanEmail}`);
      } catch {
        // Logged by handleFirestoreError
      }
      setFormError('No se pudo guardar el repartidor. Revisá tu conexión y las reglas de Firebase.');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleActive = async (driver: Driver) => {
    setActionError('');
    try {
      await updateDoc(doc(db, 'drivers', driver.email.toLowerCase()), {
        isActive: !driver.isActive,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.UPDATE, `drivers/${driver.email.toLowerCase()}`);
      } catch {
        // Logged by handleFirestoreError
      }
      setActionError('No se pudo actualizar el estado del repartidor. Revisá tu conexión y las reglas de Firebase.');
    }
  };

  const handleDeleteDriver = async (driver: Driver) => {
    setActionError('');
    try {
      await deleteDoc(doc(db, 'drivers', driver.email.toLowerCase()));
      setConfirmDeleteEmail(null);
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.DELETE, `drivers/${driver.email.toLowerCase()}`);
      } catch {
        // Logged by handleFirestoreError
      }
      setActionError('No se pudo eliminar el acceso del repartidor. Revisá tu conexión y las reglas de Firebase.');
    }
  };

  const buildInviteMessage = (driver: Driver): string => {
    const origin = typeof window !== 'undefined' ? window.location.origin : 'https://bodegaexpress.vercel.app';
    return [
      `Hola ${driver.name}, ya te di acceso como repartidor en *BODEGA EXPRESS*.`,
      ``,
      `1. Entrá aquí: ${origin}/?vista=repartidor`,
      `2. Iniciá sesión con tu correo: ${driver.email}`,
      ``,
      `Desde ahí podrás ver los envíos listos, aceptarlos y revisar únicamente tus entregas del día.`,
    ].join('\n');
  };

  const handleCopyInvite = async (driver: Driver) => {
    try {
      await navigator.clipboard.writeText(buildInviteMessage(driver));
      setCopiedEmail(driver.email);
      window.setTimeout(() => {
        setCopiedEmail((prev) => (prev === driver.email ? null : prev));
      }, 2200);
    } catch {
      // Clipboard blocked
    }
  };

  const buildDriverWhatsAppUrl = (driver: Driver): string => {
    const digits = driver.phone.replace(/[^\d]/g, '');
    return `https://wa.me/${digits}?text=${encodeURIComponent(buildInviteMessage(driver))}`;
  };

  return (
    <div className="space-y-6">
      {/* Add Worker Form */}
      <div className="bg-[#F7F4FF] border border-[#D6CCFF] rounded-2xl p-5 sm:p-6 shadow-xs">
        <div className="mb-4">
          <h2 className="font-display text-lg font-bold text-[#131642] flex items-center gap-2">
            <Users className="w-5 h-5 text-[#2D3282]" />
            Agregar repartidor / ayudante
          </h2>
          <p className="text-xs text-[#43426F] mt-1">
            Solo con su correo Google (sin compartir contraseñas ni datos bancarios). El repartidor{' '}
            <strong>solo puede ver y aceptar pedidos</strong> y revisar{' '}
            <strong>sus propias entregas del día</strong>. No puede ver el Estado de Cuenta, tiendas, productos ni cuentas de pago.
          </p>
        </div>

        <form onSubmit={handleAddDriver} className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
          <div className="md:col-span-4">
            <label className="block text-xs font-semibold text-[#131642] mb-1">
              Nombre del repartidor
            </label>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={BLUEPRINT_LIMITS.NAME_MAX}
              placeholder="Ej. Carlos Pérez"
              className="w-full px-3 py-2 text-sm bg-white border border-[#C4B5FD] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#84CC16]/25 focus:border-[#2D3282]"
            />
          </div>

          <div className="md:col-span-4">
            <label className="block text-xs font-semibold text-[#131642] mb-1">
              Correo Gmail / Email de acceso
            </label>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              maxLength={BLUEPRINT_LIMITS.EMAIL_MAX}
              placeholder="Ej. carlos@gmail.com"
              className="w-full px-3 py-2 text-sm bg-white border border-[#C4B5FD] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#84CC16]/25 focus:border-[#2D3282]"
            />
          </div>

          <div className="md:col-span-2">
            <label className="block text-xs font-semibold text-[#131642] mb-1">
              WhatsApp (opcional)
            </label>
            <input
              type="tel"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              maxLength={BLUEPRINT_LIMITS.PHONE_MAX}
              placeholder="+58 412..."
              className="w-full px-3 py-2 text-sm font-mono bg-white border border-[#C4B5FD] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#84CC16]/25 focus:border-[#2D3282]"
            />
          </div>

          <div className="md:col-span-2">
            <button
              type="submit"
              disabled={saving}
              className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2 bx-gradient-brand bx-gradient-brand-hover text-white text-xs font-bold rounded-lg transition-all disabled:opacity-60 h-[38px]"
            >
              <Plus className="w-4 h-4 text-[#C6FF00]" />
              {saving ? 'Guardando...' : 'Agregar'}
            </button>
          </div>
        </form>

        {formError && (
          <p className="mt-3 text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg p-2.5">
            {formError}
          </p>
        )}
        {successMsg && (
          <p className="mt-3 text-xs text-[#1A2E05] bg-[#ECFCCB] border border-[#BEF264] rounded-lg p-2.5 font-medium">
            {successMsg}
          </p>
        )}
      </div>

      {/* Team List */}
      <div className="bg-[#F7F4FF] border border-[#D6CCFF] rounded-2xl overflow-hidden shadow-xs">
        <div className="px-5 py-3.5 bg-[#EDE7FF]/70 border-b border-[#D6CCFF] flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-display text-sm font-bold text-[#131642] flex items-center gap-2">
            <UserCheck className="w-4 h-4 text-[#3F6212]" />
            Tu equipo de repartidores ({drivers.length})
          </h3>
          <span className="text-[11px] text-[#5B5988]">
            Podés pausar o eliminar un acceso al instante
          </span>
        </div>

        {actionError && (
          <p className="mx-5 mt-3 text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg p-2.5">
            {actionError}
          </p>
        )}

        {drivers.length === 0 ? (
          <div className="p-10 text-center text-sm text-[#5B5988]">
            <Users className="w-9 h-9 text-[#8B7CE8] mx-auto mb-2" />
            <p className="font-semibold text-[#131642]">Todavía no agregaste repartidores</p>
            <p className="text-xs mt-1 max-w-md mx-auto">
              Cuando necesites ayuda en la calle, agregá arriba el correo Gmail de tu trabajador y quedará habilitado al instante para aceptar pedidos.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-[#E3DBFF]">
            {drivers.map((driver) => {
              const stats = statsByDriverEmail.get(driver.email.toLowerCase()) || {
                activeCount: 0,
                deliveredTodayCount: 0,
                deliveredTodayFees: 0,
                totalDeliveredCount: 0,
              };
              const isConfirmingDelete = confirmDeleteEmail === driver.email;

              return (
                <div
                  key={driver.email}
                  className="p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-bold text-[#131642]">{driver.name}</span>
                      <span
                        className={`px-2 py-0.5 rounded-md border text-[10px] font-bold ${
                          driver.isActive
                            ? 'bg-[#ECFCCB] text-[#365314] border-[#A3E635]'
                            : 'bg-amber-50 text-amber-800 border-amber-200'
                        }`}
                      >
                        {driver.isActive ? 'Autorizado' : 'Pausado'}
                      </span>
                      {driver.isActive && (
                        <span
                          className={`text-[11px] font-semibold ${
                            driver.isOnline !== false ? 'text-[#3F6212]' : 'text-[#5B5988]'
                          }`}
                        >
                          · {driver.isOnline !== false ? 'En turno' : 'Fuera de turno'}
                        </span>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-3 text-xs text-[#43426F]">
                      <span className="inline-flex items-center gap-1 font-mono">
                        <Mail className="w-3.5 h-3.5 text-[#3730A3]" />
                        {driver.email}
                      </span>
                      {driver.phone && (
                        <span className="inline-flex items-center gap-1 font-mono">
                          <Phone className="w-3.5 h-3.5 text-[#4D7C0F]" />
                          {driver.phone}
                        </span>
                      )}
                    </div>

                    {/* Today's live worker productivity control */}
                    <div className="flex flex-wrap items-center gap-2 pt-1 text-[11px]">
                      <span className="px-2 py-0.5 rounded bg-[#EDE7FF] text-[#131642] font-semibold">
                        En curso: <strong className="font-mono">{stats.activeCount}</strong>
                      </span>
                      <span className="px-2 py-0.5 rounded bg-[#ECFCCB] text-[#365314] font-semibold">
                        Hoy entregó: <strong className="font-mono">{stats.deliveredTodayCount}</strong>
                      </span>
                      <span className="px-2 py-0.5 rounded bg-[#F7F4FF] border border-[#C4B5FD] text-[#2D3282] font-semibold">
                        Envíos hoy: <strong className="font-mono">{formatMoney(stats.deliveredTodayFees)}</strong>
                      </span>
                      <span className="text-[#5B5988]">
                        (Total histórico: {stats.totalDeliveredCount})
                      </span>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => void handleCopyInvite(driver)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-[#F7F4FF] border border-[#C4B5FD] text-[#131642] rounded-lg hover:bg-[#EDE7FF] transition-colors"
                    >
                      {copiedEmail === driver.email ? (
                        <>
                          <Check className="w-3.5 h-3.5 text-[#3F6212]" />
                          Invitación copiada
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5 text-[#2D3282]" />
                          Copiar invitación
                        </>
                      )}
                    </button>

                    {driver.phone && (
                      <a
                        href={buildDriverWhatsAppUrl(driver)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-[#ECFCCB] text-[#365314] border border-[#BEF264] rounded-lg hover:bg-[#D9F99D] transition-colors"
                      >
                        <MessageCircle className="w-3.5 h-3.5" />
                        WhatsApp
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    )}

                    <button
                      type="button"
                      onClick={() => void handleToggleActive(driver)}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border transition-colors ${
                        driver.isActive
                          ? 'bg-amber-50 text-amber-800 border-amber-200 hover:bg-amber-100'
                          : 'bg-[#131642] text-[#C6FF00] border-[#131642] hover:bg-[#1E225B]'
                      }`}
                    >
                      {driver.isActive ? (
                        <>
                          <PauseCircle className="w-3.5 h-3.5" />
                          Pausar acceso
                        </>
                      ) : (
                        <>
                          <PlayCircle className="w-3.5 h-3.5" />
                          Reactivar
                        </>
                      )}
                    </button>

                    {isConfirmingDelete ? (
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => void handleDeleteDriver(driver)}
                          className="px-2.5 py-1.5 text-xs font-bold bg-red-600 text-white rounded-lg hover:bg-red-700"
                        >
                          Sí, quitar
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteEmail(null)}
                          className="px-2.5 py-1.5 text-xs font-semibold bg-[#EDE7FF] text-[#131642] rounded-lg"
                        >
                          No
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteEmail(driver.email)}
                        aria-label={`Eliminar acceso de ${driver.name}`}
                        className="p-2 text-red-700 hover:bg-red-50 rounded-lg border border-transparent hover:border-red-200 transition-colors"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
