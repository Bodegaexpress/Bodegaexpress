import { useEffect, useState } from 'react';
import { Coffee, Croissant, Droplets, Leaf, Package, Sparkles, Utensils } from 'lucide-react';
import {
  ASSET_IMAGES,
  PRODUCT_CATEGORY_LABELS,
  type ProductCategory,
  type ProductImageKey,
  type StoreImageKey,
} from '../types';

export function StoreCoverImage({
  imageKey,
  customPhoto,
  alt,
  className = '',
}: {
  imageKey: StoreImageKey;
  customPhoto?: string;
  alt: string;
  className?: string;
}) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [customPhoto, imageKey]);

  const src = customPhoto && customPhoto.trim().length > 0
    ? customPhoto
    : ASSET_IMAGES[imageKey] || ASSET_IMAGES.store_bodega;

  if (failed) {
    return (
      <div
        className={`bg-[#EDE7FF] flex flex-col items-center justify-center text-[#131642] p-4 ${className}`}
      >
        <Leaf className="w-7 h-7 mb-2 text-[#4D7C0F]" />
        <span className="text-xs font-medium text-center">{alt}</span>
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={className}
    />
  );
}

const CATEGORY_VISUAL: Record<
  ProductCategory,
  { bg: string; iconColor: string; Icon: typeof Leaf }
> = {
  frutas_verduras: { bg: 'bg-[#ECFCCB]', iconColor: 'text-[#3F6212]', Icon: Leaf },
  despensa: { bg: 'bg-[#EDE7FF]', iconColor: 'text-[#2D3282]', Icon: Package },
  lacteos_huevos: { bg: 'bg-[#EDE7FF]', iconColor: 'text-[#3F6212]', Icon: Droplets },
  panaderia: { bg: 'bg-[#EDE7FF]', iconColor: 'text-[#2D3282]', Icon: Croissant },
  bebidas: { bg: 'bg-[#EDE7FF]', iconColor: 'text-[#3F6212]', Icon: Coffee },
  limpieza: { bg: 'bg-[#EDE7FF]/70', iconColor: 'text-[#2D3282]', Icon: Sparkles },
  comida_rapida: { bg: 'bg-indigo-50', iconColor: 'text-[#2D3282]', Icon: Utensils },
};

export function ProductVisual({
  imageKey,
  customPhoto,
  category,
  name,
  unit,
  compact = false,
}: {
  imageKey: ProductImageKey;
  customPhoto?: string;
  category: ProductCategory;
  name: string;
  unit: string;
  compact?: boolean;
}) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [customPhoto, imageKey]);

  const hasCustom = Boolean(customPhoto && customPhoto.trim().length > 0);
  const src = hasCustom
    ? customPhoto
    : imageKey !== 'none'
      ? ASSET_IMAGES[imageKey]
      : null;

  if (src && !failed) {
    return (
      <img
        src={src}
        alt={name}
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
        className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
      />
    );
  }

  const { bg, iconColor, Icon } = CATEGORY_VISUAL[category];
  if (compact) {
    return (
      <div
        className={`w-full h-full ${bg} flex items-center justify-center select-none`}
        aria-hidden="true"
      >
        <Icon className={`w-5 h-5 ${iconColor}`} />
      </div>
    );
  }

  return (
    <div className={`w-full h-full ${bg} flex flex-col justify-between p-4 select-none border-b border-[#D6CCFF]`}>
      <div className="flex items-center justify-between">
        <span className="text-[11px] font-semibold text-[#1E225B]">
          {PRODUCT_CATEGORY_LABELS[category]}
        </span>
        <Icon className={`w-4 h-4 ${iconColor}`} />
      </div>
      <div>
        <p className="font-display font-semibold text-[#131642] text-base leading-snug line-clamp-2">
          {name}
        </p>
        <p className="text-xs text-[#2D3282] mt-1 font-mono tabular-nums">{unit}</p>
      </div>
    </div>
  );
}
