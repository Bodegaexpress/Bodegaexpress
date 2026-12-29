import React, { useState } from 'react';
import { Download, Share, PlusSquare, X } from 'lucide-react';
import { usePWAInstall } from '../lib/usePWAInstall';

export const PWAInstallButton: React.FC = () => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={() => void install()}
        className="inline-flex items-center gap-1.5 text-[#2D3282] hover:text-[#3F6212] font-bold transition-colors whitespace-nowrap shrink-0"
      >
        <Download className="w-3.5 h-3.5" />
        <span>Instalar app</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          className="inline-flex items-center gap-1.5 text-[#2D3282] hover:text-[#3F6212] font-bold transition-colors whitespace-nowrap shrink-0"
        >
          <Download className="w-3.5 h-3.5" />
          <span>Instalar app</span>
        </button>

        {showIOSGuide && (
          <div
            className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#131642]/65 backdrop-blur-[2px] p-0 sm:p-4"
            onClick={() => setShowIOSGuide(false)}
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-labelledby="ios-install-title"
              className="w-full sm:max-w-sm rounded-t-3xl sm:rounded-2xl bg-[#F7F4FF] p-6 shadow-2xl border border-[#C9BDFF] pb-safe"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3">
                  <img
                    src="/apple-touch-icon.png"
                    alt="BODEGA EXPRESS"
                    className="w-11 h-11 rounded-xl border border-[#C9BDFF] shrink-0"
                  />
                  <div>
                    <h3 id="ios-install-title" className="font-display text-base font-bold text-[#131642]">
                      Instalar BODEGA EXPRESS
                    </h3>
                    <p className="text-xs text-[#4C4B78]">En tu iPhone o iPad</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  aria-label="Cerrar"
                  className="p-1.5 rounded-lg text-[#4C4B78] hover:text-[#131642] hover:bg-[#EDE7FF] transition-colors"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <ol className="mt-5 space-y-3 text-sm text-[#2E2D59]">
                <li className="flex items-center gap-3">
                  <span className="w-7 h-7 rounded-lg bg-[#131642] text-[#C6FF00] flex items-center justify-center shrink-0">
                    <Share className="w-4 h-4" />
                  </span>
                  <span>
                    Tocá el botón <strong className="text-[#131642]">Compartir</strong> en la barra de Safari.
                  </span>
                </li>
                <li className="flex items-center gap-3">
                  <span className="w-7 h-7 rounded-lg bg-[#131642] text-[#C6FF00] flex items-center justify-center shrink-0">
                    <PlusSquare className="w-4 h-4" />
                  </span>
                  <span>
                    Deslizá y elegí <strong className="text-[#131642]">Agregar a inicio</strong>.
                  </span>
                </li>
              </ol>

              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="mt-6 w-full rounded-xl bg-[#C6FF00] hover:bg-[#D7FF47] py-2.5 text-sm font-extrabold text-[#131642] transition-all active:scale-[0.98]"
              >
                Entendido
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
};
