import { useMemo, useState } from 'react';
import {
  ArrowLeft,
  Bike,
  Clock,
  MapPin,
  Minus,
  Play,
  Plus,
  Scale,
  Search,
  ShoppingCart,
  Store as StoreIcon,
  X,
  ZoomIn,
} from 'lucide-react';
import {
  ASSET_IMAGES,
  formatMoney,
  PRODUCT_CATEGORY_LABELS,
  STORE_CATEGORY_LABELS,
  type CartItem,
  type Product,
  type ProductCategory,
  type Store,
  type StoreCategory,
} from '../types';
import { productHasVideo } from '../lib/productMedia';
import {
  calculateLinePrice,
  formatWeightKg,
  isSoldByWeight,
  WEIGHT_STEP_KG,
} from '../lib/weightPricing';
import { ProductMediaModal } from './ProductMediaModal';
import { ProductVisual, StoreCoverImage } from './ProductVisual';
import { WeightPickerModal } from './WeightPickerModal';

interface StorefrontViewProps {
  stores: Store[];
  products: Product[];
  loading: boolean;
  cart: CartItem[];
  cartStoreId: string | null;
  selectedStoreId: string | null;
  onSelectStore: (storeId: string | null) => void;
  onAddToCart: (product: Product, qty?: number) => void;
  onSetCartQty: (product: Product, qty: number) => void;
  onUpdateQty: (productId: string, delta: number) => void;
  onClearCartAndAdd: (product: Product, qty?: number) => void;
  onOpenCart: () => void;
  onNavigateToFleet: (storeId?: string) => void;
  isAdmin?: boolean;
}

