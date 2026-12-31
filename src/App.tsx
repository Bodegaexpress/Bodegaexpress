import { useEffect, useMemo, useRef, useState } from 'react';
import {
  getRedirectResult,
  onIdTokenChanged,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  type User,
} from 'firebase/auth';
import { collection, doc, onSnapshot, query, where } from 'firebase/firestore';
import { AlertTriangle, BellRing, Bike, ClipboardList, LogIn, LogOut, MapPin, Package, ShoppingCart, Store as StoreIcon } from 'lucide-react';
import { AuthModal, type AuthModalMode } from './components/AuthModal';
import { CartDrawer } from './components/CartDrawer';
import { CustomerOnboardingScreen } from './components/CustomerOnboardingScreen';
import { CustomerOrdersView } from './components/CustomerOrdersView';
import { DriverPortalView } from './components/DriverPortalView';
import { ErrorBoundary } from './components/ErrorBoundary';
import { FleetOperatorView } from './components/FleetOperatorView';
import { MerchantPortalView } from './components/MerchantPortalView';
import { OfflineIndicator } from './components/OfflineIndicator';
import { PWAInstallButton } from './components/PWAInstallButton';
import { StorefrontView } from './components/StorefrontView';
import { isOnboardingCompleted } from './lib/customerProfile';
import {
  auth,
  BOOTSTRAPPED_ADMIN_EMAIL,
  db,
  googleProvider,
} from './lib/firebase';
import { playOrderAlertChime, triggerBrowserNotification } from './lib/notifications';
import { groupOrdersByBatch } from './lib/orderGroups';
import { calculateLinePrice, roundWeightKg } from './lib/weightPricing';
import {
  formatMoney,
  type AppView,
  type CartItem,
  type Driver,
  type OperatorConfig,
  type Order,
  type Product,
  type Store,
} from './types';

const CART_STORAGE_KEY = 'bx_cart_v1';
const ACTIVE_VIEW_STORAGE_KEY = 'bx_active_view_v1';
const CART_OPEN_STORAGE_KEY = 'bx_cart_open_v1';

function readStoredCart(): CartItem[] {
  try {
    const raw = localStorage.getItem(CART_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is CartItem =>
        Boolean(
          item &&
            typeof item === 'object' &&
            item.product &&
            typeof item.product.id === 'string' &&
            typeof item.product.storeId === 'string' &&
            typeof item.product.price === 'number' &&
            typeof item.quantity === 'number' &&
            item.quantity > 0,
        ),
    );
  } catch {
    return [];
  }
}

function readStoredActiveView(): AppView {
  try {
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      const vista = params.get('vista');
      if (vista === 'repartidor' || vista === 'driver') {
        return 'driver';
      }
      if (vista === 'comercio' || vista === 'merchant') {
        return 'merchant';
      }
    }
    const raw = sessionStorage.getItem(ACTIVE_VIEW_STORAGE_KEY);
    if (
      raw === 'storefront' ||
      raw === 'my_orders' ||
      raw === 'merchant' ||
      raw === 'driver' ||
      raw === 'fleet'
    ) {
      return raw;
    }
  } catch {
    // Ignore storage access errors
  }
  return 'storefront';
}

