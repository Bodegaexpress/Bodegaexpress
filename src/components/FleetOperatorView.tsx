import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { type User } from 'firebase/auth';
import {
  deleteDoc,
  doc,
  onSnapshot,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import {
  Bell,
  BellRing,
  Bike,
  Camera,
  Check,
  CheckCircle2,
  Copy,
  DollarSign,
  Edit3,
  ExternalLink,
  FileSpreadsheet,
  Image as ImageIcon,
  LogIn,
  MapPin,
  MessageCircle,
  Navigation,
  Phone,
  Plus,
  Receipt,
  RefreshCw,
  Scale,
  ShieldAlert,
  Sparkles,
  Store as StoreIcon,
  Trash2,
  Users,
  Volume2,
  VolumeX,
  Wallet,
  X,
} from 'lucide-react';
import {
  formatBcvDate,
  formatBcvRate,
  formatBs,
  useBcvRate,
} from '../lib/bcvRate';
import { compressImageFileToDataUrl } from '../lib/imageUpload';
import { BOOTSTRAPPED_ADMIN_EMAIL, db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  buildWhatsAppCustomerUrl,
  buildWhatsAppMerchantUrl,
  playOrderAlertChime,
  requestBrowserNotificationPermission,
} from '../lib/notifications';
import { getOrderGroupKey, isMultiStoreOrderCode } from '../lib/orderGroups';
import {
  formatPagoMovilString,
  hasPagoMovilData,
  parsePagoMovil,
  sanitizeMultilineText,
  VE_BANKS,
  type PagoMovilDetails,
} from '../lib/paymentDetails';
import { seedStarterStores } from '../lib/seedStarterData';
import {
  calculateLinePrice,
  formatOrderItemQty,
  isSoldByWeight,
  WEIGHT_PREVIEW_PRESETS,
} from '../lib/weightPricing';
import {
  BLUEPRINT_LIMITS,
  formatMoney,
  formatTimestamp,
  ORDER_STATUS_META,
  PAYMENT_METHOD_LABELS,
  PRODUCT_CATEGORY_LABELS,
  sanitizeText,
  STORE_CATEGORY_LABELS,
  type Driver,
  type OperatorConfig,
  type Order,
  type OrderStatus,
  type Product,
  type ProductCategory,
  type ProductImageKey,
  type Store,
  type StoreCategory,
  type StoreImageKey,
  type StorePrivateContact,
} from '../types';
import { FleetDriversTab } from './FleetDriversTab';
import { FleetStatementTab } from './FleetStatementTab';
import { OrderLocationChat } from './OrderLocationChat';
import { PaymentDetailsCard } from './PaymentDetailsCard';

interface FleetOperatorViewProps {
  user: User | null;
  isAdmin: boolean;
  driverLoading?: boolean;
  stores: Store[];
  products: Product[];
  orders: Order[];
  drivers: Driver[];
  operatorConfig: OperatorConfig | null;
  soundEnabled: boolean;
  onToggleSound: () => void;
  onSignIn: () => Promise<void>;
  onOpenDriverPortal?: () => void;
  initialSubTab?: 'dispatch' | 'statement' | 'stores' | 'drivers' | 'payments';
  initialStoreId?: string | null;
}

export function FleetOperatorView({
  user,
  isAdmin,
  driverLoading = false,
  stores,
  products,
  orders,
  drivers,
  operatorConfig,
  soundEnabled,
  onToggleSound,
  onSignIn,
  onOpenDriverPortal,
  initialSubTab = 'dispatch',
  initialStoreId = null,
}: FleetOperatorViewProps) {
  const [subTab, setSubTab] = useState<'dispatch' | 'statement' | 'stores' | 'drivers' | 'payments'>(initialSubTab);
  const { bcvInfo, bcvRate, bcvLoading, refreshBcv } = useBcvRate();
  const [orderFilter, setOrderFilter] = useState<'active' | 'all' | 'delivered'>('active');
  const [privateContacts, setPrivateContacts] = useState<Record<string, StorePrivateContact>>({});
  const [notifPermission, setNotifPermission] = useState<NotificationPermission>(
    typeof window !== 'undefined' && 'Notification' in window
      ? Notification.permission
      : 'denied',
  );
  const [seeding, setSeeding] = useState(false);
  const [actionError, setActionError] = useState('');

  // Operator WhatsApp & Payment Accounts configuration state
  const [cfgWhatsapp, setCfgWhatsapp] = useState('');
  const [cfgPagoMovil, setCfgPagoMovil] = useState<PagoMovilDetails>({
    bank: '',
    phone: '',
    idDoc: '',
    holder: '',
    extra: '',
  });
  const [cfgTransferencia, setCfgTransferencia] = useState('');
  const [cfgZelle, setCfgZelle] = useState('');
  const [cfgBinance, setCfgBinance] = useState('');
  const [cfgEfectivoEnabled, setCfgEfectivoEnabled] = useState(true);
  const [cfgPaymentNotes, setCfgPaymentNotes] = useState('');
  const [savingConfig, setSavingConfig] = useState(false);
  const [configSavedMsg, setConfigSavedMsg] = useState('');
  const [configError, setConfigError] = useState('');

  // Store & Product CRUD state
  const [selectedStoreId, setSelectedStoreId] = useState<string>(initialStoreId || '');
  const [showStoreModal, setShowStoreModal] = useState(false);
  const [editingStoreId, setEditingStoreId] = useState<string | null>(null);
  const [storeName, setStoreName] = useState('');
  const [storeCategory, setStoreCategory] = useState<StoreCategory>('verduleria');
  const [storeNeighborhood, setStoreNeighborhood] = useState('');
  const [storeDescription, setStoreDescription] = useState('');
  const [storeImageKey, setStoreImageKey] = useState<StoreImageKey>('store_verduleria');
  const [storeCustomPhoto, setStoreCustomPhoto] = useState('');
  const [storeDeliveryFee, setStoreDeliveryFee] = useState('1.5');
  const [storeEta, setStoreEta] = useState('20');
  const [merchantName, setMerchantName] = useState('');
  const [merchantPhone, setMerchantPhone] = useState('');
  const [merchantEmail, setMerchantEmail] = useState('');
  const [savingStore, setSavingStore] = useState(false);
  const [storeFormError, setStoreFormError] = useState('');
  const [copiedMerchantStoreId, setCopiedMerchantStoreId] = useState<string | null>(null);

  // Add / Edit Product form state
  const [editingProductId, setEditingProductId] = useState<string | null>(null);
  const [prodName, setProdName] = useState('');
  const [prodCategory, setProdCategory] = useState<ProductCategory>('frutas_verduras');
  const [prodUnit, setProdUnit] = useState('1 kg');
  const [prodPrice, setProdPrice] = useState('');
  const [prodImageKey, setProdImageKey] = useState<ProductImageKey>('none');
  const [prodCustomPhoto, setProdCustomPhoto] = useState('');
  const [savingProduct, setSavingProduct] = useState(false);
  const [prodFormError, setProdFormError] = useState('');
  const [customFeeInputs, setCustomFeeInputs] = useState<Record<string, string>>({});
  const [assigningFeeOrderId, setAssigningFeeOrderId] = useState<string | null>(null);

  // Batch Multi-Photo Product Uploader & Store Deletion state
  const [batchDrafts, setBatchDrafts] = useState<
    {
      tempId: string;
      name: string;
      category: ProductCategory;
      unit: string;
      price: string;
      customPhoto: string;
    }[]
  >([]);
  const [savingBatch, setSavingBatch] = useState(false);
  const [batchError, setBatchError] = useState('');
  const [confirmDeleteStoreId, setConfirmDeleteStoreId] = useState<string | null>(null);
  const [deletingStore, setDeletingStore] = useState(false);
  const [receiptLightbox, setReceiptLightbox] = useState<string | null>(null);
  const [copiedRefOrderId, setCopiedRefOrderId] = useState<string | null>(null);
  const [signInError, setSignInError] = useState('');
  const productFormRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setSubTab(initialSubTab);
  }, [initialSubTab]);

  useEffect(() => {
    if (initialStoreId) {
      setSelectedStoreId(initialStoreId);
    }
  }, [initialStoreId]);

  useEffect(() => {
    if (operatorConfig) {
      setCfgWhatsapp(operatorConfig.adminWhatsapp || '');
      setCfgPagoMovil(parsePagoMovil(operatorConfig.pagoMovil || ''));
      setCfgTransferencia(operatorConfig.transferencia || '');
      setCfgZelle(operatorConfig.zelle || '');
      setCfgBinance(operatorConfig.binance || '');
      setCfgEfectivoEnabled(operatorConfig.efectivoEnabled ?? true);
      setCfgPaymentNotes(operatorConfig.paymentNotes || '');
    }
  }, [operatorConfig]);

  // Load private merchant contacts for WhatsApp notifications (Admin only)
  useEffect(() => {
    if (!isAdmin || stores.length === 0) {
      setPrivateContacts({});
      return;
    }

    const unsubs = stores.map((store) =>
      onSnapshot(
        doc(db, 'stores', store.id, 'private', 'contact'),
        (snap) => {
          if (snap.exists()) {
            const data = snap.data() as StorePrivateContact;
            setPrivateContacts((prev) => ({ ...prev, [store.id]: data }));
          }
        },
        (err) => {
          console.warn(
            `Store private contact unavailable (${store.id}):`,
            (err as { code?: string })?.code,
            err.message,
          );
        },
      ),
    );

    return () => unsubs.forEach((u) => u());
  }, [isAdmin, stores]);

  useEffect(() => {
    if (stores.length > 0 && !stores.some((s) => s.id === selectedStoreId)) {
      setSelectedStoreId(stores[0].id);
    }
  }, [stores, selectedStoreId]);

  const activeOrders = useMemo(
    () => orders.filter((o) => !['delivered', 'cancelled'].includes(o.status)),
    [orders],
  );
  const readyOrdersCount = useMemo(
    () => orders.filter((o) => o.status === 'ready').length,
    [orders],
  );
  const deliveredOrders = useMemo(
    () => orders.filter((o) => o.status === 'delivered'),
    [orders],
  );
  const totalDeliveryEarnings = useMemo(
    () => deliveredOrders.reduce((acc, o) => acc + o.deliveryFee, 0),
    [deliveredOrders],
  );

  const filteredOrders = useMemo(() => {
    if (orderFilter === 'active') return activeOrders;
    if (orderFilter === 'delivered') return deliveredOrders;
    return orders;
  }, [orders, activeOrders, deliveredOrders, orderFilter]);

  const selectedStore = useMemo(
    () => stores.find((s) => s.id === selectedStoreId) || null,
    [stores, selectedStoreId],
  );

  const selectedStoreProducts = useMemo(
    () => products.filter((p) => p.storeId === selectedStoreId),
    [products, selectedStoreId],
  );

  const quotingOrdersCount = useMemo(
    () => orders.filter((o) => o.status === 'quoting').length,
    [orders],
  );

  const ordersByGroupKey = useMemo(() => {
    const map = new Map<string, Order[]>();
    for (const o of orders) {
      const key = getOrderGroupKey(o.orderCode);
      const list = map.get(key);
      if (list) {
        list.push(o);
      } else {
        map.set(key, [o]);
      }
    }
    return map;
  }, [orders]);

  const handleEnablePush = async () => {
    const res = await requestBrowserNotificationPermission();
    setNotifPermission(res);
    if (res === 'granted') playOrderAlertChime('new_order');
  };

  const handleSaveOperatorConfig = async (e: FormEvent) => {
    e.preventDefault();
    if (!user) return;
    setConfigError('');
    setConfigSavedMsg('');

    const cleanWhatsapp = sanitizeText(cfgWhatsapp, BLUEPRINT_LIMITS.PHONE_MAX);
    const cleanPagoMovil = formatPagoMovilString(cfgPagoMovil, BLUEPRINT_LIMITS.PAGO_MOVIL_MAX);
    const cleanTransferencia = sanitizeMultilineText(
      cfgTransferencia,
      BLUEPRINT_LIMITS.TRANSFERENCIA_MAX,
    );
    const cleanZelle = sanitizeMultilineText(cfgZelle, BLUEPRINT_LIMITS.ZELLE_MAX);
    const cleanBinance = sanitizeMultilineText(cfgBinance, BLUEPRINT_LIMITS.BINANCE_MAX);
    const cleanNotes = sanitizeText(cfgPaymentNotes, BLUEPRINT_LIMITS.PAYMENT_NOTES_MAX);

    if (cleanWhatsapp && cleanWhatsapp.replace(/[^\d]/g, '').length < 6) {
      setConfigError('Ingresá un número de WhatsApp válido con código de país (ej. +58 412 555 1234).');
      return;
    }

    setSavingConfig(true);
    try {
      await setDoc(doc(db, 'operatorConfig', 'main'), {
        adminWhatsapp: cleanWhatsapp,
        pagoMovil: cleanPagoMovil,
        transferencia: cleanTransferencia,
        zelle: cleanZelle,
        binance: cleanBinance,
        efectivoEnabled: cfgEfectivoEnabled,
        paymentNotes: cleanNotes,
        updatedAt: serverTimestamp(),
      });
      setConfigSavedMsg('Tu WhatsApp y métodos de pago quedaron guardados.');
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.WRITE, 'operatorConfig/main');
      } catch {
        // Logged above
      }
      setConfigError(
        'No se pudieron guardar tus datos. Verificá tu conexión y que las reglas de Firebase estén publicadas.',
      );
    } finally {
      setSavingConfig(false);
    }
  };

  const handleSeedStarter = async () => {
    if (!user) return;
    setActionError('');
    setSeeding(true);
    try {
      await seedStarterStores(user.uid);
    } catch {
      setActionError(
        'No se pudieron cargar los comercios de ejemplo. Verificá tu conexión y que las reglas de Firebase estén publicadas.',
      );
    } finally {
      setSeeding(false);
    }
  };

  const handleUpdateOrderStatus = async (order: Order, nextStatus: OrderStatus) => {
    try {
      await updateDoc(doc(db, 'orders', order.id), {
        status: nextStatus,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.UPDATE, `orders/${order.id}`);
      } catch {
        // Logged by handleFirestoreError
      }
    }
  };

  const handleAssignDeliveryFee = async (order: Order, feeAmount: number) => {
    if (Number.isNaN(feeAmount) || feeAmount < 0 || feeAmount > 1000) return;
    const cleanFee = Number(feeAmount.toFixed(2));
    const nextTotal = Number((order.itemsSubtotal + cleanFee).toFixed(2));
    const groupKey = getOrderGroupKey(order.orderCode);
    const siblingQuotingOrders = (ordersByGroupKey.get(groupKey) || []).filter(
      (o) => o.id !== order.id && o.status === 'quoting',
    );

    setAssigningFeeOrderId(order.id);
    try {
      const batch = writeBatch(db);
      const now = serverTimestamp();

      batch.update(doc(db, 'orders', order.id), {
        deliveryFee: cleanFee,
        totalAmount: nextTotal,
        status: order.status === 'quoting' ? 'new' : order.status,
        updatedAt: now,
      });

      // Apply a single delivery fee to the batch by clearing quoting status with $0 on sibling stops
      for (const sibling of siblingQuotingOrders) {
        batch.update(doc(db, 'orders', sibling.id), {
          deliveryFee: 0,
          totalAmount: Number(Number(sibling.itemsSubtotal || 0).toFixed(2)),
          status: 'new',
          updatedAt: now,
        });
      }

      await batch.commit();
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.UPDATE, `orders/${order.id}`);
      } catch {
        // Logged by handleFirestoreError
      }
    } finally {
      setAssigningFeeOrderId(null);
    }
  };

  const handleMarkMerchantNotified = async (order: Order) => {
    if (order.merchantNotified) return;
    try {
      await updateDoc(doc(db, 'orders', order.id), {
        merchantNotified: true,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.UPDATE, `orders/${order.id}`);
      } catch {
        // Logged by handleFirestoreError
      }
    }
  };

  const handleUnassignDriver = async (order: Order) => {
    try {
      await updateDoc(doc(db, 'orders', order.id), {
        driverUid: '',
        driverEmail: '',
        driverName: '',
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.UPDATE, `orders/${order.id}`);
      } catch {
        // Logged by handleFirestoreError
      }
    }
  };

  const openCreateStoreModal = () => {
    setEditingStoreId(null);
    setStoreName('');
    setStoreCategory('verduleria');
    setStoreNeighborhood('');
    setStoreDescription('');
    setStoreImageKey('store_verduleria');
    setStoreCustomPhoto('');
    setStoreDeliveryFee('1.5');
    setStoreEta('20');
    setMerchantName('');
    setMerchantPhone('');
    setMerchantEmail('');
    setStoreFormError('');
    setShowStoreModal(true);
  };

  const openEditStoreModal = (store: Store) => {
    const contact = privateContacts[store.id];
    setEditingStoreId(store.id);
    setStoreName(store.name);
    setStoreCategory(store.category);
    setStoreNeighborhood(store.neighborhood);
    setStoreDescription(store.description);
    setStoreImageKey(store.imageKey);
    setStoreCustomPhoto(store.customPhoto || '');
    setStoreDeliveryFee(String(store.deliveryFee));
    setStoreEta(String(store.etaMinutes));
    setMerchantName(contact?.merchantName || '');
    setMerchantPhone(contact?.merchantPhone || '');
    setMerchantEmail(contact?.merchantEmail || '');
    setStoreFormError('');
    setShowStoreModal(true);
  };

  const handleStorePhotoUpload = async (file?: File) => {
    if (!file) return;
    setStoreFormError('');
    try {
      const compressed = await compressImageFileToDataUrl(file);
      setStoreCustomPhoto(compressed);
    } catch (err) {
      setStoreFormError(err instanceof Error ? err.message : 'No se pudo cargar la foto.');
    }
  };

  const handleProductPhotoUpload = async (file?: File) => {
    if (!file) return;
    setProdFormError('');
    try {
      const compressed = await compressImageFileToDataUrl(file);
      setProdCustomPhoto(compressed);
    } catch (err) {
      setProdFormError(err instanceof Error ? err.message : 'No se pudo cargar la foto del artículo.');
    }
  };

  const startEditProduct = (product: Product) => {
    setEditingProductId(product.id);
    setProdName(product.name);
    setProdCategory(product.category);
    setProdUnit(product.unit);
    setProdPrice(String(product.price));
    setProdImageKey(product.imageKey);
    setProdCustomPhoto(product.customPhoto || '');
    setProdFormError('');
    productFormRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  };

  const resetProductForm = () => {
    setEditingProductId(null);
    setProdName('');
    setProdCategory(
      selectedStore?.category === 'comida_rapida'
        ? 'comida_rapida'
        : selectedStore?.category === 'panaderia'
          ? 'panaderia'
          : selectedStore?.category === 'verduleria'
            ? 'frutas_verduras'
            : 'despensa',
    );
    setProdUnit(selectedStore?.category === 'comida_rapida' ? '1 porción' : '1 kg');
    setProdPrice('');
    setProdImageKey('none');
    setProdCustomPhoto('');
    setProdFormError('');
  };

  const handleMultiProductPhotos = async (files: FileList | null) => {
    if (!files || files.length === 0 || !selectedStore) return;
    setBatchError('');
    const defaultCat: ProductCategory =
      selectedStore.category === 'comida_rapida'
        ? 'comida_rapida'
        : selectedStore.category === 'panaderia'
          ? 'panaderia'
          : selectedStore.category === 'verduleria'
            ? 'frutas_verduras'
            : 'despensa';
    const defaultUnit = selectedStore.category === 'comida_rapida' ? '1 porción' : '1 unidad';

    const newDrafts: typeof batchDrafts = [];
    for (const file of Array.from(files).slice(0, 20)) {
      try {
        const compressed = await compressImageFileToDataUrl(file);
        const baseName = file.name
          .replace(/\.[^/.]+$/, '')
          .replace(/[_\-]+/g, ' ')
          .trim()
          .slice(0, BLUEPRINT_LIMITS.NAME_MAX);
        newDrafts.push({
          tempId: `draft_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
          name: baseName.length >= 2 ? baseName : 'Nuevo producto',
          category: defaultCat,
          unit: defaultUnit,
          price: '',
          customPhoto: compressed,
        });
      } catch (err) {
        setBatchError(
          err instanceof Error ? err.message : 'Una de las imágenes no se pudo procesar.',
        );
      }
    }

    if (newDrafts.length > 0) {
      setBatchDrafts((prev) => [...prev, ...newDrafts]);
    }
  };

  const handleSaveBatchProducts = async () => {
    if (!user || !selectedStore || batchDrafts.length === 0) return;
    setBatchError('');

    for (let i = 0; i < batchDrafts.length; i++) {
      const d = batchDrafts[i];
      const cleanName = sanitizeText(d.name, BLUEPRINT_LIMITS.NAME_MAX);
      const cleanUnit = sanitizeText(d.unit, BLUEPRINT_LIMITS.UNIT_MAX);
      const priceNum = Number(d.price);
      if (cleanName.length < 2) {
        setBatchError(`Revisá el artículo #${i + 1}: el nombre debe tener al menos 2 caracteres.`);
        return;
      }
      if (cleanUnit.length < 1) {
        setBatchError(`Revisá "${cleanName}": indicá la unidad o porción.`);
        return;
      }
      if (Number.isNaN(priceNum) || priceNum <= 0 || priceNum > 1000000) {
        setBatchError(`Revisá "${cleanName}": ingresá un precio válido mayor a 0.`);
        return;
      }
    }

    setSavingBatch(true);
    try {
      const batch = writeBatch(db);
      const now = serverTimestamp();

      for (const d of batchDrafts) {
        const productId = `prod_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
        batch.set(doc(db, 'products', productId), {
          storeId: selectedStore.id,
          name: sanitizeText(d.name, BLUEPRINT_LIMITS.NAME_MAX),
          category: d.category,
          unit: sanitizeText(d.unit, BLUEPRINT_LIMITS.UNIT_MAX),
          price: Number(Number(d.price).toFixed(2)),
          imageKey: 'none',
          customPhoto: d.customPhoto,
          inStock: true,
          isActive: true,
          ownerId: user.uid,
          createdAt: now,
          updatedAt: now,
        });
      }

      await batch.commit();
      setBatchDrafts([]);
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.WRITE, 'products/batch');
      } catch {
        // Logged above
      }
      setBatchError(
        'No se pudieron guardar los artículos. Verificá tu conexión y que las reglas de Firebase estén publicadas.',
      );
    } finally {
      setSavingBatch(false);
    }
  };

  const handleDeleteStore = async (store: Store) => {
    if (!user) return;
    setDeletingStore(true);
    try {
      const batch = writeBatch(db);
      const storeProds = products.filter((p) => p.storeId === store.id);
      for (const prod of storeProds) {
        batch.delete(doc(db, 'products', prod.id));
      }
      batch.delete(doc(db, 'stores', store.id, 'private', 'contact'));
      batch.delete(doc(db, 'merchantLinks', store.id));
      batch.delete(doc(db, 'stores', store.id));
      await batch.commit();
      setConfirmDeleteStoreId(null);
      setSelectedStoreId('');
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.DELETE, `stores/${store.id}`);
      } catch {
        // Logged above
      }
      setActionError('No se pudo eliminar el comercio. Verificá tu conexión y permisos.');
    } finally {
      setDeletingStore(false);
    }
  };

  const handleSaveStore = async (e: FormEvent) => {
    e.preventDefault();
    if (!user) return;
    setStoreFormError('');

    const cleanName = sanitizeText(storeName, BLUEPRINT_LIMITS.NAME_MAX);
    const cleanNeighborhood = sanitizeText(storeNeighborhood, BLUEPRINT_LIMITS.NEIGHBORHOOD_MAX);
    const cleanDesc = sanitizeText(storeDescription, BLUEPRINT_LIMITS.DESCRIPTION_MAX);
    const cleanMName = sanitizeText(merchantName, BLUEPRINT_LIMITS.NAME_MAX);
    const cleanMPhone = sanitizeText(merchantPhone, BLUEPRINT_LIMITS.PHONE_MAX);
    const cleanMEmail = sanitizeText(merchantEmail, BLUEPRINT_LIMITS.EMAIL_MAX).toLowerCase();
    const fee = Number(storeDeliveryFee);
    const eta = Number(storeEta);

    if (cleanName.length < 2) {
      setStoreFormError('Ingresá el nombre del comercio (mínimo 2 caracteres).');
      return;
    }
    if (cleanNeighborhood.length < 2) {
      setStoreFormError('Ingresá la dirección o barrio del local.');
      return;
    }
    if (Number.isNaN(fee) || fee < 0 || fee > 100000) {
      setStoreFormError('Ingresá una tarifa de envío en moto válida.');
      return;
    }
    if (Number.isNaN(eta) || eta < 5 || eta > 180) {
      setStoreFormError('El tiempo estimado debe estar entre 5 y 180 minutos.');
      return;
    }
    if (cleanMName.length < 2 || cleanMPhone.length < 6) {
      setStoreFormError('Ingresá el nombre y WhatsApp del encargado para enviarle pedidos.');
      return;
    }

    setSavingStore(true);
    const targetId = editingStoreId || `store_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;

    try {
      const batch = writeBatch(db);
      const storeRef = doc(db, 'stores', targetId);

      if (editingStoreId) {
        batch.update(storeRef, {
          name: cleanName,
          category: storeCategory,
          neighborhood: cleanNeighborhood,
          description: cleanDesc,
          imageKey: storeImageKey,
          customPhoto: storeCustomPhoto,
          deliveryFee: fee,
          etaMinutes: eta,
          updatedAt: serverTimestamp(),
        });
      } else {
        batch.set(storeRef, {
          name: cleanName,
          category: storeCategory,
          neighborhood: cleanNeighborhood,
          description: cleanDesc,
          imageKey: storeImageKey,
          customPhoto: storeCustomPhoto,
          deliveryFee: fee,
          etaMinutes: eta,
          isOpen: true,
          isActive: true,
          merchantUid: '',
          ownerId: user.uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      const contactRef = doc(db, 'stores', targetId, 'private', 'contact');
      batch.set(contactRef, {
        storeId: targetId,
        merchantName: cleanMName,
        merchantPhone: cleanMPhone,
        merchantEmail: cleanMEmail,
        updatedAt: serverTimestamp(),
      });

      const linkRef = doc(db, 'merchantLinks', targetId);
      batch.set(linkRef, {
        storeId: targetId,
        merchantEmail: cleanMEmail,
        updatedAt: serverTimestamp(),
      });

      await batch.commit();
      setSelectedStoreId(targetId);
      setSubTab('stores');
      setShowStoreModal(false);
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.WRITE, `stores/${targetId}`);
      } catch {
        // Logged above
      }
      setStoreFormError(
        'No se pudo guardar el comercio. Verificá tu conexión y que las reglas de Firebase estén publicadas.',
      );
    } finally {
      setSavingStore(false);
    }
  };

  const handleToggleStoreOpen = async (store: Store) => {
    try {
      await updateDoc(doc(db, 'stores', store.id), {
        isOpen: !store.isOpen,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.UPDATE, `stores/${store.id}`);
      } catch {
        // Logged above
      }
      setActionError('No se pudo cambiar el estado de apertura del local.');
    }
  };

  const handleAddProduct = async (e: FormEvent) => {
    e.preventDefault();
    if (!user || !selectedStore) return;
    setProdFormError('');

    const cleanName = sanitizeText(prodName, BLUEPRINT_LIMITS.NAME_MAX);
    const cleanUnit = sanitizeText(prodUnit, BLUEPRINT_LIMITS.UNIT_MAX);
    const priceNum = Number(prodPrice);

    if (cleanName.length < 2) {
      setProdFormError('Nombre de producto muy corto.');
      return;
    }
    if (cleanUnit.length < 1) {
      setProdFormError('Indicá la unidad (ej. 1 kg, 1 unidad, 1 L).');
      return;
    }
    if (Number.isNaN(priceNum) || priceNum <= 0 || priceNum > 1000000) {
      setProdFormError('Ingresá el precio real de tienda válido (mayor a 0).');
      return;
    }

    setSavingProduct(true);
    const productId =
      editingProductId || `prod_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;

    try {
      if (editingProductId) {
        await updateDoc(doc(db, 'products', productId), {
          name: cleanName,
          category: prodCategory,
          unit: cleanUnit,
          price: Number(priceNum.toFixed(2)),
          imageKey: prodImageKey,
          customPhoto: prodCustomPhoto,
          updatedAt: serverTimestamp(),
        });
      } else {
        await setDoc(doc(db, 'products', productId), {
          storeId: selectedStore.id,
          name: cleanName,
          category: prodCategory,
          unit: cleanUnit,
          price: Number(priceNum.toFixed(2)),
          imageKey: prodImageKey,
          customPhoto: prodCustomPhoto,
          inStock: true,
          isActive: true,
          ownerId: user.uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      resetProductForm();
    } catch (err) {
      try {
        handleFirestoreError(
          err,
          editingProductId ? OperationType.UPDATE : OperationType.CREATE,
          `products/${productId}`,
        );
      } catch {
        // Logged above
      }
      setProdFormError(
        'No se pudo guardar el producto. Verificá tu conexión y que las reglas de Firebase estén publicadas.',
      );
    } finally {
      setSavingProduct(false);
    }
  };

  const handleToggleProductStock = async (product: Product) => {
    try {
      await updateDoc(doc(db, 'products', product.id), {
        inStock: !product.inStock,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.UPDATE, `products/${product.id}`);
      } catch {
        // Logged above
      }
      setActionError('No se pudo actualizar la disponibilidad del producto.');
    }
  };

  const handleDeleteProduct = async (productId: string) => {
    try {
      await deleteDoc(doc(db, 'products', productId));
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.DELETE, `products/${productId}`);
      } catch {
        // Logged above
      }
      setActionError('No se pudo eliminar el producto.');
    }
  };

  const handleFleetGoogleSignIn = async () => {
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
          <Bike className="w-10 h-10 text-[#3730A3] mx-auto mb-3" />
          <h1 className="font-display text-2xl font-bold text-[#131642] mb-2">
            Consola Flota Moto y Administración
          </h1>
          <p className="text-sm text-[#43426F] max-w-md mx-auto mb-6">
            Iniciá sesión con la cuenta del operador de la flota ({BOOTSTRAPPED_ADMIN_EMAIL}) para cargar tus tiendas, productos y despachar entregas en moto.
          </p>
          {signInError && (
            <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg p-3 max-w-md mx-auto mb-4 text-left leading-relaxed">
              {signInError}
            </p>
          )}
          <button
            onClick={() => void handleFleetGoogleSignIn()}
            className="inline-flex items-center gap-2 px-5 py-2.5 bx-gradient-brand bx-gradient-brand-hover text-white text-sm font-semibold rounded-lg transition-all"
          >
            <LogIn className="w-4 h-4" />
            Ingresar con Google
          </button>
        </div>
      </div>
    );
  }

  if (!isAdmin && driverLoading) {
    return (
      <div className="max-w-3xl mx-auto px-4 sm:px-6 py-16 text-center text-sm text-[#5B5988] animate-bx-enter">
        Verificando tu acceso de repartidor u operador...
      </div>
    );
  }

  if (!isAdmin) {
    return (
      <div className="max-w-3xl mx-auto px-4 sm:px-6 py-16 animate-bx-enter">
        <div className="bg-[#F7F4FF] border border-[#D6CCFF] rounded-2xl p-8 sm:p-10 text-center shadow-sm shadow-[#131642]/5 space-y-4">
          <ShieldAlert className="w-10 h-10 text-amber-600 mx-auto" />
          <h1 className="font-display text-xl font-bold text-[#131642]">
            Acceso reservado al operador de flota
          </h1>
          <p className="text-sm text-[#43426F] max-w-md mx-auto">
            Ingresaste como <strong>{user.email}</strong>. Para administrar tiendas y realizar despachos generales debés iniciar sesión con la cuenta administradora ({BOOTSTRAPPED_ADMIN_EMAIL}).
          </p>
          {onOpenDriverPortal && (
            <div className="pt-2 space-y-2">
              <p className="text-xs text-[#2E2D59] font-medium">
                ¿Sos repartidor autorizado? Entrá aquí para ver y aceptar tus pedidos:
              </p>
              <button
                type="button"
                onClick={onOpenDriverPortal}
                className="inline-flex items-center gap-2 px-5 py-2.5 bx-gradient-brand bx-gradient-brand-hover text-white text-sm font-semibold rounded-lg shadow-sm transition-all"
              >
                <Bike className="w-4 h-4 text-[#C6FF00]" />
                Ir al Portal de Repartidor
              </button>
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 animate-bx-enter">
      {/* Operator Header & Toolbar */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-6">
        <div>
          <h1 className="font-display text-2xl font-extrabold text-[#131642] tracking-tight">
            Centro de Flota Moto y Comercios
          </h1>
          <p className="text-sm text-[#43426F] mt-1">
            Controlá tus entregas en moto, notificá a los negocios y administrá tu red de hasta 10 tiendas.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            onClick={onToggleSound}
            className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg border transition-colors ${
              soundEnabled
                ? 'bg-[#EDE7FF] text-[#131642] border-[#C4B5FD]'
                : 'bg-[#F7F4FF] text-[#43426F] border-[#C4B5FD]'
            }`}
          >
            {soundEnabled ? <Volume2 className="w-3.5 h-3.5 text-[#4D7C0F]" /> : <VolumeX className="w-3.5 h-3.5" />}
            {soundEnabled ? 'Alerta sonora activa' : 'Sonido silenciado'}
          </button>

          <button
            onClick={() => void handleEnablePush()}
            className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg border transition-colors ${
              notifPermission === 'granted'
                ? 'bg-[#131642] text-white border-[#131642]'
                : 'bg-[#F7F4FF] text-[#131642] border-[#C4B5FD] hover:bg-[#EDE7FF]'
            }`}
          >
            <Bell className="w-3.5 h-3.5" />
            {notifPermission === 'granted' ? 'Notificaciones activadas' : 'Activar alertas en pantalla'}
          </button>
        </div>
      </div>

      {/* 4-column Real Metrics Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 bg-[#F7F4FF] border border-[#D6CCFF] rounded-2xl divide-y sm:divide-y-0 sm:divide-x divide-[#D6CCFF] shadow-xs mb-6">
        <div className="p-4 sm:p-5">
          <p className="text-xs text-[#5B5988] mb-1">Pedidos activos</p>
          <p className="font-mono text-2xl font-bold text-[#131642] tabular-nums">
            {activeOrders.length}
          </p>
        </div>
        <div className="p-4 sm:p-5">
          <p className="text-xs text-[#5B5988] mb-1">Listos para retirar</p>
          <p className="font-mono text-2xl font-bold text-[#2D3282] tabular-nums">
            {readyOrdersCount}
          </p>
        </div>
        <div className="p-4 sm:p-5">
          <p className="text-xs text-[#5B5988] mb-1">Comercios activos</p>
          <p className="font-mono text-2xl font-bold text-[#131642] tabular-nums">
            {stores.length} <span className="text-sm font-normal text-slate-400">/ 10</span>
          </p>
        </div>
        <div className="p-4 sm:p-5">
          <p className="text-xs text-[#5B5988] mb-1">Ganancia en envíos moto</p>
          <p className="font-mono text-2xl font-bold text-[#3F6212] tabular-nums">
            {formatMoney(totalDeliveryEarnings)}
          </p>
        </div>
      </div>

      {actionError && (
        <div
          role="alert"
          className="mb-5 px-4 py-3 rounded-xl bg-rose-50 border border-rose-200 text-xs font-medium text-rose-800 flex items-center justify-between gap-3"
        >
          <span>{actionError}</span>
          <button
            type="button"
            onClick={() => setActionError('')}
            className="font-bold text-rose-900 underline underline-offset-2 shrink-0"
          >
            Ocultar
          </button>
        </div>
      )}

      {/* Primary Workspace Sub-tabs */}
      <div className="flex flex-wrap items-center justify-between gap-4 mb-6">
        <div className="flex flex-wrap items-center gap-1 p-1 bg-[#F7F4FF] border border-[#D6CCFF] rounded-xl shadow-2xs">
          <button
            onClick={() => setSubTab('dispatch')}
            className={`px-4 py-2 text-xs font-semibold rounded-lg transition-all whitespace-nowrap ${
              subTab === 'dispatch'
                ? 'bx-gradient-brand text-white shadow-xs'
                : 'text-[#43426F] hover:text-[#131642] hover:bg-[#EDE7FF]'
            }`}
          >
            Despacho Moto ({activeOrders.length} activos)
          </button>
          <button
            onClick={() => setSubTab('statement')}
            className={`inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg transition-all whitespace-nowrap ${
              subTab === 'statement'
                ? 'bx-gradient-brand text-white shadow-xs'
                : 'text-[#43426F] hover:text-[#131642] hover:bg-[#EDE7FF]'
            }`}
          >
            <FileSpreadsheet className={`w-3.5 h-3.5 ${subTab === 'statement' ? 'text-[#C6FF00]' : 'text-[#4D7C0F]'}`} />
            Estado de Cuenta
          </button>
          <button
            onClick={() => setSubTab('stores')}
            className={`px-4 py-2 text-xs font-semibold rounded-lg transition-all whitespace-nowrap ${
              subTab === 'stores'
                ? 'bx-gradient-brand text-white shadow-xs'
                : 'text-[#43426F] hover:text-[#131642] hover:bg-[#EDE7FF]'
            }`}
          >
            Mis Tiendas y Productos ({stores.length})
          </button>
          <button
            onClick={() => setSubTab('drivers')}
            className={`inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg transition-all whitespace-nowrap ${
              subTab === 'drivers'
                ? 'bx-gradient-brand text-white shadow-xs'
                : 'text-[#43426F] hover:text-[#131642] hover:bg-[#EDE7FF]'
            }`}
          >
            <Users className={`w-3.5 h-3.5 ${subTab === 'drivers' ? 'text-[#C6FF00]' : 'text-[#4D7C0F]'}`} />
            Repartidores ({drivers.length})
          </button>
          <button
            onClick={() => setSubTab('payments')}
            className={`inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg transition-all whitespace-nowrap ${
              subTab === 'payments'
                ? 'bx-gradient-brand text-white shadow-xs'
                : 'text-[#43426F] hover:text-[#131642] hover:bg-[#EDE7FF]'
            }`}
          >
            <Wallet className={`w-3.5 h-3.5 ${subTab === 'payments' ? 'text-[#C6FF00]' : 'text-[#4D7C0F]'}`} />
            WhatsApp y Cuentas de Pago
          </button>
        </div>

        {subTab === 'stores' && (
          <div className="flex items-center gap-2">
            {stores.length === 0 && (
              <button
                onClick={() => void handleSeedStarter()}
                disabled={seeding}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-[#F7F4FF] border border-[#C4B5FD] text-[#131642] rounded-lg hover:bg-[#EDE7FF] disabled:opacity-50"
              >
                <Sparkles className="w-3.5 h-3.5 text-[#4D7C0F]" />
                {seeding ? 'Cargando...' : 'Cargar 4 comercios iniciales'}
              </button>
            )}
            <button
              onClick={openCreateStoreModal}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bx-gradient-brand bx-gradient-brand-hover text-white rounded-lg shadow-xs transition-all"
            >
              <Plus className="w-3.5 h-3.5" />
              Agregar tienda manualmente
            </button>
          </div>
        )}
      </div>

      {/* SUB-TAB 1: DISPATCH */}
      {subTab === 'dispatch' ? (
        <div className="space-y-4">
          {(!operatorConfig?.adminWhatsapp ||
            (!operatorConfig.pagoMovil &&
              !operatorConfig.transferencia &&
              !operatorConfig.zelle &&
              !operatorConfig.binance)) && (
            <div className="bg-[#EDE7FF] border border-[#C4B5FD] rounded-xl p-4 flex flex-wrap items-center justify-between gap-3 text-xs text-[#131642]">
              <span>
                Configurá tu número de <strong>WhatsApp</strong> y tus cuentas de{' '}
                <strong>Pago Móvil, Transferencia, Zelle o Binance</strong> para que los clientes acuerden el envío y paguen el total completo a tu cuenta.
              </span>
              <button
                type="button"
                onClick={() => setSubTab('payments')}
                className="px-3.5 py-1.5 bx-gradient-brand bx-gradient-brand-hover text-white font-semibold rounded-lg transition-all shrink-0"
              >
                Configurar WhatsApp y pagos
              </button>
            </div>
          )}

          {quotingOrdersCount > 0 && (
            <div className="bg-indigo-50/70 border border-indigo-200 rounded-xl p-4 flex items-center gap-3 text-xs text-indigo-950">
              <BellRing className="w-4 h-4 text-indigo-700 shrink-0" />
              <span>
                Tenés <strong>{quotingOrdersCount}</strong>{' '}
                {quotingOrdersCount === 1 ? 'pedido nuevo esperando' : 'pedidos nuevos esperando'}{' '}
                que revises el sector del cliente y agregues la comisión de envío ($1 a $5) al total.
              </span>
            </div>
          )}

          <div className="flex items-center justify-between flex-wrap gap-3">
            <div className="flex items-center gap-1 p-1 bg-[#F7F4FF] border border-[#D6CCFF] rounded-xl shadow-2xs">
              {(
                [
                  { id: 'active', label: `Activos (${activeOrders.length})` },
                  { id: 'delivered', label: `Entregados (${deliveredOrders.length})` },
                  { id: 'all', label: `Todos (${orders.length})` },
                ] as const
              ).map((t) => (
                <button
                  key={t.id}
                  onClick={() => setOrderFilter(t.id)}
                  className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-all ${
                    orderFilter === t.id
                      ? 'bx-gradient-brand text-white shadow-xs'
                      : 'text-[#43426F] hover:text-[#131642] hover:bg-[#EDE7FF]'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>

            <button
              onClick={() => playOrderAlertChime('new_order')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#131642] bg-[#F7F4FF] border border-[#C4B5FD] rounded-lg hover:bg-[#EDE7FF]"
            >
              <BellRing className="w-3.5 h-3.5 text-[#3730A3]" />
              Probar timbre de aviso
            </button>
          </div>

          {filteredOrders.length === 0 ? (
            <div className="bg-[#F7F4FF] border border-[#D6CCFF] rounded-2xl p-12 text-center shadow-xs">
              <Bike className="w-10 h-10 text-[#8B7CE8] mx-auto mb-3" />
              <h2 className="font-display text-lg font-semibold text-[#131642] mb-1">
                No hay pedidos en esta vista
              </h2>
              <p className="text-sm text-[#5B5988]">
                Cuando un cliente confirme una compra, aparecerá aquí con alerta sonora y datos de retiro y entrega.
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              {filteredOrders.map((order) => {
                const meta = ORDER_STATUS_META[order.status];
                const contact = privateContacts[order.storeId];
                const storeObj = stores.find((s) => s.id === order.storeId);
                const groupKey = getOrderGroupKey(order.orderCode);
                const groupOrders = ordersByGroupKey.get(groupKey) || [order];
                const isBatchOrder = isMultiStoreOrderCode(order.orderCode) || groupOrders.length > 1;
                const siblingStores = groupOrders
                  .filter((o) => o.id !== order.id)
                  .map((o) => o.storeName);
                const quotingSiblingsCount = groupOrders.filter(
                  (o) => o.id !== order.id && o.status === 'quoting',
                ).length;

                return (
                  <div
                    key={order.id}
                    className="bg-[#F7F4FF] border border-[#D6CCFF] rounded-2xl p-5 sm:p-6 shadow-xs"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b border-[#D6CCFF]">
                      <div>
                        <div className="flex flex-wrap items-center gap-2 text-xs text-[#5B5988] mb-1">
                          <span className="font-mono font-bold text-[#131642]">
                            #{order.orderCode}
                          </span>
                          {isBatchOrder && (
                            <span
                              title={
                                siblingStores.length > 0
                                  ? `También incluye: ${siblingStores.join(', ')}`
                                  : `Compra conjunta #${groupKey}`
                              }
                              className="px-2 py-0.5 rounded-md bg-[#131642] text-[#C6FF00] text-[10px] font-bold"
                            >
                              Compra conjunta · #{groupKey} ({groupOrders.length} tiendas)
                            </span>
                          )}
                          <span aria-hidden="true">·</span>
                          <span>{formatTimestamp(order.createdAt)}</span>
                          <span aria-hidden="true">·</span>
                          <span className={order.merchantNotified ? 'text-[#3F6212] font-semibold' : 'text-amber-700 font-semibold'}>
                            {order.merchantNotified ? 'Comercio avisado' : 'Pendiente avisar al comercio'}
                          </span>
                        </div>
                        {isBatchOrder && siblingStores.length > 0 && (
                          <p className="text-[11px] font-semibold text-[#2D3282] mb-1">
                            Misma entrega que: {siblingStores.join(' · ')}
                          </p>
                        )}
                        {order.driverName && (
                          <div className="mb-1 inline-flex flex-wrap items-center gap-2 text-[11px]">
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#ECFCCB] border border-[#A3E635] text-[#1A2E05] font-bold">
                              <Bike className="w-3 h-3 text-[#3F6212]" />
                              Repartidor: {order.driverName}
                            </span>
                            {order.status !== 'delivered' && order.status !== 'cancelled' && (
                              <button
                                type="button"
                                onClick={() => void handleUnassignDriver(order)}
                                className="text-[#5B5988] hover:text-red-700 underline underline-offset-2 font-medium"
                              >
                                Liberar pedido
                              </button>
                            )}
                          </div>
                        )}
                        <h3 className="font-display text-lg font-bold text-[#131642]">
                          Retirar en: {order.storeName}
                        </h3>
                        {storeObj && (
                          <p className="text-xs text-[#5B5988] flex items-center gap-1 mt-0.5">
                            <MapPin className="w-3.5 h-3.5 text-[#3730A3]" />
                            {storeObj.neighborhood}
                          </p>
                        )}
                      </div>

                      <span className={`px-3 py-1 rounded-lg border text-xs font-semibold ${meta.toneClass}`}>
                        {meta.label}
                      </span>
                    </div>

                    {/* Pickup + Delivery Details */}
                    <div className="py-4 grid grid-cols-1 lg:grid-cols-12 gap-6">
                      <div className="lg:col-span-5 space-y-2 text-sm">
                        <p className="text-xs font-semibold text-[#1E225B]">
                          Entregar al cliente
                        </p>
                        <p className="font-semibold text-[#131642]">{order.customerName}</p>
                        {order.customerSector && (
                          <p className="text-xs font-semibold text-[#131642] bg-[#EDE7FF] border border-[#C4B5FD] rounded-md px-2.5 py-1 inline-flex items-center gap-1.5">
                            <Navigation className="w-3.5 h-3.5 text-[#4D7C0F] shrink-0" />
                            Sector: {order.customerSector}
                          </p>
                        )}
                        <p className="text-[#2E2D59] flex items-start gap-1.5">
                          <MapPin className="w-4 h-4 text-[#3730A3] mt-0.5 shrink-0" />
                          <span>{order.customerAddress}</span>
                        </p>
                        {order.customerCoords && (
                          <a
                            href={`https://maps.google.com/?q=${encodeURIComponent(order.customerCoords)}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1.5 text-xs font-medium text-[#2D3282] hover:text-[#131642] underline underline-offset-2"
                          >
                            <MapPin className="w-3.5 h-3.5" />
                            Abrir ubicación GPS ({order.customerCoords})
                            <ExternalLink className="w-3 h-3" />
                          </a>
                        )}
                        <p className="text-[#43426F] flex items-center gap-1.5 font-mono text-xs">
                          <Phone className="w-3.5 h-3.5 text-slate-400" />
                          <span>{order.customerPhone}</span>
                        </p>
                        {order.customerNotes && (
                          <p className="text-xs text-amber-900 bg-amber-50 border border-amber-200 rounded-lg p-2.5 mt-2">
                            Nota: {order.customerNotes}
                          </p>
                        )}
                      </div>

                      <div className="lg:col-span-4 space-y-1.5 text-sm">
                        <p className="text-xs font-medium text-[#5B5988] mb-1">
                          Productos ({order.items.length})
                        </p>
                        {order.items.map((item, idx) => (
                          <div
                            key={`${item.productId}-${idx}`}
                            className="flex justify-between text-xs text-[#2E2D59]"
                          >
                            <span>
                              <strong className="font-mono">{formatOrderItemQty(item.quantity, item.unit)}</strong>{' '}
                              {item.name}
                              {Number.isInteger(item.quantity) ? ` (${item.unit})` : ''}
                            </span>
                            <span className="font-mono tabular-nums">
                              {formatMoney(calculateLinePrice(item.price, item.quantity))}
                            </span>
                          </div>
                        ))}
                      </div>

                      <div className="lg:col-span-3 bg-[#EDE7FF]/60 border border-[#C4B5FD]/80 rounded-xl p-4 space-y-2 text-xs">
                        <div className="flex justify-between text-[#43426F]">
                          <span>Para el comercio (0% com.)</span>
                          <span className="font-mono tabular-nums text-[#131642]">
                            {formatMoney(order.itemsSubtotal)}
                          </span>
                        </div>
                        <div className="flex justify-between text-[#3F6212] font-semibold">
                          <span>Tu envío en moto</span>
                          <span className="font-mono tabular-nums">
                            {order.status === 'quoting' ? 'Por asignar' : formatMoney(order.deliveryFee)}
                          </span>
                        </div>
                        <div className="pt-2 border-t border-[#C4B5FD] space-y-1">
                          <div className="flex justify-between text-sm font-bold text-[#131642]">
                            <span>Total a cobrar</span>
                            <span className="font-mono tabular-nums">{formatMoney(order.totalAmount)}</span>
                          </div>
                          {bcvRate && (
                            <div className="flex justify-between text-[11px] text-[#2D3282]">
                              <span>En Bs. (BCV)</span>
                              <span className="font-mono font-bold tabular-nums text-[#131642]">
                                ≈ {formatBs(order.totalAmount, bcvRate)}
                              </span>
                            </div>
                          )}
                        </div>
                        <p className="text-[11px] text-[#5B5988]">
                          Medio: {PAYMENT_METHOD_LABELS[order.paymentMethod] || order.paymentMethod}
                        </p>
                      </div>
                    </div>

                    {/* Customer Payment Proof (Reference + Capture) */}
                    {(order.paymentReference || order.paymentReceiptPhoto) && (
                      <div className="mb-4 bg-[#ECFCCB]/70 border border-[#BEF264] rounded-xl p-3.5 flex flex-wrap items-center justify-between gap-3">
                        <div className="flex items-center gap-3 min-w-0">
                          {order.paymentReceiptPhoto && (
                            <button
                              type="button"
                              onClick={() => setReceiptLightbox(order.paymentReceiptPhoto || null)}
                              className="w-14 h-14 rounded-lg border border-[#A3E635] bg-[#F7F4FF] overflow-hidden shrink-0 hover:opacity-90"
                            >
                              <img
                                src={order.paymentReceiptPhoto}
                                alt={`Comprobante ${order.orderCode}`}
                                className="w-full h-full object-cover"
                              />
                            </button>
                          )}
                          <div className="min-w-0">
                            <p className="text-xs font-bold text-[#1A2E05] flex items-center gap-1.5">
                              <Receipt className="w-3.5 h-3.5 text-[#3F6212] shrink-0" />
                              Comprobante de pago recibido ({PAYMENT_METHOD_LABELS[order.paymentMethod]})
                            </p>
                            {order.paymentReference && (
                              <p className="text-xs font-mono font-semibold text-[#131642] mt-0.5">
                                Ref: {order.paymentReference}
                              </p>
                            )}
                            {order.paymentReceiptPhoto && (
                              <p className="text-[11px] text-[#365314] mt-0.5">
                                Tocá la miniatura para ver el capture en tamaño completo.
                              </p>
                            )}
                          </div>
                        </div>

                        {order.paymentReference && (
                          <button
                            type="button"
                            onClick={async () => {
                              try {
                                await navigator.clipboard.writeText(order.paymentReference || '');
                                setCopiedRefOrderId(order.id);
                                setTimeout(() => setCopiedRefOrderId(null), 2000);
                              } catch {
                                // Ignore restricted clipboard
                              }
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold bg-[#F7F4FF] border border-[#A3E635] text-[#131642] rounded-lg hover:bg-[#D9F99D] shrink-0"
                          >
                            {copiedRefOrderId === order.id ? (
                              <>
                                <Check className="w-3 h-3 text-[#3F6212]" />
                                Copiada
                              </>
                            ) : (
                              <>
                                <Copy className="w-3 h-3" />
                                Copiar ref.
                              </>
                            )}
                          </button>
                        )}
                      </div>
                    )}

                    {/* Quote Assignment Box ($1, $2, $3, $5 or custom) */}
                    {(order.status === 'quoting' || order.status === 'new') && (
                      <div className="mb-4 bg-[#EDE7FF]/70 border border-[#C4B5FD] rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div className="text-xs text-[#131642]">
                          <p className="font-semibold flex items-center gap-1.5">
                            <DollarSign className="w-3.5 h-3.5 text-[#2D3282]" />
                            {order.status === 'quoting'
                              ? 'Sumá tu comisión de envío según la distancia y el sector:'
                              : `Comisión asignada: ${formatMoney(order.deliveryFee)} · Total a tu cuenta: ${formatMoney(order.totalAmount)}`}
                          </p>
                          <p className="text-[#1E225B] mt-0.5">
                            {quotingSiblingsCount > 0 ? (
                              <>
                                Al fijar aquí se asigna <strong>un solo envío</strong> para toda la compra conjunta (las otras {quotingSiblingsCount} {quotingSiblingsCount === 1 ? 'parada queda' : 'paradas quedan'} en $0 de envío y podés ajustarlo si querés).
                              </>
                            ) : (
                              <>
                                Productos {formatMoney(order.itemsSubtotal)} + envío ($1, $2, $3 o $5). Con +$5 el cliente paga{' '}
                                <strong className="font-mono">{formatMoney(order.itemsSubtotal + 5)}</strong> a tu cuenta ({PAYMENT_METHOD_LABELS[order.paymentMethod]}).
                              </>
                            )}
                          </p>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                          {[1, 2, 3, 5].map((feeOpt) => (
                            <button
                              key={feeOpt}
                              type="button"
                              disabled={assigningFeeOrderId === order.id}
                              onClick={() => void handleAssignDeliveryFee(order, feeOpt)}
                              className={`px-3.5 py-2 text-xs font-mono font-bold rounded-lg border transition-all disabled:opacity-50 ${
                                order.status !== 'quoting' && order.deliveryFee === feeOpt
                                  ? 'bx-gradient-brand text-white border-transparent shadow-xs'
                                  : 'bg-[#F7F4FF] text-[#131642] border-[#A78BFA] hover:bg-[#1B1F54] hover:text-white hover:border-[#1E225B]'
                              }`}
                            >
                              +${feeOpt} ({formatMoney(order.itemsSubtotal + feeOpt)})
                            </button>
                          ))}

                          <div className="inline-flex items-center gap-1">
                            <input
                              type="number"
                              min="0"
                              max="100"
                              step="0.5"
                              value={customFeeInputs[order.id] ?? ''}
                              onChange={(e) =>
                                setCustomFeeInputs((prev) => ({
                                  ...prev,
                                  [order.id]: e.target.value,
                                }))
                              }
                              placeholder="Otro $"
                              className="w-20 px-2.5 py-1.5 text-xs font-mono bg-[#F7F4FF] border border-[#C4B5FD] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#84CC16]/25"
                            />
                            <button
                              type="button"
                              disabled={
                                assigningFeeOrderId === order.id ||
                                !customFeeInputs[order.id] ||
                                Number.isNaN(Number(customFeeInputs[order.id]))
                              }
                              onClick={() =>
                                void handleAssignDeliveryFee(
                                  order,
                                  Number(customFeeInputs[order.id]),
                                )
                              }
                              className="px-2.5 py-1.5 text-xs font-semibold bg-[#131642] text-white rounded-lg hover:bg-[#131642] disabled:opacity-40"
                            >
                              Fijar
                            </button>
                          </div>
                        </div>
                      </div>
                    )}

                    {/* Real-Time Location Chat */}
                    {user && order.status !== 'cancelled' && (
                      <div className="mb-4">
                        <OrderLocationChat
                          orderId={order.id}
                          orderCode={order.orderCode}
                          customerId={order.customerId}
                          user={user}
                          isAdmin={true}
                          defaultExpanded={order.status === 'quoting'}
                          order={order}
                        />
                      </div>
                    )}

                    {/* Action Bar: Notify Store + Notify Customer + Advance Delivery */}
                    <div className="pt-4 border-t border-[#D6CCFF] flex flex-wrap items-center justify-between gap-3">
                      <div className="flex flex-wrap items-center gap-2">
                        {contact?.merchantPhone && (
                          <a
                            href={buildWhatsAppMerchantUrl(contact.merchantPhone, order)}
                            target="_blank"
                            rel="noopener noreferrer"
                            onClick={() => void handleMarkMerchantNotified(order)}
                            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold bg-[#ECFCCB] text-[#365314] border border-[#BEF264] rounded-lg hover:bg-[#D9F99D] transition-colors"
                          >
                            <MessageCircle className="w-3.5 h-3.5" />
                            Enviar ticket a {contact.merchantName} (WhatsApp)
                            <ExternalLink className="w-3 h-3" />
                          </a>
                        )}

                        <a
                          href={buildWhatsAppCustomerUrl(order)}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-[#F7F4FF] text-[#131642] border border-[#C4B5FD] rounded-lg hover:bg-[#EDE7FF] transition-colors"
                        >
                          <MessageCircle className="w-3.5 h-3.5 text-[#3730A3]" />
                          Avisar al cliente
                        </a>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        {order.status === 'new' && (
                          <button
                            onClick={() => void handleUpdateOrderStatus(order, 'preparing')}
                            className="px-3 py-2 text-xs font-semibold bg-[#F7F4FF] border border-[#C4B5FD] text-[#131642] rounded-lg hover:bg-[#EDE7FF]"
                          >
                            Marcar preparando
                          </button>
                        )}
                        {(order.status === 'new' || order.status === 'preparing') && (
                          <button
                            onClick={() => void handleUpdateOrderStatus(order, 'ready')}
                            className="px-3 py-2 text-xs font-semibold bg-[#F7F4FF] border border-[#C4B5FD] text-[#131642] rounded-lg hover:bg-[#EDE7FF]"
                          >
                            Listo para retiro
                          </button>
                        )}
                        {(order.status === 'new' || order.status === 'preparing' || order.status === 'ready') && (
                          <button
                            onClick={() => void handleUpdateOrderStatus(order, 'on_the_way')}
                            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-[#131642] text-white rounded-lg hover:bg-[#131642] transition-colors"
                          >
                            <Bike className="w-3.5 h-3.5 text-[#C6FF00]" />
                            Retiré, salgo en moto
                          </button>
                        )}
                        {order.status === 'on_the_way' && (
                          <button
                            onClick={() => void handleUpdateOrderStatus(order, 'delivered')}
                            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bx-gradient-brand bx-gradient-brand-hover text-white rounded-lg transition-all"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            Confirmar entrega
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      ) : subTab === 'statement' ? (
        /* SUB-TAB 2: DAILY BANK-STYLE RECONCILIATION STATEMENT (ADMIN ONLY) */
        <FleetStatementTab
          orders={orders}
          stores={stores}
          onOpenReceipt={(photoUrl) => setReceiptLightbox(photoUrl)}
        />
      ) : subTab === 'drivers' && user ? (
        /* SUB-TAB 3: WORKERS / DELIVERY DRIVERS ACCESS MANAGEMENT (ADMIN ONLY) */
        <FleetDriversTab
          user={user}
          drivers={drivers}
          orders={orders}
        />
      ) : subTab === 'payments' ? (
        /* SUB-TAB 3: WHATSAPP & UNIFIED PAYMENT ACCOUNTS */
        <div className="max-w-3xl bg-[#F7F4FF] border border-[#D6CCFF] rounded-2xl p-6 sm:p-8 shadow-xs">
          <div className="mb-6">
            <h2 className="font-display text-lg font-bold text-[#131642]">
              Tu WhatsApp y cuentas para recibir el pago completo
            </h2>
            <p className="text-xs text-[#43426F] mt-1">
              Cuando sumes tu comisión de envío ($1 a $5) al pedido, el cliente verá aquí el total completo para pagarlo a una misma cuenta tuya y podrá escribirte por WhatsApp.
            </p>
          </div>

          {/* Automatic Live BCV Exchange Rate Status Card */}
          <div className="mb-6 bg-[#131642] text-white border border-[#2D3282] rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-0.5 min-w-0">
              <p className="text-[11px] font-bold uppercase tracking-wide text-[#C6FF00]">
                Tasa BCV del día (automática)
              </p>
              {bcvRate ? (
                <>
                  <p className="font-mono text-lg font-extrabold text-white tabular-nums">
                    1 $ = {formatBcvRate(bcvRate)}
                  </p>
                  <p className="text-[11px] text-[#D6CEFF]">
                    Fuente: {bcvInfo?.source || 'BCV Oficial'}
                    {bcvInfo?.updatedAt ? ` · Actualizada: ${formatBcvDate(bcvInfo.updatedAt)}` : ''}
                  </p>
                </>
              ) : (
                <p className="text-xs text-[#D6CEFF]">
                  {bcvLoading ? 'Consultando tasa oficial BCV...' : 'Sin conexión con la tasa BCV en este momento.'}
                </p>
              )}
              <p className="text-[11px] text-[#C4B5FD] pt-0.5">
                Los clientes ven automáticamente el monto en Bolívares al confirmarse el delivery.
              </p>
            </div>
            <button
              type="button"
              disabled={bcvLoading}
              onClick={() => void refreshBcv()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-[#C6FF00] hover:bg-[#D7FF47] text-[#131642] text-xs font-extrabold rounded-lg transition-colors disabled:opacity-50 shrink-0"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${bcvLoading ? 'animate-spin' : ''}`} />
              {bcvLoading ? 'Actualizando...' : 'Actualizar tasa BCV'}
            </button>
          </div>

          <form onSubmit={handleSaveOperatorConfig} className="space-y-5">
            <div>
              <label className="block text-xs font-semibold text-[#131642] mb-1">
                Tu número de WhatsApp (para acordar envíos y recibir comprobantes)
              </label>
              <input
                type="tel"
                value={cfgWhatsapp}
                onChange={(e) => setCfgWhatsapp(e.target.value)}
                placeholder="Ej. +58 412 555 1234"
                maxLength={BLUEPRINT_LIMITS.PHONE_MAX}
                className="w-full px-3 py-2 text-sm font-mono border border-[#C4B5FD] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#84CC16]/25 focus:border-[#2D3282]"
              />
            </div>

            {/* Structured Pago Móvil Editor + Live Preview */}
            <div className="pt-4 border-t border-[#D6CCFF] space-y-4">
              <div>
                <h3 className="font-display text-sm font-bold text-[#131642]">
                  Pago Móvil (campos separados + vista previa en vivo)
                </h3>
                <p className="text-xs text-[#5B5988] mt-0.5">
                  Completá cada dato por separado para que el cliente lo vea ordenado y copie cada campo con un toque.
                </p>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-start">
                <div className="space-y-3">
                  <div>
                    <label htmlFor="pm-bank-select" className="block text-xs font-semibold text-[#131642] mb-1">
                      Banco
                    </label>
                    <select
                      id="pm-bank-select"
                      value={
                        VE_BANKS.find(
                          (b) => `${b.code} ${b.name}` === cfgPagoMovil.bank,
                        )
                          ? cfgPagoMovil.bank
                          : ''
                      }
                      onChange={(e) => {
                        if (e.target.value) {
                          setCfgPagoMovil((prev) => ({ ...prev, bank: e.target.value }));
                        }
                      }}
                      className="w-full px-3 py-2 text-xs bg-white border border-[#C4B5FD] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#84CC16]/25 focus:border-[#2D3282] mb-2"
                    >
                      <option value="">Elegir banco venezolano rápido...</option>
                      {VE_BANKS.map((b) => (
                        <option key={b.code} value={`${b.code} ${b.name}`}>
                          {b.code} — {b.name}
                        </option>
                      ))}
                    </select>
                    <input
                      type="text"
                      value={cfgPagoMovil.bank}
                      onChange={(e) =>
                        setCfgPagoMovil((prev) => ({ ...prev, bank: e.target.value }))
                      }
                      placeholder="Ej. 0134 Banesco"
                      maxLength={60}
                      className="w-full px-3 py-2 text-xs bg-white border border-[#C4B5FD] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#84CC16]/25 focus:border-[#2D3282]"
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label htmlFor="pm-phone" className="block text-xs font-semibold text-[#131642] mb-1">
                        Teléfono
                      </label>
                      <input
                        id="pm-phone"
                        type="tel"
                        value={cfgPagoMovil.phone}
                        onChange={(e) =>
                          setCfgPagoMovil((prev) => ({ ...prev, phone: e.target.value }))
                        }
                        placeholder="Ej. 0412-5551234"
                        maxLength={24}
                        className="w-full px-3 py-2 text-xs font-mono bg-white border border-[#C4B5FD] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#84CC16]/25 focus:border-[#2D3282]"
                      />
                    </div>
                    <div>
                      <label htmlFor="pm-id" className="block text-xs font-semibold text-[#131642] mb-1">
                        Cédula o RIF
                      </label>
                      <input
                        id="pm-id"
                        type="text"
                        value={cfgPagoMovil.idDoc}
                        onChange={(e) =>
                          setCfgPagoMovil((prev) => ({ ...prev, idDoc: e.target.value }))
                        }
                        placeholder="Ej. V-12345678"
                        maxLength={24}
                        className="w-full px-3 py-2 text-xs font-mono bg-white border border-[#C4B5FD] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#84CC16]/25 focus:border-[#2D3282]"
                      />
                    </div>
                  </div>

                  <div>
                    <label htmlFor="pm-holder" className="block text-xs font-semibold text-[#131642] mb-1">
                      Titular (opcional)
                    </label>
                    <input
                      id="pm-holder"
                      type="text"
                      value={cfgPagoMovil.holder}
                      onChange={(e) =>
                        setCfgPagoMovil((prev) => ({ ...prev, holder: e.target.value }))
                      }
                      placeholder="Ej. Carlos Pérez"
                      maxLength={60}
                      className="w-full px-3 py-2 text-xs bg-white border border-[#C4B5FD] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#84CC16]/25 focus:border-[#2D3282]"
                    />
                  </div>

                  {cfgPagoMovil.extra && (
                    <div>
                      <label htmlFor="pm-extra" className="block text-xs font-semibold text-[#131642] mb-1">
                        Dato adicional (del texto anterior — podés acomodarlo o borrarlo)
                      </label>
                      <input
                        id="pm-extra"
                        type="text"
                        value={cfgPagoMovil.extra}
                        onChange={(e) =>
                          setCfgPagoMovil((prev) => ({ ...prev, extra: e.target.value }))
                        }
                        maxLength={80}
                        className="w-full px-3 py-2 text-xs bg-white border border-[#C4B5FD] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#84CC16]/25 focus:border-[#2D3282]"
                      />
                    </div>
                  )}
                </div>

                <div className="space-y-2">
                  <p className="text-[11px] font-semibold text-[#43426F]">
                    Así lo verá tu cliente al pagar:
                  </p>
                  {hasPagoMovilData(cfgPagoMovil) ? (
                    <PaymentDetailsCard
                      method="pago_movil"
                      pagoMovilOverride={cfgPagoMovil}
                      totalAmountUsd={10}
                      bcvRate={bcvRate}
                      preview
                    />
                  ) : (
                    <div className="rounded-2xl bg-[#EDE7FF] border border-dashed border-[#A78BFA] p-6 text-center text-xs text-[#43426F]">
                      Completá el banco, teléfono y cédula para ver tu tarjeta de Pago Móvil en tiempo real.
                    </div>
                  )}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-4 border-t border-[#D6CCFF]">
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-[#131642] mb-1">
                  Transferencia Bancaria (podés separar cada dato en una línea nueva)
                </label>
                <textarea
                  rows={4}
                  value={cfgTransferencia}
                  onChange={(e) => setCfgTransferencia(e.target.value)}
                  placeholder={'Banco: Mercantil\nCuenta: 0105-0000-00-0000000000\nTitular: Tu Nombre\nCédula/RIF: V-12345678'}
                  maxLength={BLUEPRINT_LIMITS.TRANSFERENCIA_MAX}
                  className="w-full px-3 py-2 text-xs font-mono bg-white border border-[#C4B5FD] rounded-lg resize-y leading-relaxed focus:outline-none focus:ring-2 focus:ring-[#84CC16]/25 focus:border-[#2D3282]"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#131642] mb-1">
                  Zelle
                </label>
                <textarea
                  rows={2}
                  value={cfgZelle}
                  onChange={(e) => setCfgZelle(e.target.value)}
                  placeholder={'Correo: micorreo@gmail.com\nTitular: Tu Nombre'}
                  maxLength={BLUEPRINT_LIMITS.ZELLE_MAX}
                  className="w-full px-3 py-2 text-xs bg-white border border-[#C4B5FD] rounded-lg resize-y leading-relaxed focus:outline-none focus:ring-2 focus:ring-[#84CC16]/25 focus:border-[#2D3282]"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#131642] mb-1">
                  Binance Pay
                </label>
                <textarea
                  rows={2}
                  value={cfgBinance}
                  onChange={(e) => setCfgBinance(e.target.value)}
                  placeholder={'Pay ID: 123456789\nCorreo: correo@gmail.com'}
                  maxLength={BLUEPRINT_LIMITS.BINANCE_MAX}
                  className="w-full px-3 py-2 text-xs bg-white border border-[#C4B5FD] rounded-lg resize-y leading-relaxed focus:outline-none focus:ring-2 focus:ring-[#84CC16]/25 focus:border-[#2D3282]"
                />
              </div>
            </div>

            <div className="flex items-center gap-2.5 pt-1">
              <input
                id="cfg-efectivo"
                type="checkbox"
                checked={cfgEfectivoEnabled}
                onChange={(e) => setCfgEfectivoEnabled(e.target.checked)}
                className="w-4 h-4 rounded border-[#A78BFA] text-[#2D3282] focus:ring-[#84CC16]"
              />
              <label htmlFor="cfg-efectivo" className="text-xs font-medium text-[#2E2D59]">
                Permitir también pago en efectivo al recibir el pedido
              </label>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#131642] mb-1">
                Instrucción opcional de pago para el cliente
              </label>
              <input
                type="text"
                value={cfgPaymentNotes}
                onChange={(e) => setCfgPaymentNotes(e.target.value)}
                placeholder="Ej. Enviá el capture al WhatsApp o por el chat indicando tu número de pedido."
                maxLength={BLUEPRINT_LIMITS.PAYMENT_NOTES_MAX}
                className="w-full px-3 py-2 text-xs border border-[#C4B5FD] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#84CC16]/25 focus:border-[#2D3282]"
              />
            </div>

            {configError && (
              <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg p-3">
                {configError}
              </p>
            )}
            {configSavedMsg && (
              <p className="text-xs text-[#131642] bg-[#ECFCCB] border border-[#BEF264] rounded-lg p-3">
                {configSavedMsg}
              </p>
            )}

            <div className="pt-2 flex justify-end">
              <button
                type="submit"
                disabled={savingConfig}
                className="px-5 py-2.5 bx-gradient-brand bx-gradient-brand-hover text-white text-sm font-semibold rounded-lg transition-all disabled:opacity-50"
              >
                {savingConfig ? 'Guardando...' : 'Guardar WhatsApp y métodos de pago'}
              </button>
            </div>
          </form>
        </div>
      ) : (
        /* SUB-TAB 2: STORES & PRODUCTS CRUD */
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left: Store List */}
          <div className="lg:col-span-4 bg-[#F7F4FF] border border-[#D6CCFF] rounded-2xl overflow-hidden shadow-xs">
            <div className="px-4 py-3.5 border-b border-[#D6CCFF] bg-[#EDE7FF]/70 flex items-center justify-between">
              <span className="text-xs font-semibold text-[#131642]">
                Comercios ({stores.length}/10)
              </span>
            </div>

            {stores.length === 0 ? (
              <div className="p-8 text-center">
                <StoreIcon className="w-8 h-8 text-[#8B7CE8] mx-auto mb-2" />
                <p className="text-sm text-[#43426F] mb-4">
                  Todavía no cargaste ningún comercio.
                </p>
                <button
                  onClick={openCreateStoreModal}
                  className="px-4 py-2 text-xs font-semibold bx-gradient-brand text-white rounded-lg"
                >
                  Crear primera tienda
                </button>
              </div>
            ) : (
              <div className="divide-y divide-[#E3DBFF]">
                {stores.map((store) => {
                  const isSelected = store.id === selectedStoreId;
                  const count = products.filter((p) => p.storeId === store.id).length;

                  return (
                    <button
                      key={store.id}
                      onClick={() => {
                        setSelectedStoreId(store.id);
                        resetProductForm();
                        if (store.category === 'comida_rapida') {
                          setProdCategory('comida_rapida');
                          setProdUnit('1 porción');
                        } else if (store.category === 'panaderia') {
                          setProdCategory('panaderia');
                          setProdUnit('1 unidad');
                        } else if (store.category === 'verduleria') {
                          setProdCategory('frutas_verduras');
                          setProdUnit('1 kg');
                        } else {
                          setProdCategory('despensa');
                          setProdUnit('1 unidad');
                        }
                      }}
                      className={`w-full text-left p-4 transition-colors flex items-start justify-between gap-3 ${
                        isSelected ? 'bg-[#EDE7FF]/90' : 'hover:bg-[#EDE7FF]/40'
                      }`}
                    >
                      <div className="min-w-0">
                        <p className="font-display text-sm font-bold text-[#131642] truncate">
                          {store.name}
                        </p>
                        <p className="text-xs text-[#5B5988] mt-0.5 truncate">
                          {STORE_CATEGORY_LABELS[store.category]} · {count} productos · Envío{' '}
                          {formatMoney(store.deliveryFee)}
                        </p>
                      </div>
                      <span
                        className={`text-[11px] font-semibold shrink-0 ${
                          store.isOpen ? 'text-[#3F6212]' : 'text-red-700'
                        }`}
                      >
                        {store.isOpen ? 'Abierta' : 'Cerrada'}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Right: Selected Store Details & Product Manager */}
          <div className="lg:col-span-8 space-y-6">
            {selectedStore ? (
              <>
                <div className="bg-[#F7F4FF] border border-[#D6CCFF] rounded-2xl p-6 shadow-xs">
                  <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b border-[#D6CCFF]">
                    <div>
                      <p className="text-xs font-semibold text-[#2D3282] mb-1">
                        {STORE_CATEGORY_LABELS[selectedStore.category]} · Envío moto{' '}
                        {formatMoney(selectedStore.deliveryFee)} · {selectedStore.etaMinutes} min
                      </p>
                      <h2 className="font-display text-xl font-bold text-[#131642]">
                        {selectedStore.name}
                      </h2>
                      <p className="text-xs text-[#5B5988] mt-1">{selectedStore.neighborhood}</p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        onClick={() => void handleToggleStoreOpen(selectedStore)}
                        className={`px-3 py-1.5 text-xs font-semibold rounded-lg border ${
                          selectedStore.isOpen
                            ? 'bg-[#ECFCCB] text-[#365314] border-[#BEF264]'
                            : 'bg-red-50 text-red-700 border-red-200'
                        }`}
                      >
                        {selectedStore.isOpen ? 'Abierto' : 'Cerrado'}
                      </button>
                      <button
                        onClick={() => openEditStoreModal(selectedStore)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-[#F7F4FF] border border-[#C4B5FD] text-[#131642] rounded-lg hover:bg-[#EDE7FF]"
                      >
                        <Edit3 className="w-3.5 h-3.5 text-[#3730A3]" />
                        Editar local
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setConfirmDeleteStoreId((prev) =>
                            prev === selectedStore.id ? null : selectedStore.id,
                          )
                        }
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-[#F7F4FF] border border-red-200 text-red-700 rounded-lg hover:bg-red-50"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        Eliminar
                      </button>
                    </div>
                  </div>

                  {confirmDeleteStoreId === selectedStore.id && (
                    <div className="mt-4 bg-red-50 border border-red-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
                      <p className="text-xs text-red-900">
                        ¿Seguro que querés eliminar <strong>{selectedStore.name}</strong> y sus{' '}
                        {selectedStoreProducts.length} productos del registro?
                      </p>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteStoreId(null)}
                          className="px-3 py-1.5 text-xs font-medium bg-[#F7F4FF] border border-[#C9BDFF] text-[#2E2D59] rounded-lg"
                        >
                          Cancelar
                        </button>
                        <button
                          type="button"
                          disabled={deletingStore}
                          onClick={() => void handleDeleteStore(selectedStore)}
                          className="px-3.5 py-1.5 text-xs font-semibold bg-red-700 text-white rounded-lg hover:bg-red-800 disabled:opacity-50"
                        >
                          {deletingStore ? 'Eliminando...' : 'Sí, eliminar local'}
                        </button>
                      </div>
                    </div>
                  )}

                  {privateContacts[selectedStore.id] && (() => {
                    const contact = privateContacts[selectedStore.id];
                    const origin = typeof window !== 'undefined' ? window.location.origin : '';
                    const inviteMsg = [
                      `Hola ${contact.merchantName || selectedStore.name}, ya te di acceso para administrar *${selectedStore.name}* en *BODEGA EXPRESS*.`,
                      ``,
                      `1. Entrá aquí: ${origin}/?vista=comercio`,
                      `2. Iniciá sesión con tu correo: ${contact.merchantEmail}`,
                      ``,
                      `Desde ahí podrás agregar artículos, tomar fotos, cambiar precios, actualizar stock y recibir pedidos en vivo de tu negocio.`,
                    ].join('\n');
                    const phoneDigits = (contact.merchantPhone || '').replace(/[^\d]/g, '');
                    return (
                      <div className="pt-4 space-y-3 text-xs">
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                          <div>
                            <span className="text-slate-400 block">Encargado en tienda</span>
                            <span className="font-medium text-[#131642]">
                              {contact.merchantName}
                            </span>
                          </div>
                          <div>
                            <span className="text-slate-400 block">WhatsApp de avisos</span>
                            <span className="font-mono font-medium text-[#131642]">
                              {contact.merchantPhone}
                            </span>
                          </div>
                          <div>
                            <span className="text-slate-400 block">Correo Panel Comercio</span>
                            <span className="font-medium text-[#131642] truncate block">
                              {contact.merchantEmail || 'Sin correo asignado'}
                            </span>
                          </div>
                        </div>

                        {contact.merchantEmail && (
                          <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[#D6CCFF]">
                            <button
                              type="button"
                              onClick={() => {
                                void navigator.clipboard.writeText(inviteMsg).then(() => {
                                  setCopiedMerchantStoreId(selectedStore.id);
                                  window.setTimeout(() => {
                                    setCopiedMerchantStoreId((prev) =>
                                      prev === selectedStore.id ? null : prev,
                                    );
                                  }, 2200);
                                }).catch(() => {});
                              }}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-white border border-[#C4B5FD] text-[#131642] rounded-lg hover:bg-[#EDE7FF] transition-colors"
                            >
                              {copiedMerchantStoreId === selectedStore.id ? (
                                <>
                                  <Check className="w-3.5 h-3.5 text-[#3F6212]" />
                                  Invitación copiada
                                </>
                              ) : (
                                <>
                                  <Copy className="w-3.5 h-3.5 text-[#2D3282]" />
                                  Copiar acceso para el negocio
                                </>
                              )}
                            </button>

                            {phoneDigits && (
                              <a
                                href={`https://wa.me/${phoneDigits}?text=${encodeURIComponent(inviteMsg)}`}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-[#ECFCCB] text-[#365314] border border-[#BEF264] rounded-lg hover:bg-[#D9F99D] transition-colors"
                              >
                                <MessageCircle className="w-3.5 h-3.5" />
                                Enviar acceso por WhatsApp
                                <ExternalLink className="w-3 h-3" />
                              </a>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })()}
                </div>

                {/* Batch Multi-Photo Product Uploader */}
                <div className="bg-[#F7F4FF] border border-[#D6CCFF] rounded-2xl p-6 shadow-xs">
                  <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
                    <div>
                      <h3 className="font-display text-base font-bold text-[#131642]">
                        Subir múltiples fotos y productos de una sola vez
                      </h3>
                      <p className="text-xs text-[#5B5988] mt-0.5">
                        Seleccioná varias fotos juntas de {selectedStore.name}, poneles nombre y precio a cada una y guardá todo junto.
                      </p>
                    </div>
                    <label className="cursor-pointer inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold bx-gradient-brand bx-gradient-brand-hover text-white rounded-lg transition-all shrink-0">
                      <Camera className="w-4 h-4" />
                      <span>Seleccionar varias fotos</span>
                      <input
                        type="file"
                        multiple
                        accept="image/*"
                        className="hidden"
                        onChange={(e) => {
                          void handleMultiProductPhotos(e.target.files);
                          e.target.value = '';
                        }}
                      />
                    </label>
                  </div>

                  {batchError && (
                    <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg p-3 mb-3">
                      {batchError}
                    </p>
                  )}

                  {batchDrafts.length > 0 && (
                    <div className="space-y-3 pt-3 border-t border-[#D6CCFF]">
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                        {batchDrafts.map((draft, idx) => (
                          <div
                            key={draft.tempId}
                            className="border border-[#C4B5FD] rounded-xl p-3 bg-[#EDE7FF]/50 flex gap-3 items-start"
                          >
                            <div className="w-16 h-16 rounded-lg overflow-hidden border border-[#C4B5FD] bg-[#F7F4FF] shrink-0">
                              <img
                                src={draft.customPhoto}
                                alt={draft.name}
                                className="w-full h-full object-cover"
                              />
                            </div>
                            <div className="flex-1 min-w-0 space-y-2">
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-[11px] font-semibold text-[#5B5988]">
                                  Foto #{idx + 1}
                                </span>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setBatchDrafts((prev) =>
                                      prev.filter((item) => item.tempId !== draft.tempId),
                                    )
                                  }
                                  className="text-[11px] text-red-700 hover:underline"
                                >
                                  Quitar
                                </button>
                              </div>
                              <input
                                type="text"
                                value={draft.name}
                                onChange={(e) =>
                                  setBatchDrafts((prev) =>
                                    prev.map((item) =>
                                      item.tempId === draft.tempId
                                        ? { ...item, name: e.target.value }
                                        : item,
                                    ),
                                  )
                                }
                                placeholder="Nombre del producto"
                                maxLength={BLUEPRINT_LIMITS.NAME_MAX}
                                className="w-full px-2.5 py-1.5 text-xs bg-[#F7F4FF] border border-[#C9BDFF] rounded-md"
                              />
                              <div className="grid grid-cols-2 gap-2">
                                <div className="flex gap-1">
                                  <input
                                    type="text"
                                    value={draft.unit}
                                    onChange={(e) =>
                                      setBatchDrafts((prev) =>
                                        prev.map((item) =>
                                          item.tempId === draft.tempId
                                            ? { ...item, unit: e.target.value }
                                            : item,
                                        ),
                                      )
                                    }
                                    placeholder="kg o unidad"
                                    maxLength={BLUEPRINT_LIMITS.UNIT_MAX}
                                    className="w-full min-w-0 px-2.5 py-1.5 text-xs bg-[#F7F4FF] border border-[#C9BDFF] rounded-md"
                                  />
                                  <button
                                    type="button"
                                    title="Marcar venta por kilo"
                                    onClick={() =>
                                      setBatchDrafts((prev) =>
                                        prev.map((item) =>
                                          item.tempId === draft.tempId
                                            ? { ...item, unit: 'kg' }
                                            : item,
                                        ),
                                      )
                                    }
                                    className={`px-2 py-1 text-[10px] font-bold rounded-md border shrink-0 ${
                                      isSoldByWeight(
                                        { unit: draft.unit, category: draft.category },
                                        selectedStore.category,
                                      )
                                        ? 'bg-[#131642] text-[#C6FF00] border-[#131642]'
                                        : 'bg-[#EDE7FF] text-[#2D3282] border-[#C4B5FD]'
                                    }`}
                                  >
                                    kg
                                  </button>
                                </div>
                                <input
                                  type="number"
                                  step="0.01"
                                  min="0.01"
                                  value={draft.price}
                                  onChange={(e) =>
                                    setBatchDrafts((prev) =>
                                      prev.map((item) =>
                                        item.tempId === draft.tempId
                                          ? { ...item, price: e.target.value }
                                          : item,
                                      ),
                                    )
                                  }
                                  placeholder="Precio $"
                                  className="px-2.5 py-1.5 text-xs font-mono bg-[#F7F4FF] border border-[#C9BDFF] rounded-md"
                                />
                              </div>
                            </div>
                          </div>
                        ))}
                      </div>

                      <div className="flex flex-wrap items-center justify-end gap-2 pt-2">
                        <button
                          type="button"
                          onClick={() => setBatchDrafts([])}
                          className="px-3 py-2 text-xs font-medium text-[#43426F] hover:text-[#131642]"
                        >
                          Limpiar lista
                        </button>
                        <button
                          type="button"
                          disabled={savingBatch}
                          onClick={() => void handleSaveBatchProducts()}
                          className="px-4 py-2 bx-gradient-brand bx-gradient-brand-hover text-white text-xs font-semibold rounded-lg transition-all disabled:opacity-50"
                        >
                          {savingBatch
                            ? 'Guardando productos...'
                            : `Guardar todos en ${selectedStore.name} (${batchDrafts.length})`}
                        </button>
                      </div>
                    </div>
                  )}
                </div>

                {/* Add / Edit Product Form */}
                <div ref={productFormRef} className="bg-[#F7F4FF] border border-[#D6CCFF] rounded-2xl p-6 shadow-xs">
                  <div className="flex items-center justify-between mb-4">
                    <div>
                      <h3 className="font-display text-base font-bold text-[#131642]">
                        {editingProductId
                          ? `Editando artículo en ${selectedStore.name}`
                          : `Agregar o editar un artículo individual`}
                      </h3>
                      <p className="text-xs text-[#5B5988] mt-0.5">
                        Subí o cambiá la foto, definí la unidad y ajustá el precio exacto de tienda.
                      </p>
                    </div>
                    {editingProductId && (
                      <button
                        type="button"
                        onClick={resetProductForm}
                        className="text-xs font-medium text-[#2D3282] hover:text-[#131642] underline"
                      >
                        Cancelar edición
                      </button>
                    )}
                  </div>

                  <form onSubmit={handleAddProduct} className="space-y-4">
                    <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
                      <div className="sm:col-span-5">
                        <label className="block text-[11px] font-medium text-[#43426F] mb-1">
                          Nombre del artículo
                        </label>
                        <input
                          type="text"
                          required
                          value={prodName}
                          onChange={(e) => setProdName(e.target.value)}
                          placeholder="Ej. Tomate Perita / Aceite 900ml"
                          maxLength={BLUEPRINT_LIMITS.NAME_MAX}
                          className="w-full px-3 py-2 text-sm border border-[#C4B5FD] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#84CC16]/25 focus:border-[#2D3282]"
                        />
                      </div>
                      <div className="sm:col-span-3">
                        <label className="block text-[11px] font-medium text-[#43426F] mb-1">
                          Categoría
                        </label>
                        <select
                          value={prodCategory}
                          onChange={(e) => setProdCategory(e.target.value as ProductCategory)}
                          className="w-full px-3 py-2 text-sm border border-[#C4B5FD] rounded-lg bg-[#F7F4FF] focus:outline-none focus:ring-2 focus:ring-[#84CC16]/25"
                        >
                          {Object.entries(PRODUCT_CATEGORY_LABELS).map(([k, label]) => (
                            <option key={k} value={k}>
                              {label}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div className="sm:col-span-2">
                        <label className="block text-[11px] font-medium text-[#43426F] mb-1">
                          Unidad
                        </label>
                        <input
                          type="text"
                          required
                          value={prodUnit}
                          onChange={(e) => setProdUnit(e.target.value)}
                          placeholder="1 kg"
                          maxLength={BLUEPRINT_LIMITS.UNIT_MAX}
                          className="w-full px-3 py-2 text-sm border border-[#C4B5FD] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#84CC16]/25"
                        />
                      </div>
                      <div className="sm:col-span-2">
                        <label className="block text-[11px] font-medium text-[#43426F] mb-1">
                          Precio {isSoldByWeight({ unit: prodUnit, category: prodCategory }, selectedStore.category) ? 'por kilo ($)' : '($)'}
                        </label>
                        <input
                          type="number"
                          step="0.01"
                          min="0.01"
                          required
                          value={prodPrice}
                          onChange={(e) => setProdPrice(e.target.value)}
                          placeholder="3.50"
                          className="w-full px-3 py-2 text-sm font-mono border border-[#C4B5FD] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#84CC16]/25"
                        />
                      </div>
                    </div>

                    {/* Quick Per-Kilo Toggle + Live Auto-Calculated Price Table */}
                    <div className="bg-[#EDE7FF]/65 border border-[#C4B5FD] rounded-xl p-3 space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            setProdUnit(
                              isSoldByWeight({ unit: prodUnit, category: prodCategory }, selectedStore.category)
                                ? 'unidad'
                                : 'kg',
                            )
                          }
                          className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold border transition-all ${
                            isSoldByWeight({ unit: prodUnit, category: prodCategory }, selectedStore.category)
                              ? 'bg-[#131642] text-[#C6FF00] border-[#131642]'
                              : 'bg-[#F7F4FF] text-[#131642] border-[#A78BFA] hover:bg-[#DDD5FF]'
                          }`}
                        >
                          <Scale className="w-3.5 h-3.5" />
                          {isSoldByWeight({ unit: prodUnit, category: prodCategory }, selectedStore.category)
                            ? 'Venta por kilo activada (¼, ½, 1 kg, 2 kg, 5 kg...)'
                            : 'Activar venta por kilo (ideal verdulería)'}
                        </button>
                        <span className="text-[11px] text-[#43426F]">
                          Cargás el artículo una sola vez y el cliente elige el peso.
                        </span>
                      </div>

                      {isSoldByWeight({ unit: prodUnit, category: prodCategory }, selectedStore.category) &&
                        Number(prodPrice) > 0 && (
                          <div className="grid grid-cols-3 sm:grid-cols-7 gap-1.5 pt-1">
                            {WEIGHT_PREVIEW_PRESETS.map((preset) => (
                              <div
                                key={preset.kg}
                                className="bg-[#F7F4FF] border border-[#C4B5FD] rounded-lg px-2 py-1.5 text-center"
                              >
                                <span className="block text-[10px] font-semibold text-[#43426F]">
                                  {preset.label}
                                </span>
                                <span className="block font-mono text-[11px] font-bold text-[#131642] tabular-nums">
                                  {formatMoney(calculateLinePrice(Number(prodPrice), preset.kg))}
                                </span>
                              </div>
                            ))}
                          </div>
                        )}
                    </div>

                    {/* Photo upload & preview row */}
                    <div className="grid grid-cols-1 sm:grid-cols-12 gap-4 items-center pt-1">
                      <div className="sm:col-span-6 flex items-center gap-3">
                        <div className="w-14 h-14 rounded-lg border border-[#C4B5FD] bg-[#EDE7FF] overflow-hidden flex items-center justify-center shrink-0">
                          {prodCustomPhoto ? (
                            <img
                              src={prodCustomPhoto}
                              alt="Vista previa del artículo"
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            <ImageIcon className="w-5 h-5 text-[#6D5ACD]" />
                          )}
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          <label className="cursor-pointer inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-[#F7F4FF] border border-[#C4B5FD] text-[#131642] rounded-lg hover:bg-[#EDE7FF] transition-colors">
                            <Camera className="w-3.5 h-3.5 text-[#3730A3]" />
                            <span>{prodCustomPhoto ? 'Cambiar foto' : 'Subir foto del artículo'}</span>
                            <input
                              type="file"
                              accept="image/*"
                              className="hidden"
                              onChange={(e) => {
                                const file = e.target.files?.[0];
                                void handleProductPhotoUpload(file);
                                e.target.value = '';
                              }}
                            />
                          </label>
                          {prodCustomPhoto && (
                            <button
                              type="button"
                              onClick={() => setProdCustomPhoto('')}
                              className="inline-flex items-center gap-1 px-2.5 py-2 text-xs text-red-700 hover:bg-red-50 rounded-lg"
                            >
                              <X className="w-3.5 h-3.5" />
                              Quitar
                            </button>
                          )}
                        </div>
                      </div>

                      <div className="sm:col-span-3">
                        <label className="block text-[11px] font-medium text-[#43426F] mb-1">
                          Si no subís foto, usar:
                        </label>
                        <select
                          value={prodImageKey}
                          onChange={(e) => setProdImageKey(e.target.value as ProductImageKey)}
                          className="w-full px-3 py-2 text-xs border border-[#C4B5FD] rounded-lg bg-[#F7F4FF]"
                        >
                          <option value="none">Tarjeta tipográfica</option>
                          <option value="cat_frutas_verduras">Foto Frutas/Verduras</option>
                          <option value="cat_despensa">Foto Despensa</option>
                          <option value="cat_lacteos_pan">Foto Lácteos/Pan</option>
                        </select>
                      </div>

                      <div className="sm:col-span-3 flex items-end h-full">
                        <button
                          type="submit"
                          disabled={savingProduct}
                          className="w-full py-2.5 px-4 bx-gradient-brand bx-gradient-brand-hover text-white text-sm font-semibold rounded-lg transition-all disabled:opacity-50"
                        >
                          {savingProduct
                            ? 'Guardando...'
                            : editingProductId
                              ? 'Guardar artículo'
                              : '+ Agregar artículo'}
                        </button>
                      </div>
                    </div>
                  </form>
                  {prodFormError && (
                    <p className="text-xs text-red-700 mt-2">{prodFormError}</p>
                  )}
                </div>

                {/* Products Table */}
                <div className="bg-[#F7F4FF] border border-[#D6CCFF] rounded-2xl overflow-hidden shadow-xs">
                  <div className="px-5 py-3.5 border-b border-[#D6CCFF] bg-[#EDE7FF]/70 flex items-center justify-between">
                    <span className="text-xs font-semibold text-[#131642]">
                      Catálogo actual ({selectedStoreProducts.length} artículos)
                    </span>
                  </div>

                  {selectedStoreProducts.length === 0 ? (
                    <div className="p-8 text-center text-sm text-[#5B5988]">
                      Este comercio todavía no tiene artículos cargados. Usá el formulario de arriba para subir fotos, nombres y precios.
                    </div>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left border-collapse">
                        <thead>
                          <tr className="border-b border-[#D6CCFF] text-xs font-semibold text-[#131642]">
                            <th className="py-3 px-4">Artículo</th>
                            <th className="py-3 px-4">Rubro</th>
                            <th className="py-3 px-4">Unidad</th>
                            <th className="py-3 px-4 text-right">Precio</th>
                            <th className="py-3 px-4 text-right">Stock</th>
                            <th className="py-3 px-4 text-right">Acciones</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#E3DBFF] text-sm">
                          {selectedStoreProducts.map((prod) => (
                            <tr key={prod.id} className="hover:bg-[#EDE7FF]/40">
                              <td className="py-3 px-4">
                                <div className="flex items-center gap-3">
                                  <div className="w-10 h-10 rounded-lg border border-[#D6CCFF] bg-[#EDE7FF] overflow-hidden shrink-0 flex items-center justify-center">
                                    {prod.customPhoto ? (
                                      <img
                                        src={prod.customPhoto}
                                        alt={prod.name}
                                        className="w-full h-full object-cover"
                                      />
                                    ) : (
                                      <ImageIcon className="w-4 h-4 text-[#6D5ACD]" />
                                    )}
                                  </div>
                                  <span className="font-medium text-[#131642]">{prod.name}</span>
                                </div>
                              </td>
                              <td className="py-3 px-4 text-xs text-[#5B5988]">
                                {PRODUCT_CATEGORY_LABELS[prod.category]}
                              </td>
                              <td className="py-3 px-4 text-xs text-[#43426F]">
                                {isSoldByWeight(prod, selectedStore.category) ? (
                                  <span className="inline-flex items-center gap-1 font-semibold text-[#2D3282]">
                                    <Scale className="w-3 h-3 text-[#4D7C0F]" />
                                    Por kilo
                                  </span>
                                ) : (
                                  prod.unit
                                )}
                              </td>
                              <td className="py-3 px-4 text-right font-mono tabular-nums text-[#131642]">
                                {formatMoney(prod.price)}
                                {isSoldByWeight(prod, selectedStore.category) && (
                                  <span className="text-[10px] font-sans text-[#5B5988]"> / kg</span>
                                )}
                              </td>
                              <td className="py-3 px-4 text-right">
                                <button
                                  onClick={() => void handleToggleProductStock(prod)}
                                  className={`px-2.5 py-1 rounded text-xs font-semibold border ${
                                    prod.inStock
                                      ? 'bg-[#ECFCCB] text-[#365314] border-[#BEF264]'
                                      : 'bg-red-50 text-red-700 border-red-200'
                                  }`}
                                >
                                  {prod.inStock ? 'En stock' : 'Sin stock'}
                                </button>
                              </td>
                              <td className="py-3 px-4 text-right">
                                <div className="inline-flex items-center gap-1">
                                  <button
                                    onClick={() => startEditProduct(prod)}
                                    aria-label={`Editar ${prod.name}`}
                                    className="p-1.5 text-[#2D3282] hover:text-[#131642] transition-colors"
                                  >
                                    <Edit3 className="w-4 h-4" />
                                  </button>
                                  <button
                                    onClick={() => void handleDeleteProduct(prod.id)}
                                    aria-label={`Eliminar ${prod.name}`}
                                    className="p-1.5 text-slate-400 hover:text-red-700 transition-colors"
                                  >
                                    <Trash2 className="w-4 h-4" />
                                  </button>
                                </div>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              </>
            ) : (
              <div className="bg-[#F7F4FF] border border-[#D6CCFF] rounded-2xl p-12 text-center text-sm text-[#5B5988] shadow-xs">
                Seleccioná un comercio de la lista o agregá uno nuevo para administrar sus productos.
              </div>
            )}
          </div>
        </div>
      )}

      {/* Create / Edit Store Modal */}
      {showStoreModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#131642]/55 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-[#F7F4FF] border border-[#D6CCFF] rounded-2xl max-w-xl w-full max-h-[90vh] overflow-y-auto p-6 sm:p-8 shadow-2xl animate-bx-enter">
            <h2 className="font-display text-xl font-bold text-[#131642] mb-1">
              {editingStoreId ? 'Editar comercio' : 'Agregar nuevo comercio'}
            </h2>
            <p className="text-xs text-[#5B5988] mb-6">
              Cargá los datos públicos del local, la tarifa de envío en moto y el contacto para notificar pedidos.
            </p>

            <form onSubmit={handleSaveStore} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-[#2E2D59] mb-1">
                    Nombre del local
                  </label>
                  <input
                    type="text"
                    required
                    value={storeName}
                    onChange={(e) => setStoreName(e.target.value)}
                    placeholder="Ej. Verdulería Don Mateo"
                    maxLength={BLUEPRINT_LIMITS.NAME_MAX}
                    className="w-full px-3 py-2 text-sm border border-[#C4B5FD] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#84CC16]/25"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#2E2D59] mb-1">
                    Rubro
                  </label>
                  <select
                    value={storeCategory}
                    onChange={(e) => setStoreCategory(e.target.value as StoreCategory)}
                    className="w-full px-3 py-2 text-sm border border-[#C4B5FD] rounded-lg bg-[#F7F4FF]"
                  >
                    {Object.entries(STORE_CATEGORY_LABELS).map(([k, label]) => (
                      <option key={k} value={k}>
                        {label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-[#2E2D59] mb-1">
                  Dirección y zona del local
                </label>
                <input
                  type="text"
                  required
                  value={storeNeighborhood}
                  onChange={(e) => setStoreNeighborhood(e.target.value)}
                  placeholder="Ej. Av. San Martín 420 · Centro"
                  maxLength={BLUEPRINT_LIMITS.NEIGHBORHOOD_MAX}
                  className="w-full px-3 py-2 text-sm border border-[#C4B5FD] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#84CC16]/25"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-[#2E2D59] mb-1">
                  Descripción corta para el cliente
                </label>
                <input
                  type="text"
                  value={storeDescription}
                  onChange={(e) => setStoreDescription(e.target.value)}
                  placeholder="Frutas y verduras frescas del día al mismo precio del local."
                  maxLength={BLUEPRINT_LIMITS.DESCRIPTION_MAX}
                  className="w-full px-3 py-2 text-sm border border-[#C4B5FD] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#84CC16]/25"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-medium text-[#2E2D59] mb-1">
                    Envío en moto ($)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    required
                    value={storeDeliveryFee}
                    onChange={(e) => setStoreDeliveryFee(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono border border-[#C4B5FD] rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#2E2D59] mb-1">
                    Demora estimada (min)
                  </label>
                  <input
                    type="number"
                    min="5"
                    max="180"
                    required
                    value={storeEta}
                    onChange={(e) => setStoreEta(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono border border-[#C4B5FD] rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#2E2D59] mb-1">
                    Portada predeterminada
                  </label>
                  <select
                    value={storeImageKey}
                    onChange={(e) => setStoreImageKey(e.target.value as StoreImageKey)}
                    className="w-full px-3 py-2 text-sm border border-[#C4B5FD] rounded-lg bg-[#F7F4FF]"
                  >
                    <option value="store_verduleria">Verdulería</option>
                    <option value="store_bodega">Bodega / Almacén</option>
                    <option value="cat_frutas_verduras">Frutas y Verduras</option>
                    <option value="cat_despensa">Despensa</option>
                    <option value="cat_lacteos_pan">Lácteos y Pan</option>
                  </select>
                </div>
              </div>

              <div className="flex items-center gap-3 pt-1">
                <div className="w-16 h-12 rounded-lg border border-[#C4B5FD] bg-[#EDE7FF] overflow-hidden flex items-center justify-center shrink-0">
                  {storeCustomPhoto ? (
                    <img
                      src={storeCustomPhoto}
                      alt="Foto del comercio"
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <ImageIcon className="w-5 h-5 text-[#6D5ACD]" />
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <label className="cursor-pointer inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-[#F7F4FF] border border-[#C4B5FD] text-[#131642] rounded-lg hover:bg-[#EDE7FF]">
                    <Camera className="w-3.5 h-3.5 text-[#3730A3]" />
                    <span>{storeCustomPhoto ? 'Cambiar foto del local' : 'Subir foto real del local'}</span>
                    <input
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        void handleStorePhotoUpload(file);
                        e.target.value = '';
                      }}
                    />
                  </label>
                  {storeCustomPhoto && (
                    <button
                      type="button"
                      onClick={() => setStoreCustomPhoto('')}
                      className="text-xs text-red-700 hover:underline"
                    >
                      Quitar foto
                    </button>
                  )}
                </div>
              </div>

              <div className="pt-3 border-t border-[#D6CCFF]">
                <p className="text-xs font-semibold text-[#131642] mb-3">
                  Contacto privado del comercio (para notificaciones de pedidos)
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-medium text-[#2E2D59] mb-1">
                      Nombre del encargado
                    </label>
                    <input
                      type="text"
                      required
                      value={merchantName}
                      onChange={(e) => setMerchantName(e.target.value)}
                      placeholder="Ej. Don Mateo"
                      maxLength={BLUEPRINT_LIMITS.NAME_MAX}
                      className="w-full px-3 py-2 text-sm border border-[#C4B5FD] rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#2E2D59] mb-1">
                      WhatsApp del comercio
                    </label>
                    <input
                      type="tel"
                      required
                      value={merchantPhone}
                      onChange={(e) => setMerchantPhone(e.target.value)}
                      placeholder="+5491155551234"
                      maxLength={BLUEPRINT_LIMITS.PHONE_MAX}
                      className="w-full px-3 py-2 text-sm font-mono border border-[#C4B5FD] rounded-lg"
                    />
                  </div>
                </div>
                <div className="mt-3">
                  <label className="block text-xs font-medium text-[#2E2D59] mb-1">
                    Email Google del encargado (opcional, para abrir Panel Comercio en su teléfono)
                  </label>
                  <input
                    type="email"
                    value={merchantEmail}
                    onChange={(e) => setMerchantEmail(e.target.value)}
                    placeholder="comercio@gmail.com"
                    maxLength={BLUEPRINT_LIMITS.EMAIL_MAX}
                    className="w-full px-3 py-2 text-sm border border-[#C4B5FD] rounded-lg"
                  />
                </div>
              </div>

              {storeFormError && (
                <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg p-3">
                  {storeFormError}
                </p>
              )}

              <div className="pt-4 flex items-center justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setShowStoreModal(false)}
                  className="px-4 py-2 text-sm font-medium text-[#2E2D59] bg-[#F7F4FF] border border-[#C4B5FD] rounded-lg hover:bg-[#EDE7FF]"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={savingStore}
                  className="px-5 py-2 text-sm font-semibold text-white bx-gradient-brand bx-gradient-brand-hover rounded-lg disabled:opacity-50"
                >
                  {savingStore ? 'Guardando...' : editingStoreId ? 'Guardar cambios' : 'Crear comercio'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {receiptLightbox && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#131642]/75 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          onClick={() => setReceiptLightbox(null)}
        >
          <div
            className="relative max-w-lg w-full bg-[#F7F4FF] rounded-2xl p-3 shadow-2xl border border-[#D6CCFF]"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => setReceiptLightbox(null)}
              aria-label="Cerrar comprobante"
              className="absolute top-3 right-3 w-8 h-8 rounded-full bg-[#131642] text-white flex items-center justify-center hover:bg-[#131642]"
            >
              <X className="w-4 h-4" />
            </button>
            <img
              src={receiptLightbox}
              alt="Capture del comprobante del cliente"
              className="w-full max-h-[78vh] object-contain rounded-xl"
            />
          </div>
        </div>
      )}
    </div>
  );
}
