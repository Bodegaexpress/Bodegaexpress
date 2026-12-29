export interface WeightPreset {
  kg: number;
  label: string;
  gramsLabel: string;
}

export const WEIGHT_PRESETS: WeightPreset[] = [
  { kg: 0.25, label: '¼ kg', gramsLabel: '250 g' },
  { kg: 0.5, label: '½ kg', gramsLabel: '500 g' },
  { kg: 0.75, label: '¾ kg', gramsLabel: '750 g' },
  { kg: 1, label: '1 kg', gramsLabel: '1000 g' },
  { kg: 1.5, label: '1½ kg', gramsLabel: '1500 g' },
  { kg: 2, label: '2 kg', gramsLabel: '2000 g' },
  { kg: 3, label: '3 kg', gramsLabel: '3000 g' },
  { kg: 5, label: '5 kg', gramsLabel: '5000 g' },
];

export const WEIGHT_PREVIEW_PRESETS: WeightPreset[] = [
  WEIGHT_PRESETS[0], // ¼ kg
  WEIGHT_PRESETS[1], // ½ kg
  WEIGHT_PRESETS[3], // 1 kg
  WEIGHT_PRESETS[4], // 1½ kg
  WEIGHT_PRESETS[5], // 2 kg
  WEIGHT_PRESETS[6], // 3 kg
  WEIGHT_PRESETS[7], // 5 kg
];

export const WEIGHT_STEP_KG = 0.25;
export const WEIGHT_MIN_KG = 0.05;
export const WEIGHT_MAX_KG = 100;

function normalizeUnit(unit?: string): string {
  return (unit || '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ');
}

/**
 * Determines whether a product is sold by weight (per kilo) without requiring
 * extra Firestore fields or security rule changes.
 */
export function isSoldByWeight(
  product: { unit?: string; category?: string },
  storeCategory?: string,
): boolean {
  const norm = normalizeUnit(product.unit);
  if (!norm) return false;

  // Explicit per-kilo units always enable the weight selector (even in bodegas/carnicerías)
  if (
    /^(kg|kg\.|kilo|kilos|1\s*kilo|por\s*kg|por\s*kilo|\/\s*kg|x\s*kg|el\s*kg|el\s*kilo|kilogramo|kilogramos)$/.test(
      norm,
    )
  ) {
    return true;
  }

  // "1 kg" enables the weight selector for fresh produce, verdulerías, and carnicerías
  // so sealed 1 kg grocery packages (e.g. rice in a bodega) stay simple single-unit items.
  if (/^1\s*kg\.?$/.test(norm)) {
    return (
      product.category === 'frutas_verduras' ||
      storeCategory === 'verduleria' ||
      storeCategory === 'carniceria'
    );
  }

  return false;
}

/** Rounds weight quantities cleanly to avoid floating-point artifacts like 0.7500000001. */
export function roundWeightKg(qty: number): number {
  return Math.round(qty * 1000) / 1000;
}

/** Rounds currency line totals to 2 decimal places. */
export function calculateLinePrice(pricePerUnit: number, qty: number): number {
  return Math.round(pricePerUnit * qty * 100) / 100;
}

/** Formats a weight quantity into a human-friendly Spanish label (e.g. "¼ kg", "½ kg", "1½ kg", "2 kg"). */
export function formatWeightKg(qty: number): string {
  const clean = roundWeightKg(qty);
  const whole = Math.floor(clean);
  const frac = Math.round((clean - whole) * 1000) / 1000;

  if (Math.abs(frac) < 0.001) {
    return `${whole} kg`;
  }
  if (Math.abs(frac - 0.25) < 0.005) {
    return whole === 0 ? '¼ kg' : `${whole}¼ kg`;
  }
  if (Math.abs(frac - 0.5) < 0.005) {
    return whole === 0 ? '½ kg' : `${whole}½ kg`;
  }
  if (Math.abs(frac - 0.75) < 0.005) {
    return whole === 0 ? '¾ kg' : `${whole}¾ kg`;
  }
  if (clean < 1) {
    const grams = Math.round(clean * 1000);
    return `${grams} g`;
  }
  return `${String(clean).replace('.', ',')} kg`;
}

/** Formats an order item quantity prefix (e.g. "¼ kg" for weighted items, "2x" for discrete units). */
export function formatOrderItemQty(quantity: number, unit?: string, category?: string): string {
  if (isSoldByWeight({ unit, category })) {
    return formatWeightKg(quantity);
  }
  if (!Number.isInteger(quantity)) {
    return formatWeightKg(quantity);
  }
  return `${quantity}x`;
}

/** Formats the unit label for display next to price (e.g. "/ kg" for weight-based items). */
export function formatPriceUnitSuffix(
  product: { unit?: string; category?: string },
  storeCategory?: string,
): string {
  if (isSoldByWeight(product, storeCategory)) {
    return '/ kg';
  }
  return product.unit ? `· ${product.unit}` : '';
}
