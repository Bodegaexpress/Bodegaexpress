import { useState } from 'react';
import { sendEmailVerification, type User } from 'firebase/auth';
import { CheckCircle2, MailCheck, RefreshCw } from 'lucide-react';
import { auth } from '../lib/firebase';

interface EmailVerificationNoticeProps {
  user: User;
  onRefreshVerification: () => Promise<void>;
  compact?: boolean;
}

export function EmailVerificationNotice({
  user,
  onRefreshVerification,
  compact = false,
}: EmailVerificationNoticeProps) {
  const [checking, setChecking] = useState(false);
  const [resending, setResending] = useState(false);
  const [feedback, setFeedback] = useState('');

  const handleCheck = async () => {
    setFeedback('');
    setChecking(true);
    try {
      await onRefreshVerification();
      if (!auth.currentUser?.emailVerified) {
        setFeedback('Todavía figura pendiente. Abrí el enlace que enviamos a tu correo y volvé a tocar aquí.');
      }
    } catch {
      setFeedback('No pudimos comprobar el estado. Intentá nuevamente.');
    } finally {
      setChecking(false);
    }
  };

  const handleResend = async () => {
    setFeedback('');
    setResending(true);
    try {
      await sendEmailVerification(user);
      setFeedback(`Reenviamos el enlace de verificación a ${user.email}. Revisá tu bandeja o spam.`);
    } catch {
      setFeedback('Esperá un minuto antes de solicitar otro correo de verificación.');
    } finally {
      setResending(false);
    }
  };

  return (
    <div
      className={`bg-sky-50 border border-sky-200 rounded-xl text-[#0B2545] ${
        compact ? 'p-4 space-y-3' : 'p-6 sm:p-8 space-y-4 text-center'
      }`}
    >
      <MailCheck className={`w-8 h-8 text-sky-700 ${compact ? '' : 'mx-auto'}`} />
      <div>
        <h3 className="font-display text-base font-bold text-[#0B2545]">
          Confirmá tu correo electrónico
        </h3>
        <p className="text-xs text-slate-700 mt-1 leading-relaxed">
          Enviamos un enlace de verificación a <strong>{user.email}</strong>. Confirmá tu correo para proteger tu cuenta y habilitar tus pedidos y el chat en vivo.
        </p>
      </div>

      {feedback && (
        <p className="text-xs text-teal-900 bg-white border border-teal-200 rounded-lg px-3 py-2 flex items-center justify-center gap-1.5">
          <CheckCircle2 className="w-3.5 h-3.5 shrink-0 text-teal-600" />
          <span>{feedback}</span>
        </p>
      )}

      <div className={`flex flex-wrap gap-2 ${compact ? '' : 'justify-center'}`}>
        <button
          type="button"
          onClick={() => void handleCheck()}
          disabled={checking}
          className="inline-flex items-center gap-1.5 px-4 py-2 bx-gradient-brand bx-gradient-brand-hover text-white text-xs font-semibold rounded-lg transition-all disabled:opacity-60"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${checking ? 'animate-spin' : ''}`} />
          {checking ? 'Verificando...' : 'Ya verifiqué mi correo'}
        </button>

        <button
          type="button"
          onClick={() => void handleResend()}
          disabled={resending}
          className="px-4 py-2 bg-white border border-sky-200 text-sky-900 text-xs font-medium rounded-lg hover:bg-sky-100 transition-colors disabled:opacity-60"
        >
          {resending ? 'Enviando...' : 'Reenviar enlace'}
        </button>
      </div>
    </div>
  );
}
