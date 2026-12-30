import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { type User } from 'firebase/auth';
import {
  ArrowRight,
  CheckCircle2,
  Download,
  ExternalLink,
  LocateFixed,
  MapPin,
  Phone,
  ShieldCheck,
  Smartphone,
  User as UserIcon,
  Zap,
} from 'lucide-react';
import {
  markOnboardingCompleted,
  readCheckoutDraft,
  readGuestProfile,
  readSavedProfile,
  saveOnboardingProfile,
} from '../lib/customerProfile';
import { usePWAInstall } from '../lib/usePWAInstall';
import { BLUEPRINT_LIMITS, sanitizeText } from '../types';
import { InstallGuideModal } from './PWAInstallButton';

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
  const { isInstallable, isInstalled, isIOS, isInAppBrowser, install } = usePWAInstall();
  const [continuedOnWeb, setContinuedOnWeb] = useState(false);
  const [showInstallGuide, setShowInstallGuide] = useState(false);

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

  // Show the dynamic App Install Gate BEFORE asking for GPS or any personal data
  const showInstallStep = !isInstalled && !continuedOnWeb;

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

  // Auto-refresh GPS silently if the browser already granted permission (only once past install step)
  useEffect(() => {
    if (showInstallStep || customerCoords) return;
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
  }, [showInstallStep, customerCoords, requestExactLocation]);

  const handleInstallClick = async () => {
    if (isInstallable) {
      const accepted = await install();
      if (accepted) {
        setContinuedOnWeb(true);
      }
    } else {
      setShowInstallGuide(true);
    }
  };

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

      {/* Main Content */}
      <main className="flex-1 flex items-center justify-center px-3.5 sm:px-6 py-5 sm:py-8">
        {showInstallStep ? (
          <div className="w-full max-w-md rounded-3xl overflow-hidden shadow-2xl shadow-[#131642]/30 border-2 border-[#C6FF00]/60 bg-[#131642] text-white animate-bx-enter">
            <div className="h-[3px] w-full bx-volt-strip" aria-hidden="true" />

            <div className="p-6 sm:p-8 text-center space-y-5">
              {/* Animated App Icon */}
              <div className="relative inline-flex items-center justify-center">
                <span
                  className="absolute inset-0 rounded-3xl bg-[#C6FF00]/30 blur-xl animate-pulse"
                  aria-hidden="true"
                />
                <img
                  src="/pwa-192x192.png"
                  alt="App BODEGA EXPRESS"
                  className="relative w-24 h-24 rounded-3xl object-cover border-2 border-[#C6FF00] shadow-xl"
                />
              </div>

              <div className="space-y-2">
                <p className="inline-flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-wider text-[#C6FF00]">
                  <Smartphone className="w-3.5 h-3.5" />
                  Recomendado · Gratis y liviana
                </p>
                <h1 className="font-display text-2xl sm:text-3xl font-extrabold leading-tight tracking-tight text-white">
                  Descargá la app antes de empezar
                </h1>
                <p className="text-xs sm:text-sm text-[#D6CEFF] leading-relaxed">
                  Instalá <strong className="text-white">BODEGA EXPRESS</strong> en tu teléfono para pedir más rápido sin volver a abrir el navegador.
                </p>
              </div>

              {/* Quick Benefits */}
              <div className="grid grid-cols-1 gap-2.5 text-left bg-[#1B1F54] border border-[#2D3282] rounded-2xl p-4 text-xs sm:text-sm">
                <div className="flex items-center gap-2.5">
                  <Zap className="w-4 h-4 text-[#C6FF00] shrink-0" />
                  <span className="text-[#EDE7FF]">Abrís tu tienda favorita en un solo toque</span>
                </div>
                <div className="flex items-center gap-2.5">
                  <LocateFixed className="w-4 h-4 text-[#C6FF00] shrink-0" />
                  <span className="text-[#EDE7FF]">Tu ubicación y tus datos quedan guardados</span>
                </div>
                <div className="flex items-center gap-2.5">
                  <CheckCircle2 className="w-4 h-4 text-[#C6FF00] shrink-0" />
                  <span className="text-[#EDE7FF]">No ocupa espacio como una app pesada</span>
                </div>
              </div>

              {/* Dynamic Primary Install Button */}
              <div className="space-y-3 pt-1">
                <button
                  type="button"
                  onClick={() => void handleInstallClick()}
                  className="w-full min-h-[54px] px-5 rounded-2xl bg-[#C6FF00] hover:bg-[#D7FF47] text-[#131642] font-display text-base font-extrabold flex items-center justify-center gap-2.5 transition-all active:scale-[0.98] bx-install-cta"
                >
                  <Download className="w-5 h-5" />
                  <span>{isInstallable ? 'Instalar la app ahora' : 'Descargar e instalar app'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => setContinuedOnWeb(true)}
                  className="w-full py-2.5 text-xs font-semibold text-[#D6CEFF] hover:text-white inline-flex items-center justify-center gap-1 transition-colors"
                >
                  <span>Seguir por la página web sin instalar</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </div>
        ) : (
          <div className="w-full max-w-lg bg-[#F7F4FF] border border-[#C9BDFF] rounded-3xl shadow-xl shadow-[#131642]/15 overflow-hidden animate-bx-enter">
            {/* Compact install reminder bar if user skipped install step */}
            {!isInstalled && (
              <div className="bg-[#1B1F54] border-b border-[#C6FF00]/30 px-4 py-2.5 flex items-center justify-between gap-2 text-xs text-[#EDE7FF]">
                <span className="truncate font-medium">
                  ¿Preferís usarla como app en tu pantalla?
                </span>
                <button
                  type="button"
                  onClick={() => void handleInstallClick()}
                  className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-[#C6FF00] hover:bg-[#D7FF47] text-[#131642] font-extrabold text-[11px] shrink-0 active:scale-95 transition-all"
                >
                  <Download className="w-3 h-3" />
                  Instalar
                </button>
              </div>
            )}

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
                        ? 'bg-[#3F6212] text-white hover:bg-[#365314]'
                        : 'bg-[#C6FF00] text-[#131642] hover:bg-[#D7FF47] shadow-sm'
                    }`}
                  >
                    <LocateFixed className="w-4 h-4" />
                    {locatingGps
                      ? 'Obteniendo ubicación...'
                      : gpsStatus === 'granted'
                        ? 'Actualizar mi GPS'
                        : 'Activar mi ubicación exacta'}
                  </button>

                  {customerCoords && (
                    <a
                      href={`https://maps.google.com/?q=${encodeURIComponent(customerCoords)}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#3F6212] hover:underline"
                    >
                      Ver en mapa
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  )}
                </div>

                {gpsMessage && (
                  <p
                    className={`mt-2 text-[11px] font-medium ${
                      gpsStatus === 'granted' ? 'text-[#365314]' : 'text-amber-800'
                    }`}
                  >
                    {gpsMessage}
                  </p>
                )}
              </div>

              {/* Optional Google Sign-In Shortcut */}
              {user ? (
                <div className="flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl bg-[#EDE7FF]/80 border border-[#C4B5FD] text-xs text-[#131642]">
                  <ShieldCheck className="w-4 h-4 text-[#3F6212] shrink-0" />
                  <span className="truncate">
                    Sesión iniciada como <strong>{user.email}</strong>
                  </span>
                </div>
              ) : (
                <div className="space-y-2.5">
                  <button
                    type="button"
                    disabled={googleLoading}
                    onClick={() => void handleGoogleClick()}
                    className="w-full min-h-[44px] px-4 rounded-xl bg-white border border-[#C4B5FD] hover:border-[#2D3282] text-[#131642] text-sm font-semibold flex items-center justify-center gap-2.5 shadow-2xs transition-all active:scale-[0.99] disabled:opacity-60"
                  >
                    <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                      <path
                        fill="#4285F4"
                        d="M23.745 12.27c0-.79-.07-1.54-.19-2.27h-11.3v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z"
                      />
                      <path
                        fill="#34A853"
                        d="M12.255 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96h-3.98v3.09C3.515 21.3 7.565 24 12.255 24z"
                      />
                      <path
                        fill="#FBBC05"
                        d="M5.525 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62h-3.98a11.86 11.86 0 000 10.76l3.98-3.09z"
                      />
                      <path
                        fill="#EA4335"
                        d="M12.255 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C18.205 1.19 15.495 0 12.255 0c-4.69 0-8.74 2.7-10.71 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z"
                      />
                    </svg>
                    <span>{googleLoading ? 'Conectando...' : 'Continuar con Google'}</span>
                  </button>
                  <div className="flex items-center gap-3 text-[11px] text-[#5B5988]">
                    <span className="h-px flex-1 bg-[#D6CCFF]" />
                    <span>o completá tus datos de entrega</span>
                    <span className="h-px flex-1 bg-[#D6CCFF]" />
                  </div>
                </div>
              )}

              {/* Step 2: Saved Customer Details Form */}
              <form onSubmit={handleSubmit} className="space-y-3.5">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label
                      htmlFor="onb-name"
                      className="block text-[11px] font-bold text-[#131642] mb-1"
                    >
                      Nombre y apellido
                    </label>
                    <div className="relative">
                      <UserIcon className="w-4 h-4 text-[#43426F] absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        id="onb-name"
                        type="text"
                        required
                        autoComplete="name"
                        value={customerName}
                        onChange={(e) => setCustomerName(e.target.value)}
                        placeholder="Ej. María Gómez"
                        maxLength={BLUEPRINT_LIMITS.NAME_MAX}
                        className="w-full pl-9 pr-3 py-2.5 text-sm bg-white border border-[#C4B5FD] rounded-xl text-[#131642] placeholder:text-[#7E7BA8] focus:outline-none focus:ring-2 focus:ring-[#84CC16]/30 focus:border-[#2D3282]"
                      />
                    </div>
                  </div>

                  <div>
                    <label
                      htmlFor="onb-phone"
                      className="block text-[11px] font-bold text-[#131642] mb-1"
                    >
                      WhatsApp / Teléfono
                    </label>
                    <div className="relative">
                      <Phone className="w-4 h-4 text-[#43426F] absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        id="onb-phone"
                        type="tel"
                        required
                        autoComplete="tel"
                        value={customerPhone}
                        onChange={(e) => setCustomerPhone(e.target.value)}
                        placeholder="Ej. 0412-555-1234"
                        maxLength={BLUEPRINT_LIMITS.PHONE_MAX}
                        className="w-full pl-9 pr-3 py-2.5 text-sm bg-white border border-[#C4B5FD] rounded-xl text-[#131642] placeholder:text-[#7E7BA8] focus:outline-none focus:ring-2 focus:ring-[#84CC16]/30 focus:border-[#2D3282]"
                      />
                    </div>
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="onb-sector"
                    className="block text-[11px] font-bold text-[#131642] mb-1"
                  >
                    Sector o barrio
                  </label>
                  <div className="relative">
                    <MapPin className="w-4 h-4 text-[#43426F] absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      id="onb-sector"
                      type="text"
                      required
                      value={customerSector}
                      onChange={(e) => setCustomerSector(e.target.value)}
                      placeholder="Ej. Centro, Urbanización Los Naranjos..."
                      maxLength={BLUEPRINT_LIMITS.SECTOR_MAX}
                      className="w-full pl-9 pr-3 py-2.5 text-sm bg-white border border-[#C4B5FD] rounded-xl text-[#131642] placeholder:text-[#7E7BA8] focus:outline-none focus:ring-2 focus:ring-[#84CC16]/30 focus:border-[#2D3282]"
                    />
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="onb-address"
                    className="block text-[11px] font-bold text-[#131642] mb-1"
                  >
                    Dirección exacta y punto de referencia
                  </label>
                  <input
                    id="onb-address"
                    type="text"
                    required
                    autoComplete="street-address"
                    value={customerAddress}
                    onChange={(e) => setCustomerAddress(e.target.value)}
                    placeholder="Ej. Calle 4, casa #12, portón negro frente a la plaza"
                    maxLength={BLUEPRINT_LIMITS.ADDRESS_MAX}
                    className="w-full px-3.5 py-2.5 text-sm bg-white border border-[#C4B5FD] rounded-xl text-[#131642] placeholder:text-[#7E7BA8] focus:outline-none focus:ring-2 focus:ring-[#84CC16]/30 focus:border-[#2D3282]"
                  />
                </div>

                {error && (
                  <p className="text-xs font-medium text-red-700 bg-red-50 border border-red-200 rounded-xl px-3.5 py-2.5">
                    {error}
                  </p>
                )}

                <button
                  type="submit"
                  className="w-full min-h-[48px] px-5 rounded-xl bx-gradient-brand bx-gradient-brand-hover text-white font-display text-sm sm:text-base font-bold shadow-md shadow-[#131642]/20 transition-all active:scale-[0.98]"
                >
                  Guardar datos y entrar a la tienda
                </button>
              </form>

              <button
                type="button"
                onClick={handleSkip}
                className="w-full text-center text-xs font-semibold text-[#43426F] hover:text-[#131642] py-1 transition-colors"
              >
                Explorar tiendas primero
              </button>
            </div>
          </div>
        )}
      </main>

      <footer className="py-3 px-4 text-center text-[11px] text-[#43426F]">
        Tus datos se guardan solo en tu dispositivo para agilizar tus pedidos.
      </footer>

      <InstallGuideModal
        isOpen={showInstallGuide}
        onClose={() => setShowInstallGuide(false)}
        isIOS={isIOS}
        isInAppBrowser={isInAppBrowser}
      />
    </div>
  );
}
