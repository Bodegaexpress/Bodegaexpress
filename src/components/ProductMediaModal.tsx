import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent, type TouchEvent as ReactTouchEvent } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Play,
  RotateCcw,
  Scale,
  ShoppingCart,
  Store as StoreIcon,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { formatBcvRate, formatBs, useBcvRate } from '../lib/bcvRate';
import { buildProductMediaSlides } from '../lib/productMedia';
import { formatWeightKg, isSoldByWeight } from '../lib/weightPricing';
import {
  formatMoney,
  PRODUCT_CATEGORY_LABELS,
  type Product,
  type Store,
} from '../types';
import { ProductVisual } from './ProductVisual';

interface ProductMediaModalProps {
  product: Product | null;
  store: Store | null;
  cartQty: number;
  onClose: () => void;
  onAdd: (product: Product, store: Store | null) => void;
}

const MIN_ZOOM = 1;
const MAX_ZOOM = 3;
const ZOOM_STEP = 0.5;

export function ProductMediaModal({
  product,
  store,
  cartQty,
  onClose,
  onAdd,
}: ProductMediaModalProps) {
  const { bcvRate } = useBcvRate();
  const [slideIndex, setSlideIndex] = useState(0);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [isDragging, setIsDragging] = useState(false);
  const dragStartRef = useRef<{ x: number; y: number; panX: number; panY: number } | null>(null);
  const swipeStartXRef = useRef<number | null>(null);
  const swipeStartYRef = useRef<number | null>(null);

  const slides = useMemo(() => (product ? buildProductMediaSlides(product) : []), [product]);
  const totalSlides = Math.max(1, slides.length);
  const currentSlide = slides[slideIndex] || null;

  // Reset state whenever a new product opens
  useEffect(() => {
    setSlideIndex(0);
    setZoom(1);
    setPan({ x: 0, y: 0 });
    setIsDragging(false);
  }, [product?.id]);

  // Reset zoom/pan when switching slides
  useEffect(() => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
    setIsDragging(false);
  }, [slideIndex]);

  // Keyboard navigation & Escape close
  useEffect(() => {
    if (!product) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      } else if (e.key === 'ArrowRight' && slides.length > 1) {
        setSlideIndex((prev) => (prev + 1) % slides.length);
      } else if (e.key === 'ArrowLeft' && slides.length > 1) {
        setSlideIndex((prev) => (prev - 1 + slides.length) % slides.length);
      } else if ((e.key === '+' || e.key === '=') && currentSlide?.kind === 'image') {
        setZoom((z) => Math.min(MAX_ZOOM, Number((z + ZOOM_STEP).toFixed(2))));
      } else if (e.key === '-' && currentSlide?.kind === 'image') {
        setZoom((z) => {
          const next = Math.max(MIN_ZOOM, Number((z - ZOOM_STEP).toFixed(2)));
          if (next === 1) setPan({ x: 0, y: 0 });
          return next;
        });
      }
    };
    window.addEventListener('keydown', handleKey);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', handleKey);
      document.body.style.overflow = prevOverflow;
    };
  }, [product, slides.length, currentSlide?.kind, onClose]);

  if (!product) return null;

  const byWeight = isSoldByWeight(product, store?.category);
  const canAdd = product.inStock && (store ? store.isOpen : true);
  const isImageSlide = currentSlide?.kind === 'image';

  const handlePrev = () => {
    if (slides.length <= 1) return;
    setSlideIndex((prev) => (prev - 1 + slides.length) % slides.length);
  };

  const handleNext = () => {
    if (slides.length <= 1) return;
    setSlideIndex((prev) => (prev + 1) % slides.length);
  };

  const handleZoomIn = () => {
    setZoom((z) => Math.min(MAX_ZOOM, Number((z + ZOOM_STEP).toFixed(2))));
  };

  const handleZoomOut = () => {
    setZoom((z) => {
      const next = Math.max(MIN_ZOOM, Number((z - ZOOM_STEP).toFixed(2)));
      if (next === 1) setPan({ x: 0, y: 0 });
      return next;
    });
  };

  const handleResetZoom = () => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
  };

  const handleToggleDoubleZoom = () => {
    if (!isImageSlide) return;
    if (zoom > 1) {
      handleResetZoom();
    } else {
      setZoom(2);
    }
  };

  const handlePointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (zoom <= 1) return;
    dragStartRef.current = {
      x: e.clientX,
      y: e.clientY,
      panX: pan.x,
      panY: pan.y,
    };
    setIsDragging(true);
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!dragStartRef.current || zoom <= 1) return;
    const dx = e.clientX - dragStartRef.current.x;
    const dy = e.clientY - dragStartRef.current.y;
    const limit = 220 * (zoom - 1);
    setPan({
      x: Math.max(-limit, Math.min(limit, dragStartRef.current.panX + dx)),
      y: Math.max(-limit, Math.min(limit, dragStartRef.current.panY + dy)),
    });
  };

  const handlePointerUp = () => {
    dragStartRef.current = null;
    setIsDragging(false);
  };

  const handleTouchStart = (e: ReactTouchEvent<HTMLDivElement>) => {
    if (e.touches.length !== 1 || zoom > 1) return;
    swipeStartXRef.current = e.touches[0].clientX;
    swipeStartYRef.current = e.touches[0].clientY;
  };

  const handleTouchEnd = (e: ReactTouchEvent<HTMLDivElement>) => {
    if (swipeStartXRef.current === null || swipeStartYRef.current === null || zoom > 1) return;
    const endX = e.changedTouches[0]?.clientX ?? swipeStartXRef.current;
    const endY = e.changedTouches[0]?.clientY ?? swipeStartYRef.current;
    const dx = endX - swipeStartXRef.current;
    const dy = endY - swipeStartYRef.current;
    swipeStartXRef.current = null;
    swipeStartYRef.current = null;

    if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.4 && slides.length > 1) {
      if (dx < 0) handleNext();
      else handlePrev();
    } else if (dy > 95 && Math.abs(dy) > Math.abs(dx) * 1.5) {
      // Swipe down to close like a story
      onClose();
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-[#0B0D29]/95 backdrop-blur-md flex flex-col justify-between text-white animate-bx-enter"
      role="dialog"
      aria-modal="true"
      aria-label={`Vista detallada de ${product.name}`}
      onClick={onClose}
    >
      {/* Top Story Progress Bars & Header */}
      <div
        className="w-full max-w-2xl mx-auto px-4 pt-3 sm:pt-5 pb-2 space-y-2.5 shrink-0"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Story Segments */}
        {totalSlides > 1 && (
          <div className="flex items-center gap-1.5" aria-label="Progreso de galería">
            {slides.map((s, idx) => (
              <button
                key={s.id}
                type="button"
                onClick={() => setSlideIndex(idx)}
                aria-label={`Ver ${s.label}`}
                className="flex-1 h-1.5 rounded-full overflow-hidden bg-white/25 transition-colors hover:bg-white/40"
              >
                <span
                  className={`block h-full rounded-full transition-all duration-300 ${
                    idx <= slideIndex ? 'bg-[#C6FF00] w-full' : 'w-0'
                  }`}
                />
              </button>
            ))}
          </div>
        )}

        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-[#D6CEFF]">
              {store && (
                <span className="inline-flex items-center gap-1 font-semibold text-[#C6FF00]">
                  <StoreIcon className="w-3 h-3" />
                  {store.name}
                </span>
              )}
              {store && <span aria-hidden="true">·</span>}
              <span>{PRODUCT_CATEGORY_LABELS[product.category]}</span>
              {slides.length > 1 && currentSlide && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="inline-flex items-center gap-1 font-semibold text-white">
                    {currentSlide.kind !== 'image' && <Play className="w-2.5 h-2.5 fill-current" />}
                    {currentSlide.label} ({slideIndex + 1}/{slides.length})
                  </span>
                </>
              )}
            </div>
            <h2 className="font-display text-base sm:text-lg font-extrabold text-white truncate">
              {product.name}
            </h2>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar vista de producto"
            className="w-10 h-10 rounded-full bg-white/15 hover:bg-white/25 border border-white/20 flex items-center justify-center text-white shrink-0 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
      </div>

      {/* Center Media Stage (Zoomable Photo or Story Video) */}
      <div
        className="relative flex-1 flex items-center justify-center px-3 sm:px-6 overflow-hidden select-none"
        onClick={(e) => e.stopPropagation()}
        onTouchStart={handleTouchStart}
        onTouchEnd={handleTouchEnd}
      >
        {/* Left/Right Slide Arrows */}
        {slides.length > 1 && (
          <>
            <button
              type="button"
              onClick={handlePrev}
              aria-label="Anterior"
              className="absolute left-3 sm:left-6 z-20 w-10 h-10 rounded-full bg-[#131642]/80 hover:bg-[#131642] border border-white/25 flex items-center justify-center text-white shadow-lg transition-transform active:scale-95"
            >
              <ChevronLeft className="w-5 h-5" />
            </button>
            <button
              type="button"
              onClick={handleNext}
              aria-label="Siguiente"
              className="absolute right-3 sm:right-6 z-20 w-10 h-10 rounded-full bg-[#131642]/80 hover:bg-[#131642] border border-white/25 flex items-center justify-center text-white shadow-lg transition-transform active:scale-95"
            >
              <ChevronRight className="w-5 h-5" />
            </button>
          </>
        )}

        {currentSlide?.kind === 'image' ? (
          <div
            onDoubleClick={handleToggleDoubleZoom}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
            className={`relative w-full h-full max-w-3xl flex items-center justify-center overflow-hidden rounded-2xl ${
              zoom > 1 ? 'cursor-grab active:cursor-grabbing touch-none' : 'cursor-zoom-in'
            }`}
          >
            <img
              src={currentSlide.src}
              alt={currentSlide.alt}
              draggable={false}
              referrerPolicy="no-referrer"
              style={{
                transform: `translate3d(${pan.x}px, ${pan.y}px, 0) scale(${zoom})`,
                transition: isDragging ? 'none' : 'transform 200ms ease-out',
              }}
              className="max-h-full max-w-full object-contain rounded-2xl shadow-2xl"
            />
          </div>
        ) : currentSlide?.kind === 'video' ? (
          <div className="w-full max-w-2xl h-full max-h-[68vh] flex items-center justify-center bg-black rounded-2xl overflow-hidden border border-white/15 shadow-2xl">
            <video
              key={currentSlide.id}
              src={currentSlide.src}
              controls
              autoPlay
              playsInline
              className="w-full h-full object-contain"
            />
          </div>
        ) : currentSlide?.kind === 'embed' ? (
          <div className="w-full max-w-2xl flex flex-col items-center gap-2.5">
            <div className="w-full aspect-[9/16] max-h-[62vh] bg-black rounded-2xl overflow-hidden border border-white/15 shadow-2xl">
              <iframe
                key={currentSlide.id}
                src={currentSlide.embedUrl}
                title={`Video de ${product.name}`}
                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                allowFullScreen
                className="w-full h-full"
              />
            </div>
            <a
              href={currentSlide.externalUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#C6FF00] hover:underline"
            >
              Abrir video externo
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
          </div>
        ) : (
          <div className="w-72 h-72 sm:w-80 sm:h-80 rounded-2xl overflow-hidden shadow-2xl border border-[#C4B5FD]/40">
            <ProductVisual
              imageKey={product.imageKey}
              customPhoto={product.customPhoto}
              category={product.category}
              name={product.name}
              unit={product.unit}
            />
          </div>
        )}
      </div>

      {/* Bottom Controls: Zoom Bar + Promo Caption + Price / CTA */}
      <div
        className="w-full max-w-2xl mx-auto px-4 pb-5 pt-2.5 space-y-3 shrink-0"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Photo Zoom Toolbar */}
        {isImageSlide && (
          <div className="flex items-center justify-center gap-2">
            <div className="inline-flex items-center gap-1 bg-[#1B1F54]/90 border border-white/20 rounded-full px-2 py-1 backdrop-blur-sm">
              <button
                type="button"
                onClick={handleZoomOut}
                disabled={zoom <= MIN_ZOOM}
                aria-label="Alejar imagen"
                className="w-8 h-8 rounded-full flex items-center justify-center hover:bg-white/15 disabled:opacity-35 transition-colors"
              >
                <ZoomOut className="w-4 h-4" />
              </button>
              <span className="font-mono text-xs font-bold text-[#C6FF00] min-w-[3.1rem] text-center tabular-nums">
                {Math.round(zoom * 100)}%
              </span>
              <button
                type="button"
                onClick={handleZoomIn}
                disabled={zoom >= MAX_ZOOM}
                aria-label="Acercar imagen"
                className="w-8 h-8 rounded-full flex items-center justify-center hover:bg-white/15 disabled:opacity-35 transition-colors"
              >
                <ZoomIn className="w-4 h-4" />
              </button>
              {zoom > 1 && (
                <button
                  type="button"
                  onClick={handleResetZoom}
                  aria-label="Restablecer zoom"
                  className="w-8 h-8 rounded-full flex items-center justify-center hover:bg-white/15 text-[#D6CEFF] transition-colors"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>
        )}

        {product.promoText && (
          <p className="text-center text-xs sm:text-sm text-[#EDE7FF] bg-[#131642]/80 border border-white/15 rounded-xl px-3.5 py-2 leading-relaxed">
            {product.promoText}
          </p>
        )}

        {/* Product Price + Quick Add CTA */}
        <div className="bg-[#131642] border border-[#2D3282] rounded-2xl p-3.5 sm:p-4 flex flex-wrap items-center justify-between gap-3 shadow-xl">
          <div className="min-w-0">
            <div className="flex items-baseline gap-2">
              <span className="font-mono text-xl font-extrabold text-[#C6FF00] tabular-nums">
                {formatMoney(product.price)}
              </span>
              <span className="text-xs text-[#D6CEFF]">
                {byWeight ? '/ kilo (¼, ½, 1 kg...)' : `· ${product.unit}`}
              </span>
            </div>
            {bcvRate && (
              <p className="text-[11px] text-[#C4B5FD] font-mono tabular-nums mt-0.5">
                ≈ {formatBs(product.price, bcvRate)} · BCV ({formatBcvRate(bcvRate)})
              </p>
            )}
          </div>

          <button
            type="button"
            disabled={!canAdd}
            onClick={() => {
              onClose();
              onAdd(product, store);
            }}
            className="inline-flex items-center gap-2 px-4 py-2.5 bg-[#C6FF00] hover:bg-[#D7FF47] text-[#131642] text-xs sm:text-sm font-extrabold rounded-xl transition-all active:scale-[0.98] disabled:opacity-45 disabled:cursor-not-allowed shrink-0"
          >
            {!canAdd ? (
              store && !store.isOpen ? 'Local cerrado' : 'Agotado'
            ) : byWeight ? (
              <>
                <Scale className="w-4 h-4" />
                {cartQty > 0 ? `Cambiar peso (${formatWeightKg(cartQty)})` : 'Elegir peso'}
              </>
            ) : (
              <>
                <ShoppingCart className="w-4 h-4" />
                {cartQty > 0 ? `Sumar otro (${cartQty} en carrito)` : 'Agregar al carrito'}
              </>
            )}
          </button>
        </div>

        <p className="text-center text-[10px] text-[#C4B5FD]/75">
          {slides.length > 1
            ? 'Deslizá a los lados para ver foto y video · Doble toque para ampliar · Deslizá abajo para cerrar'
            : 'Doble toque o usá + / − para acercar la imagen · Deslizá abajo para cerrar'}
        </p>
      </div>
    </div>
  );
}
