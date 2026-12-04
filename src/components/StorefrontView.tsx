import { useMemo, useState } from 'react';
import {
  ArrowLeft,
  Bike,
  Clock,
  MapPin,
  Minus,
  Plus,
  Search,
  ShoppingCart,
  Store as StoreIcon,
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
import { ProductVisual, StoreCoverImage } from './ProductVisual';

interface StorefrontViewProps {
  stores: Store[];
  products: Product[];
  loading: boolean;
  cart: CartItem[];
  cartStoreId: string | null;
  selectedStoreId: string | null;
  onSelectStore: (storeId: string | null) => void;
  onAddToCart: (product: Product) => void;
  onUpdateQty: (productId: string, delta: number) => void;
  onClearCartAndAdd: (product: Product) => void;
  onOpenCart: () => void;
  onNavigateToFleet: (storeId?: string) => void;
  isAdmin?: boolean;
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

  const selectedStore = useMemo(
    () => stores.find((s) => s.id === selectedStoreId) || null,
    [stores, selectedStoreId],
  );

  const filteredStores = useMemo(() => {
    const q = storeSearch.trim().toLowerCase();
    return stores.filter((store) => {
      if (onlyOpen && !store.isOpen) return false;
      if (storeCategory !== 'all' && store.category !== storeCategory) return false;
      if (!q) return true;
      return (
        store.name.toLowerCase().includes(q) ||
        store.neighborhood.toLowerCase().includes(q) ||
        store.description.toLowerCase().includes(q)
      );
    });
  }, [stores, storeCategory, storeSearch, onlyOpen]);

  const allSelectedStoreProducts = useMemo(() => {
    if (!selectedStore) return [];
    return products.filter((p) => p.storeId === selectedStore.id);
  }, [products, selectedStore]);

  const storeProducts = useMemo(() => {
    if (!selectedStore) return [];
    const q = productSearch.trim().toLowerCase();
    return allSelectedStoreProducts.filter((p) => {
      if (productCategory !== 'all' && p.category !== productCategory) return false;
      if (!q) return true;
      return p.name.toLowerCase().includes(q) || p.unit.toLowerCase().includes(q);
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

  const handleProductAdd = (product: Product) => {
    if (cartStoreId && cartStoreId !== product.storeId && cart.length > 0) {
      setPendingSwitchProduct(product);
      return;
    }
    onAddToCart(product);
  };

  if (selectedStore) {
    const cartCount = cart.reduce((acc, item) => acc + item.quantity, 0);
    const cartSubtotal = cart.reduce((acc, item) => acc + item.product.price * item.quantity, 0);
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
            className="inline-flex items-center gap-2 text-sm font-semibold text-sky-700 hover:text-[#0B2545] transition-colors py-1.5 min-h-[40px]"
          >
            <ArrowLeft className="w-4 h-4" />
            Volver a los locales
          </button>

          <div className="flex items-center gap-2 sm:gap-3">
            {isAdmin && (
              <button
                onClick={() => onNavigateToFleet(selectedStore.id)}
                className="px-3 py-2 text-xs font-semibold bg-white border border-sky-200 text-[#0B2545] rounded-lg hover:bg-sky-50 transition-colors whitespace-nowrap shrink-0 min-h-[40px]"
              >
                + Productos y fotos
              </button>
            )}

            {hasCartInThisStore && (
              <button
                onClick={onOpenCart}
                className="hidden sm:inline-flex items-center gap-2.5 px-4 py-2 bx-gradient-brand bx-gradient-brand-hover text-white text-sm font-semibold rounded-lg shadow-sm shadow-sky-900/15 transition-all whitespace-nowrap shrink-0"
              >
                <ShoppingCart className="w-4 h-4 text-cyan-100" />
                <span>Ver carrito ({cartCount})</span>
                <span className="font-mono tabular-nums text-cyan-100">{formatMoney(cartSubtotal)}</span>
              </button>
            )}
          </div>
        </div>

        {/* Compact Store Header so products appear immediately */}
        <div className="bg-white border border-sky-100 rounded-2xl overflow-hidden shadow-sm shadow-sky-950/5 mb-5 sm:mb-6">
          <div className="h-1 w-full bx-gradient-brand" aria-hidden="true" />
          <div className="p-3.5 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 sm:gap-4">
            <div className="flex items-center gap-3 sm:gap-4 min-w-0">
              <div className="w-16 h-16 sm:w-24 sm:h-24 rounded-xl bg-sky-50 overflow-hidden shrink-0 border border-sky-100">
                <StoreCoverImage
                  imageKey={selectedStore.imageKey}
                  customPhoto={selectedStore.customPhoto}
                  alt={selectedStore.name}
                  className="w-full h-full object-cover"
                />
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 text-[11px] sm:text-xs text-slate-500 mb-0.5 sm:mb-1">
                  <span className="font-semibold text-sky-700">
                    {STORE_CATEGORY_LABELS[selectedStore.category]}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className={selectedStore.isOpen ? 'text-teal-700 font-semibold' : 'text-red-700 font-semibold'}>
                    {selectedStore.isOpen ? 'Abierto' : 'Cerrado'}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="tabular-nums text-slate-600">{allSelectedStoreProducts.length} prod.</span>
                </div>
                <h1 className="font-display text-xl sm:text-3xl font-bold text-[#0B2545] tracking-tight truncate">
                  {selectedStore.name}
                </h1>
                {selectedStore.description && (
                  <p className="text-slate-600 text-xs sm:text-sm mt-0.5 line-clamp-1 sm:line-clamp-2">
                    {selectedStore.description}
                  </p>
                )}
              </div>
            </div>

            <div className="flex flex-wrap sm:flex-col sm:items-end gap-x-4 gap-y-1.5 text-[11px] sm:text-xs text-slate-600 shrink-0 border-t sm:border-t-0 pt-2.5 sm:pt-0 border-sky-100">
              <span className="inline-flex items-center gap-1">
                <MapPin className="w-3.5 h-3.5 text-sky-600" />
                {selectedStore.neighborhood}
              </span>
              <span className="inline-flex items-center gap-1 font-semibold text-[#0B2545]">
                <Bike className="w-3.5 h-3.5 text-teal-600" />
                Envío $1–$3
              </span>
              <span className="inline-flex items-center gap-1">
                <Clock className="w-3.5 h-3.5 text-cyan-600" />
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
                className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50"
              >
                Mantener actual
              </button>
              <button
                onClick={() => {
                  onClearCartAndAdd(pendingSwitchProduct);
                  setPendingSwitchProduct(null);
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
          <div className="flex items-center gap-1 p-1 bg-white border border-sky-100 rounded-xl shadow-2xs overflow-x-auto no-scrollbar snap-x">
            <button
              onClick={() => setProductCategory('all')}
              className={`snap-start px-3 py-2 sm:py-1.5 text-xs font-semibold rounded-lg transition-all whitespace-nowrap shrink-0 min-h-[38px] sm:min-h-0 ${
                productCategory === 'all'
                  ? 'bx-gradient-brand text-white shadow-xs'
                  : 'text-slate-600 hover:text-sky-800 hover:bg-sky-50'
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
                    : 'text-slate-600 hover:text-sky-800 hover:bg-sky-50'
                }`}
              >
                {PRODUCT_CATEGORY_LABELS[cat]}
              </button>
            ))}
          </div>

          <div className="relative w-full md:w-72">
            <Search className="w-4 h-4 text-sky-600 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={productSearch}
              onChange={(e) => setProductSearch(e.target.value)}
              placeholder="Buscar producto en este local..."
              className="w-full pl-9 pr-3 py-2.5 sm:py-2 text-sm bg-white border border-sky-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-cyan-500/25 focus:border-sky-600"
            />
          </div>
        </div>

        {/* Full Product Catalog Grid (compact horizontal cards on phone, 2/3-col grid on tablet/desktop) */}
        {storeProducts.length === 0 ? (
          <div className="bg-white border border-sky-100 rounded-2xl p-10 sm:p-12 text-center shadow-xs">
            <StoreIcon className="w-8 h-8 text-sky-300 mx-auto mb-3" />
            <h3 className="font-display text-base font-semibold text-[#0B2545] mb-1">
              {allSelectedStoreProducts.length === 0
                ? 'Este local todavía no tiene productos cargados'
                : 'No encontramos productos con ese filtro'}
            </h3>
            <p className="text-sm text-slate-500">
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

              return (
                <div
                  key={product.id}
                  className={`group bg-white border rounded-2xl sm:rounded-xl overflow-hidden flex flex-row sm:flex-col justify-between bx-card-dynamic ${
                    qty > 0
                      ? 'border-cyan-500 ring-2 ring-cyan-500/15'
                      : 'border-sky-100 hover:border-cyan-300'
                  }`}
                >
                  <div className="flex flex-row sm:flex-col flex-1 min-w-0">
                    <div className="w-24 h-24 m-3 mr-0 rounded-xl sm:m-0 sm:rounded-none sm:w-full sm:h-auto sm:aspect-[4/3] bg-sky-50 overflow-hidden relative shrink-0 border border-sky-100 sm:border-0">
                      <ProductVisual
                        imageKey={product.imageKey}
                        customPhoto={product.customPhoto}
                        category={product.category}
                        name={product.name}
                        unit={product.unit}
                      />
                    </div>
                    <div className="p-3 sm:p-4 sm:pb-2 flex-1 min-w-0 flex flex-col justify-between">
                      <div>
                        <div className="flex flex-wrap items-center gap-1.5 text-[11px] sm:text-xs text-slate-500 mb-0.5 sm:mb-1">
                          <span className="text-sky-700 font-medium">{PRODUCT_CATEGORY_LABELS[product.category]}</span>
                          <span aria-hidden="true">·</span>
                          <span>{product.unit}</span>
                          {!product.inStock && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="text-red-700 font-semibold">Sin stock</span>
                            </>
                          )}
                        </div>
                        <h3 className="font-display text-[15px] sm:text-base font-bold text-[#0B2545] leading-snug line-clamp-2">
                          {product.name}
                        </h3>
                      </div>

                      {/* Mobile inline price + CTA row */}
                      <div className="flex sm:hidden items-center justify-between gap-2 mt-2.5 pt-2 border-t border-sky-50">
                        <div>
                          <span className="font-mono text-base font-bold text-[#0B2545] tabular-nums block leading-none">
                            {formatMoney(product.price)}
                          </span>
                          {qty > 0 && (
                            <span className="text-[10px] font-mono font-semibold text-teal-700 tabular-nums">
                              Sub: {formatMoney(product.price * qty)}
                            </span>
                          )}
                        </div>

                        {qty > 0 ? (
                          <div className="inline-flex items-center gap-0.5 border border-cyan-300 rounded-lg p-0.5 bg-sky-50">
                            <button
                              onClick={() => onUpdateQty(product.id, -1)}
                              aria-label={`Quitar una unidad de ${product.name}`}
                              className="w-9 h-9 flex items-center justify-center rounded-md text-[#0B2545] hover:bg-white active:scale-95 transition-all"
                            >
                              <Minus className="w-3.5 h-3.5" />
                            </button>
                            <span className="w-6 text-center text-xs font-mono font-bold text-sky-900 tabular-nums">
                              {qty}
                            </span>
                            <button
                              onClick={() => onUpdateQty(product.id, 1)}
                              aria-label={`Sumar una unidad de ${product.name}`}
                              className="w-9 h-9 flex items-center justify-center rounded-md text-[#0B2545] hover:bg-white active:scale-95 transition-all"
                            >
                              <Plus className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        ) : (
                          <button
                            disabled={disabled}
                            onClick={() => handleProductAdd(product)}
                            className="px-3.5 min-h-[38px] text-xs font-semibold rounded-lg transition-all whitespace-nowrap shrink-0 bx-gradient-brand bx-gradient-brand-hover text-white shadow-xs disabled:bg-none disabled:bg-slate-200 disabled:text-slate-500 disabled:cursor-not-allowed active:scale-[0.97]"
                          >
                            {!selectedStore.isOpen
                              ? 'Cerrado'
                              : !product.inStock
                                ? 'Agotado'
                                : '+ Agregar'}
                          </button>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Tablet & Desktop footer row */}
                  <div className="hidden sm:flex p-4 pt-2 items-center justify-between gap-3">
                    <div>
                      <span className="font-mono text-lg font-bold text-[#0B2545] tabular-nums block">
                        {formatMoney(product.price)}
                      </span>
                      {qty > 0 && (
                        <span className="text-[11px] font-mono font-semibold text-teal-700 tabular-nums">
                          Total ({qty}): {formatMoney(product.price * qty)}
                        </span>
                      )}
                    </div>

                    {qty > 0 ? (
                      <div className="inline-flex items-center gap-1 border border-cyan-300 rounded-lg p-1 bg-sky-50">
                        <button
                          onClick={() => onUpdateQty(product.id, -1)}
                          aria-label={`Quitar una unidad de ${product.name}`}
                          className="w-8 h-8 flex items-center justify-center rounded-md text-[#0B2545] hover:bg-white transition-colors"
                        >
                          <Minus className="w-3.5 h-3.5" />
                        </button>
                        <span className="w-7 text-center text-sm font-mono font-bold text-sky-900 tabular-nums">
                          {qty}
                        </span>
                        <button
                          onClick={() => onUpdateQty(product.id, 1)}
                          aria-label={`Sumar una unidad de ${product.name}`}
                          className="w-8 h-8 flex items-center justify-center rounded-md text-[#0B2545] hover:bg-white transition-colors"
                        >
                          <Plus className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ) : (
                      <button
                        disabled={disabled}
                        onClick={() => handleProductAdd(product)}
                        className="px-4 py-2 text-xs font-semibold rounded-lg transition-all whitespace-nowrap shrink-0 bx-gradient-brand bx-gradient-brand-hover text-white shadow-xs disabled:bg-none disabled:bg-slate-200 disabled:text-slate-500 disabled:cursor-not-allowed active:scale-[0.98]"
                      >
                        {!selectedStore.isOpen
                          ? 'Local cerrado'
                          : !product.inStock
                            ? 'Agotado'
                            : '+ Seleccionar'}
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
              className="pointer-events-auto w-full max-w-lg bx-gradient-brand bx-gradient-brand-hover text-white rounded-xl px-4 sm:px-5 py-3 sm:py-3.5 shadow-xl shadow-sky-950/25 border border-cyan-300/30 flex items-center justify-between gap-3 sm:gap-4 transition-all active:scale-[0.99]"
            >
              <div className="flex items-center gap-2.5 sm:gap-3 text-left min-w-0">
                <ShoppingCart className="w-5 h-5 text-cyan-200 shrink-0" />
                <div className="min-w-0">
                  <p className="text-xs font-semibold truncate">
                    {cartCount === 1 ? '1 producto seleccionado' : `${cartCount} productos seleccionados`}
                  </p>
                  <p className="text-[11px] text-sky-100 truncate">
                    {selectedStore.name} · Tocá para pedir
                  </p>
                </div>
              </div>
              <span className="font-mono text-sm font-bold text-cyan-100 tabular-nums shrink-0">
                {formatMoney(cartSubtotal)} →
              </span>
            </button>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="max-w-7xl mx-auto px-3.5 sm:px-6 lg:px-8 py-5 sm:py-8 space-y-8 sm:space-y-12 animate-bx-enter">
      {/* Default Landing View: Locales first & immediately visible */}
      <section id="comercios-disponibles">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-3.5 sm:gap-4 mb-4 sm:mb-5">
          <div>
            <p className="text-[11px] sm:text-xs font-semibold text-teal-700 mb-1">
              Precios reales del local · 0% comisiones · Envío moto $1 – $3
            </p>
            <h1 className="font-display text-2xl sm:text-3xl font-extrabold text-[#0B2545] tracking-tight">
              Locales disponibles
            </h1>
            <p className="text-xs sm:text-sm text-slate-600 mt-1">
              Tocá un comercio para ver sus productos con foto y precio real.
            </p>
          </div>

          <div className="flex items-center gap-2 w-full md:w-auto">
            <div className="relative flex-1 md:w-72">
              <Search className="w-4 h-4 text-sky-600 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={storeSearch}
                onChange={(e) => setStoreSearch(e.target.value)}
                placeholder="Buscar local, comida, bodega..."
                className="w-full pl-9 pr-3 py-2.5 sm:py-2 text-sm bg-white border border-sky-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-cyan-500/25 focus:border-sky-600"
              />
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
          <div className="flex items-center gap-1 p-1 bg-white border border-sky-100 rounded-xl shadow-2xs overflow-x-auto no-scrollbar snap-x w-full sm:w-fit">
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
                    : 'text-slate-600 hover:text-sky-800 hover:bg-sky-50'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="flex items-center justify-between sm:justify-end gap-3 text-xs">
            <span className="text-slate-500 tabular-nums sm:hidden">
              {filteredStores.length} {filteredStores.length === 1 ? 'local' : 'locales'}
            </span>
            <button
              type="button"
              onClick={() => setOnlyOpen((prev) => !prev)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-semibold transition-all whitespace-nowrap shrink-0 min-h-[36px] sm:min-h-0 active:scale-[0.97] ${
                onlyOpen
                  ? 'bg-teal-50 border-teal-300 text-teal-800'
                  : 'bg-white border-sky-100 text-slate-600 hover:border-sky-200 hover:text-[#0B2545]'
              }`}
            >
              <span>{onlyOpen ? 'Mostrando solo abiertos' : 'Solo abiertos'}</span>
            </button>
          </div>
        </div>

        {loading ? (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5 sm:gap-6">
            {[1, 2, 3].map((i) => (
              <div
                key={i}
                className="bg-white border border-sky-100 rounded-2xl overflow-hidden animate-pulse"
              >
                <div className="flex flex-row items-center gap-3 p-3 sm:block sm:p-0">
                  <div className="w-20 h-20 rounded-xl sm:w-full sm:h-auto sm:aspect-[4/3] sm:rounded-none bg-sky-100 shrink-0" />
                  <div className="flex-1 sm:p-5 space-y-2.5">
                    <div className="h-3 w-1/3 bg-sky-100 rounded" />
                    <div className="h-4 w-2/3 bg-sky-100 rounded" />
                    <div className="h-3.5 w-full bg-sky-50 rounded" />
                  </div>
                </div>
              </div>
            ))}
          </div>
        ) : filteredStores.length === 0 ? (
          <div className="bg-white border border-sky-100 rounded-2xl p-8 sm:p-12 text-center shadow-xs">
            <StoreIcon className="w-9 h-9 text-sky-300 mx-auto mb-3" />
            <h3 className="font-display text-lg font-semibold text-[#0B2545] mb-1">
              {stores.length === 0
                ? 'Todavía no hay locales cargados'
                : 'No encontramos locales con esa búsqueda'}
            </h3>
            <p className="text-sm text-slate-600 max-w-md mx-auto mb-5">
              {stores.length === 0
                ? 'Si sos el administrador, ingresá a Flota Moto para agregar tus locales (por ejemplo El Rincón Crujiente) y cargar sus productos.'
                : 'Intentá con otro nombre o limpiá los filtros activos.'}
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
                className="px-4 py-2 bg-sky-50 border border-sky-200 text-sky-800 text-xs font-semibold rounded-lg hover:bg-sky-100 transition-colors"
              >
                Mostrar todos los locales
              </button>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5 sm:gap-6">
            {filteredStores.map((store) => {
              const storeProdCount = products.filter((p) => p.storeId === store.id).length;

              return (
                <button
                  key={store.id}
                  type="button"
                  onClick={() => {
                    setProductCategory('all');
                    setProductSearch('');
                    onSelectStore(store.id);
                  }}
                  className="text-left group bg-white border border-sky-100 hover:border-cyan-400/80 rounded-2xl overflow-hidden flex flex-col justify-between bx-card-dynamic active:scale-[0.99] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500"
                >
                  {/* Phone: compact side thumbnail (80x80). Tablet & Desktop: full 4:3 cover */}
                  <div className="w-full flex flex-row items-center gap-3 p-3 sm:block sm:p-0">
                    <div className="w-20 h-20 rounded-xl sm:w-full sm:h-auto sm:aspect-[4/3] sm:rounded-none bg-sky-50 overflow-hidden shrink-0 border border-sky-100 sm:border-0">
                      <StoreCoverImage
                        imageKey={store.imageKey}
                        customPhoto={store.customPhoto}
                        alt={store.name}
                        className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                      />
                    </div>
                    <div className="flex-1 min-w-0 sm:p-5">
                      <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 text-[11px] sm:text-xs text-slate-500 mb-0.5 sm:mb-1.5">
                        <span className="font-semibold text-sky-700">
                          {STORE_CATEGORY_LABELS[store.category]}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className={store.isOpen ? 'text-teal-700 font-semibold' : 'text-red-700 font-semibold'}>
                          {store.isOpen ? 'Abierto' : 'Cerrado'}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="tabular-nums font-medium text-slate-700">
                          {storeProdCount} prod.
                        </span>
                      </div>

                      <h2 className="font-display text-base sm:text-lg font-bold text-[#0B2545] group-hover:text-sky-700 transition-colors mb-0.5 sm:mb-1 truncate">
                        {store.name}
                      </h2>
                      <p className="text-[11px] sm:text-xs text-slate-500 mb-1 sm:mb-2.5 flex items-center gap-1">
                        <MapPin className="w-3 h-3 sm:w-3.5 sm:h-3.5 text-cyan-600 shrink-0" />
                        <span className="truncate">{store.neighborhood}</span>
                      </p>
                      <p className="text-xs sm:text-sm text-slate-600 line-clamp-1 sm:line-clamp-2 leading-snug sm:leading-relaxed">
                        {store.description}
                      </p>
                    </div>
                  </div>

                  <div className="px-3.5 py-2 sm:px-5 sm:py-3.5 border-t border-sky-100 w-full flex items-center justify-between text-[11px] sm:text-xs bg-sky-50/70">
                    <span className="text-slate-600">
                      Envío moto{' '}
                      <strong className="font-mono tabular-nums text-[#0B2545]">
                        $1 – $3
                      </strong>
                    </span>
                    <span className="font-semibold text-sky-700 group-hover:text-teal-600 transition-colors">
                      Ver productos →
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </section>

      {/* Secondary Informational Banner placed BELOW stores so stores lead by default */}
      <section className="rounded-2xl overflow-hidden border border-sky-200 shadow-lg shadow-sky-950/10 bg-gradient-to-br from-[#0B2545] via-[#0F4C97] to-[#0D9488] text-white">
        <div className="grid grid-cols-1 lg:grid-cols-12 items-stretch">
          <div className="lg:col-span-7 p-5 sm:p-8 flex flex-col justify-center">
            <p className="text-[11px] sm:text-xs font-semibold text-cyan-300 uppercase tracking-wider mb-1.5 sm:mb-2">
              Así funciona BODEGA EXPRESS
            </p>
            <h2 className="font-display text-lg sm:text-2xl font-bold text-white tracking-tight mb-2.5 sm:mb-3">
              El mismo precio del local, sin comisiones ocultas
            </h2>
            <p className="text-sky-100 text-xs sm:text-sm leading-relaxed mb-5 sm:mb-6">
              Elegís tu comida, verduras o bodega al valor exacto del mostrador. Al hacer tu pedido compartís tu sector y chateás en vivo para que te asignemos una tarifa justa en moto de $1, $2 o $3 dólares.
            </p>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-4 border-t border-white/15 text-xs">
              <div>
                <p className="font-mono font-bold text-cyan-300">0% recargo</p>
                <p className="text-sky-100/80 mt-0.5">Precio real de tienda</p>
              </div>
              <div>
                <p className="font-mono font-bold text-white">$1 – $3 envío</p>
                <p className="text-sky-100/80 mt-0.5">Según tu sector</p>
              </div>
              <div>
                <p className="font-mono font-bold text-cyan-300">Chat directo</p>
                <p className="text-sky-100/80 mt-0.5">Referencias en vivo</p>
              </div>
              <div>
                <p className="font-mono font-bold text-white">Pago único</p>
                <p className="text-sky-100/80 mt-0.5">Capture y referencia</p>
              </div>
            </div>
          </div>

          <div className="lg:col-span-5 h-36 sm:h-48 lg:h-auto bg-sky-950/40">
            <img
              src={ASSET_IMAGES.hero_bodega_moto}
              alt="Comercio local con moto de reparto lista para entregar"
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover"
            />
          </div>
        </div>
      </section>
    </div>
  );
}
