import { useEffect, useRef, useState, type TouchEvent as ReactTouchEvent } from 'react';
import { ChevronLeft, ChevronRight, Pause, Play } from 'lucide-react';
import { ASSET_IMAGES } from '../types';

const USER_DELIVERY_BANNER_SRC =
  '/assets/aistudio/ac354812-15ba-45e0-b5ac-9c5f5ed0be2f_699be224.jpeg';

const AUTO_ADVANCE_MS = 5500;

interface SlideHighlight {
  value: string;
  label: string;
  accent?: boolean;
}

type PromoSlide =
  | {
      id: string;
      kind: 'full_banner';
      image: string;
      alt: string;
      bgClass: string;
      caption: string;
    }
  | {
      id: string;
      kind: 'split';
      kicker: string;
      title: string;
      description: string;
      image: string;
      alt: string;
      objectPosition?: string;
      highlights: SlideHighlight[];
    };

const PROMO_SLIDES: PromoSlide[] = [
  {
    id: 'tubodega-express-banner',
    kind: 'full_banner',
    image: USER_DELIVERY_BANNER_SRC,
    alt: 'TuBodega Express — Delivery de todo lo que necesitas, entrega segura hasta tu casa',
    bgClass: 'bg-[#022164]',
    caption: 'TuBodega Express · Delivery rápido, seguro y confiable',
  },
  {
    id: 'como-funciona',
    kind: 'split',
    kicker: 'Así funciona BODEGA EXPRESS',
    title: 'El mismo precio del local, sin comisiones ocultas',
    description:
      'Elegís tu comida, verduras o bodega al valor exacto del mostrador. Al hacer tu pedido compartís tu sector y chateás en vivo para que te asignemos una tarifa justa en moto de $1, $2, $3 o $5 dólares.',
    image: ASSET_IMAGES.hero_bodega_moto,
    alt: 'Comercio local con moto de reparto lista para entregar',
    highlights: [
      { value: '0% recargo', label: 'Precio real de tienda', accent: true },
      { value: '$1 – $5 envío', label: 'Según tu sector' },
      { value: 'Chat directo', label: 'Referencias en vivo', accent: true },
      { value: 'Pago único', label: 'Capture y referencia' },
    ],
  },
  {
    id: 'entrega-puerta',
    kind: 'split',
    kicker: 'Servicio de delivery en moto',
    title: 'Entrega segura directamente en la puerta de tu casa',
    description:
      'Nuestro equipo cuida cada bolsa desde que sale del negocio hasta tus manos. Compartí tu ubicación GPS y seguí el avance de tu envío en tiempo real sin complicarte.',
    image: ASSET_IMAGES.delivery_doorstep_handoff,
    alt: 'Repartidor entregando bolsas frescas de mercado a una clienta en la puerta de su casa',
    objectPosition: 'object-top',
    highlights: [
      { value: 'GPS exacto', label: 'Llegamos sin rodeos', accent: true },
      { value: 'Trato directo', label: 'Atención cercana' },
      { value: 'Rápido', label: 'Flota activa en moto', accent: true },
      { value: 'Tasa BCV', label: 'Monto en Bs. al día' },
    ],
  },
  {
    id: 'multi-tienda',
    kind: 'split',
    kicker: 'Compras combinadas',
    title: 'Pedí de varias tiendas en un solo carrito y un solo pago',
    description:
      '¿Necesitás verduras, pan y productos de bodega al mismo tiempo? Sumalos todos en un mismo pedido: nuestra moto recoge cada parada y pagás todo junto en una sola transferencia.',
    image: ASSET_IMAGES.delivery_multistore_service,
    alt: 'Bolsas y cajas listas de varios comercios locales junto a la moto de delivery',
    highlights: [
      { value: 'Multi-tienda', label: 'Un carrito completo', accent: true },
      { value: '1 sola moto', label: 'Recoge tus paradas' },
      { value: 'Fresco', label: 'Cuidado en traslado', accent: true },
      { value: 'Sin filas', label: 'Todo desde tu celular' },
    ],
  },
];

