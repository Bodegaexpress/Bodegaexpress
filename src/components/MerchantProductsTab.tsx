import { useMemo, useState, type FormEvent } from 'react';
import { type User } from 'firebase/auth';
import { doc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import {
  Camera,
  Edit3,
  Image as ImageIcon,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { formatBs, useBcvRate } from '../lib/bcvRate';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { compressImageFileToDataUrl } from '../lib/imageUpload';
import {
  BLUEPRINT_LIMITS,
  formatMoney,
  PRODUCT_CATEGORY_LABELS,
  sanitizeText,
  type Product,
  type ProductCategory,
  type ProductImageKey,
  type Store,
} from '../types';
import { ProductVisual } from './ProductVisual';

interface MerchantProductsTabProps {
  store: Store;
  products: Product[];
  user: User;
}

const DEFAULT_CATEGORY_BY_STORE: Record<Store['category'], ProductCategory> = {
  verduleria: 'frutas_verduras',
  bodega: 'despensa',
  minimarket: 'despensa',
  panaderia: 'panaderia',
  carniceria: 'despensa',
  comida_rapida: 'comida_rapida',
};

const QUICK_UNITS = ['1 kg', 'Unidad', 'Litro', 'Paquete', 'Combo', '½ kg', 'Docena'];

export function MerchantProductsTab({ store, products, user }: MerchantProductsTabProps) {
  const { bcvRate } = useBcvRate();
  const [search, setSearch] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [editingProductId, setEditingProductId] = useState<string | null>(null);

  const [name, setName] = useState('');
  const [category, setCategory] = useState<ProductCategory>(
    DEFAULT_CATEGORY_BY_STORE[store.category] || 'despensa',
  );
  const [unit, setUnit] = useState('Unidad');
  const [price, setPrice] = useState('');
  const [imageKey, setImageKey] = useState<ProductImageKey>('none');
  const [customPhoto, setCustomPhoto] = useState('');
  const [inStock, setInStock] = useState(true);

  const [processingPhoto, setProcessingPhoto] = useState(false);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');
  const [actionError, setActionError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return products;
    return products.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        p.unit.toLowerCase().includes(q) ||
        PRODUCT_CATEGORY_LABELS[p.category].toLowerCase().includes(q),
    );
  }, [products, search]);

  const parsedPricePreview = useMemo(() => {
    const num = Number(price.replace(',', '.'));
    return Number.isFinite(num) && num > 0 ? num : null;
  }, [price]);

  const resetForm = () => {
    setEditingProductId(null);
    setName('');
    setCategory(DEFAULT_CATEGORY_BY_STORE[store.category] || 'despensa');
    setUnit(store.category === 'verduleria' ? '1 kg' : 'Unidad');
    setPrice('');
    setImageKey('none');
    setCustomPhoto('');
    setInStock(true);
    setFormError('');
  };

  const openNewProductForm = () => {
    setSuccessMsg('');
    setActionError('');
    resetForm();
    setShowForm(true);
  };

  const openEditProductForm = (product: Product) => {
    setSuccessMsg('');
    setActionError('');
    setEditingProductId(product.id);
    setName(product.name);
    setCategory(product.category);
    setUnit(product.unit);
    setPrice(String(product.price));
    setImageKey(product.imageKey);
    setCustomPhoto(product.customPhoto || '');
    setInStock(product.inStock);
    setFormError('');
    setShowForm(true);
  };

  const handlePhotoSelected = async (file?: File | null) => {
    if (!file) return;
    setFormError('');
    setProcessingPhoto(true);
    try {
      const compressed = await compressImageFileToDataUrl(file);
      setCustomPhoto(compressed);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'No se pudo cargar la foto.');
    } finally {
      setProcessingPhoto(false);
    }
  };

  const handleSaveProduct = async (e: FormEvent) => {
    e.preventDefault();
    setFormError('');
    setSuccessMsg('');

    const cleanName = sanitizeText(name, BLUEPRINT_LIMITS.NAME_MAX);
    const cleanUnit = sanitizeText(unit, BLUEPRINT_LIMITS.UNIT_MAX);
    const cleanPrice = Number(price.replace(',', '.'));

    if (cleanName.length < BLUEPRINT_LIMITS.NAME_MIN) {
      setFormError('Escribí el nombre del artículo (mínimo 2 caracteres).');
      return;
    }
    if (!cleanUnit) {
      setFormError('Indicá la presentación (ej. 1 kg, Unidad, Litro).');
      return;
    }
    if (!Number.isFinite(cleanPrice) || cleanPrice <= 0 || cleanPrice > 1000000) {
      setFormError('Ingresá un precio válido mayor a $0.');
      return;
    }

    setSaving(true);
    try {
      const roundedPrice = Number(cleanPrice.toFixed(2));
      if (editingProductId) {
        await updateDoc(doc(db, 'products', editingProductId), {
          name: cleanName,
          category,
          unit: cleanUnit,
          price: roundedPrice,
          imageKey,
          customPhoto,
          inStock,
          updatedAt: serverTimestamp(),
        });
        setSuccessMsg(`Se actualizó "${cleanName}" (${formatMoney(roundedPrice)}).`);
      } else {
        const newId = `prod_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
        await setDoc(doc(db, 'products', newId), {
          storeId: store.id,
          name: cleanName,
          category,
          unit: cleanUnit,
          price: roundedPrice,
          imageKey,
          customPhoto,
          inStock,
          isActive: true,
          ownerId: user.uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        setSuccessMsg(`Se agregó "${cleanName}" a ${store.name}.`);
      }
      resetForm();
      setShowForm(false);
    } catch (err) {
      try {
        handleFirestoreError(
          err,
          editingProductId ? OperationType.UPDATE : OperationType.CREATE,
          editingProductId ? `products/${editingProductId}` : 'products',
        );
      } catch {
        // Logged above
      }
      setFormError(
        'No se pudo guardar el artículo. Verificá tu conexión y que las reglas de Firebase estén publicadas.',
      );
    } finally {
      setSaving(false);
    }
  };

  const handleToggleStock = async (product: Product) => {
    setActionError('');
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
      setActionError('No se pudo cambiar la disponibilidad del artículo.');
    }
  };

  const handleRemoveProduct = async (product: Product) => {
    setActionError('');
    try {
      await updateDoc(doc(db, 'products', product.id), {
        isActive: false,
        inStock: false,
        updatedAt: serverTimestamp(),
      });
      setConfirmDeleteId(null);
      setSuccessMsg(`Se quitó "${product.name}" de tu catálogo.`);
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.UPDATE, `products/${product.id}`);
      } catch {
        // Logged above
      }
      setActionError(
        'No se pudo eliminar el artículo. Verificá que las reglas de Firebase estén actualizadas.',
      );
    }
  };

  return (
    <div className="space-y-5">
      {/* Toolbar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="relative flex-1 max-w-sm">
          <Search className="w-4 h-4 text-[#5B5988] absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={`Buscar en ${store.name}...`}
            className="w-full pl-9 pr-3 py-2 text-sm bg-[#F7F4FF] border border-[#C4B5FD] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#84CC16]/25 focus:border-[#2D3282]"
          />
        </div>

        <button
          type="button"
          onClick={openNewProductForm}
          className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 bx-gradient-brand bx-gradient-brand-hover text-white text-xs font-extrabold rounded-xl shadow-xs transition-all whitespace-nowrap shrink-0"
        >
          <Plus className="w-4 h-4 text-[#C6FF00]" />
          Agregar artículo
        </button>
      </div>

      {successMsg && (
        <p className="text-xs text-[#1A2E05] bg-[#ECFCCB] border border-[#BEF264] rounded-xl px-4 py-2.5 font-medium">
          {successMsg}
        </p>
      )}
      {actionError && (
        <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-xl px-4 py-2.5">
          {actionError}
        </p>
      )}

      {/* Add / Edit Product Form */}
      {showForm && (
        <form
          onSubmit={handleSaveProduct}
          className="bg-[#F7F4FF] border-2 border-[#A78BFA] rounded-2xl p-5 sm:p-6 shadow-sm space-y-4 animate-bx-enter"
        >
          <div className="flex items-center justify-between gap-2 pb-3 border-b border-[#D6CCFF]">
            <div>
              <h2 className="font-display text-base font-bold text-[#131642]">
                {editingProductId ? 'Editar artículo de mi local' : 'Nuevo artículo para mi local'}
              </h2>
              <p className="text-xs text-[#5B5988]">
                Los cambios aparecen al instante para todos los clientes de {store.name}.
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setShowForm(false);
                resetForm();
              }}
              aria-label="Cerrar formulario"
              className="p-1.5 rounded-lg text-[#5B5988] hover:bg-[#EDE7FF] hover:text-[#131642]"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-12 gap-4">
            {/* Photo Column */}
            <div className="md:col-span-4 space-y-2.5">
              <div className="aspect-square max-w-[200px] mx-auto md:mx-0 w-full rounded-xl overflow-hidden border border-[#C4B5FD] bg-[#EDE7FF] flex items-center justify-center">
                <ProductVisual
                  imageKey={imageKey}
                  customPhoto={customPhoto}
                  category={category}
                  name={name || 'Vista previa del producto'}
                  unit={unit || 'Unidad'}
                />
              </div>

              <div className="flex flex-wrap gap-2">
                <label className="cursor-pointer inline-flex items-center gap-1.5 px-3 py-2 text-xs font-bold bg-[#131642] text-[#C6FF00] rounded-lg hover:bg-[#1E225B] transition-colors">
                  <Camera className="w-3.5 h-3.5" />
                  <span>{processingPhoto ? 'Cargando...' : 'Tomar foto'}</span>
                  <input
                    type="file"
                    accept="image/*"
                    capture="environment"
                    className="hidden"
                    disabled={processingPhoto}
                    onChange={(e) => {
                      void handlePhotoSelected(e.target.files?.[0]);
                      e.target.value = '';
                    }}
                  />
                </label>

                <label className="cursor-pointer inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold bg-white border border-[#C4B5FD] text-[#131642] rounded-lg hover:bg-[#EDE7FF] transition-colors">
                  <ImageIcon className="w-3.5 h-3.5 text-[#3730A3]" />
                  <span>Galería</span>
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
                    disabled={processingPhoto}
                    onChange={(e) => {
                      void handlePhotoSelected(e.target.files?.[0]);
                      e.target.value = '';
                    }}
                  />
                </label>

                {customPhoto && (
                  <button
                    type="button"
                    onClick={() => setCustomPhoto('')}
                    className="text-xs font-semibold text-red-700 hover:underline px-1"
                  >
                    Quitar foto
                  </button>
                )}
              </div>
            </div>

            {/* Fields Column */}
            <div className="md:col-span-8 space-y-3.5">
              <div>
                <label className="block text-xs font-semibold text-[#131642] mb-1">
                  Nombre del artículo
                </label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  maxLength={BLUEPRINT_LIMITS.NAME_MAX}
                  placeholder="Ej. Harina P.A.N., Queso llanero, Tomate..."
                  className="w-full px-3 py-2 text-sm bg-white border border-[#C4B5FD] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#84CC16]/25 focus:border-[#2D3282]"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-xs font-semibold text-[#131642] mb-1">
                    Precio en dólares ($ USD)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0.01"
                    required
                    value={price}
                    onChange={(e) => setPrice(e.target.value)}
                    placeholder="Ej. 2.50"
                    className="w-full px-3 py-2 text-sm font-mono bg-white border border-[#C4B5FD] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#84CC16]/25 focus:border-[#2D3282]"
                  />
                  {parsedPricePreview !== null && bcvRate && (
                    <p className="text-[11px] font-mono text-[#3F6212] mt-1">
                      ≈ {formatBs(parsedPricePreview, bcvRate)} (tasa BCV del día)
                    </p>
                  )}
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#131642] mb-1">
                    Categoría
                  </label>
                  <select
                    value={category}
                    onChange={(e) => setCategory(e.target.value as ProductCategory)}
                    className="w-full px-3 py-2 text-sm bg-white border border-[#C4B5FD] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#84CC16]/25"
                  >
                    {(Object.keys(PRODUCT_CATEGORY_LABELS) as ProductCategory[]).map((cat) => (
                      <option key={cat} value={cat}>
                        {PRODUCT_CATEGORY_LABELS[cat]}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#131642] mb-1">
                  Presentación / Unidad
                </label>
                <input
                  type="text"
                  required
                  value={unit}
                  onChange={(e) => setUnit(e.target.value)}
                  maxLength={BLUEPRINT_LIMITS.UNIT_MAX}
                  placeholder="Ej. 1 kg, Unidad, Litro..."
                  className="w-full px-3 py-2 text-sm bg-white border border-[#C4B5FD] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#84CC16]/25 focus:border-[#2D3282]"
                />
                <div className="flex flex-wrap gap-1.5 mt-1.5">
                  {QUICK_UNITS.map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setUnit(preset)}
                      className={`px-2 py-0.5 rounded text-[11px] font-medium border transition-colors ${
                        unit === preset
                          ? 'bg-[#131642] text-[#C6FF00] border-[#131642]'
                          : 'bg-white text-[#43426F] border-[#C4B5FD] hover:bg-[#EDE7FF]'
                      }`}
                    >
                      {preset}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-4 pt-1">
                <label className="inline-flex items-center gap-2 text-xs font-semibold text-[#131642] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={inStock}
                    onChange={(e) => setInStock(e.target.checked)}
                    className="w-4 h-4 accent-[#4D7C0F] rounded"
                  />
                  Disponible para la venta (en stock)
                </label>

                {!customPhoto && (
                  <div className="flex items-center gap-2 text-xs">
                    <span className="text-[#5B5988]">Icono si no subís foto:</span>
                    <select
                      value={imageKey}
                      onChange={(e) => setImageKey(e.target.value as ProductImageKey)}
                      className="px-2 py-1 text-xs bg-white border border-[#C4B5FD] rounded-md"
                    >
                      <option value="none">Ninguno</option>
                      <option value="cat_frutas_verduras">Frutas / Verduras</option>
                      <option value="cat_despensa">Despensa</option>
                      <option value="cat_lacteos_pan">Lácteos / Pan</option>
                    </select>
                  </div>
                )}
              </div>
            </div>
          </div>

          {formError && (
            <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg p-2.5">
              {formError}
            </p>
          )}

          <div className="pt-3 border-t border-[#D6CCFF] flex flex-wrap items-center justify-end gap-2.5">
            <button
              type="button"
              onClick={() => {
                setShowForm(false);
                resetForm();
              }}
              className="px-4 py-2 text-xs font-semibold bg-white border border-[#C4B5FD] text-[#2E2D59] rounded-lg hover:bg-[#EDE7FF]"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={saving || processingPhoto}
              className="px-5 py-2 text-xs font-extrabold text-white bx-gradient-brand bx-gradient-brand-hover rounded-lg disabled:opacity-50"
            >
              {saving
                ? 'Guardando...'
                : editingProductId
                  ? 'Guardar cambios'
                  : 'Publicar artículo'}
            </button>
          </div>
        </form>
      )}

      {/* Product List */}
      {filteredProducts.length === 0 ? (
        <div className="bg-[#F7F4FF] border border-[#D6CCFF] rounded-2xl p-10 text-center space-y-2">
          <ImageIcon className="w-9 h-9 text-[#8B7CE8] mx-auto" />
          <p className="font-semibold text-[#131642]">
            {products.length === 0
              ? `Todavía no hay artículos cargados en ${store.name}`
              : 'No encontramos artículos con esa búsqueda'}
          </p>
          <p className="text-xs text-[#5B5988]">
            {products.length === 0
              ? 'Tocá "Agregar artículo" para subir tu primer producto con foto y precio desde tu teléfono.'
              : 'Probá con otro nombre o limpiá el buscador.'}
          </p>
        </div>
      ) : (
        <div className="bg-[#F7F4FF] border border-[#D6CCFF] rounded-2xl overflow-hidden shadow-xs divide-y divide-[#E3DBFF]">
          {filteredProducts.map((product) => {
            const isConfirming = confirmDeleteId === product.id;
            return (
              <div
                key={product.id}
                className="p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-[#EDE7FF]/40 transition-colors"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-14 h-14 rounded-xl overflow-hidden border border-[#C4B5FD] bg-[#EDE7FF] shrink-0">
                    <ProductVisual
                      imageKey={product.imageKey}
                      customPhoto={product.customPhoto}
                      category={product.category}
                      name={product.name}
                      unit={product.unit}
                      compact
                    />
                  </div>
                  <div className="min-w-0">
                    <p className="font-semibold text-sm text-[#131642] truncate">
                      {product.name}
                    </p>
                    <p className="text-xs text-[#5B5988]">
                      {PRODUCT_CATEGORY_LABELS[product.category]} · {product.unit}
                    </p>
                    <p className="font-mono text-sm font-bold text-[#131642] tabular-nums mt-0.5">
                      {formatMoney(product.price)}
                      {bcvRate && (
                        <span className="text-[11px] font-medium text-[#3F6212] ml-2">
                          ({formatBs(product.price, bcvRate)})
                        </span>
                      )}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => void handleToggleStock(product)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
                      product.inStock
                        ? 'bg-[#ECFCCB] text-[#365314] border-[#BEF264] hover:bg-[#D9F99D]'
                        : 'bg-red-50 text-red-700 border-red-200 hover:bg-red-100'
                    }`}
                  >
                    {product.inStock ? 'En stock' : 'Sin stock'}
                  </button>

                  <button
                    type="button"
                    onClick={() => openEditProductForm(product)}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-semibold bg-white border border-[#C4B5FD] text-[#131642] hover:bg-[#EDE7FF] transition-colors"
                  >
                    <Edit3 className="w-3.5 h-3.5 text-[#3730A3]" />
                    Editar
                  </button>

                  {isConfirming ? (
                    <div className="inline-flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => void handleRemoveProduct(product)}
                        className="px-2.5 py-1.5 text-xs font-bold bg-red-600 text-white rounded-lg hover:bg-red-700"
                      >
                        Sí, quitar
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(null)}
                        className="px-2.5 py-1.5 text-xs font-semibold bg-[#EDE7FF] text-[#131642] rounded-lg"
                      >
                        No
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(product.id)}
                      aria-label={`Quitar ${product.name}`}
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
  );
}
