import React, { useState } from 'react';
import {
  Download,
  ExternalLink,
  MoreVertical,
  PlusSquare,
  Share,
  Smartphone,
  X,
} from 'lucide-react';
import { usePWAInstall } from '../lib/usePWAInstall';

interface InstallGuideModalProps {
  isOpen: boolean;
  onClose: () => void;
  isIOS: boolean;
  isInAppBrowser: boolean;
}

export const InstallGuideModal: React.FC<InstallGuideModalProps> = ({
  isOpen,
  onClose,
  isIOS,
  isInAppBrowser,
}) => {
  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-[80] flex items-end sm:items-center justify-center bg-[#131642]/70 backdrop-blur-[2px] p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="pwa-install-guide-title"
        className="w-full sm:max-w-sm rounded-t-3xl sm:rounded-2xl bg-[#F7F4FF] p-6 shadow-2xl border border-[#C9BDFF] pb-safe animate-bx-enter"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <img
              src="/apple-touch-icon.png"
              alt="BODEGA EXPRESS"
              className="w-12 h-12 rounded-xl border border-[#C9BDFF] shrink-0"
            />
            <div>
              <h3
                id="pwa-install-guide-title"
                className="font-display text-base font-extrabold text-[#131642]"
              >
                Instalar BODEGA EXPRESS
              </h3>
              <p className="text-xs text-[#4C4B78]">
                {isIOS
                  ? 'En tu iPhone o iPad'
                  : isInAppBrowser
                    ? 'Abrila en tu navegador para instalar'
                    : 'En tu teléfono o computadora'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar"
            className="p-1.5 rounded-lg text-[#4C4B78] hover:text-[#131642] hover:bg-[#EDE7FF] transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {isIOS ? (
          <ol className="mt-5 space-y-3 text-sm text-[#2E2D59]">
            <li className="flex items-center gap-3">
              <span className="w-8 h-8 rounded-lg bg-[#131642] text-[#C6FF00] flex items-center justify-center shrink-0">
                <Share className="w-4 h-4" />
              </span>
              <span>
                Tocá <strong className="text-[#131642]">Compartir</strong> en la barra de Safari.
              </span>
            </li>
            <li className="flex items-center gap-3">
              <span className="w-8 h-8 rounded-lg bg-[#131642] text-[#C6FF00] flex items-center justify-center shrink-0">
                <PlusSquare className="w-4 h-4" />
              </span>
              <span>
                Deslizá y elegí <strong className="text-[#131642]">Agregar a inicio</strong>.
              </span>
            </li>
            <li className="flex items-center gap-3">
              <span className="w-8 h-8 rounded-lg bg-[#131642] text-[#C6FF00] flex items-center justify-center shrink-0">
                <Smartphone className="w-4 h-4" />
              </span>
              <span>
                Tocá <strong className="text-[#131642]">Agregar</strong> y listo: la abrís como app.
              </span>
            </li>
          </ol>
        ) : isInAppBrowser ? (
          <ol className="mt-5 space-y-3 text-sm text-[#2E2D59]">
            <li className="flex items-center gap-3">
              <span className="w-8 h-8 rounded-lg bg-[#131642] text-[#C6FF00] flex items-center justify-center shrink-0">
                <MoreVertical className="w-4 h-4" />
              </span>
              <span>
                Tocá el menú (<strong className="text-[#131642]">⋮</strong> o compartir) arriba a la derecha.
              </span>
            </li>
            <li className="flex items-center gap-3">
              <span className="w-8 h-8 rounded-lg bg-[#131642] text-[#C6FF00] flex items-center justify-center shrink-0">
                <ExternalLink className="w-4 h-4" />
              </span>
              <span>
                Elegí <strong className="text-[#131642]">Abrir en Chrome / Safari</strong>.
              </span>
            </li>
            <li className="flex items-center gap-3">
              <span className="w-8 h-8 rounded-lg bg-[#131642] text-[#C6FF00] flex items-center justify-center shrink-0">
                <Download className="w-4 h-4" />
              </span>
              <span>
                Tocá <strong className="text-[#131642]">Instalar aplicación</strong> para guardarla en tu pantalla.
              </span>
            </li>
          </ol>
        ) : (
          <ol className="mt-5 space-y-3 text-sm text-[#2E2D59]">
            <li className="flex items-center gap-3">
              <span className="w-8 h-8 rounded-lg bg-[#131642] text-[#C6FF00] flex items-center justify-center shrink-0">
                <MoreVertical className="w-4 h-4" />
              </span>
              <span>
                Abrí el menú del navegador (<strong className="text-[#131642]">⋮</strong>).
              </span>
            </li>
            <li className="flex items-center gap-3">
              <span className="w-8 h-8 rounded-lg bg-[#131642] text-[#C6FF00] flex items-center justify-center shrink-0">
                <Download className="w-4 h-4" />
              </span>
              <span>
                Seleccioná <strong className="text-[#131642]">Instalar aplicación</strong> o{' '}
                <strong className="text-[#131642]">Agregar a pantalla principal</strong>.
              </span>
            </li>
          </ol>
        )}

        <button
          type="button"
          onClick={onClose}
          className="mt-6 w-full rounded-xl bg-[#C6FF00] hover:bg-[#D7FF47] py-3 text-sm font-extrabold text-[#131642] transition-all active:scale-[0.98]"
        >
          Entendido
        </button>
      </div>
    </div>
  );
};

export const PWAInstallButton: React.FC = () => {
  const { isInstallable, isInstalled, isIOS, isInAppBrowser, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  const handleClick = () => {
    if (isInstallable) {
      void install();
    } else {
      setShowGuide(true);
    }
  };

  return (
    <>
      <button
        type="button"
        onClick={handleClick}
        className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#131642] hover:bg-[#1E225B] text-[#C6FF00] font-extrabold text-[11px] shadow-xs transition-all active:scale-95 whitespace-nowrap shrink-0 ring-1 ring-[#C6FF00]/50"
      >
        <Download className="w-3.5 h-3.5" />
        <span>Instalar app</span>
      </button>

      <InstallGuideModal
        isOpen={showGuide}
        onClose={() => setShowGuide(false)}
        isIOS={isIOS}
        isInAppBrowser={isInAppBrowser}
      />
    </>
  );
};