function normalizeSearch(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

export function StorefrontView({
  stores,
  products,
  loading,
  cart,
  cartStoreId,
  selectedStoreId,
  onSelectStore,
  onAddToCart,
  onSetCartQty,
  onUpdateQty,
  onClearCartAndAdd,
  onOpenCart,
  onNavigateToFleet,
  isAdmin = false,
}: StorefrontViewProps) {
  const [storeSearch, setStoreSearch] = useState('');
  const [storeCategory, setStoreCategory] = useState<'all' | StoreCategory>('all');
  const [onlyOpen, setOnlyOpen] = useState(false);
  const [productSearch, setProductSearch] = useState('');
  const [productCategory, setProductCategory] = useState<'all' | ProductCategory>('all');
  const [pendingSwitchProduct, setPendingSwitchProduct] = useState<Product | null>(null);
  const [pendingSwitchQty, setPendingSwitchQty] = useState<number>(1);
  const [weightPickerTarget, setWeightPickerTarget] = useState<{
    product: Product;
    store: Store;
  } | null>(null);
  const [mediaViewerTarget, setMediaViewerTarget] = useState<{
    product: Product;
    store: Store;
  } | null>(null);

  const selectedStore = useMemo(
    () => stores.find((s) => s.id === selectedStoreId) || null,
    [stores, selectedStoreId],
  );

  const normalizedQuery = useMemo(() => normalizeSearch(storeSearch), [storeSearch]);

  const storesById = useMemo(() => {
    const map = new Map<string, Store>();
    stores.forEach((s) => map.set(s.id, s));
    return map;
  }, [stores]);

  const matchedProducts = useMemo(() => {
    if (!normalizedQuery) return [];
    return products
      .map((product) => ({ product, store: storesById.get(product.storeId) }))
      .filter((entry): entry is { product: Product; store: Store } => {
        if (!entry.store) return false;
        if (onlyOpen && !entry.store.isOpen) return false;
        if (storeCategory !== 'all' && entry.store.category !== storeCategory) return false;
        const catLabel = PRODUCT_CATEGORY_LABELS[entry.product.category] || '';
        const haystack = normalizeSearch(
          `${entry.product.name} ${entry.product.unit} ${catLabel}`,
        );
        return haystack.includes(normalizedQuery);
      });
  }, [products, storesById, normalizedQuery, onlyOpen, storeCategory]);

  const matchingProductsByStore = useMemo(() => {
    const map = new Map<string, Product[]>();
    matchedProducts.forEach(({ product }) => {
      const list = map.get(product.storeId) || [];
      list.push(product);
      map.set(product.storeId, list);
    });
    return map;
  }, [matchedProducts]);

  const filteredStores = useMemo(() => {
    return stores.filter((store) => {
      if (onlyOpen && !store.isOpen) return false;
      if (storeCategory !== 'all' && store.category !== storeCategory) return false;
      if (!normalizedQuery) return true;
      const storeHaystack = normalizeSearch(
        `${store.name} ${store.neighborhood} ${store.description} ${STORE_CATEGORY_LABELS[store.category] || ''}`,
      );
      if (storeHaystack.includes(normalizedQuery)) return true;
      return (matchingProductsByStore.get(store.id)?.length || 0) > 0;
    });
  }, [stores, storeCategory, normalizedQuery, onlyOpen, matchingProductsByStore]);

  const allSelectedStoreProducts = useMemo(() => {
    if (!selectedStore) return [];
    return products.filter((p) => p.storeId === selectedStore.id);
  }, [products, selectedStore]);

  const storeProducts = useMemo(() => {
    if (!selectedStore) return [];
    const q = normalizeSearch(productSearch);
    return allSelectedStoreProducts.filter((p) => {
      if (productCategory !== 'all' && p.category !== productCategory) return false;
      if (!q) return true;
      const catLabel = PRODUCT_CATEGORY_LABELS[p.category] || '';
      return normalizeSearch(`${p.name} ${p.unit} ${catLabel}`).includes(q);
    });
  }, [allSelectedStoreProducts, selectedStore, productCategory, productSearch]);

  const availableCategories = useMemo(() => {
    if (!selectedStore) return [];
    const set = new Set<ProductCategory>();
    allSelectedStoreProducts.forEach((p) => set.add(p.category));
    return Array.from(set);
  }, [allSelectedStoreProducts, selectedStore]);

  const getCartQty = (productId: string): number => {
    return cart.find((item) => item.product.id === productId)?.quantity || 0;
  };

  const handleProductAdd = (product: Product, store?: Store | null, forceQty?: number) => {
    const resolvedStore = store || storesById.get(product.storeId) || null;
    if (forceQty === undefined && isSoldByWeight(product, resolvedStore?.category) && resolvedStore) {
      setWeightPickerTarget({ product, store: resolvedStore });
      return;
    }
    const nextQty = forceQty ?? 1;
    if (cartStoreId && cartStoreId !== product.storeId && cart.length > 0) {
      setPendingSwitchProduct(product);
      setPendingSwitchQty(nextQty);
      return;
    }
    onAddToCart(product, nextQty);
  };

  const handleWeightConfirm = (product: Product, qtyKg: number) => {
    if (cartStoreId && cartStoreId !== product.storeId && cart.length > 0) {
      setPendingSwitchProduct(product);
      setPendingSwitchQty(qtyKg);
      return;
    }
    onSetCartQty(product, qtyKg);
  };

  if (selectedStore) {
    const cartCount = cart.reduce(
      (acc, item) => acc + (Number.isInteger(item.quantity) && item.quantity >= 1 ? item.quantity : 1),
      0,
    );
    const cartSubtotal = Number(
      cart.reduce((acc, item) => acc + calculateLinePrice(item.product.price, item.quantity), 0).toFixed(2),
    );
    const hasCartInThisStore = cartCount > 0 && cartStoreId === selectedStore.id;

    return (
      <div className="max-w-7xl mx-auto px-3.5 sm:px-6 lg:px-8 py-4 sm:py-6 pb-36 md:pb-28 animate-bx-enter">
        {/* Top Bar inside Store */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 sm:gap-3 mb-4">
          <button
            onClick={() => {
              onSelectStore(null);
              setProductSearch('');
              setProductCategory('all');
              setPendingSwitchProduct(null);
            }}
            className="inline-flex items-center gap-2 text-sm font-semibold text-[#2D3282] hover:text-[#131642] transition-colors py-1.5 min-h-[40px]"
          >
            <ArrowLeft className="w-4 h-4" />
            Volver a los locales
          </button>

          <div className="flex items-center gap-2 sm:gap-3">
            {isAdmin && (
              <button
                onClick={() => onNavigateToFleet(selectedStore.id)}
                className="px-3 py-2 text-xs font-semibold bg-[#F7F4FF] border border-[#C4B5FD] text-[#131642] rounded-lg hover:bg-[#EDE7FF] transition-colors whitespace-nowrap shrink-0 min-h-[40px]"
              >
                + Productos y fotos
              </button>
            )}

            {hasCartInThisStore && (
              <button
                onClick={onOpenCart}
                className="hidden sm:inline-flex items-center gap-2.5 px-4 py-2 bx-gradient-brand bx-gradient-brand-hover text-white text-sm font-semibold rounded-lg shadow-sm shadow-[#131642]/15 transition-all whitespace-nowrap shrink-0"
              >
                <ShoppingCart className="w-4 h-4 text-[#C6FF00]" />
                <span>Ver carrito ({cartCount})</span>
                <span className="font-mono tabular-nums text-[#C6FF00]">{formatMoney(cartSubtotal)}</span>
              </button>
            )}
          </div>
        </div>

        {/* Compact Store Header so products appear immediately */}
        <div className="bg-[#F7F4FF] border border-[#D6CCFF] rounded-2xl overflow-hidden shadow-sm shadow-[#131642]/5 mb-5 sm:mb-6">
          <div className="h-[3px] w-full bx-volt-strip" aria-hidden="true" />
          <div className="p-3.5 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 sm:gap-4">
            <div className="flex items-center gap-3 sm:gap-4 min-w-0">
              <div className="w-16 h-16 sm:w-24 sm:h-24 rounded-xl bg-[#EDE7FF] overflow-hidden shrink-0 border border-[#D6CCFF]">
                <StoreCoverImage
                  imageKey={selectedStore.imageKey}
                  customPhoto={selectedStore.customPhoto}
                  alt={selectedStore.name}
                  className="w-full h-full object-cover"
                />
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 text-[11px] sm:text-xs text-[#5B5988] mb-0.5 sm:mb-1">
                  <span className="font-semibold text-[#2D3282]">
                    {STORE_CATEGORY_LABELS[selectedStore.category]}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className={selectedStore.isOpen ? 'text-[#3F6212] font-semibold' : 'text-red-700 font-semibold'}>
                    {selectedStore.isOpen ? 'Abierto' : 'Cerrado'}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="tabular-nums text-[#43426F]">{allSelectedStoreProducts.length} prod.</span>
                </div>
                <h1 className="font-display text-xl sm:text-3xl font-bold text-[#131642] tracking-tight truncate">
                  {selectedStore.name}
                </h1>
                {selectedStore.description && (
                  <p className="text-[#43426F] text-xs sm:text-sm mt-0.5 line-clamp-1 sm:line-clamp-2">
                    {selectedStore.description}
                  </p>
                )}
              </div>
            </div>

            <div className="flex flex-wrap sm:flex-col sm:items-end gap-x-4 gap-y-1.5 text-[11px] sm:text-xs text-[#43426F] shrink-0 border-t sm:border-t-0 pt-2.5 sm:pt-0 border-[#D6CCFF]">
              <span className="inline-flex items-center gap-1">
                <MapPin className="w-3.5 h-3.5 text-[#3730A3]" />
                {selectedStore.neighborhood}
              </span>
              <span className="inline-flex items-center gap-1 font-semibold text-[#131642]">
                <Bike className="w-3.5 h-3.5 text-[#4D7C0F]" />
                Envío $1–$5
              </span>
              <span className="inline-flex items-center gap-1">
                <Clock className="w-3.5 h-3.5 text-[#4D7C0F]" />
                {selectedStore.etaMinutes} min
              </span>
            </div>
          </div>
        </div>

        {/* Cart Switch Confirmation Banner (No window.confirm) */}
        {pendingSwitchProduct && (
          <div className="mb-6 bg-amber-50 border border-amber-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-4">
            <div className="text-sm text-amber-900">
              <strong className="font-semibold">Tenés productos de otro comercio en tu carrito.</strong>{' '}
              Cada moto retira de un comercio por pedido para llegar más rápido. ¿Querés vaciar el carrito actual y agregar{' '}
              <span className="font-medium">{pendingSwitchProduct.name}</span>?
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                onClick={() => setPendingSwitchProduct(null)}
                className="px-3 py-1.5 text-xs font-medium text-[#2E2D59] bg-[#F7F4FF] border border-[#C9BDFF] rounded-lg hover:bg-[#EDE7FF]"
              >
                Mantener actual
              </button>
              <button
                type="button"
                onClick={() => {
                  onClearCartAndAdd(pendingSwitchProduct, pendingSwitchQty);
                  setPendingSwitchProduct(null);
                  setPendingSwitchQty(1);
                }}
                className="px-3 py-1.5 text-xs font-semibold text-white bx-gradient-brand rounded-lg hover:opacity-95"
              >
                Iniciar pedido aquí
              </button>
            </div>
          </div>
        )}

        {/* Filter & Search Toolbar */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 sm:gap-4 mb-5 sm:mb-6">
          <div className="flex items-center gap-1 p-1 bg-[#F7F4FF] border border-[#D6CCFF] rounded-xl shadow-2xs overflow-x-auto no-scrollbar snap-x">
            <button
              onClick={() => setProductCategory('all')}
              className={`snap-start px-3 py-2 sm:py-1.5 text-xs font-semibold rounded-lg transition-all whitespace-nowrap shrink-0 min-h-[38px] sm:min-h-0 ${
                productCategory === 'all'
                  ? 'bx-gradient-brand text-white shadow-xs'
                  : 'text-[#43426F] hover:text-[#1E225B] hover:bg-[#EDE7FF]'
              }`}
            >
              Todos ({allSelectedStoreProducts.length})
            </button>
            {availableCategories.map((cat) => (
              <button
                key={cat}
                onClick={() => setProductCategory(cat)}
                className={`snap-start px-3 py-2 sm:py-1.5 text-xs font-semibold rounded-lg transition-all whitespace-nowrap shrink-0 min-h-[38px] sm:min-h-0 ${
                  productCategory === cat
                    ? 'bx-gradient-brand text-white shadow-xs'
                    : 'text-[#43426F] hover:text-[#1E225B] hover:bg-[#EDE7FF]'
                }`}
              >
                {PRODUCT_CATEGORY_LABELS[cat]}
              </button>
            ))}
          </div>

          <div className="relative w-full md:w-72">
            <Search className="w-4 h-4 text-[#3730A3] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={productSearch}
              onChange={(e) => setProductSearch(e.target.value)}
              placeholder="Buscar producto en este local..."
              className="w-full pl-9 pr-3 py-2.5 sm:py-2 text-sm bg-[#F7F4FF] border border-[#C4B5FD] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#84CC16]/25 focus:border-[#2D3282]"
            />
          </div>
        </div>

        {/* Full Product Catalog Grid (compact horizontal cards on phone, 2/3-col grid on tablet/desktop) */}
        {storeProducts.length === 0 ? (
          <div className="bg-[#F7F4FF] border border-[#D6CCFF] rounded-2xl p-10 sm:p-12 text-center shadow-xs">
            <StoreIcon className="w-8 h-8 text-[#8B7CE8] mx-auto mb-3" />
            <h3 className="font-display text-base font-semibold text-[#131642] mb-1">
              {allSelectedStoreProducts.length === 0
                ? 'Este local todavía no tiene productos cargados'
                : 'No encontramos productos con ese filtro'}
            </h3>
            <p className="text-sm text-[#5B5988]">
              {allSelectedStoreProducts.length === 0
                ? 'Cuando el administrador cargue los productos con foto y precio aparecerán todos aquí.'
                : 'Probá limpiando el buscador o seleccionando "Todos".'}
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 sm:gap-5">
            {storeProducts.map((product) => {
              const qty = getCartQty(product.id);
              const disabled = !product.inStock || !selectedStore.isOpen;
              const byWeight = isSoldByWeight(product, selectedStore.category);
              const step = byWeight ? WEIGHT_STEP_KG : 1;

              return (
                <div
                  key={product.id}
                  className={`group bg-[#F7F4FF] border rounded-2xl sm:rounded-xl overflow-hidden flex flex-row sm:flex-col justify-between bx-card-dynamic ${
                    qty > 0
                      ? 'border-[#84CC16] ring-2 ring-[#84CC16]/15'
                      : 'border-[#D6CCFF] hover:border-[#A78BFA]'
                  }`}
                >
                  <div className="flex flex-row sm:flex-col flex-1 min-w-0">
                    <button
                      type="button"
                      onClick={() => setMediaViewerTarget({ product, store: selectedStore })}
                      aria-label={`Ver foto ampliada de ${product.name}`}
                      className="w-24 h-24 m-3 mr-0 rounded-xl sm:m-0 sm:rounded-none sm:w-full sm:h-auto sm:aspect-[4/3] bg-[#EDE7FF] overflow-hidden relative shrink-0 border border-[#D6CCFF] sm:border-0 text-left group/photo cursor-zoom-in focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#84CC16]"
                    >
                      <ProductVisual
                        imageKey={product.imageKey}
                        customPhoto={product.customPhoto}
                        category={product.category}
                        name={product.name}
                        unit={product.unit}
                      />
                      <span className="absolute bottom-1.5 right-1.5 inline-flex items-center gap-1 px-1.5 py-1 rounded-lg bg-[#131642]/75 text-[#C6FF00] text-[10px] font-bold backdrop-blur-xs shadow-sm transition-transform duration-200 group-hover/photo:scale-105">
                        {productHasVideo(product) ? (
                          <>
                            <Play className="w-3 h-3 fill-current" />
                            <span className="hidden sm:inline">Video</span>
                          </>
                        ) : (
                          <ZoomIn className="w-3 h-3" />
                        )}
                      </span>
                    </button>
                    <div className="p-3 sm:p-4 sm:pb-2 flex-1 min-w-0 flex flex-col justify-between">
                      <div>
                        <div className="flex flex-wrap items-center gap-1.5 text-[11px] sm:text-xs text-[#5B5988] mb-0.5 sm:mb-1">
                          <span className="text-[#2D3282] font-medium">{PRODUCT_CATEGORY_LABELS[product.category]}</span>
                          <span aria-hidden="true">·</span>
                          <span>{byWeight ? 'Por kilo (¼, ½, 1 kg...)' : product.unit}</span>
                          {!product.inStock && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="text-red-700 font-semibold">Sin stock</span>
                            </>
                          )}
                        </div>
                        <h3 className="font-display text-[15px] sm:text-base font-bold text-[#131642] leading-snug line-clamp-2">
                          {product.name}
                        </h3>
                      </div>

                      {/* Mobile inline price + CTA row */}
                      <div className="flex sm:hidden items-center justify-between gap-2 mt-2.5 pt-2 border-t border-[#E3DBFF]">
                        <div>
                          <span className="font-mono text-base font-bold text-[#131642] tabular-nums block leading-none">
                            {formatMoney(product.price)}
                            {byWeight && (
                              <span className="text-[11px] font-sans font-semibold text-[#5B5988]"> / kg</span>
                            )}
                          </span>
                          {qty > 0 && (
                            <span className="text-[10px] font-mono font-semibold text-[#3F6212] tabular-nums">
                              Sub: {formatMoney(calculateLinePrice(product.price, qty))}
                            </span>
                          )}
                        </div>

                        {qty > 0 ? (
                          <div className="inline-flex items-center gap-0.5 border border-[#A78BFA] rounded-lg p-0.5 bg-[#EDE7FF]">
                            <button
                              type="button"
                              onClick={() => onUpdateQty(product.id, -step)}
                              aria-label={`Quitar de ${product.name}`}
                              className="w-9 h-9 flex items-center justify-center rounded-md text-[#131642] hover:bg-[#F7F4FF] active:scale-95 transition-all"
                            >
                              <Minus className="w-3.5 h-3.5" />
                            </button>
                            {byWeight ? (
                              <button
                                type="button"
                                onClick={() => setWeightPickerTarget({ product, store: selectedStore })}
                                className="min-w-[3.1rem] px-1 text-center text-[11px] font-mono font-bold text-[#131642] tabular-nums hover:text-[#2D3282]"
                              >
                                {formatWeightKg(qty)}
                              </button>
                            ) : (
                              <span className="w-6 text-center text-xs font-mono font-bold text-[#131642] tabular-nums">
                                {qty}
                              </span>
                            )}
                            <button
                              type="button"
                              onClick={() => onUpdateQty(product.id, step)}
                              aria-label={`Sumar a ${product.name}`}
                              className="w-9 h-9 flex items-center justify-center rounded-md text-[#131642] hover:bg-[#F7F4FF] active:scale-95 transition-all"
                            >
                              <Plus className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            disabled={disabled}
                            onClick={() => handleProductAdd(product, selectedStore)}
                            className="inline-flex items-center gap-1 px-3.5 min-h-[38px] text-xs font-semibold rounded-lg transition-all whitespace-nowrap shrink-0 bx-gradient-brand bx-gradient-brand-hover text-white shadow-xs disabled:bg-none disabled:bg-slate-200 disabled:text-[#5B5988] disabled:cursor-not-allowed active:scale-[0.97]"
                          >
                            {!selectedStore.isOpen ? (
                              'Cerrado'
                            ) : !product.inStock ? (
                              'Agotado'
                            ) : byWeight ? (
                              <>
                                <Scale className="w-3.5 h-3.5 text-[#C6FF00]" />
                                Elegir peso
                              </>
                            ) : (
                              '+ Agregar'
                            )}
                          </button>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Tablet & Desktop footer row */}
                  <div className="hidden sm:flex p-4 pt-2 items-center justify-between gap-3">
                    <div>
                      <span className="font-mono text-lg font-bold text-[#131642] tabular-nums block">
                        {formatMoney(product.price)}
                        {byWeight && (
                          <span className="text-xs font-sans font-semibold text-[#5B5988]"> / kg</span>
                        )}
                      </span>
                      {qty > 0 && (
                        <span className="text-[11px] font-mono font-semibold text-[#3F6212] tabular-nums">
                          Total ({byWeight ? formatWeightKg(qty) : qty}): {formatMoney(calculateLinePrice(product.price, qty))}
                        </span>
                      )}
                    </div>

                    {qty > 0 ? (
                      <div className="inline-flex items-center gap-1 border border-[#A78BFA] rounded-lg p-1 bg-[#EDE7FF]">
                        <button
                          type="button"
                          onClick={() => onUpdateQty(product.id, -step)}
                          aria-label={`Quitar de ${product.name}`}
                          className="w-8 h-8 flex items-center justify-center rounded-md text-[#131642] hover:bg-[#F7F4FF] transition-colors"
                        >
                          <Minus className="w-3.5 h-3.5" />
                        </button>
                        {byWeight ? (
                          <button
                            type="button"
                            onClick={() => setWeightPickerTarget({ product, store: selectedStore })}
                            title="Cambiar peso exacto"
                            className="min-w-[3.4rem] px-1.5 text-center text-xs font-mono font-bold text-[#131642] tabular-nums hover:text-[#2D3282]"
                          >
                            {formatWeightKg(qty)}
                          </button>
                        ) : (
                          <span className="w-7 text-center text-sm font-mono font-bold text-[#131642] tabular-nums">
                            {qty}
                          </span>
                        )}
                        <button
                          type="button"
                          onClick={() => onUpdateQty(product.id, step)}
                          aria-label={`Sumar a ${product.name}`}
                          className="w-8 h-8 flex items-center justify-center rounded-md text-[#131642] hover:bg-[#F7F4FF] transition-colors"
                        >
                          <Plus className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        disabled={disabled}
                        onClick={() => handleProductAdd(product, selectedStore)}
                        className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg transition-all whitespace-nowrap shrink-0 bx-gradient-brand bx-gradient-brand-hover text-white shadow-xs disabled:bg-none disabled:bg-slate-200 disabled:text-[#5B5988] disabled:cursor-not-allowed active:scale-[0.98]"
                      >
                        {!selectedStore.isOpen ? (
                          'Local cerrado'
                        ) : !product.inStock ? (
                          'Agotado'
                        ) : byWeight ? (
                          <>
                            <Scale className="w-3.5 h-3.5 text-[#C6FF00]" />
                            Elegir peso
                          </>
                        ) : (
                          '+ Seleccionar'
                        )}
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* Sticky Bottom Cart Bar positioned above mobile bottom nav */}
        {hasCartInThisStore && (
          <div className="fixed bottom-[68px] md:bottom-4 left-3.5 right-3.5 sm:left-4 sm:right-4 z-30 flex justify-center pointer-events-none animate-bx-enter">
            <button
              type="button"
              onClick={onOpenCart}
              className="pointer-events-auto w-full max-w-lg bx-gradient-brand bx-gradient-brand-hover text-white rounded-xl px-4 sm:px-5 py-3 sm:py-3.5 shadow-xl shadow-[#131642]/25 border border-[#A78BFA]/30 flex items-center justify-between gap-3 sm:gap-4 transition-all active:scale-[0.99]"
            >
              <div className="flex items-center gap-2.5 sm:gap-3 text-left min-w-0">
                <ShoppingCart className="w-5 h-5 text-[#C6FF00] shrink-0" />
                <div className="min-w-0">
                  <p className="text-xs font-semibold truncate">
                    {cartCount === 1 ? '1 producto seleccionado' : `${cartCount} productos seleccionados`}
                  </p>
                  <p className="text-[11px] text-[#DDD6FE] truncate">
                    {selectedStore.name} · Tocá para pedir
                  </p>
                </div>
              </div>
              <span className="font-mono text-sm font-bold text-[#C6FF00] tabular-nums shrink-0">
                {formatMoney(cartSubtotal)} →
              </span>
            </button>
          </div>
        )}

        <WeightPickerModal
          product={weightPickerTarget?.product || null}
          store={weightPickerTarget?.store || null}
          initialQty={weightPickerTarget ? getCartQty(weightPickerTarget.product.id) : 0}
          onClose={() => setWeightPickerTarget(null)}
          onConfirm={handleWeightConfirm}
          onRemove={() => {
            if (weightPickerTarget) onSetCartQty(weightPickerTarget.product, 0);
          }}
        />

        <ProductMediaModal
          product={mediaViewerTarget?.product || null}
          store={mediaViewerTarget?.store || null}
          cartQty={mediaViewerTarget ? getCartQty(mediaViewerTarget.product.id) : 0}
          onClose={() => setMediaViewerTarget(null)}
          onAdd={(prod, st) => handleProductAdd(prod, st)}
        />
      </div>
    );
  }

  return (
    <div className="max-w-7xl mx-auto px-3.5 sm:px-6 lg:px-8 py-5 sm:py-8 space-y-8 sm:space-y-12 animate-bx-enter">
      {/* Default Landing View: Locales first & immediately visible */}
      <section id="comercios-disponibles">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-3.5 sm:gap-4 mb-4 sm:mb-5">
          <div>
            <p className="text-[11px] sm:text-xs font-semibold text-[#3F6212] mb-1">
              Precios reales del local · 0% comisiones · Envío moto $1 – $5
            </p>
            <h1 className="font-display text-2xl sm:text-3xl font-extrabold text-[#131642] tracking-tight">
              Locales disponibles
            </h1>
            <p className="text-xs sm:text-sm text-[#43426F] mt-1">
              Buscá un local o escribí un artículo para ver exactamente dónde lo venden.
            </p>
          </div>

          <div className="flex items-center gap-2 w-full md:w-auto">
            <div className="relative flex-1 md:w-80">
              <Search className="w-4 h-4 text-[#3730A3] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={storeSearch}
                onChange={(e) => setStoreSearch(e.target.value)}
                placeholder="Buscar local o artículo (ej: arroz, pollo)..."
                aria-label="Buscar locales o artículos"
                className="w-full pl-9 pr-9 py-2.5 sm:py-2 text-sm bg-[#F7F4FF] border border-[#C4B5FD] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#84CC16]/25 focus:border-[#2D3282]"
              />
              {storeSearch && (
                <button
                  type="button"
                  onClick={() => setStoreSearch('')}
                  aria-label="Limpiar búsqueda"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded-md text-[#5B5988] hover:text-[#131642] hover:bg-[#DDD5FF]"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
            {isAdmin && (
              <button
                type="button"
                onClick={() => onNavigateToFleet()}
                className="px-3.5 py-2.5 sm:py-2 text-xs font-semibold bx-gradient-brand bx-gradient-brand-hover text-white rounded-xl shadow-xs transition-all whitespace-nowrap shrink-0"
              >
                + Agregar local
              </button>
            )}
          </div>
        </div>

        {/* Dynamic Touch Filter Controls for Phone, Tablet & Desktop */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 mb-5 sm:mb-6">
          <div className="flex items-center gap-1 p-1 bg-[#F7F4FF] border border-[#D6CCFF] rounded-xl shadow-2xs overflow-x-auto no-scrollbar snap-x w-full sm:w-fit">
            {(
              [
                { id: 'all', label: 'Todos' },
                { id: 'comida_rapida', label: 'Comida Rápida' },
                { id: 'verduleria', label: 'Verdulerías' },
                { id: 'bodega', label: 'Bodegas' },
                { id: 'minimarket', label: 'Minimarkets' },
                { id: 'panaderia', label: 'Panaderías' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                onClick={() => setStoreCategory(tab.id)}
                className={`snap-start px-3.5 py-2 sm:py-1.5 text-xs font-semibold rounded-lg transition-all whitespace-nowrap shrink-0 min-h-[38px] sm:min-h-0 active:scale-[0.97] ${
                  storeCategory === tab.id
                    ? 'bx-gradient-brand text-white shadow-xs'
                    : 'text-[#43426F] hover:text-[#1E225B] hover:bg-[#EDE7FF]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="flex items-center justify-between sm:justify-end gap-3 text-xs">
            <span className="text-[#5B5988] tabular-nums sm:hidden">
              {filteredStores.length} {filteredStores.length === 1 ? 'local' : 'locales'}
            </span>
            <button
              type="button"
              onClick={() => setOnlyOpen((prev) => !prev)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-semibold transition-all whitespace-nowrap shrink-0 min-h-[36px] sm:min-h-0 active:scale-[0.97] ${
                onlyOpen
                  ? 'bg-[#ECFCCB] border-[#A3E635] text-[#365314]'
                  : 'bg-[#F7F4FF] border-[#D6CCFF] text-[#43426F] hover:border-[#C4B5FD] hover:text-[#131642]'
              }`}
            >
              <span>{onlyOpen ? 'Mostrando solo abiertos' : 'Solo abiertos'}</span>
            </button>
          </div>
        </div>

        {/* Cart Switch Confirmation Banner when adding from global search */}
        {pendingSwitchProduct && (
          <div className="mb-5 bg-amber-50 border border-amber-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-4">
            <div className="text-sm text-amber-900">
              <strong className="font-semibold">Tenés productos de otro comercio en tu carrito.</strong>{' '}
              Cada moto retira de un comercio por pedido. ¿Querés vaciar el carrito actual y agregar{' '}
              <span className="font-medium">{pendingSwitchProduct.name}</span>?
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setPendingSwitchProduct(null)}
                className="px-3 py-1.5 text-xs font-medium text-[#2E2D59] bg-[#F7F4FF] border border-[#C9BDFF] rounded-lg hover:bg-[#E2DAFF]"
              >
                Mantener actual
              </button>
              <button
                type="button"
                onClick={() => {
                  onClearCartAndAdd(pendingSwitchProduct, pendingSwitchQty);
                  setPendingSwitchProduct(null);
                  setPendingSwitchQty(1);
                }}
                className="px-3 py-1.5 text-xs font-semibold text-white bx-gradient-brand rounded-lg hover:opacity-95"
              >
                Iniciar pedido aquí
              </button>
            </div>
          </div>
        )}

        {/* Global Article Search Results */}
        {normalizedQuery && matchedProducts.length > 0 && (
          <div className="mb-6 sm:mb-8">
            <div className="flex items-center justify-between gap-2 mb-3">
              <h2 className="font-display text-base sm:text-lg font-bold text-[#131642]">
                Artículos encontrados ({matchedProducts.length})
              </h2>
              <span className="text-[11px] sm:text-xs font-medium text-[#43426F]">
                Para &ldquo;{storeSearch.trim()}&rdquo;
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
              {matchedProducts.slice(0, 12).map(({ product, store }) => {
                const qty = getCartQty(product.id);
                const disabled = !product.inStock || !store.isOpen;
                const byWeight = isSoldByWeight(product, store.category);
                const step = byWeight ? WEIGHT_STEP_KG : 1;

                return (
                  <div
                    key={product.id}
                    className={`bg-[#F7F4FF] border rounded-2xl p-3 flex gap-3 bx-card-dynamic ${
                      qty > 0
                        ? 'border-[#84CC16] ring-2 ring-[#84CC16]/20'
                        : 'border-[#D6CCFF] hover:border-[#6D5ACD]'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => setMediaViewerTarget({ product, store })}
                      aria-label={`Ver foto ampliada de ${product.name}`}
                      className="relative w-20 h-20 rounded-xl bg-[#EDE7FF] overflow-hidden shrink-0 border border-[#D6CCFF] cursor-zoom-in group/photo"
                    >
                      <ProductVisual
                        imageKey={product.imageKey}
                        customPhoto={product.customPhoto}
                        category={product.category}
                        name={product.name}
                        unit={product.unit}
                      />
                      <span className="absolute bottom-1 right-1 w-5 h-5 rounded-md bg-[#131642]/75 text-[#C6FF00] flex items-center justify-center shadow-xs">
                        {productHasVideo(product) ? (
                          <Play className="w-2.5 h-2.5 fill-current" />
                        ) : (
                          <ZoomIn className="w-2.5 h-2.5" />
                        )}
                      </span>
                    </button>

                    <div className="flex-1 min-w-0 flex flex-col justify-between">
                      <div>
                        <h3 className="font-display text-sm font-bold text-[#131642] leading-snug truncate">
                          {product.name}
                        </h3>
                        <p className="text-[11px] text-[#5B5988] truncate">
                          {byWeight ? 'Por kilo (¼, ½, 1 kg...)' : product.unit}
                          {!product.inStock && (
                            <span className="text-red-700 font-semibold"> · Sin stock</span>
                          )}
                        </p>
                        <button
                          type="button"
                          onClick={() => {
                            setProductCategory('all');
                            setProductSearch(storeSearch.trim());
                            onSelectStore(store.id);
                          }}
                          className="mt-1 inline-flex items-center gap-1 text-[11px] font-semibold text-[#2D3282] hover:text-[#3F6212] transition-colors max-w-full"
                        >
                          <StoreIcon className="w-3 h-3 shrink-0 text-[#4D7C0F]" />
                          <span className="truncate">{store.name}</span>
                          <span className={`shrink-0 ${store.isOpen ? 'text-[#3F6212]' : 'text-red-700'}`}>
                            · {store.isOpen ? 'Abierto' : 'Cerrado'}
                          </span>
                        </button>
                      </div>

                      <div className="mt-2 pt-2 border-t border-[#E3DBFF] flex items-center justify-between gap-2">
                        <span className="font-mono text-sm font-bold text-[#131642] tabular-nums">
                          {formatMoney(product.price)}
                          {byWeight && (
                            <span className="text-[10px] font-sans font-semibold text-[#5B5988]"> / kg</span>
                          )}
                        </span>

                        {qty > 0 ? (
                          <div className="inline-flex items-center gap-0.5 border border-[#A78BFA] rounded-lg p-0.5 bg-[#EDE7FF]">
                            <button
                              type="button"
                              onClick={() => onUpdateQty(product.id, -step)}
                              aria-label={`Quitar de ${product.name}`}
                              className="w-7 h-7 flex items-center justify-center rounded-md text-[#131642] hover:bg-[#F7F4FF]"
                            >
                              <Minus className="w-3.5 h-3.5" />
                            </button>
                            {byWeight ? (
                              <button
                                type="button"
                                onClick={() => setWeightPickerTarget({ product, store })}
                                className="min-w-[2.9rem] px-1 text-center text-[10px] font-mono font-bold text-[#131642] tabular-nums"
                              >
                                {formatWeightKg(qty)}
                              </button>
                            ) : (
                              <span className="w-5 text-center text-xs font-mono font-bold text-[#131642] tabular-nums">
                                {qty}
                              </span>
                            )}
                            <button
                              type="button"
                              onClick={() => onUpdateQty(product.id, step)}
                              aria-label={`Sumar a ${product.name}`}
                              className="w-7 h-7 flex items-center justify-center rounded-md text-[#131642] hover:bg-[#F7F4FF]"
                            >
                              <Plus className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            disabled={disabled}
                            onClick={() => handleProductAdd(product, store)}
                            className="inline-flex items-center gap-1 px-3 py-1.5 text-[11px] font-semibold rounded-lg bx-gradient-brand bx-gradient-brand-hover text-white disabled:bg-none disabled:bg-slate-200 disabled:text-[#5B5988] disabled:cursor-not-allowed whitespace-nowrap shrink-0"
                          >
                            {!store.isOpen ? (
                              'Cerrado'
                            ) : !product.inStock ? (
                              'Agotado'
                            ) : byWeight ? (
                              <>
                                <Scale className="w-3 h-3 text-[#C6FF00]" />
                                Peso
                              </>
                            ) : (
                              '+ Agregar'
                            )}
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
            {matchedProducts.length > 12 && (
              <p className="text-[11px] text-[#5B5988] mt-2">
                Mostrando los primeros 12 artículos. Tocá un local abajo para ver todo su catálogo.
              </p>
            )}
          </div>
        )}

        {normalizedQuery && filteredStores.length > 0 && (
          <h2 className="font-display text-base sm:text-lg font-bold text-[#131642] mb-3">
            Locales que coinciden o venden &ldquo;{storeSearch.trim()}&rdquo; ({filteredStores.length})
          </h2>
        )}

        {loading ? (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5 sm:gap-6">
            {[1, 2, 3].map((i) => (
              <div
                key={i}
                className="bg-[#F7F4FF] border border-[#D6CCFF] rounded-2xl overflow-hidden animate-pulse"
              >
                <div className="flex flex-row items-center gap-3 p-3 sm:block sm:p-0">
                  <div className="w-20 h-20 rounded-xl sm:w-full sm:h-auto sm:aspect-[4/3] sm:rounded-none bg-[#DDD5FF] shrink-0" />
                  <div className="flex-1 sm:p-5 space-y-2.5">
                    <div className="h-3 w-1/3 bg-[#DDD5FF] rounded" />
                    <div className="h-4 w-2/3 bg-[#DDD5FF] rounded" />
                    <div className="h-3.5 w-full bg-[#EDE7FF] rounded" />
                  </div>
                </div>
              </div>
            ))}
          </div>
        ) : filteredStores.length === 0 ? (
          <div className="bg-[#F7F4FF] border border-[#D6CCFF] rounded-2xl p-8 sm:p-12 text-center shadow-xs">
            <StoreIcon className="w-9 h-9 text-[#8B7CE8] mx-auto mb-3" />
            <h3 className="font-display text-lg font-semibold text-[#131642] mb-1">
              {stores.length === 0
                ? 'Todavía no hay locales cargados'
                : 'No encontramos locales ni artículos con esa búsqueda'}
            </h3>
            <p className="text-sm text-[#43426F] max-w-md mx-auto mb-5">
              {stores.length === 0
                ? 'Si sos el administrador, ingresá a Flota Moto para agregar tus locales (por ejemplo El Rincón Crujiente) y cargar sus productos.'
                : 'Intentá con otro nombre de local o artículo, o limpiá los filtros activos.'}
            </p>
            {stores.length === 0 ? (
              <button
                onClick={() => onNavigateToFleet()}
                className="px-4 py-2 bx-gradient-brand bx-gradient-brand-hover text-white text-sm font-semibold rounded-lg transition-all"
              >
                Ir a Flota Moto para cargar locales
              </button>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setStoreSearch('');
                  setStoreCategory('all');
                  setOnlyOpen(false);
                }}
                className="px-4 py-2 bg-[#EDE7FF] border border-[#C4B5FD] text-[#1E225B] text-xs font-semibold rounded-lg hover:bg-[#DDD5FF] transition-colors"
              >
                Mostrar todos los locales
              </button>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5 sm:gap-6">
            {filteredStores.map((store) => {
              const storeProdCount = products.filter((p) => p.storeId === store.id).length;
              const matchedStoreItems = normalizedQuery
                ? matchingProductsByStore.get(store.id) || []
                : [];

              return (
                <button
                  key={store.id}
                  type="button"
                  onClick={() => {
                    setProductCategory('all');
                    setProductSearch(matchedStoreItems.length > 0 ? storeSearch.trim() : '');
                    onSelectStore(store.id);
                  }}
                  className="text-left group bg-[#F7F4FF] border border-[#D6CCFF] hover:border-[#6D5ACD]/80 rounded-2xl overflow-hidden flex flex-col justify-between bx-card-dynamic active:scale-[0.99] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#84CC16]"
                >
                  {/* Phone: compact side thumbnail (80x80). Tablet & Desktop: full 4:3 cover */}
                  <div className="w-full flex flex-row items-center gap-3 p-3 sm:block sm:p-0">
                    <div className="w-20 h-20 rounded-xl sm:w-full sm:h-auto sm:aspect-[4/3] sm:rounded-none bg-[#EDE7FF] overflow-hidden shrink-0 border border-[#D6CCFF] sm:border-0">
                      <StoreCoverImage
                        imageKey={store.imageKey}
                        customPhoto={store.customPhoto}
                        alt={store.name}
                        className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                      />
                    </div>
                    <div className="flex-1 min-w-0 sm:p-5">
                      <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 text-[11px] sm:text-xs text-[#5B5988] mb-0.5 sm:mb-1.5">
                        <span className="font-semibold text-[#2D3282]">
                          {STORE_CATEGORY_LABELS[store.category]}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className={store.isOpen ? 'text-[#3F6212] font-semibold' : 'text-red-700 font-semibold'}>
                          {store.isOpen ? 'Abierto' : 'Cerrado'}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="tabular-nums font-medium text-[#2E2D59]">
                          {storeProdCount} prod.
                        </span>
                      </div>

                      <h2 className="font-display text-base sm:text-lg font-bold text-[#131642] group-hover:text-[#2D3282] transition-colors mb-0.5 sm:mb-1 truncate">
                        {store.name}
                      </h2>
                      <p className="text-[11px] sm:text-xs text-[#5B5988] mb-1 sm:mb-2.5 flex items-center gap-1">
                        <MapPin className="w-3 h-3 sm:w-3.5 sm:h-3.5 text-[#4D7C0F] shrink-0" />
                        <span className="truncate">{store.neighborhood}</span>
                      </p>
                      {matchedStoreItems.length > 0 ? (
                        <p className="text-xs font-semibold text-[#365314] line-clamp-1 sm:line-clamp-2 leading-snug">
                          Vende: {matchedStoreItems.slice(0, 3).map((p) => p.name).join(', ')}
                          {matchedStoreItems.length > 3 ? ` +${matchedStoreItems.length - 3}` : ''}
                        </p>
                      ) : (
                        <p className="text-xs sm:text-sm text-[#43426F] line-clamp-1 sm:line-clamp-2 leading-snug sm:leading-relaxed">
                          {store.description}
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="px-3.5 py-2 sm:px-5 sm:py-3.5 border-t border-[#D6CCFF] w-full flex items-center justify-between text-[11px] sm:text-xs bg-[#EDE7FF]/70">
                    <span className="text-[#43426F]">
                      Envío moto{' '}
                      <strong className="font-mono tabular-nums text-[#131642]">
                        $1 – $5
                      </strong>
                    </span>
                    <span className="font-semibold text-[#2D3282] group-hover:text-[#4D7C0F] transition-colors">
                      {matchedStoreItems.length > 0 ? 'Ver coincidencia →' : 'Ver productos →'}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </section>

      {/* Secondary Informational Banner placed BELOW stores so stores lead by default */}
      <section className="rounded-2xl overflow-hidden border border-[#2D3282] shadow-xl shadow-[#131642]/20 bg-gradient-to-br from-[#131642] via-[#1F246B] to-[#3B2FA3] text-white">
        <div className="h-[3px] w-full bx-volt-strip" aria-hidden="true" />
        <div className="grid grid-cols-1 lg:grid-cols-12 items-stretch">
          <div className="lg:col-span-7 p-5 sm:p-8 flex flex-col justify-center">
            <p className="text-[11px] sm:text-xs font-semibold text-[#C6FF00] uppercase tracking-wider mb-1.5 sm:mb-2">
              Así funciona BODEGA EXPRESS
            </p>
            <h2 className="font-display text-lg sm:text-2xl font-bold text-white tracking-tight mb-2.5 sm:mb-3">
              El mismo precio del local, sin comisiones ocultas
            </h2>
            <p className="text-[#DDD6FE] text-xs sm:text-sm leading-relaxed mb-5 sm:mb-6">
              Elegís tu comida, verduras o bodega al valor exacto del mostrador. Al hacer tu pedido compartís tu sector y chateás en vivo para que te asignemos una tarifa justa en moto de $1, $2, $3 o $5 dólares.
            </p>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-4 border-t border-white/15 text-xs">
              <div>
                <p className="font-mono font-bold text-[#C6FF00]">0% recargo</p>
                <p className="text-[#DDD6FE]/80 mt-0.5">Precio real de tienda</p>
              </div>
              <div>
                <p className="font-mono font-bold text-white">$1 – $5 envío</p>
                <p className="text-[#DDD6FE]/80 mt-0.5">Según tu sector</p>
              </div>
              <div>
                <p className="font-mono font-bold text-[#C6FF00]">Chat directo</p>
                <p className="text-[#DDD6FE]/80 mt-0.5">Referencias en vivo</p>
              </div>
              <div>
                <p className="font-mono font-bold text-white">Pago único</p>
                <p className="text-[#DDD6FE]/80 mt-0.5">Capture y referencia</p>
              </div>
            </div>
          </div>

          <div className="lg:col-span-5 h-36 sm:h-48 lg:h-auto bg-[#131642]/40">
            <img
              src={ASSET_IMAGES.hero_bodega_moto}
              alt="Comercio local con moto de reparto lista para entregar"
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover"
            />
          </div>
        </div>
      </section>

      <WeightPickerModal
        product={weightPickerTarget?.product || null}
        store={weightPickerTarget?.store || null}
        initialQty={weightPickerTarget ? getCartQty(weightPickerTarget.product.id) : 0}
        onClose={() => setWeightPickerTarget(null)}
        onConfirm={handleWeightConfirm}
        onRemove={() => {
          if (weightPickerTarget) onSetCartQty(weightPickerTarget.product, 0);
        }}
      />

      <ProductMediaModal
        product={mediaViewerTarget?.product || null}
        store={mediaViewerTarget?.store || null}
        cartQty={mediaViewerTarget ? getCartQty(mediaViewerTarget.product.id) : 0}
        onClose={() => setMediaViewerTarget(null)}
        onAdd={(prod, st) => handleProductAdd(prod, st)}
      />
    </div>
  );
}
