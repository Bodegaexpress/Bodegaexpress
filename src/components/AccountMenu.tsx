import { useEffect, useRef, useState } from 'react';
import { type User } from 'firebase/auth';
import {
  Bike,
  ChevronRight,
  ClipboardList,
  Download,
  LogIn,
  LogOut,
  MapPin,
  Package,
  ShieldCheck,
  Store as StoreIcon,
  User as UserIcon,
  UserPlus,
  X,
} from 'lucide-react';
import { readGuestProfile, readSavedProfile, type SavedCustomerProfile } from '../lib/customerProfile';
import { usePWAInstall } from '../lib/usePWAInstall';
import { type AppView } from '../types';
import { type AuthModalMode } from './AuthModal';
import { InstallGuideModal } from './PWAInstallButton';

interface AccountMenuSharedProps {
  user: User | null;
  isAdmin: boolean;
  isActiveDriver: boolean;
  activeView: AppView;
  activeOrdersCount: number;
  adminOrdersCount: number;
  driverBadgeCount: number;
  profileRefreshKey: number;
  onSelectView: (view: AppView) => void;
  onEditProfile: () => void;
  onOpenAuth: (mode: AuthModalMode) => void;
  onSignOut: () => Promise<void>;
  onRefreshVerification: () => Promise<void>;
}

function getProfileSummary(
  user: User | null,
  _profileRefreshKey: number,
): {
  displayName: string;
  initials: string;
  saved: SavedCustomerProfile | null;
} {
  const saved = (user ? readSavedProfile(user.uid) : null) || readGuestProfile();
  const displayName =
    saved?.customerName?.trim() ||
    user?.displayName?.trim() ||
    (user?.email ? user.email.split('@')[0] : 'Invitado');

  const words = displayName.split(/\s+/).filter(Boolean);
  const initials =
    words.length >= 2
      ? `${words[0][0]}${words[1][0]}`.toUpperCase()
      : displayName.slice(0, 2).toUpperCase();

  return { displayName, initials, saved };
}

function getRoleLabel(
  user: User | null,
  isAdmin: boolean,
  isActiveDriver: boolean,
): string {
  if (!user) return 'Modo invitado';
  if (isAdmin) return 'Operador Flota Moto';
  if (isActiveDriver) return 'Repartidor autorizado';
  if (user.emailVerified) return 'Cliente verificado';
  return 'Correo por verificar';
}

interface ProfileAvatarProps {
  user: User | null;
  initials: string;
  size?: 'sm' | 'md';
  tone?: 'dark' | 'light';
}

function ProfileAvatar({
  user,
  initials,
  size = 'sm',
  tone = 'dark',
}: ProfileAvatarProps) {
  const [imgFailed, setImgFailed] = useState(false);
  const dims = size === 'md' ? 'w-11 h-11 text-sm' : 'w-8 h-8 text-xs';

  if (user?.photoURL && !imgFailed) {
    return (
      <img
        src={user.photoURL}
        alt="Foto de perfil"
        referrerPolicy="no-referrer"
        onError={() => setImgFailed(true)}
        className={`${dims} rounded-full object-cover shrink-0 border border-[#C6FF00]/70`}
      />
    );
  }

  return (
    <span
      className={`${dims} rounded-full inline-flex items-center justify-center font-display font-extrabold shrink-0 ${
        tone === 'dark'
          ? 'bg-[#23276B] text-[#C6FF00] border border-[#C6FF00]/55'
          : 'bg-[#131642] text-[#C6FF00]'
      }`}
    >
      {user ? initials : <UserIcon className={size === 'md' ? 'w-5 h-5' : 'w-4 h-4'} />}
    </span>
  );
}

/**
 * Top-right Profile Button with clean dropdown menu.
 */
