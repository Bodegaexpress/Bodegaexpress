import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { type User } from 'firebase/auth';
import {
  CheckCircle2,
  ExternalLink,
  LocateFixed,
  MapPin,
  Phone,
  ShieldCheck,
  User as UserIcon,
} from 'lucide-react';
import {
  markOnboardingCompleted,
  readCheckoutDraft,
  readGuestProfile,
  readSavedProfile,
  saveOnboardingProfile,
} from '../lib/customerProfile';
import { BLUEPRINT_LIMITS, sanitizeText } from '../types';

interface CustomerOnboardingScreenProps {
  user: User | null;
  onSignInGoogle: () => Promise<void>;
  onComplete: () => void;
}

export function CustomerOnboardingScreen({
  user,
  onSignInGoogle,
  onComplete,
}: CustomerOnboardingScreenProps) {
  const existing =
    (user ? readSavedProfile(user.uid) : null) || readGuestProfile() || null;
  const draft = readCheckoutDraft();

  const [customerName, setCustomerName] = useState(
    existing?.customerName || draft.customerName || user?.displayName || '',
  );
  const [customerPhone, setCustomerPhone] = useState(
    existing?.customerPhone || draft.customerPhone || '',
  );
  const [customerSector, setCustomerSector] = useState(
    existing?.customerSector || draft.customerSector || '',
  );
  const [customerAddress, setCustomerAddress] = useState(
    existing?.customerAddress || draft.customerAddress || '',
  );
  const [customerCoords, setCustomerCoords] = useState(
    existing?.customerCoords || draft.customerCoords || '',
  );

  const [locatingGps, setLocatingGps] = useState(false);
  const [gpsStatus, setGpsStatus] = useState<'idle' | 'granted' | 'denied' | 'error'>(
    existing?.customerCoords || draft.customerCoords ? 'granted' : 'idle',
  );
  const [gpsMessage, setGpsMessage] = useState('');
  const [googleLoading, setGoogleLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (user?.displayName && !customerName.trim()) {
      setCustomerName(user.displayName);
    }
  }, [user, customerName]);

  const requestExactLocation = useCallback(() => {
    setError('');
    setGpsMessage('');

    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setGpsStatus('error');
      setGpsMessage('Tu navegador no admite GPS automático. Igual podés escribir tu sector y dirección.');
      return;
    }

    setLocatingGps(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const coords = `${pos.coords.latitude.toFixed(6)},${pos.coords.longitude.toFixed(6)}`;
        setCustomerCoords(coords);
        setGpsStatus('granted');
        setGpsMessage('Ubicación exacta guardada para tus entregas en moto.');
        setLocatingGps(false);
      },
      (geoErr) => {
        if (geoErr.code === geoErr.PERMISSION_DENIED) {
          setGpsStatus('denied');
          setGpsMessage(
            'Permiso de ubicación denegado. Podés activarlo en los ajustes del navegador o escribir tu dirección abajo.',
          );
        } else {
          setGpsStatus('error');
          setGpsMessage(
            'No pudimos obtener la señal GPS ahora. Intentá nuevamente o completá tu sector y dirección.',
          );
        }
        setLocatingGps(false);
      },
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 60000 },
    );
  }, []);

  // Auto-refresh GPS silently if the browser already granted permission
  useEffect(() => {
    if (customerCoords) return;
    if (typeof navigator === 'undefined' || !('permissions' in navigator)) return;
    let active = true;
    void navigator.permissions
      .query({ name: 'geolocation' })
      .then((perm) => {
        if (active && perm.state === 'granted') {
          requestExactLocation();
        }
      })
      .catch(() => {
        // Permissions API unsupported on older Safari
      });
    return () => {
      active = false;
    };
  }, [customerCoords, requestExactLocation]);

  const handleGoogleClick = async () => {
    setError('');
    setGoogleLoading(true);
    try {
      await onSignInGoogle();
    } catch {
      setError('No pudimos iniciar sesión con Google. Igual podés continuar completando tus datos.');
    } finally {
      setGoogleLoading(false);
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    setError('');

    const cleanName = sanitizeText(customerName, BLUEPRINT_LIMITS.NAME_MAX);
    const cleanPhone = sanitizeText(customerPhone, BLUEPRINT_LIMITS.PHONE_MAX);
    const cleanSector = sanitizeText(customerSector, BLUEPRINT_LIMITS.SECTOR_MAX);
    const cleanAddress = sanitizeText(customerAddress, BLUEPRINT_LIMITS.ADDRESS_MAX);
    const cleanCoords = sanitizeText(customerCoords, 60);

    if (cleanName.length < BLUEPRINT_LIMITS.NAME_MIN) {
      setError('Escribí tu nombre para recordar tus pedidos.');
      return;
    }
    if (cleanPhone.length < BLUEPRINT_LIMITS.PHONE_MIN) {
      setError('Escribí tu número de WhatsApp o teléfono.');
      return;
    }
    if (cleanSector.length < BLUEPRINT_LIMITS.SECTOR_MIN) {
      setError('Indicá tu sector o barrio para calcular tu envío.');
      return;
    }
    if (cleanAddress.length < BLUEPRINT_LIMITS.ADDRESS_MIN) {
      setError('Escribí una dirección o referencia exacta de entrega.');
      return;
    }

    saveOnboardingProfile(
      {
        customerName: cleanName,
        customerPhone: cleanPhone,
        customerSector: cleanSector,
        customerAddress: cleanAddress,
        customerCoords: cleanCoords,
      },
      user?.uid,
    );
    markOnboardingCompleted();
    onComplete();
  };

  const handleSkip = () => {
    const cleanName = sanitizeText(customerName, BLUEPRINT_LIMITS.NAME_MAX);
    const cleanPhone = sanitizeText(customerPhone, BLUEPRINT_LIMITS.PHONE_MAX);
    const cleanSector = sanitizeText(customerSector, BLUEPRINT_LIMITS.SECTOR_MAX);
    const cleanAddress = sanitizeText(customerAddress, BLUEPRINT_LIMITS.ADDRESS_MAX);
    const cleanCoords = sanitizeText(customerCoords, 60);

    if (cleanName || cleanPhone || cleanSector || cleanAddress || cleanCoords) {
      saveOnboardingProfile(
        {
          customerName: cleanName,
          customerPhone: cleanPhone,
          customerSector: cleanSector,
          customerAddress: cleanAddress,
          customerCoords: cleanCoords,
        },
        user?.uid,
      );
    }
    markOnboardingCompleted();
    onComplete();
  };

  return (
    <div className="min-h-[100dvh] bx-hero-canvas flex flex-col justify-between pb-safe">
      {/* Top indigo accent bar */}
      <div className="w-full bg-[#131642] shadow-[0_6px_24px_rgba(19,22,66,0.28)]">
        <div className="h-[3px] w-full bx-volt-strip" aria-hidden="true" />
        <div className="max-w-lg mx-auto px-4 py-4 flex items-center justify-center gap-2.5">
          <img
            src="/assets/aistudio/9c316766-0a27-4160-a9ea-b88e1421ae00_1986b895.jpeg"
            alt="BODEGA EXPRESS"
            className="w-10 h-10 rounded-xl object-cover border border-[#C6FF00]/60 ring-1 ring-[#C6FF00]/25"
          />
          <span className="font-display text-xl font-extrabold tracking-tight text-white">
            BODEGA <span className="text-[#C6FF00]">EXPRESS</span>
          </span>
        </div>
      </div>

      {/* Main Onboarding Card */}
      <main className="flex-1 flex items-start sm:items-center justify-center px-3.5 sm:px-6 py-5 sm:py-8">
        <div className="w-full max-w-lg bg-[#F7F4FF] border border-[#C9BDFF] rounded-3xl shadow-xl shadow-[#131642]/15 overflow-hidden animate-bx-enter">
          <div className="bg-[#131642] px-5 sm:px-7 py-5 text-white">
            <p className="text-[11px] font-bold uppercase tracking-wider text-[#C6FF00] mb-1">
              Configuración rápida · Solo una vez
            </p>
            <h1 className="font-display text-2xl sm:text-[26px] font-extrabold leading-tight tracking-tight">
              Activá tu ubicación y guardá tus datos
            </h1>
            <p className="text-xs sm:text-sm text-[#D6CEFF] mt-1.5 leading-relaxed">
              Así tus pedidos futuros salen más rápido: solo elegís tus productos y el método de pago.
            </p>
          </div>

          <div className="p-5 sm:p-7 space-y-5">
            {/* Step 1: Exact Location Permission Card */}
            <div
              className={`rounded-2xl border p-4 transition-colors ${
                gpsStatus === 'granted'
                  ? 'bg-[#ECFCCB] border-[#A3E635]'
                  : 'bg-[#EDE7FF] border-[#C4B5FD]'
              }`}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-3 min-w-0">
                  <div
                    className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                      gpsStatus === 'granted'
                        ? 'bg-[#3F6212] text-[#C6FF00]'
                        : 'bg-[#131642] text-[#C6FF00]'
                    }`}
                  >
                    {gpsStatus === 'granted' ? (
                      <CheckCircle2 className="w-5 h-5" />
                    ) : (
                      <LocateFixed className="w-5 h-5" />
                    )}
                  </div>
                  <div className="min-w-0">
                    <h2 className="font-display text-sm font-bold text-[#131642]">
                      {gpsStatus === 'granted'
                        ? 'Ubicación exacta activada'
                        : 'Permitir ubicación exacta (GPS)'}
                    </h2>
                    <p className="text-xs text-[#43426F] mt-0.5 leading-snug">
                      {gpsStatus === 'granted'
                        ? 'Tu punto GPS quedará guardado para ubicar al motorizado.'
                        : 'Autorizá tu GPS para enviar el punto exacto de entrega y cotizar tu envío ($1–$5).'}
                    </p>
                  </div>
                </div>
              </div>

              <div className="mt-3 flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  onClick={requestExactLocation}
                  disabled={locatingGps}
                  className={`inline-flex items-center justify-center gap-2 px-4 min-h-[42px] rounded-xl text-xs font-bold transition-all active:scale-[0.98] disabled:opacity-60 ${
                    gpsStatus === 'granted'
                      ? 'bg-[#F7F4FF] border border-[#84CC16] text-[#365314] hover:bg-[#D9F99D]'
                      : 'bx-gradient-brand bx-gradient-brand-hover text-white shadow-sm'
                  }`}
                >
                  <LocateFixed className="w-4 h-4 text-[#C6FF00]" />
                  <span>
                    {locatingGps
                      ? 'Obteniendo ubicación...'
                      : gpsStatus === 'granted'
                        ? 'Actualizar GPS'
                        : 'Activar mi ubicación exacta'}
                  </span>
                </button>

                {customerCoords && (
                  <a
                    href={`https://maps.google.com/?q=${encodeURIComponent(customerCoords)}`}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-xs font-semibold text-[#3F6212] hover:underline"
                  >
                    Ver punto en mapa
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                )}
              </div>

              {gpsMessage && (
                <p
                  className={`mt-2.5 text-xs font-medium ${
                    gpsStatus === 'granted' ? 'text-[#365314]' : 'text-amber-800'
                  }`}
                >
                  {gpsMessage}
                </p>
              )}
            </div>

            {/* Optional quick Google Sign-In */}
            {!user ? (
              <div className="space-y-2.5">
                <button
                  type="button"
                  onClick={() => void handleGoogleClick()}
                  disabled={googleLoading}
                  className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-white border border-[#C4B5FD] hover:bg-[#EDE7FF] text-[#131642] text-sm font-semibold flex items-center justify-center gap-2.5 transition-all active:scale-[0.99] disabled:opacity-60"
                >
                  <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                    <path
                      fill="#4285F4"
                      d="M23.5 12.27c0-.82-.07-1.6-.21-2.36H12v4.47h6.45c-.28 1.5-1.12 2.77-2.39 3.62v3h3.87c2.26-2.08 3.57-5.15 3.57-8.73z"
                    />
                    <path
                      fill="#34A853"
                      d="M12 24c3.24 0 5.95-1.07 7.93-2.9l-3.87-3c-1.07.72-2.45 1.15-4.06 1.15-3.12 0-5.77-2.11-6.72-4.95H1.28v3.11A12 12 0 0 0 12 24z"
                    />
                    <path
                      fill="#FBBC05"
                      d="M5.28 14.3A7.2 7.2 0 0 1 4.9 12c0-.8.14-1.57.38-2.3V6.59H1.28A12 12 0 0 0 0 12c0 1.94.46 3.77 1.28 5.41l4-3.11z"
                    />
                    <path
                      fill="#EA4335"
                      d="M12 4.75c1.76 0 3.34.61 4.59 1.8l3.44-3.44C17.95 1.19 15.24 0 12 0A12 12 0 0 0 1.28 6.59l4 3.11C6.23 6.86 8.88 4.75 12 4.75z"
                    />
                  </svg>
                  <span>{googleLoading ? 'Conectando...' : 'Continuar con Google'}</span>
                </button>
                <div className="flex items-center gap-3 text-[11px] text-[#5B5988]">
                  <span className="h-px flex-1 bg-[#D6CCFF]" />
                  <span>y completá tus datos de entrega</span>
                  <span className="h-px flex-1 bg-[#D6CCFF]" />
                </div>
              </div>
            ) : (
              <div className="flex items-center gap-2 text-xs text-[#365314] bg-[#ECFCCB] border border-[#BEF264] rounded-xl px-3.5 py-2.5">
                <ShieldCheck className="w-4 h-4 shrink-0" />
                <span className="truncate">
                  Sesión conectada: <strong>{user.email}</strong>
                </span>
              </div>
            )}

            {/* Step 2: Saved Customer Details Form */}
            <form onSubmit={handleSubmit} className="space-y-3.5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="onb-name"
                    className="block text-xs font-semibold text-[#131642] mb-1"
                  >
                    Nombre y apellido
                  </label>
                  <div className="relative">
                    <UserIcon className="w-4 h-4 text-[#4C39C7] absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      id="onb-name"
                      type="text"
                      value={customerName}
                      onChange={(e) => setCustomerName(e.target.value)}
                      placeholder="Ej: María Pérez"
                      maxLength={BLUEPRINT_LIMITS.NAME_MAX}
                      autoComplete="name"
                      className="w-full min-h-[44px] pl-9 pr-3 py-2 text-sm bg-white border border-[#C4B5FD] rounded-xl text-[#131642] focus:outline-none focus:ring-2 focus:ring-[#84CC16]/40 focus:border-[#2D3282]"
                    />
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="onb-phone"
                    className="block text-xs font-semibold text-[#131642] mb-1"
                  >
                    WhatsApp / Teléfono
                  </label>
                  <div className="relative">
                    <Phone className="w-4 h-4 text-[#4C39C7] absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      id="onb-phone"
                      type="tel"
                      value={customerPhone}
                      onChange={(e) => setCustomerPhone(e.target.value)}
                      placeholder="Ej: 0412-1234567"
                      maxLength={BLUEPRINT_LIMITS.PHONE_MAX}
                      autoComplete="tel"
                      className="w-full min-h-[44px] pl-9 pr-3 py-2 text-sm bg-white border border-[#C4B5FD] rounded-xl text-[#131642] focus:outline-none focus:ring-2 focus:ring-[#84CC16]/40 focus:border-[#2D3282]"
                    />
                  </div>
                </div>
              </div>

              <div>
                <label
                  htmlFor="onb-sector"
                  className="block text-xs font-semibold text-[#131642] mb-1"
                >
                  Sector o urbanización
                </label>
                <div className="relative">
                  <MapPin className="w-4 h-4 text-[#4C39C7] absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    id="onb-sector"
                    type="text"
                    value={customerSector}
                    onChange={(e) => setCustomerSector(e.target.value)}
                    placeholder="Ej: Centro, La Floresta, Los Rosales"
                    maxLength={BLUEPRINT_LIMITS.SECTOR_MAX}
                    className="w-full min-h-[44px] pl-9 pr-3 py-2 text-sm bg-white border border-[#C4B5FD] rounded-xl text-[#131642] focus:outline-none focus:ring-2 focus:ring-[#84CC16]/40 focus:border-[#2D3282]"
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="onb-address"
                  className="block text-xs font-semibold text-[#131642] mb-1"
                >
                  Dirección y punto de referencia
                </label>
                <input
                  id="onb-address"
                  type="text"
                  value={customerAddress}
                  onChange={(e) => setCustomerAddress(e.target.value)}
                  placeholder="Ej: Calle 4, casa #12, portón negro frente a la plaza"
                  maxLength={BLUEPRINT_LIMITS.ADDRESS_MAX}
                  autoComplete="street-address"
                  className="w-full min-h-[44px] px-3.5 py-2 text-sm bg-white border border-[#C4B5FD] rounded-xl text-[#131642] focus:outline-none focus:ring-2 focus:ring-[#84CC16]/40 focus:border-[#2D3282]"
                />
              </div>

              {error && (
                <p className="text-xs font-semibold text-red-700 bg-red-50 border border-red-200 rounded-xl px-3 py-2">
                  {error}
                </p>
              )}

              <button
                type="submit"
                className="w-full min-h-[48px] py-3 px-4 rounded-xl bg-[#C6FF00] hover:bg-[#D7FF47] text-[#131642] text-sm font-extrabold shadow-md shadow-[#131642]/15 transition-all active:scale-[0.98]"
              >
                Guardar datos y ver tiendas
              </button>
            </form>

            <button
              type="button"
              onClick={handleSkip}
              className="w-full py-2 text-xs font-semibold text-[#43426F] hover:text-[#131642] underline underline-offset-4 transition-colors"
            >
              Explorar tiendas primero y completar después
            </button>
          </div>
        </div>
      </main>
    </div>
  );
}