function readStoredCartOpen(hasItems: boolean): boolean {
  if (!hasItems) return false;
  try {
    return sessionStorage.getItem(CART_OPEN_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

function BarrioMotoApp() {
  const [user, setUser] = useState<User | null>(null);
  const [userVersion, setUserVersion] = useState(0);
  const [authReady, setAuthReady] = useState(false);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authModalMode, setAuthModalMode] = useState<AuthModalMode>('register');
  const [activeView, setActiveView] = useState<AppView>(() => readStoredActiveView());

  const [stores, setStores] = useState<Store[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [catalogLoading, setCatalogLoading] = useState(true);
  const [catalogError, setCatalogError] = useState<'permission_denied' | 'network' | null>(null);

  const [customerOrders, setCustomerOrders] = useState<Order[]>([]);
  const [customerOrdersLoading, setCustomerOrdersLoading] = useState(false);

  const [adminOrders, setAdminOrders] = useState<Order[]>([]);
  const [drivers, setDrivers] = useState<Driver[]>([]);
  const [driverProfile, setDriverProfile] = useState<Driver | null>(null);
  const [driverLoading, setDriverLoading] = useState(false);
  const [driverAccessError, setDriverAccessError] = useState<'permission_denied' | 'network' | null>(null);
  const [availableDriverOrders, setAvailableDriverOrders] = useState<Order[]>([]);
  const [myDriverOrders, setMyDriverOrders] = useState<Order[]>([]);
  const [operatorConfig, setOperatorConfig] = useState<OperatorConfig | null>(null);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [liveAdminBanner, setLiveAdminBanner] = useState<Order | null>(null);

  const [selectedStoreId, setSelectedStoreId] = useState<string | null>(null);
  const [fleetTargetStoreId, setFleetTargetStoreId] = useState<string | null>(null);
  const [fleetInitialTab, setFleetInitialTab] = useState<'dispatch' | 'stores'>('dispatch');
  const [cart, setCart] = useState<CartItem[]>(() => readStoredCart());
  const [cartOpen, setCartOpen] = useState<boolean>(() => readStoredCartOpen(readStoredCart().length > 0));
  const [justPlacedOrderCode, setJustPlacedOrderCode] = useState<string | null>(null);
  const [showOnboarding, setShowOnboarding] = useState<boolean>(() => !isOnboardingCompleted());
  const [profileRefreshKey, setProfileRefreshKey] = useState(0);

  const seenAdminOrderIdsRef = useRef<Set<string>>(new Set());
  const seenReadyOrderIdsRef = useRef<Set<string>>(new Set());
  const seenDriverOrderIdsRef = useRef<Set<string>>(new Set());
  const adminInitRef = useRef(false);
  const driverInitRef = useRef(false);
  const historyInitializedRef = useRef(false);
  const isPopStateRef = useRef(false);
  const cartLengthRef = useRef(cart.length);
  cartLengthRef.current = cart.length;

  const isEmailVerified = Boolean(user?.emailVerified);

  const isAdmin = useMemo(() => {
    return Boolean(
      user &&
        isEmailVerified &&
        user.email?.toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL.toLowerCase(),
    );
  }, [user, isEmailVerified, userVersion]);

  const isActiveDriver = Boolean(
    user && isEmailVerified && driverProfile && driverProfile.isActive,
  );
  const isDriverOnline = isActiveDriver && driverProfile?.isOnline !== false;

  // Automatically route authorized drivers straight to the Driver Portal if they land on 'fleet'
  useEffect(() => {
    if (authReady && isActiveDriver && !isAdmin && activeView === 'fleet') {
      setActiveView('driver');
    }
  }, [authReady, isActiveDriver, isAdmin, activeView]);

  useEffect(() => {
    const unsub = onIdTokenChanged(auth, (nextUser) => {
      setUser(nextUser);
      setUserVersion((v) => v + 1);
      setAuthReady(true);
    });
    void getRedirectResult(auth).catch((err) => {
      console.error('Redirect auth error:', err);
    });
    return () => unsub();
  }, []);

  // Sync in-app navigation with browser History API so Back button navigates within the app
  useEffect(() => {
    if (typeof window === 'undefined') return;
    window.history.replaceState(
      { bx: true, activeView, selectedStoreId, cartOpen },
      '',
    );
    historyInitializedRef.current = true;

    const handlePopState = (event: PopStateEvent) => {
      const state = event.state as {
        bx?: boolean;
        activeView?: AppView;
        selectedStoreId?: string | null;
        cartOpen?: boolean;
      } | null;

      if (!state || !state.bx) return;
      isPopStateRef.current = true;
      setActiveView(state.activeView || 'storefront');
      setSelectedStoreId(state.selectedStoreId ?? null);
      setCartOpen(Boolean(state.cartOpen && cartLengthRef.current > 0));
      window.setTimeout(() => {
        isPopStateRef.current = false;
      }, 0);
    };

    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined' || !historyInitializedRef.current) return;
    if (isPopStateRef.current) return;
    const curr = window.history.state as {
      bx?: boolean;
      activeView?: AppView;
      selectedStoreId?: string | null;
      cartOpen?: boolean;
    } | null;

    if (
      curr?.bx &&
      curr.activeView === activeView &&
      (curr.selectedStoreId ?? null) === selectedStoreId &&
      Boolean(curr.cartOpen) === cartOpen
    ) {
      return;
    }

    window.history.pushState(
      { bx: true, activeView, selectedStoreId, cartOpen },
      '',
    );
  }, [activeView, selectedStoreId, cartOpen]);

  // Public Storefront Subscriptions (stores & products with isActive == true)
  useEffect(() => {
    setCatalogLoading(true);
    setCatalogError(null);
    let storesErr: 'permission_denied' | 'network' | null = null;
    let productsErr: 'permission_denied' | 'network' | null = null;

    const syncCatalogError = () => {
      if (storesErr === 'permission_denied' || productsErr === 'permission_denied') {
        setCatalogError('permission_denied');
      } else if (storesErr === 'network' || productsErr === 'network') {
        setCatalogError('network');
      } else {
        setCatalogError(null);
      }
    };

    const storesQuery = query(collection(db, 'stores'), where('isActive', '==', true));
    const unsubStores = onSnapshot(
      storesQuery,
      (snap) => {
        const list = snap.docs
          .map((d) => ({ id: d.id, ...d.data() }) as Store)
          .sort((a, b) => a.name.localeCompare(b.name, 'es'));
        storesErr = null;
        syncCatalogError();
        setStores(list);
        setCatalogLoading(false);
      },
      (err) => {
        const code = (err as { code?: string })?.code;
        console.warn('Stores catalog unavailable (verify firestore.rules are published):', code, err.message);
        storesErr = code === 'permission-denied' ? 'permission_denied' : 'network';
        syncCatalogError();
        setStores([]);
        setCatalogLoading(false);
      },
    );

    const productsQuery = query(collection(db, 'products'), where('isActive', '==', true));
    const unsubProducts = onSnapshot(
      productsQuery,
      (snap) => {
        const list = snap.docs
          .map((d) => ({ id: d.id, ...d.data() }) as Product)
          .sort((a, b) => a.name.localeCompare(b.name, 'es'));
        productsErr = null;
        syncCatalogError();
        setProducts(list);
      },
      (err) => {
        const code = (err as { code?: string })?.code;
        console.warn('Products catalog unavailable (verify firestore.rules are published):', code, err.message);
        productsErr = code === 'permission-denied' ? 'permission_denied' : 'network';
        syncCatalogError();
        setProducts([]);
      },
    );

    return () => {
      unsubStores();
      unsubProducts();
    };
  }, []);

  // Customer Orders Subscription
  useEffect(() => {
    if (!authReady || !user || !user.emailVerified) {
      setCustomerOrders([]);
      setCustomerOrdersLoading(false);
      return;
    }

    setCustomerOrdersLoading(true);
    const q = query(collection(db, 'orders'), where('customerId', '==', user.uid));
    const unsub = onSnapshot(
      q,
      (snap) => {
        const list = snap.docs
          .map((d) => ({ id: d.id, ...d.data() }) as Order)
          .sort((a, b) => (b.createdAt?.toMillis() || 0) - (a.createdAt?.toMillis() || 0));
        setCustomerOrders(list);
        setCustomerOrdersLoading(false);
      },
      (err) => {
        const code = (err as { code?: string })?.code;
        console.warn('Customer orders unavailable (verify firestore.rules are published):', code, err.message);
        setCustomerOrders([]);
        setCustomerOrdersLoading(false);
      },
    );

    return () => unsub();
  }, [authReady, user, userVersion]);

  // Operator WhatsApp & Payment Accounts Configuration (verified users can read)
  useEffect(() => {
    if (!authReady || !user || !user.emailVerified) {
      setOperatorConfig(null);
      return;
    }

    const unsub = onSnapshot(
      doc(db, 'operatorConfig', 'main'),
      (snap) => {
        if (snap.exists()) {
          setOperatorConfig(snap.data() as OperatorConfig);
        } else {
          setOperatorConfig(null);
        }
      },
      (err) => {
        const code = (err as { code?: string })?.code;
        console.warn('Operator config unavailable (verify firestore.rules are published):', code, err.message);
        setOperatorConfig(null);
      },
    );

    return () => unsub();
  }, [authReady, user, userVersion]);

  // Fleet Admin / Moto Driver Real-Time Orders & Alert Listener
  useEffect(() => {
    if (!authReady || !isAdmin) {
      setAdminOrders([]);
      adminInitRef.current = false;
      return;
    }

    const unsub = onSnapshot(
      collection(db, 'orders'),
      (snap) => {
        const list = snap.docs
          .map((d) => ({ id: d.id, ...d.data() }) as Order)
          .sort((a, b) => (b.createdAt?.toMillis() || 0) - (a.createdAt?.toMillis() || 0));

        if (adminInitRef.current) {
          for (const ord of list) {
            if (!seenAdminOrderIdsRef.current.has(ord.id) && (ord.status === 'quoting' || ord.status === 'new')) {
              setLiveAdminBanner(ord);
              if (soundEnabled) playOrderAlertChime('new_order');
              triggerBrowserNotification(
                ord.status === 'quoting'
                  ? `Nuevo pedido por cotizar #${ord.orderCode}`
                  : `Nuevo pedido para moto #${ord.orderCode}`,
                `${ord.storeName} · Sector: ${ord.customerSector || ord.customerAddress}`,
              );
            } else if (ord.status === 'ready' && !seenReadyOrderIdsRef.current.has(ord.id)) {
              setLiveAdminBanner(ord);
              if (soundEnabled) playOrderAlertChime('ready_pickup');
              triggerBrowserNotification(
                `Pedido #${ord.orderCode} listo para retirar`,
                `${ord.storeName} ya preparó la bolsa para la moto.`,
              );
            }
          }
        }

        seenAdminOrderIdsRef.current = new Set(list.map((o) => o.id));
        seenReadyOrderIdsRef.current = new Set(
          list.filter((o) => o.status === 'ready').map((o) => o.id),
        );
        adminInitRef.current = true;
        setAdminOrders(list);
      },
      (err) => {
        const code = (err as { code?: string })?.code;
        console.warn('Admin orders unavailable (verify firestore.rules are published):', code, err.message);
        setAdminOrders([]);
      },
    );

    return () => unsub();
  }, [authReady, isAdmin, soundEnabled]);

  // Admin: Registered Repartidores list
  useEffect(() => {
    if (!authReady || !isAdmin) {
      setDrivers([]);
      return;
    }

    const unsub = onSnapshot(
      collection(db, 'drivers'),
      (snap) => {
        const list = snap.docs
          .map((d) => ({ id: d.id, ...d.data() }) as Driver)
          .sort((a, b) => a.name.localeCompare(b.name, 'es'));
        setDrivers(list);
      },
      (err) => {
        console.warn('Drivers list unavailable (verify firestore.rules are published):', err.message);
        setDrivers([]);
      },
    );

    return () => unsub();
  }, [authReady, isAdmin]);

  // Signed-in verified user: check own Driver authorization doc
  useEffect(() => {
    const emailKey = user?.email?.toLowerCase();
    if (!authReady || !user || !user.emailVerified || !emailKey || isAdmin) {
      setDriverProfile(null);
      setDriverAccessError(null);
      setDriverLoading(false);
      return;
    }

    setDriverLoading(true);
    setDriverAccessError(null);
    const unsub = onSnapshot(
      doc(db, 'drivers', emailKey),
      (snap) => {
        if (snap.exists()) {
          setDriverProfile({ id: snap.id, ...snap.data() } as Driver);
        } else {
          setDriverProfile(null);
        }
        setDriverAccessError(null);
        setDriverLoading(false);
      },
      (err) => {
        const code = (err as { code?: string })?.code;
        console.warn('Driver profile read failed:', code, err.message);
        setDriverProfile(null);
        setDriverAccessError(
          code === 'permission-denied' ? 'permission_denied' : 'network',
        );
        setDriverLoading(false);
      },
    );

    return () => unsub();
  }, [authReady, user, userVersion, isAdmin]);

  // Active Driver: restricted live queue (new/preparing/ready) + own assigned/delivered orders
  useEffect(() => {
    if (!authReady || !user || !isActiveDriver) {
      setAvailableDriverOrders([]);
      setMyDriverOrders([]);
      driverInitRef.current = false;
      return;
    }

    const availQ = query(
      collection(db, 'orders'),
      where('status', 'in', ['new', 'preparing', 'ready']),
    );
    const unsubAvail = onSnapshot(
      availQ,
      (snap) => {
        const list = snap.docs
          .map((d) => ({ id: d.id, ...d.data() }) as Order)
          .sort((a, b) => (b.createdAt?.toMillis() || 0) - (a.createdAt?.toMillis() || 0));

        const unassigned = list.filter((o) => !o.driverUid || o.driverUid === '');
        if (driverInitRef.current && isDriverOnline) {
          for (const ord of unassigned) {
            if (!seenDriverOrderIdsRef.current.has(ord.id)) {
              if (soundEnabled) playOrderAlertChime('new_order');
              triggerBrowserNotification(
                `Envío disponible #${ord.orderCode}`,
                `${ord.storeName} · ${ord.customerSector || ord.customerAddress}`,
              );
            }
          }
        }
        seenDriverOrderIdsRef.current = new Set(unassigned.map((o) => o.id));
        driverInitRef.current = true;
        setAvailableDriverOrders(list);
      },
      (err) => {
        console.warn('Driver queue unavailable (verify firestore.rules are published):', err.message);
        setAvailableDriverOrders([]);
      },
    );

    const mineQ = query(collection(db, 'orders'), where('driverUid', '==', user.uid));
    const unsubMine = onSnapshot(
      mineQ,
      (snap) => {
        const list = snap.docs
          .map((d) => ({ id: d.id, ...d.data() }) as Order)
          .sort((a, b) => (b.createdAt?.toMillis() || 0) - (a.createdAt?.toMillis() || 0));
        setMyDriverOrders(list);
      },
      (err) => {
        console.warn('Driver assigned orders unavailable (verify firestore.rules are published):', err.message);
        setMyDriverOrders([]);
      },
    );

    return () => {
      unsubAvail();
      unsubMine();
    };
  }, [authReady, user, isActiveDriver, isDriverOnline, soundEnabled]);

  const handleSignInGoogle = async () => {
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      const code = (err as { code?: string })?.code;
      const isStandaloneTopWindow =
        typeof window !== 'undefined' && window.self === window.top;
      if (
        isStandaloneTopWindow &&
        (code === 'auth/popup-blocked' ||
          code === 'auth/operation-not-supported-in-this-environment')
      ) {
        await signInWithRedirect(auth, googleProvider);
        return;
      }
      throw err;
    }
  };

  const handleOpenAuth = (mode: AuthModalMode = 'register') => {
    setAuthModalMode(mode);
    setAuthModalOpen(true);
  };

  const handleRefreshVerification = async () => {
    if (!auth.currentUser) return;
    await auth.currentUser.reload();
    await auth.currentUser.getIdToken(true);
    setUser(auth.currentUser);
    setUserVersion((v) => v + 1);
  };

  const handleSignOut = async () => {
    await signOut(auth);
  };

  const cartCount = cart.reduce(
    (acc, item) => acc + (Number.isInteger(item.quantity) && item.quantity >= 1 ? item.quantity : 1),
    0,
  );
  const cartSubtotal = Number(
    cart.reduce((acc, item) => acc + calculateLinePrice(item.product.price, item.quantity), 0).toFixed(2),
  );
  const activeAdminOrdersCount = useMemo(
    () => adminOrders.filter((o) => !['delivered', 'cancelled'].includes(o.status)).length,
    [adminOrders],
  );
  const driverBadgeCount = useMemo(() => {
    if (!isActiveDriver) return 0;
    const avail = isDriverOnline
      ? availableDriverOrders.filter((o) => !o.driverUid || o.driverUid === '').length
      : 0;
    const mine = myDriverOrders.filter((o) => !['delivered', 'cancelled'].includes(o.status)).length;
    return avail + mine;
  }, [isActiveDriver, isDriverOnline, availableDriverOrders, myDriverOrders]);
  const activeCustomerOrders = useMemo(
    () => customerOrders.filter((o) => !['delivered', 'cancelled'].includes(o.status)),
    [customerOrders],
  );
  const activeCustomerOrderGroups = useMemo(
    () => groupOrdersByBatch(activeCustomerOrders),
    [activeCustomerOrders],
  );

  useEffect(() => {
    try {
      if (cart.length === 0) {
        localStorage.removeItem(CART_STORAGE_KEY);
      } else {
        localStorage.setItem(CART_STORAGE_KEY, JSON.stringify(cart));
      }
    } catch {
      // Ignore storage quota errors
    }
  }, [cart]);

  useEffect(() => {
    try {
      sessionStorage.setItem(ACTIVE_VIEW_STORAGE_KEY, activeView);
    } catch {
      // Ignore storage access errors
    }
  }, [activeView]);

  useEffect(() => {
    try {
      if (cartOpen && cart.length > 0) {
        sessionStorage.setItem(CART_OPEN_STORAGE_KEY, '1');
      } else {
        sessionStorage.removeItem(CART_OPEN_STORAGE_KEY);
      }
    } catch {
      // Ignore storage access errors
    }
  }, [cartOpen, cart.length]);

  const handleAddToCart = (product: Product, qty = 1) => {
    const cleanQty = roundWeightKg(qty);
    if (cleanQty <= 0) return;
    setCart((prev) => {
      const existing = prev.find((i) => i.product.id === product.id);
      if (existing) {
        return prev.map((i) =>
          i.product.id === product.id
            ? { ...i, product, quantity: roundWeightKg(i.quantity + cleanQty) }
            : i,
        );
      }
      return [...prev, { product, quantity: cleanQty }];
    });
  };

  const handleSetCartQty = (product: Product, qty: number) => {
    const cleanQty = roundWeightKg(qty);
    setCart((prev) => {
      if (cleanQty <= 0) {
        return prev.filter((i) => i.product.id !== product.id);
      }
      const existing = prev.find((i) => i.product.id === product.id);
      if (existing) {
        return prev.map((i) =>
          i.product.id === product.id ? { ...i, product, quantity: cleanQty } : i,
        );
      }
      return [...prev, { product, quantity: cleanQty }];
    });
  };

  const handleUpdateQty = (productId: string, delta: number) => {
    setCart((prev) =>
      prev
        .map((i) =>
          i.product.id === productId
            ? { ...i, quantity: roundWeightKg(i.quantity + delta) }
            : i,
        )
        .filter((i) => i.quantity > 0.001),
    );
  };

  if (showOnboarding) {
    return (
      <>
        <CustomerOnboardingScreen
          user={user}
          onSignInGoogle={handleSignInGoogle}
          onComplete={() => {
            setProfileRefreshKey((k) => k + 1);
            setShowOnboarding(false);
          }}
        />
        <OfflineIndicator />
      </>
    );
  }

  return (
    <div className="min-h-screen flex flex-col bx-hero-canvas text-[#131642]">
      {/* Top Bar Contract: 30% Índigo de noche with 10% Verde voltio reflection */}
      <header className="sticky top-0 z-40 bg-[#131642]/95 backdrop-blur-md border-b border-[#2D3282] shadow-[0_6px_24px_rgba(19,22,66,0.28)]">
        <div className="h-[3px] w-full bx-volt-strip" aria-hidden="true" />
        <div className="max-w-7xl mx-auto px-3.5 sm:px-6 lg:px-8 h-13 md:h-16 flex items-center justify-between gap-3 md:gap-8">
          {/* Zone 1: Brand icon & wordmark */}
          <button
            type="button"
            onClick={() => {
              setActiveView('storefront');
              setSelectedStoreId(null);
            }}
            className="inline-flex items-center gap-2 sm:gap-2.5 font-display text-base sm:text-xl font-extrabold tracking-tight text-white whitespace-nowrap shrink-0 group"
          >
            <img
              src="/assets/aistudio/9c316766-0a27-4160-a9ea-b88e1421ae00_1986b895.jpeg"
              alt="Icono BODEGA EXPRESS"
              className="w-8 h-8 sm:w-9 sm:h-9 rounded-lg object-cover shrink-0 border border-[#C6FF00]/60 ring-1 ring-[#C6FF00]/25 transition-transform duration-200 group-hover:scale-105"
            />
            <span>
              BODEGA <span className="text-[#C6FF00]">EXPRESS</span>
            </span>
          </button>

          {/* Zone 2: 4 clean single-line navigation links (tablet & desktop) */}
          <nav
            aria-label="Navegación principal"
            className="hidden md:flex items-center gap-6 lg:gap-7 text-sm font-medium"
          >
            <button
              type="button"
              onClick={() => setActiveView('storefront')}
              className={`whitespace-nowrap shrink-0 py-1 border-b-2 transition-colors duration-200 ${
                activeView === 'storefront'
                  ? 'text-white font-semibold border-[#C6FF00]'
                  : 'text-[#D6CEFF] border-transparent hover:text-[#C6FF00]'
              }`}
            >
              Tiendas
            </button>
            <button
              type="button"
              onClick={() => setActiveView('my_orders')}
              className={`whitespace-nowrap shrink-0 py-1 border-b-2 transition-colors duration-200 ${
                activeView === 'my_orders'
                  ? 'text-white font-semibold border-[#C6FF00]'
                  : 'text-[#D6CEFF] border-transparent hover:text-[#C6FF00]'
              }`}
            >
              Mis Pedidos{activeCustomerOrderGroups.length > 0 ? ` (${activeCustomerOrderGroups.length})` : ''}
            </button>
            <button
              type="button"
              onClick={() => setActiveView('merchant')}
              className={`whitespace-nowrap shrink-0 py-1 border-b-2 transition-colors duration-200 ${
                activeView === 'merchant'
                  ? 'text-white font-semibold border-[#C6FF00]'
                  : 'text-[#D6CEFF] border-transparent hover:text-[#C6FF00]'
              }`}
            >
              Panel Comercio
            </button>
            {isActiveDriver && !isAdmin ? (
              <button
                type="button"
                onClick={() => setActiveView('driver')}
                className={`whitespace-nowrap shrink-0 py-1 border-b-2 transition-colors duration-200 ${
                  activeView === 'driver'
                    ? 'text-white font-semibold border-[#C6FF00]'
                    : 'text-[#D6CEFF] border-transparent hover:text-[#C6FF00]'
                }`}
              >
                Repartidor{driverBadgeCount > 0 ? ` (${driverBadgeCount})` : ''}
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setActiveView('fleet')}
                className={`whitespace-nowrap shrink-0 py-1 border-b-2 transition-colors duration-200 ${
                  activeView === 'fleet'
                    ? 'text-white font-semibold border-[#C6FF00]'
                    : 'text-[#D6CEFF] border-transparent hover:text-[#C6FF00]'
                }`}
              >
                Flota Moto{isAdmin && activeAdminOrdersCount > 0 ? ` (${activeAdminOrdersCount})` : ''}
              </button>
            )}
          </nav>

          {/* Zone 3: 1 primary action (10% Verde voltio CTA on Índigo de noche) */}
          <div className="shrink-0">
            <button
              type="button"
              onClick={() => setCartOpen(true)}
              className="inline-flex items-center gap-1.5 sm:gap-2 px-3 py-1.5 sm:px-4 sm:py-2 bg-[#C6FF00] hover:bg-[#D7FF47] text-[#131642] text-xs font-extrabold rounded-lg shadow-sm shadow-black/25 transition-all duration-200 active:scale-[0.98] whitespace-nowrap shrink-0 min-h-[38px] sm:min-h-0"
            >
              <ShoppingCart className="w-4 h-4 text-[#131642]" />
              <span>Carrito</span>
              {cartCount > 0 && (
                <span className="font-mono tabular-nums text-[#131642]/90">
                  ({cartCount})<span className="hidden sm:inline"> · {formatMoney(cartSubtotal)}</span>
                </span>
              )}
            </button>
          </div>
        </div>
      </header>

      {/* Workspace Account Strip (Lavanda eléctrico suave) */}
      <div className="bg-[#DDD5FF]/90 backdrop-blur-sm border-b border-[#C4B5FD]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-2 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="text-[#2E2D59] flex items-center gap-2">
            {user ? (
              <>
                <span>
                  Sesión iniciada como <strong className="text-[#131642]">{user.email}</strong>
                </span>
                {!user.emailVerified && (
                  <>
                    <span aria-hidden="true">·</span>
                    <button
                      type="button"
                      onClick={() => void handleRefreshVerification()}
                      className="text-amber-800 hover:text-amber-950 font-semibold underline underline-offset-2"
                    >
                      Verificar correo
                    </button>
                  </>
                )}
                {isAdmin && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="text-[#3F6212] font-bold">Operador Flota Moto</span>
                  </>
                )}
                {isActiveDriver && !isAdmin && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="text-[#3F6212] font-bold">Repartidor autorizado</span>
                  </>
                )}
              </>
            ) : (
              <span>Explorando comercios del barrio · <span className="text-[#3F6212] font-semibold">Precios reales sin recargos</span></span>
            )}
          </div>

          <div className="flex items-center gap-3 sm:gap-4">
            {!isAdmin && (
              <button
                type="button"
                onClick={() => setActiveView('driver')}
                className="inline-flex items-center gap-1 text-[#2D3282] hover:text-[#3F6212] font-semibold transition-colors whitespace-nowrap shrink-0"
              >
                <Bike className="w-3.5 h-3.5" />
                <span>Repartidor</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setShowOnboarding(true)}
              className="inline-flex items-center gap-1 text-[#2D3282] hover:text-[#3F6212] font-semibold transition-colors whitespace-nowrap shrink-0"
            >
              <MapPin className="w-3.5 h-3.5" />
              <span>Mis datos</span>
            </button>
            <PWAInstallButton />
            {user ? (
              <button
                type="button"
                onClick={() => void handleSignOut()}
                className="inline-flex items-center gap-1.5 text-[#2E2D59] hover:text-[#131642] font-semibold transition-colors"
              >
                <LogOut className="w-3.5 h-3.5" />
                Cerrar sesión
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => handleOpenAuth('register')}
                  className="text-[#2D3282] hover:text-[#131642] font-bold transition-colors"
                >
                  Crear cuenta
                </button>
                <button
                  type="button"
                  onClick={() => handleOpenAuth('login')}
                  className="inline-flex items-center gap-1.5 text-[#131642] hover:text-[#3F6212] font-semibold transition-colors"
                >
                  <LogIn className="w-3.5 h-3.5" />
                  Ingresar
                </button>
              </>
            )}
          </div>
        </div>
      </div>

      {/* Live Fleet Alert Banner for Operator when a new order arrives */}
      {isAdmin && liveAdminBanner && (
        <div className="bg-gradient-to-r from-[#131642] via-[#23276B] to-[#3B2FA3] text-white border-b border-[#C6FF00]/40 animate-bx-enter">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="flex items-center gap-2">
              <BellRing className="w-4 h-4 text-[#C6FF00] shrink-0" />
              <span>
                <strong className="font-semibold">
                  Nuevo pedido #{liveAdminBanner.orderCode} ({liveAdminBanner.storeName})
                </strong>{' '}
                —{' '}
                {liveAdminBanner.status === 'quoting'
                  ? `Agregá envío ($1–$5) · Sector: ${liveAdminBanner.customerSector || liveAdminBanner.customerAddress}`
                  : liveAdminBanner.status === 'ready'
                    ? 'Listo para retirar en tienda'
                    : 'Pedido confirmado'}
                {liveAdminBanner.status !== 'quoting' && (
                  <>
                    {' '}· Envío <span className="font-mono text-[#C6FF00]">{formatMoney(liveAdminBanner.deliveryFee)}</span>
                  </>
                )}
              </span>
            </div>
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => {
                  setFleetInitialTab('dispatch');
                  setActiveView('fleet');
                  setLiveAdminBanner(null);
                }}
                className="font-bold text-[#C6FF00] hover:text-white underline underline-offset-2"
              >
                {liveAdminBanner.status === 'quoting' ? 'Asignar envío ahora' : 'Abrir despacho moto'}
              </button>
              <button
                type="button"
                onClick={() => setLiveAdminBanner(null)}
                className="text-[#D6CEFF] hover:text-white"
              >
                Ocultar
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Active Customer Order Recovery Banner */}
      {activeCustomerOrderGroups.length > 0 && activeView !== 'my_orders' && (
        <div className="bg-[#1B1F54] border-b border-[#C6FF00]/30 animate-bx-enter">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs text-[#EDE7FF]">
            <span>
              Tenés{' '}
              <strong className="text-[#C6FF00]">
                {activeCustomerOrderGroups.length === 1
                  ? activeCustomerOrderGroups[0].isMultiStore
                    ? `un pedido conjunto (#${activeCustomerOrderGroups[0].groupKey} · ${activeCustomerOrderGroups[0].storeNames.length} tiendas)`
                    : `un pedido activo (#${activeCustomerOrderGroups[0].groupKey})`
                  : `${activeCustomerOrderGroups.length} pedidos activos`}
              </strong>{' '}
              en curso.
              {!activeCustomerOrderGroups[0].hasQuoting &&
              activeCustomerOrderGroups[0].primaryOrder.paymentMethod !== 'efectivo' &&
              !activeCustomerOrderGroups[0].primaryOrder.paymentReference &&
              !activeCustomerOrderGroups[0].primaryOrder.paymentReceiptPhoto
                ? ` ¡Delivery asignado (${formatMoney(activeCustomerOrderGroups[0].combinedDeliveryFee)})! Total: ${formatMoney(activeCustomerOrderGroups[0].combinedTotalAmount)} — Entrá para ver los datos de pago y anotar tu referencia.`
                : activeCustomerOrderGroups[0].hasQuoting
                  ? ' Esperando tarifa de delivery ($1–$5) para mostrarte los datos de pago.'
                  : ' Seguí el estado, tarifa y chat en vivo desde Mis Pedidos.'}
            </span>
            <button
              type="button"
              onClick={() => setActiveView('my_orders')}
              className="px-3.5 py-1.5 bg-[#C6FF00] hover:bg-[#D7FF47] text-[#131642] font-bold rounded-lg transition-all shrink-0"
            >
              Ir a Mis Pedidos
            </button>
          </div>
        </div>
      )}

      {/* Catalog Permission / Network Notice */}
      {catalogError && (
        <div
          role="alert"
          className="bg-[#1B1F54] border-b border-amber-400/50 text-[#EDE7FF] animate-bx-enter"
        >
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-3 flex items-start gap-2.5 text-xs">
            <AlertTriangle className="w-4 h-4 text-amber-300 shrink-0 mt-0.5" />
            <div className="space-y-0.5">
              {catalogError === 'permission_denied' ? (
                <>
                  <p className="font-bold text-white">
                    La base de datos Firestore bloqueó la lectura del catálogo (permisos insuficientes).
                  </p>
                  <p className="text-[#D6CEFF]">
                    Publicá las reglas actualizadas de <span className="font-mono text-[#C6FF00]">firestore.rules</span> en{' '}
                    <strong className="text-white">Firebase Console → Firestore Database → Rules</strong> del proyecto{' '}
                    <strong className="text-white">tu-bodega-express</strong> para volver a cargar tiendas y productos.
                  </p>
                </>
              ) : (
                <>
                  <p className="font-bold text-white">
                    No se pudo conectar con Firestore en este momento.
                  </p>
                  <p className="text-[#D6CEFF]">
                    Revisá tu conexión a internet o intentá recargar la página en unos segundos.
                  </p>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Main Content */}
      <main className="flex-1">
        {activeView === 'storefront' && (
          <StorefrontView
            stores={stores}
            products={products}
            loading={catalogLoading}
            cart={cart}
            selectedStoreId={selectedStoreId}
            onSelectStore={setSelectedStoreId}
            onAddToCart={handleAddToCart}
            onSetCartQty={handleSetCartQty}
            onUpdateQty={handleUpdateQty}
            onOpenCart={() => setCartOpen(true)}
            isAdmin={isAdmin}
            onNavigateToFleet={(targetStoreId) => {
              if (targetStoreId) {
                setFleetTargetStoreId(targetStoreId);
                setFleetInitialTab('stores');
              } else {
                setFleetInitialTab('stores');
              }
              setActiveView('fleet');
            }}
          />
        )}

        {activeView === 'my_orders' && (
          <CustomerOrdersView
            user={user}
            orders={customerOrders}
            loading={customerOrdersLoading}
            justPlacedOrderCode={justPlacedOrderCode}
            operatorConfig={operatorConfig}
            onOpenAuth={handleOpenAuth}
            onSignInGoogle={handleSignInGoogle}
            onRefreshVerification={handleRefreshVerification}
            onGoBack={() => {
              setActiveView('storefront');
              setJustPlacedOrderCode(null);
            }}
            onExploreStores={() => {
              setSelectedStoreId(null);
              setActiveView('storefront');
              setJustPlacedOrderCode(null);
            }}
          />
        )}

        {activeView === 'merchant' && (
          <MerchantPortalView
            user={user}
            isAdmin={isAdmin}
            stores={stores}
            products={products}
            adminOrders={adminOrders}
            onSignIn={handleSignInGoogle}
            onOpenAuth={handleOpenAuth}
            onRefreshVerification={handleRefreshVerification}
          />
        )}

        {activeView === 'driver' && (
          <DriverPortalView
            user={user}
            driverProfile={driverProfile}
            driverLoading={driverLoading}
            driverAccessError={driverAccessError}
            stores={stores}
            availableOrders={availableDriverOrders}
            myOrders={myDriverOrders}
            soundEnabled={soundEnabled}
            onToggleSound={() => setSoundEnabled((prev) => !prev)}
            onSignIn={handleSignInGoogle}
            onOpenAuth={handleOpenAuth}
            onRefreshVerification={handleRefreshVerification}
          />
        )}

        {activeView === 'fleet' && (
          <FleetOperatorView
            user={user}
            isAdmin={isAdmin}
            driverLoading={driverLoading}
            stores={stores}
            products={products}
            orders={adminOrders}
            drivers={drivers}
            operatorConfig={operatorConfig}
            soundEnabled={soundEnabled}
            onToggleSound={() => setSoundEnabled((prev) => !prev)}
            onSignIn={handleSignInGoogle}
            onOpenDriverPortal={() => setActiveView('driver')}
            initialSubTab={fleetInitialTab}
            initialStoreId={fleetTargetStoreId}
          />
        )}
      </main>

      {/* Footer in Índigo de noche with Verde voltio highlight */}
      <footer className="bg-[#131642] border-t border-[#2D3282] mt-10 sm:mt-16 pb-20 md:pb-6">
        <div className="h-[2px] w-full bx-volt-strip opacity-80" aria-hidden="true" />
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-[#D6CEFF] text-center sm:text-left">
          <span className="font-semibold text-white">
            BODEGA <span className="text-[#C6FF00]">EXPRESS</span> · Red local de bodegas, verdulerías y entregas en moto
          </span>
          <span className="text-[#C6FF00] font-semibold">
            0% comisión sobre el precio de tienda · Tarifa clara de envío
          </span>
        </div>
      </footer>

      {/* Dynamic Phone Thumb-Zone Bottom Navigation Bar (< md) in Índigo de noche */}
      <nav
        aria-label="Navegación móvil"
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-[#131642]/95 backdrop-blur-md border-t border-[#2D3282] shadow-[0_-6px_24px_rgba(19,22,66,0.3)] pb-safe"
      >
        <div className="grid grid-cols-4 h-14 max-w-lg mx-auto">
          <button
            type="button"
            onClick={() => {
              if (activeView === 'storefront' && selectedStoreId) {
                setSelectedStoreId(null);
              } else {
                setActiveView('storefront');
              }
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            className={`relative flex flex-col items-center justify-center gap-0.5 min-h-[44px] active:scale-95 transition-all ${
              activeView === 'storefront' ? 'text-[#C6FF00] font-bold' : 'text-[#C4B5FD] font-medium'
            }`}
          >
            {activeView === 'storefront' && (
              <span className="absolute top-0 w-9 h-0.5 rounded-full bg-[#C6FF00]" aria-hidden="true" />
            )}
            <StoreIcon className="w-5 h-5" />
            <span className="text-[10px] tracking-tight whitespace-nowrap">Tiendas</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setActiveView('my_orders');
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            className={`relative flex flex-col items-center justify-center gap-0.5 min-h-[44px] active:scale-95 transition-all ${
              activeView === 'my_orders' ? 'text-[#C6FF00] font-bold' : 'text-[#C4B5FD] font-medium'
            }`}
          >
            {activeView === 'my_orders' && (
              <span className="absolute top-0 w-9 h-0.5 rounded-full bg-[#C6FF00]" aria-hidden="true" />
            )}
            <span className="relative inline-flex">
              <Package className="w-5 h-5" />
              {activeCustomerOrderGroups.length > 0 && (
                <span className="ml-1 font-mono text-[10px] font-bold text-[#C6FF00] tabular-nums">
                  ({activeCustomerOrderGroups.length})
                </span>
              )}
            </span>
            <span className="text-[10px] tracking-tight whitespace-nowrap">Pedidos</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setActiveView('merchant');
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            className={`relative flex flex-col items-center justify-center gap-0.5 min-h-[44px] active:scale-95 transition-all ${
              activeView === 'merchant' ? 'text-[#C6FF00] font-bold' : 'text-[#C4B5FD] font-medium'
            }`}
          >
            {activeView === 'merchant' && (
              <span className="absolute top-0 w-9 h-0.5 rounded-full bg-[#C6FF00]" aria-hidden="true" />
            )}
            <ClipboardList className="w-5 h-5" />
            <span className="text-[10px] tracking-tight whitespace-nowrap">Comercio</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setActiveView(isActiveDriver && !isAdmin ? 'driver' : 'fleet');
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            className={`relative flex flex-col items-center justify-center gap-0.5 min-h-[44px] active:scale-95 transition-all ${
              activeView === 'fleet' || activeView === 'driver'
                ? 'text-[#C6FF00] font-bold'
                : 'text-[#C4B5FD] font-medium'
            }`}
          >
            {(activeView === 'fleet' || activeView === 'driver') && (
              <span className="absolute top-0 w-9 h-0.5 rounded-full bg-[#C6FF00]" aria-hidden="true" />
            )}
            <span className="relative inline-flex">
              <Bike className="w-5 h-5" />
              {isAdmin && activeAdminOrdersCount > 0 && (
                <span className="ml-1 font-mono text-[10px] font-bold text-[#C6FF00] tabular-nums">
                  ({activeAdminOrdersCount})
                </span>
              )}
              {isActiveDriver && !isAdmin && driverBadgeCount > 0 && (
                <span className="ml-1 font-mono text-[10px] font-bold text-[#C6FF00] tabular-nums">
                  ({driverBadgeCount})
                </span>
              )}
            </span>
            <span className="text-[10px] tracking-tight whitespace-nowrap">
              {isActiveDriver && !isAdmin ? 'Repartir' : 'Flota'}
            </span>
          </button>
        </div>
      </nav>

      <CartDrawer
        isOpen={cartOpen}
        onClose={() => setCartOpen(false)}
        cart={cart}
        stores={stores}
        user={user}
        customerOrders={customerOrders}
        operatorConfig={operatorConfig}
        onOpenAuth={handleOpenAuth}
        onSignInGoogle={handleSignInGoogle}
        onRefreshVerification={handleRefreshVerification}
        onUpdateQty={handleUpdateQty}
        onSetCartQty={handleSetCartQty}
        onClearCart={() => setCart([])}
        profileRefreshKey={profileRefreshKey}
        onOrderSuccess={(orderCode) => {
          setCartOpen(false);
          setJustPlacedOrderCode(orderCode);
          setActiveView('my_orders');
        }}
      />

      <AuthModal
        isOpen={authModalOpen}
        initialMode={authModalMode}
        onClose={() => setAuthModalOpen(false)}
        onSignInGoogle={handleSignInGoogle}
      />

      <OfflineIndicator />
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <BarrioMotoApp />
    </ErrorBoundary>
  );
}