export function ProfileDropdownMenu({
  user,
  isAdmin,
  isActiveDriver,
  activeView,
  activeOrdersCount,
  adminOrdersCount,
  driverBadgeCount,
  profileRefreshKey,
  onSelectView,
  onEditProfile,
  onOpenAuth,
  onSignOut,
  onRefreshVerification,
}: AccountMenuSharedProps) {
  const [open, setOpen] = useState(false);
  const [showInstallGuide, setShowInstallGuide] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const { isInstallable, isInstalled, isIOS, isInAppBrowser, install } = usePWAInstall();

  const { displayName, initials, saved } = getProfileSummary(user, profileRefreshKey);
  const roleLabel = getRoleLabel(user, isAdmin, isActiveDriver);

  useEffect(() => {
    if (!open) return;

    const handleClickOutside = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  const handleInstallClick = () => {
    setOpen(false);
    if (isInstallable) {
      void install();
    } else {
      setShowInstallGuide(true);
    }
  };

  return (
    <div ref={containerRef} className="relative shrink-0">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-expanded={open}
        aria-haspopup="menu"
        aria-label="Abrir perfil y cuenta"
        className={`inline-flex items-center justify-center rounded-full p-0.5 transition-all duration-150 active:scale-[0.96] min-w-[38px] min-h-[38px] ${
          open
            ? 'ring-2 ring-[#C6FF00]'
            : 'hover:ring-2 hover:ring-[#C6FF00]/60'
        }`}
      >
        <ProfileAvatar user={user} initials={initials} size="sm" tone="dark" />
      </button>

      {open && (
        <div
          role="menu"
          className="absolute right-0 mt-2.5 w-72 max-w-[calc(100vw-1.5rem)] rounded-2xl bg-[#F7F4FF] text-[#131642] border border-[#C4B5FD] shadow-[0_18px_48px_rgba(19,22,66,0.28)] overflow-hidden z-50 animate-bx-enter"
        >
          {/* Profile header card */}
          <div className="bg-[#131642] text-white px-4 py-4">
            <div className="flex items-center gap-3 min-w-0">
              <ProfileAvatar user={user} initials={initials} size="md" tone="dark" />
              <div className="min-w-0 flex-1">
                <p className="font-display text-sm font-bold text-white truncate">
                  {displayName}
                </p>
                {user?.email ? (
                  <p className="text-xs text-[#D6CEFF] truncate">{user.email}</p>
                ) : (
                  <p className="text-xs text-[#D6CEFF]">Explorando el catálogo</p>
                )}
                <p className="text-[11px] font-semibold text-[#C6FF00] mt-0.5">
                  {roleLabel}
                </p>
              </div>
            </div>

            {saved && (saved.customerSector || saved.customerPhone) && (
              <div className="mt-3 pt-2.5 border-t border-white/10 text-[11px] text-[#EDE7FF] flex items-center justify-between gap-2">
                <span className="truncate">{saved.customerSector || 'Sin sector'}</span>
                {saved.customerPhone && (
                  <span className="font-mono tabular-nums text-[#C4B5FD] shrink-0">
                    {saved.customerPhone}
                  </span>
                )}
              </div>
            )}

            {user && !user.emailVerified && (
              <button
                type="button"
                onClick={() => {
                  setOpen(false);
                  void onRefreshVerification();
                }}
                className="mt-3 w-full py-1.5 px-3 rounded-lg bg-amber-400/20 border border-amber-300/40 text-amber-200 hover:bg-amber-400/30 text-xs font-semibold transition-colors"
              >
                Ya verifiqué mi correo · Actualizar
              </button>
            )}
          </div>

          {/* Menu actions */}
          <div className="py-1.5">
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setOpen(false);
                onEditProfile();
              }}
              className="w-full px-4 py-2.5 flex items-center justify-between text-left text-xs font-semibold text-[#131642] hover:bg-[#EDE7FF] transition-colors"
            >
              <span className="flex items-center gap-2.5">
                <MapPin className="w-4 h-4 text-[#2D3282]" />
                Mis datos y dirección
              </span>
              <ChevronRight className="w-3.5 h-3.5 text-[#8B7CE8]" />
            </button>

            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setOpen(false);
                onSelectView('my_orders');
              }}
              className={`w-full px-4 py-2.5 flex items-center justify-between text-left text-xs font-semibold transition-colors ${
                activeView === 'my_orders'
                  ? 'bg-[#EDE7FF] text-[#131642]'
                  : 'text-[#2E2D59] hover:bg-[#EDE7FF] hover:text-[#131642]'
              }`}
            >
              <span className="flex items-center gap-2.5">
                <Package className="w-4 h-4 text-[#2D3282]" />
                Mis pedidos{activeOrdersCount > 0 ? ` (${activeOrdersCount})` : ''}
              </span>
              <ChevronRight className="w-3.5 h-3.5 text-[#8B7CE8]" />
            </button>

            {!isAdmin && (
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setOpen(false);
                  onSelectView('driver');
                }}
                className={`w-full px-4 py-2.5 flex items-center justify-between text-left text-xs font-semibold transition-colors ${
                  activeView === 'driver'
                    ? 'bg-[#EDE7FF] text-[#131642]'
                    : 'text-[#2E2D59] hover:bg-[#EDE7FF] hover:text-[#131642]'
                }`}
              >
                <span className="flex items-center gap-2.5">
                  <Bike className="w-4 h-4 text-[#2D3282]" />
                  Portal Repartidor{driverBadgeCount > 0 ? ` (${driverBadgeCount})` : ''}
                </span>
                <ChevronRight className="w-3.5 h-3.5 text-[#8B7CE8]" />
              </button>
            )}

            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setOpen(false);
                onSelectView('merchant');
              }}
              className={`w-full px-4 py-2.5 flex items-center justify-between text-left text-xs font-semibold transition-colors ${
                activeView === 'merchant'
                  ? 'bg-[#EDE7FF] text-[#131642]'
                  : 'text-[#2E2D59] hover:bg-[#EDE7FF] hover:text-[#131642]'
              }`}
            >
              <span className="flex items-center gap-2.5">
                <ClipboardList className="w-4 h-4 text-[#2D3282]" />
                Panel Comercio
              </span>
              <ChevronRight className="w-3.5 h-3.5 text-[#8B7CE8]" />
            </button>

            {isAdmin && (
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setOpen(false);
                  onSelectView('fleet');
                }}
                className={`w-full px-4 py-2.5 flex items-center justify-between text-left text-xs font-semibold transition-colors ${
                  activeView === 'fleet'
                    ? 'bg-[#EDE7FF] text-[#131642]'
                    : 'text-[#2E2D59] hover:bg-[#EDE7FF] hover:text-[#131642]'
                }`}
              >
                <span className="flex items-center gap-2.5">
                  <ShieldCheck className="w-4 h-4 text-[#3F6212]" />
                  Panel Flota Moto{adminOrdersCount > 0 ? ` (${adminOrdersCount})` : ''}
                </span>
                <ChevronRight className="w-3.5 h-3.5 text-[#8B7CE8]" />
              </button>
            )}

            {!isInstalled && (
              <button
                type="button"
                role="menuitem"
                onClick={handleInstallClick}
                className="w-full px-4 py-2.5 flex items-center justify-between text-left text-xs font-semibold text-[#3F6212] hover:bg-[#ECFCCB]/70 transition-colors"
              >
                <span className="flex items-center gap-2.5">
                  <Download className="w-4 h-4 text-[#3F6212]" />
                  Instalar aplicación
                </span>
                <ChevronRight className="w-3.5 h-3.5 text-[#4D7C0F]" />
              </button>
            )}
          </div>

          {/* Auth footer */}
          <div className="border-t border-[#D6CCFF] p-2.5 bg-[#EDE7FF]/60">
            {user ? (
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setOpen(false);
                  void onSignOut();
                }}
                className="w-full px-3 py-2 rounded-lg flex items-center justify-center gap-2 text-xs font-bold text-rose-700 hover:bg-rose-50 transition-colors"
              >
                <LogOut className="w-4 h-4" />
                Cerrar sesión
              </button>
            ) : (
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setOpen(false);
                    onOpenAuth('login');
                  }}
                  className="px-3 py-2 rounded-lg bg-[#131642] text-white text-xs font-bold hover:bg-[#23276B] transition-colors flex items-center justify-center gap-1.5"
                >
                  <LogIn className="w-3.5 h-3.5 text-[#C6FF00]" />
                  Ingresar
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setOpen(false);
                    onOpenAuth('register');
                  }}
                  className="px-3 py-2 rounded-lg bg-[#F7F4FF] border border-[#C4B5FD] text-[#131642] text-xs font-bold hover:bg-white transition-colors flex items-center justify-center gap-1.5"
                >
                  <UserPlus className="w-3.5 h-3.5 text-[#2D3282]" />
                  Crear cuenta
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      <InstallGuideModal
        isOpen={showInstallGuide}
        onClose={() => setShowInstallGuide(false)}
        isIOS={isIOS}
        isInAppBrowser={isInAppBrowser}
      />
    </div>
  );
}

