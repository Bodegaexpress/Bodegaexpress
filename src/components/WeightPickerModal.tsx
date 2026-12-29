import { useEffect, useMemo, useState } from 'react';
import { Scale, Trash2, X } from 'lucide-react';
import { formatMoney, type Product, type Store } from '../types';
import {
  calculateLinePrice,
  formatWeightKg,
  roundWeightKg,
  WEIGHT_MAX_KG,
  WEIGHT_MIN_KG,
  WEIGHT_PRESETS,
} from '../lib/weightPricing';
import { ProductVisual } from './ProductVisual';

interface WeightPickerModalProps {
  product: Product | null;
  store?: Store | null;
  initialQty: number;
  onClose: () => void;
  onConfirm: (product: Product, qtyKg: number) => void;
  onRemove?: (productId: string) => void;
}

type InputUnit = 'kg' | 'g';

export function WeightPickerModal({
  product,
  store,
  initialQty,
  onClose,
  onConfirm,
  onRemove,
}: WeightPickerModalProps) {
  const [selectedKg, setSelectedKg] = useState<number>(initialQty > 0 ? roundWeightKg(initialQty) : 1);
  const [inputUnit, setInputUnit] = useState<InputUnit>('kg');
  const [customText, setCustomText] = useState<string>(
    initialQty > 0 ? String(roundWeightKg(initialQty)).replace('.', ',') : '1',
  );
  const [errorMsg, setErrorMsg] = useState<string>('');

  useEffect(() => {
    if (!product) return;
    const startKg = initialQty > 0 ? roundWeightKg(initialQty) : 1;
    setSelectedKg(startKg);
    setInputUnit('kg');
    setCustomText(String(startKg).replace('.', ','));
    setErrorMsg('');
  }, [product, initialQty]);

  useEffect(() => {
    if (!product) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [product, onClose]);

  const calculatedPrice = useMemo(() => {
    if (!product) return 0;
    return calculateLinePrice(product.price, selectedKg);
  }, [product, selectedKg]);

  if (!product) return null;

  const isEditing = initialQty > 0;

  const handleSelectPreset = (kg: number) => {
    setSelectedKg(kg);
    setErrorMsg('');
    if (inputUnit === 'kg') {
      setCustomText(String(kg).replace('.', ','));
    } else {
      setCustomText(String(Math.round(kg * 1000)));
    }
  };

  const handleSwitchUnit = (nextUnit: InputUnit) => {
    if (nextUnit === inputUnit) return;
    setInputUnit(nextUnit);
    setErrorMsg('');
    if (nextUnit === 'g') {
      setCustomText(String(Math.round(selectedKg * 1000)));
    } else {
      setCustomText(String(roundWeightKg(selectedKg)).replace('.', ','));
    }
  };

  const handleCustomChange = (raw: string) => {
    setCustomText(raw);
    const cleaned = raw.trim().replace(',', '.');
    if (!cleaned) {
      setErrorMsg('Escribí el peso que necesitás.');
      return;
    }
    const parsed = Number(cleaned);
    if (!Number.isFinite(parsed) || parsed <= 0) {
      setErrorMsg('Ingresá un número válido mayor a 0.');
      return;
    }
    const kg = inputUnit === 'g' ? roundWeightKg(parsed / 1000) : roundWeightKg(parsed);
    if (kg < WEIGHT_MIN_KG) {
      setErrorMsg(`El mínimo es ${WEIGHT_MIN_KG * 1000} g (${String(WEIGHT_MIN_KG).replace('.', ',')} kg).`);
      return;
    }
    if (kg > WEIGHT_MAX_KG) {
      setErrorMsg(`El máximo por artículo es ${WEIGHT_MAX_KG} kg.`);
      return;
    }
    setErrorMsg('');
    setSelectedKg(kg);
  };

  const handleConfirm = () => {
    if (errorMsg || selectedKg < WEIGHT_MIN_KG || selectedKg > WEIGHT_MAX_KG) return;
    onConfirm(product, roundWeightKg(selectedKg));
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-[70] flex items-end sm:items-center justify-center p-0 sm:p-4 bg-[#131642]/65 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="weight-picker-title"
      onClick={onClose}
    >
      <div
        className="bg-[#F7F4FF] border border-[#D6CCFF] rounded-t-3xl sm:rounded-2xl w-full sm:max-w-md max-h-[92vh] overflow-y-auto shadow-2xl animate-bx-enter"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="bg-[#131642] text-white p-4 sm:p-5 flex items-center justify-between gap-3 rounded-t-3xl sm:rounded-t-2xl">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-12 h-12 rounded-xl overflow-hidden bg-[#EDE7FF] border border-[#A78BFA]/40 shrink-0">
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
              <h2
                id="weight-picker-title"
                className="font-display text-base font-bold text-white truncate"
              >
                {product.name}
              </h2>
              <p className="text-xs text-[#D6CEFF] flex items-center gap-1.5 flex-wrap">
                <Scale className="w-3.5 h-3.5 text-[#C6FF00] shrink-0" />
                <span className="font-mono font-bold text-[#C6FF00] tabular-nums">
                  {formatMoney(product.price)} / kg
                </span>
                {store?.name && <span className="truncate">· {store.name}</span>}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar selector de peso"
            className="w-9 h-9 rounded-lg flex items-center justify-center text-[#D6CEFF] hover:bg-white/10 hover:text-white shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-4 sm:p-5 space-y-5">
          {/* Quick Presets */}
          <div>
            <p className="text-xs font-bold text-[#131642] mb-2.5">
              Elegí el peso (precio calculado automáticamente):
            </p>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {WEIGHT_PRESETS.map((preset) => {
                const isSelected = Math.abs(selectedKg - preset.kg) < 0.001 && !errorMsg;
                const presetPrice = calculateLinePrice(product.price, preset.kg);
                return (
                  <button
                    key={preset.kg}
                    type="button"
                    onClick={() => handleSelectPreset(preset.kg)}
                    className={`px-2.5 py-2.5 rounded-xl border text-center transition-all active:scale-[0.97] ${
                      isSelected
                        ? 'bg-[#131642] border-[#131642] text-white ring-2 ring-[#C6FF00]'
                        : 'bg-[#EDE7FF]/70 border-[#C4B5FD] text-[#131642] hover:bg-[#DDD5FF] hover:border-[#6D5ACD]'
                    }`}
                  >
                    <span className="block text-sm font-bold leading-tight">{preset.label}</span>
                    <span
                      className={`block text-[10px] leading-tight mt-0.5 ${
                        isSelected ? 'text-[#D6CEFF]' : 'text-[#5B5988]'
                      }`}
                    >
                      {preset.gramsLabel}
                    </span>
                    <span
                      className={`block font-mono text-xs font-extrabold tabular-nums mt-1 ${
                        isSelected ? 'text-[#C6FF00]' : 'text-[#3F6212]'
                      }`}
                    >
                      {formatMoney(presetPrice)}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Custom Weight Input */}
          <div className="bg-[#EDE7FF]/60 border border-[#C4B5FD] rounded-xl p-3.5 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="custom-weight-input"
                className="text-xs font-bold text-[#131642]"
              >
                O escribí la cantidad exacta:
              </label>
              <div className="inline-flex rounded-lg border border-[#A78BFA] bg-[#F7F4FF] p-0.5 text-[11px] font-bold">
                <button
                  type="button"
                  onClick={() => handleSwitchUnit('kg')}
                  className={`px-2.5 py-1 rounded-md transition-colors ${
                    inputUnit === 'kg'
                      ? 'bg-[#131642] text-[#C6FF00]'
                      : 'text-[#43426F] hover:text-[#131642]'
                  }`}
                >
                  kg
                </button>
                <button
                  type="button"
                  onClick={() => handleSwitchUnit('g')}
                  className={`px-2.5 py-1 rounded-md transition-colors ${
                    inputUnit === 'g'
                      ? 'bg-[#131642] text-[#C6FF00]'
                      : 'text-[#43426F] hover:text-[#131642]'
                  }`}
                >
                  gramos
                </button>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <input
                id="custom-weight-input"
                type="text"
                inputMode="decimal"
                value={customText}
                onChange={(e) => handleCustomChange(e.target.value)}
                placeholder={inputUnit === 'kg' ? 'Ej. 0,35 o 1,5' : 'Ej. 350 o 1250'}
                className="flex-1 min-w-0 px-3 py-2.5 text-sm font-mono font-bold bg-[#F7F4FF] border border-[#C4B5FD] rounded-lg text-[#131642] focus:outline-none focus:ring-2 focus:ring-[#84CC16]/30 focus:border-[#2D3282]"
              />
              <span className="text-xs font-bold text-[#2D3282] w-14 text-center shrink-0">
                {inputUnit === 'kg' ? 'kilo(s)' : 'gramos'}
              </span>
            </div>

            {errorMsg ? (
              <p className="text-[11px] font-semibold text-red-700">{errorMsg}</p>
            ) : (
              <p className="text-[11px] text-[#43426F]">
                Equivale a{' '}
                <strong className="text-[#131642]">
                  {formatWeightKg(selectedKg)} ({Math.round(selectedKg * 1000)} g)
                </strong>
                .
              </p>
            )}
          </div>

          {/* Summary & Action Buttons */}
          <div className="flex items-center justify-between gap-3 bg-[#ECFCCB] border border-[#BEF264] rounded-xl px-4 py-3">
            <div>
              <p className="text-[11px] font-medium text-[#365314]">Peso elegido</p>
              <p className="text-sm font-bold text-[#131642]">{formatWeightKg(selectedKg)}</p>
            </div>
            <div className="text-right">
              <p className="text-[11px] font-medium text-[#365314]">Precio exacto</p>
              <p className="font-mono text-lg font-extrabold text-[#131642] tabular-nums">
                {formatMoney(calculatedPrice)}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            {isEditing && onRemove && (
              <button
                type="button"
                onClick={() => {
                  onRemove(product.id);
                  onClose();
                }}
                aria-label={`Quitar ${product.name} del carrito`}
                className="inline-flex items-center justify-center gap-1.5 px-3.5 min-h-[46px] rounded-xl border border-red-200 bg-red-50 text-red-700 text-xs font-bold hover:bg-red-100 shrink-0"
              >
                <Trash2 className="w-4 h-4" />
                Quitar
              </button>
            )}

            <button
              type="button"
              disabled={Boolean(errorMsg)}
              onClick={handleConfirm}
              className="flex-1 min-h-[46px] px-4 rounded-xl bx-gradient-brand bx-gradient-brand-hover text-white text-sm font-bold shadow-md shadow-[#131642]/20 transition-all active:scale-[0.98] disabled:opacity-50"
            >
              {isEditing
                ? `Actualizar peso · ${formatMoney(calculatedPrice)}`
                : `Agregar ${formatWeightKg(selectedKg)} · ${formatMoney(calculatedPrice)}`}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