export function PromoShowcaseCarousel() {
  const [activeIndex, setActiveIndex] = useState(0);
  const [isPaused, setIsPaused] = useState(false);
  const [isHovered, setIsHovered] = useState(false);
  const [prefersReducedMotion, setPrefersReducedMotion] = useState(false);
  const touchStartXRef = useRef<number | null>(null);
  const touchStartYRef = useRef<number | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    setPrefersReducedMotion(mq.matches);
    const onChange = (e: MediaQueryListEvent) => setPrefersReducedMotion(e.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  const shouldAutoPlay = !isPaused && !isHovered && !prefersReducedMotion;

  useEffect(() => {
    if (!shouldAutoPlay) return;
    const timer = window.setInterval(() => {
      setActiveIndex((prev) => (prev + 1) % PROMO_SLIDES.length);
    }, AUTO_ADVANCE_MS);
    return () => window.clearInterval(timer);
  }, [shouldAutoPlay]);

  const handlePrev = () => {
    setActiveIndex((prev) => (prev - 1 + PROMO_SLIDES.length) % PROMO_SLIDES.length);
  };

  const handleNext = () => {
    setActiveIndex((prev) => (prev + 1) % PROMO_SLIDES.length);
  };

  const handleTouchStart = (e: ReactTouchEvent<HTMLElement>) => {
    if (e.touches.length !== 1) return;
    touchStartXRef.current = e.touches[0].clientX;
    touchStartYRef.current = e.touches[0].clientY;
  };

  const handleTouchEnd = (e: ReactTouchEvent<HTMLElement>) => {
    if (touchStartXRef.current === null || touchStartYRef.current === null) return;
    const endX = e.changedTouches[0]?.clientX ?? touchStartXRef.current;
    const endY = e.changedTouches[0]?.clientY ?? touchStartYRef.current;
    const dx = endX - touchStartXRef.current;
    const dy = endY - touchStartYRef.current;
    touchStartXRef.current = null;
    touchStartYRef.current = null;

    if (Math.abs(dx) > 45 && Math.abs(dx) > Math.abs(dy) * 1.3) {
      if (dx < 0) handleNext();
      else handlePrev();
    }
  };

  return (
    <section
      aria-roledescription="carousel"
      aria-label="Servicios y novedades de delivery"
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
      onTouchStart={handleTouchStart}
      onTouchEnd={handleTouchEnd}
      className="relative rounded-2xl overflow-hidden border border-[#2D3282] shadow-xl shadow-[#131642]/20 bg-gradient-to-br from-[#131642] via-[#1F246B] to-[#3B2FA3] text-white"
    >
      <div className="h-[3px] w-full bx-volt-strip" aria-hidden="true" />

      {/* Slides track (CSS grid stack keeps uniform height with smooth compositor crossfade) */}
      <div className="relative grid">
        {PROMO_SLIDES.map((slide, idx) => {
          const isActive = idx === activeIndex;
          return (
            <div
              key={slide.id}
              role="group"
              aria-roledescription="slide"
              aria-label={`${idx + 1} de ${PROMO_SLIDES.length}`}
              aria-hidden={!isActive}
              className={`col-start-1 row-start-1 transition-all duration-700 ease-out ${
                isActive
                  ? 'opacity-100 scale-100 pointer-events-auto z-10'
                  : 'opacity-0 scale-[1.015] pointer-events-none z-0'
              }`}
            >
              {slide.kind === 'full_banner' ? (
                <div
                  className={`relative w-full h-full min-h-[240px] sm:min-h-[300px] lg:min-h-[340px] flex items-center justify-center ${slide.bgClass}`}
                >
                  <img
                    src={slide.image}
                    alt={slide.alt}
                    referrerPolicy="no-referrer"
                    className="w-full h-full max-h-[380px] object-contain"
                  />
                </div>
              ) : (
                <div className="grid grid-cols-1 lg:grid-cols-12 items-stretch h-full">
                  <div className="lg:col-span-7 p-5 sm:p-8 flex flex-col justify-center">
                    <p className="text-[11px] sm:text-xs font-semibold text-[#C6FF00] tracking-wide mb-1.5 sm:mb-2">
                      {slide.kicker}
                    </p>
                    <h2 className="font-display text-lg sm:text-2xl font-bold text-white tracking-tight mb-2.5 sm:mb-3 text-balance">
                      {slide.title}
                    </h2>
                    <p className="text-[#DDD6FE] text-xs sm:text-sm leading-relaxed mb-5 sm:mb-6 max-w-2xl">
                      {slide.description}
                    </p>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-4 border-t border-white/15 text-xs">
                      {slide.highlights.map((item) => (
                        <div key={item.value}>
                          <p
                            className={`font-mono font-bold tabular-nums ${
                              item.accent ? 'text-[#C6FF00]' : 'text-white'
                            }`}
                          >
                            {item.value}
                          </p>
                          <p className="text-[#DDD6FE]/80 mt-0.5">{item.label}</p>
                        </div>
                      ))}
                    </div>
                  </div>

                  <div className="lg:col-span-5 h-44 sm:h-56 lg:h-auto min-h-[220px] bg-gradient-to-br from-[#131642] to-[#2D3282] overflow-hidden relative">
                    <img
                      src={slide.image}
                      alt={slide.alt}
                      referrerPolicy="no-referrer"
                      className={`w-full h-full object-cover transition-transform duration-[5500ms] ease-out ${
                        slide.objectPosition || 'object-center'
                      } ${isActive && !prefersReducedMotion ? 'scale-[1.06]' : 'scale-100'}`}
                    />
                  </div>
                </div>
              )}
            </div>
          );
        })}

        {/* Left / Right Controls */}
        <button
          type="button"
          onClick={handlePrev}
          aria-label="Imagen anterior"
          className="absolute left-2.5 sm:left-3.5 top-1/2 -translate-y-1/2 z-20 w-9 h-9 rounded-full bg-[#131642]/75 hover:bg-[#131642] border border-white/25 text-white flex items-center justify-center backdrop-blur-xs shadow-lg transition-all active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C6FF00]"
        >
          <ChevronLeft className="w-4 h-4" />
        </button>

        <button
          type="button"
          onClick={handleNext}
          aria-label="Siguiente imagen"
          className="absolute right-2.5 sm:right-3.5 top-1/2 -translate-y-1/2 z-20 w-9 h-9 rounded-full bg-[#131642]/75 hover:bg-[#131642] border border-white/25 text-white flex items-center justify-center backdrop-blur-xs shadow-lg transition-all active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C6FF00]"
        >
          <ChevronRight className="w-4 h-4" />
        </button>
      </div>

      {/* Bottom Controls Strip (Indicators + Play/Pause) */}
      <div className="px-4 sm:px-6 py-2.5 bg-[#0E1136]/90 border-t border-white/10 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2 flex-1 max-w-xs" role="tablist" aria-label="Elegir imagen">
          {PROMO_SLIDES.map((slide, idx) => {
            const isActive = idx === activeIndex;
            return (
              <button
                key={slide.id}
                type="button"
                role="tab"
                aria-selected={isActive}
                aria-label={`Ir a imagen ${idx + 1}: ${
                  slide.kind === 'full_banner' ? slide.caption : slide.title
                }`}
                onClick={() => setActiveIndex(idx)}
                className={`h-1.5 rounded-full transition-all duration-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C6FF00] ${
                  isActive ? 'flex-[2.2] bg-[#C6FF00]' : 'flex-1 bg-white/30 hover:bg-white/55'
                }`}
              />
            );
          })}
        </div>

        <div className="flex items-center gap-3 shrink-0">
          <span className="text-[11px] font-mono text-[#DDD6FE] tabular-nums">
            {activeIndex + 1} / {PROMO_SLIDES.length}
          </span>
          <button
            type="button"
            onClick={() => setIsPaused((prev) => !prev)}
            aria-label={isPaused ? 'Reanudar carrusel automático' : 'Pausar carrusel automático'}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-white/10 hover:bg-white/20 text-[11px] font-medium text-white transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C6FF00]"
          >
            {isPaused ? (
              <>
                <Play className="w-3 h-3 text-[#C6FF00]" />
                <span>Reanudar</span>
              </>
            ) : (
              <>
                <Pause className="w-3 h-3 text-[#C6FF00]" />
                <span>Pausar</span>
              </>
            )}
          </button>
        </div>
      </div>
    </section>
  );
}