interface SideAccountDrawerProps extends AccountMenuSharedProps {
  isOpen: boolean;
  onClose: () => void;
}

/**
 * Slide-out left navigation & profile drawer triggered by the 3-line menu button.
 */
export function SideAccountDrawer({
  isOpen,
  onClose,
  user,
  isAdmin,
  isActiveDriver,
  activeView,
  activeOrdersCount,
  adminOrdersCount,
  driverBadgeCount,
  profileRefreshKey,
  onSelectView,
  onEditProfile,
  onOpenAuth,
  onSignOut,
  onRefreshVerification,
}: SideAccountDrawerProps) {
  const [showInstallGuide, setShowInstallGuide] = useState(false);
  const { isInstallable, isInstalled, isIOS, isInAppBrowser, install } = usePWAInstall();

  const { displayName, initials, saved } = getProfileSummary(user, profileRefreshKey);
  const roleLabel = getRoleLabel(user, isAdmin, isActiveDriver);

  useEffect(() => {
    if (!isOpen) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };

    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen, onClose]);

  const navigate = (view: AppView) => {
    onClose();
    onSelectView(view);
  };

  return (
    <>
      {isOpen && (
        <div
          className="fixed inset-0 z-50 flex"
          role="dialog"
          aria-modal="true"
          aria-label="Menú principal y perfil"
        >
          {/* Backdrop */}
          <div
            className="fixed inset-0 bg-[#131642]/60 backdrop-blur-[2px] transition-opacity"
            onClick={onClose}
          />

          {/* Slide-out panel */}
          <aside className="relative z-10 w-[290px] max-w-[84vw] h-full bg-[#F7F4FF] text-[#131642] shadow-2xl flex flex-col border-r border-[#C4B5FD] animate-bx-enter">
            {/* Top profile banner */}
            <div className="bg-[#131642] text-white px-5 pt-5 pb-5">
              <div className="flex items-center justify-between gap-2 mb-4">
                <span className="font-display text-sm font-extrabold tracking-tight text-white">
                  BODEGA <span className="text-[#C6FF00]">EXPRESS</span>
                </span>
                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Cerrar menú"
                  className="w-9 h-9 rounded-lg inline-flex items-center justify-center text-[#D6CEFF] hover:text-white hover:bg-white/10 transition-colors"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="flex items-center gap-3 min-w-0">
                <ProfileAvatar user={user} initials={initials} size="md" tone="dark" />
                <div className="min-w-0 flex-1">
                  <p className="font-display text-base font-bold text-white truncate">
                    {displayName}
                  </p>
                  {user?.email ? (
                    <p className="text-xs text-[#D6CEFF] truncate">{user.email}</p>
                  ) : (
                    <p className="text-xs text-[#D6CEFF]">Sin sesión iniciada</p>
                  )}
                  <p className="text-[11px] font-semibold text-[#C6FF00] mt-0.5">
                    {roleLabel}
                  </p>
                </div>
              </div>

              {saved && (saved.customerSector || saved.customerPhone) && (
                <div className="mt-3.5 pt-3 border-t border-white/10 text-[11px] text-[#EDE7FF] space-y-0.5">
                  {saved.customerSector && (
                    <p className="truncate">Sector: {saved.customerSector}</p>
                  )}
                  {saved.customerPhone && (
                    <p className="font-mono tabular-nums text-[#C4B5FD]">
                      Tel: {saved.customerPhone}
                    </p>
                  )}
                </div>
              )}

              {user && !user.emailVerified && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    void onRefreshVerification();
                  }}
                  className="mt-3 w-full py-2 px-3 rounded-lg bg-amber-400/20 border border-amber-300/40 text-amber-200 hover:bg-amber-400/30 text-xs font-semibold transition-colors"
                >
                  Verificar correo ahora
                </button>
              )}
            </div>

            {/* Scrollable navigation sections */}
            <div className="flex-1 overflow-y-auto py-3 px-3 space-y-5">
              <div>
                <p className="px-3 mb-1.5 text-[11px] font-semibold text-[#5B5988]">
                  Navegación
                </p>
                <div className="space-y-0.5">
                  <button
                    type="button"
                    onClick={() => navigate('storefront')}
                    className={`w-full px-3 py-2.5 rounded-xl flex items-center gap-3 text-sm font-semibold transition-colors min-h-[44px] ${
                      activeView === 'storefront'
                        ? 'bg-[#131642] text-[#C6FF00]'
                        : 'text-[#131642] hover:bg-[#EDE7FF]'
                    }`}
                  >
                    <StoreIcon className="w-4.5 h-4.5 shrink-0" />
                    <span>Tiendas</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => navigate('my_orders')}
                    className={`w-full px-3 py-2.5 rounded-xl flex items-center justify-between text-sm font-semibold transition-colors min-h-[44px] ${
                      activeView === 'my_orders'
                        ? 'bg-[#131642] text-[#C6FF00]'
                        : 'text-[#131642] hover:bg-[#EDE7FF]'
                    }`}
                  >
                    <span className="flex items-center gap-3">
                      <Package className="w-4.5 h-4.5 shrink-0" />
                      <span>Mis Pedidos</span>
                    </span>
                    {activeOrdersCount > 0 && (
                      <span className="font-mono text-xs tabular-nums opacity-80">
                        ({activeOrdersCount})
                      </span>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => navigate('merchant')}
                    className={`w-full px-3 py-2.5 rounded-xl flex items-center gap-3 text-sm font-semibold transition-colors min-h-[44px] ${
                      activeView === 'merchant'
                        ? 'bg-[#131642] text-[#C6FF00]'
                        : 'text-[#131642] hover:bg-[#EDE7FF]'
                    }`}
                  >
                    <ClipboardList className="w-4.5 h-4.5 shrink-0" />
                    <span>Panel Comercio</span>
                  </button>

                  {!isAdmin && (
                    <button
                      type="button"
                      onClick={() => navigate('driver')}
                      className={`w-full px-3 py-2.5 rounded-xl flex items-center justify-between text-sm font-semibold transition-colors min-h-[44px] ${
                        activeView === 'driver'
                          ? 'bg-[#131642] text-[#C6FF00]'
                          : 'text-[#131642] hover:bg-[#EDE7FF]'
                      }`}
                    >
                      <span className="flex items-center gap-3">
                        <Bike className="w-4.5 h-4.5 shrink-0" />
                        <span>Portal Repartidor</span>
                      </span>
                      {driverBadgeCount > 0 && (
                        <span className="font-mono text-xs tabular-nums opacity-80">
                          ({driverBadgeCount})
                        </span>
                      )}
                    </button>
                  )}

                  {isAdmin && (
                    <button
                      type="button"
                      onClick={() => navigate('fleet')}
                      className={`w-full px-3 py-2.5 rounded-xl flex items-center justify-between text-sm font-semibold transition-colors min-h-[44px] ${
                        activeView === 'fleet'
                          ? 'bg-[#131642] text-[#C6FF00]'
                          : 'text-[#131642] hover:bg-[#EDE7FF]'
                      }`}
                    >
                      <span className="flex items-center gap-3">
                        <ShieldCheck className="w-4.5 h-4.5 shrink-0" />
                        <span>Panel Flota Moto</span>
                      </span>
                      {adminOrdersCount > 0 && (
                        <span className="font-mono text-xs tabular-nums opacity-80">
                          ({adminOrdersCount})
                        </span>
                      )}
                    </button>
                  )}
                </div>
              </div>

              <div className="border-t border-[#D6CCFF] pt-4">
                <p className="px-3 mb-1.5 text-[11px] font-semibold text-[#5B5988]">
                  Mi perfil
                </p>
                <div className="space-y-0.5">
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onEditProfile();
                    }}
                    className="w-full px-3 py-2.5 rounded-xl flex items-center gap-3 text-sm font-semibold text-[#131642] hover:bg-[#EDE7FF] transition-colors min-h-[44px]"
                  >
                    <MapPin className="w-4.5 h-4.5 text-[#2D3282] shrink-0" />
                    <span>Cambiar mis datos</span>
                  </button>

                  {!isInstalled && (
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        if (isInstallable) {
                          void install();
                        } else {
                          setShowInstallGuide(true);
                        }
                      }}
                      className="w-full px-3 py-2.5 rounded-xl flex items-center gap-3 text-sm font-semibold text-[#3F6212] hover:bg-[#ECFCCB]/80 transition-colors min-h-[44px]"
                    >
                      <Download className="w-4.5 h-4.5 text-[#3F6212] shrink-0" />
                      <span>Instalar aplicación</span>
                    </button>
                  )}
                </div>
              </div>
            </div>

            {/* Bottom auth bar */}
            <div className="border-t border-[#D6CCFF] p-4 bg-[#EDE7FF]/70 pb-safe">
              {user ? (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    void onSignOut();
                  }}
                  className="w-full py-2.5 px-4 rounded-xl bg-white border border-rose-200 text-rose-700 hover:bg-rose-50 text-sm font-bold flex items-center justify-center gap-2 transition-colors min-h-[44px]"
                >
                  <LogOut className="w-4 h-4" />
                  Cerrar sesión
                </button>
              ) : (
                <div className="space-y-2">
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenAuth('login');
                    }}
                    className="w-full py-2.5 px-4 rounded-xl bg-[#131642] text-white hover:bg-[#23276B] text-sm font-bold flex items-center justify-center gap-2 transition-colors min-h-[44px]"
                  >
                    <LogIn className="w-4 h-4 text-[#C6FF00]" />
                    Iniciar sesión
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenAuth('register');
                    }}
                    className="w-full py-2.5 px-4 rounded-xl bg-white border border-[#C4B5FD] text-[#131642] hover:bg-[#EDE7FF] text-sm font-bold flex items-center justify-center gap-2 transition-colors min-h-[44px]"
                  >
                    <UserPlus className="w-4 h-4 text-[#2D3282]" />
                    Crear cuenta
                  </button>
                </div>
              )}
            </div>
          </aside>
        </div>
      )}

      <InstallGuideModal
        isOpen={showInstallGuide}
        onClose={() => setShowInstallGuide(false)}
        isIOS={isIOS}
        isInAppBrowser={isInAppBrowser}
      />
    </>
  );
}
