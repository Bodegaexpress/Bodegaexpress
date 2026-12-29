import { useEffect, useState, type FormEvent } from 'react';
import {
  createUserWithEmailAndPassword,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  updateProfile,
} from 'firebase/auth';
import { CheckCircle2, Eye, EyeOff, Lock, LogIn, Mail, User as UserIcon, X } from 'lucide-react';
import { auth } from '../lib/firebase';
import { BLUEPRINT_LIMITS, sanitizeText } from '../types';

export type AuthModalMode = 'register' | 'login' | 'reset';

interface AuthModalProps {
  isOpen: boolean;
  initialMode?: AuthModalMode;
  onClose: () => void;
  onSignInGoogle: () => Promise<void>;
}

function mapFirebaseAuthError(code?: string): string {
  switch (code) {
    case 'auth/operation-not-allowed':
      return 'El registro con correo y contraseña aún no está activado en Firebase Authentication. Activá el proveedor "Correo electrónico/contraseña" (no solo Google) en Firebase Console.';
    case 'auth/unauthorized-domain': {
      const host = typeof window !== 'undefined' ? window.location.hostname : '';
      return `Este dominio${host ? ` (${host})` : ''} no está autorizado en Firebase Authentication. Agregalo en Firebase Console → Authentication → Settings → Authorized domains.`;
    }
    case 'auth/email-already-in-use':
      return 'Este correo ya tiene una cuenta. Probá iniciar sesión o recuperar tu contraseña.';
    case 'auth/invalid-email':
      return 'Ingresá un correo electrónico válido.';
    case 'auth/weak-password':
      return 'La contraseña debe tener al menos 6 caracteres.';
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return 'Correo o contraseña incorrectos.';
    case 'auth/popup-blocked':
      return 'El navegador bloqueó la ventana de Google. Permití las ventanas emergentes e intentá nuevamente.';
    case 'auth/popup-closed-by-user':
      return 'Cerraste la ventana de Google antes de completar el ingreso.';
    case 'auth/network-request-failed':
      return 'Error de red al conectar con Firebase. Revisá tu conexión e intentá nuevamente.';
    case 'auth/too-many-requests':
      return 'Demasiados intentos seguidos. Esperá unos minutos e intentá nuevamente.';
    default:
      return code
        ? `No pudimos completar el acceso (${code}). Verificá tus datos e intentá otra vez.`
        : 'No pudimos completar el acceso. Verificá tus datos e intentá otra vez.';
  }
}

export function AuthModal({
  isOpen,
  initialMode = 'register',
  onClose,
  onSignInGoogle,
}: AuthModalProps) {
  const [mode, setMode] = useState<AuthModalMode>(initialMode);
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [infoMsg, setInfoMsg] = useState('');

  useEffect(() => {
    if (isOpen) {
      setMode(initialMode);
      setErrorMsg('');
      setInfoMsg('');
    }
  }, [isOpen, initialMode]);

  if (!isOpen) return null;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setInfoMsg('');

    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || !cleanEmail.includes('@')) {
      setErrorMsg('Ingresá un correo electrónico válido.');
      return;
    }

    if (mode === 'reset') {
      setSubmitting(true);
      try {
        await sendPasswordResetEmail(auth, cleanEmail);
        setInfoMsg(`Te enviamos un enlace para restablecer tu contraseña a ${cleanEmail}.`);
      } catch (err) {
        const code = (err as { code?: string })?.code;
        setErrorMsg(mapFirebaseAuthError(code));
      } finally {
        setSubmitting(false);
      }
      return;
    }

    if (password.length < 6) {
      setErrorMsg('La contraseña debe tener al menos 6 caracteres.');
      return;
    }

    if (mode === 'register') {
      const cleanName = sanitizeText(fullName, BLUEPRINT_LIMITS.NAME_MAX);
      if (cleanName.length < BLUEPRINT_LIMITS.NAME_MIN) {
        setErrorMsg('Ingresá tu nombre completo (mínimo 2 caracteres).');
        return;
      }

      setSubmitting(true);
      try {
        const cred = await createUserWithEmailAndPassword(auth, cleanEmail, password);
        try {
          await updateProfile(cred.user, { displayName: cleanName });
        } catch {
          // Non-fatal profile name update failure
        }
        try {
          await sendEmailVerification(cred.user);
        } catch {
          // User can resend verification from EmailVerificationNotice
        }
        setPassword('');
        onClose();
      } catch (err) {
        const code = (err as { code?: string })?.code;
        setErrorMsg(mapFirebaseAuthError(code));
      } finally {
        setSubmitting(false);
      }
      return;
    }

    // Login mode
    setSubmitting(true);
    try {
      await signInWithEmailAndPassword(auth, cleanEmail, password);
      setPassword('');
      onClose();
    } catch (err) {
      const code = (err as { code?: string })?.code;
      setErrorMsg(mapFirebaseAuthError(code));
    } finally {
      setSubmitting(false);
    }
  };

  const handleGoogleClick = async () => {
    setErrorMsg('');
    setSubmitting(true);
    try {
      await onSignInGoogle();
      onClose();
    } catch (err) {
      const code = (err as { code?: string })?.code;
      setErrorMsg(mapFirebaseAuthError(code));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#131642]/55 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label="Acceso de usuario"
    >
      <div className="bg-[#F7F4FF] border border-[#D6CCFF] rounded-2xl max-w-md w-full shadow-2xl shadow-[#131642]/20 overflow-hidden animate-bx-enter">
        <div className="h-1 w-full bx-gradient-brand" aria-hidden="true" />
        {/* Header */}
        <div className="px-6 py-4 border-b border-[#D6CCFF] flex items-center justify-between bg-[#EDE7FF]/40">
          <div>
            <h2 className="font-display text-lg font-bold text-[#131642]">
              {mode === 'register'
                ? 'Crear cuenta de cliente'
                : mode === 'login'
                  ? 'Iniciar sesión'
                  : 'Recuperar contraseña'}
            </h2>
            <p className="text-xs text-[#43426F] mt-0.5">
              {mode === 'register'
                ? 'Registrate en 1 clic con Google o con tu correo electrónico.'
                : mode === 'login'
                  ? 'Ingresá con Google o con tu correo para seguir tus pedidos.'
                  : 'Te enviaremos un enlace a tu correo.'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar"
            className="w-8 h-8 rounded-lg flex items-center justify-center text-[#5B5988] hover:bg-[#DDD5FF] hover:text-[#131642] transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Mode Tabs */}
        {mode !== 'reset' && (
          <div className="px-6 pt-4">
            <div className="grid grid-cols-2 gap-1 p-1 bg-[#EDE7FF] border border-[#D6CCFF] rounded-lg">
              <button
                type="button"
                onClick={() => {
                  setMode('register');
                  setErrorMsg('');
                  setInfoMsg('');
                }}
                className={`py-2 text-xs font-semibold rounded-md transition-all ${
                  mode === 'register'
                    ? 'bg-[#F7F4FF] text-[#131642] shadow-sm ring-1 ring-[#C4B5FD]/70'
                    : 'text-[#43426F] hover:text-[#131642]'
                }`}
              >
                Registrarme
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode('login');
                  setErrorMsg('');
                  setInfoMsg('');
                }}
                className={`py-2 text-xs font-semibold rounded-md transition-all ${
                  mode === 'login'
                    ? 'bg-[#F7F4FF] text-[#131642] shadow-sm ring-1 ring-[#C4B5FD]/70'
                    : 'text-[#43426F] hover:text-[#131642]'
                }`}
              >
                Ya tengo cuenta
              </button>
            </div>
          </div>
        )}

        <div className="p-6 space-y-4">
          {mode !== 'reset' && (
            <>
              <button
                type="button"
                disabled={submitting}
                onClick={() => void handleGoogleClick()}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-[#F7F4FF] border border-[#A78BFA] text-[#131642] text-xs font-bold rounded-lg hover:bg-[#EDE7FF] shadow-2xs transition-colors disabled:opacity-60"
              >
                <LogIn className="w-4 h-4 text-[#2D3282]" />
                Continuar con Google (1 clic)
              </button>

              <div className="relative flex items-center">
                <div className="flex-grow border-t border-[#D6CCFF]" />
                <span className="shrink mx-3 text-[11px] text-[#5B5988]">
                  o usá tu correo y contraseña
                </span>
                <div className="flex-grow border-t border-[#D6CCFF]" />
              </div>
            </>
          )}

          <form onSubmit={handleSubmit} className="space-y-3.5">
            {mode === 'register' && (
              <div>
                <label className="block text-xs font-medium text-[#2E2D59] mb-1">
                  Nombre y apellido
                </label>
                <div className="relative">
                  <UserIcon className="w-4 h-4 text-[#4C39C7] absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    required
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    maxLength={BLUEPRINT_LIMITS.NAME_MAX}
                    placeholder="Ej. Carlos Mendoza"
                    className="w-full pl-9 pr-3 py-2 text-sm border border-[#C4B5FD] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#84CC16]/25 focus:border-[#2D3282]"
                  />
                </div>
              </div>
            )}

            <div>
              <label className="block text-xs font-medium text-[#2E2D59] mb-1">
                Correo electrónico
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 text-[#4C39C7] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  maxLength={BLUEPRINT_LIMITS.EMAIL_MAX}
                  placeholder="ejemplo@correo.com"
                  className="w-full pl-9 pr-3 py-2 text-sm border border-[#C4B5FD] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#84CC16]/25 focus:border-[#2D3282]"
                />
              </div>
            </div>

            {mode !== 'reset' && (
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-xs font-medium text-[#2E2D59]">
                    Contraseña
                  </label>
                  {mode === 'login' && (
                    <button
                      type="button"
                      onClick={() => {
                        setMode('reset');
                        setErrorMsg('');
                        setInfoMsg('');
                      }}
                      className="text-[11px] font-medium text-[#2D3282] hover:text-[#4D7C0F]"
                    >
                      ¿Olvidaste tu contraseña?
                    </button>
                  )}
                </div>
                <div className="relative">
                  <Lock className="w-4 h-4 text-[#4C39C7] absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type={showPassword ? 'text' : 'password'}
                    required
                    minLength={6}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Mínimo 6 caracteres"
                    className="w-full pl-9 pr-10 py-2 text-sm border border-[#C4B5FD] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#84CC16]/25 focus:border-[#2D3282]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? 'Ocultar contraseña' : 'Ver contraseña'}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-[#2D3282]"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>
            )}

            {errorMsg && (
              <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg p-3 leading-relaxed">
                {errorMsg}
              </p>
            )}

            {infoMsg && (
              <div className="text-xs text-[#131642] bg-[#ECFCCB] border border-[#BEF264] rounded-lg p-3 flex items-start gap-2 leading-relaxed">
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-[#4D7C0F]" />
                <span>{infoMsg}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full py-2.5 px-4 bx-gradient-brand bx-gradient-brand-hover text-white text-sm font-semibold rounded-lg shadow-sm shadow-[#131642]/15 transition-all disabled:opacity-60"
            >
              {submitting
                ? 'Procesando...'
                : mode === 'register'
                  ? 'Crear cuenta'
                  : mode === 'login'
                    ? 'Ingresar con mi correo'
                    : 'Enviar enlace de recuperación'}
            </button>

            {mode === 'reset' && (
              <button
                type="button"
                onClick={() => {
                  setMode('login');
                  setErrorMsg('');
                  setInfoMsg('');
                }}
                className="w-full py-2 text-xs font-medium text-[#43426F] hover:text-[#131642]"
              >
                Volver a iniciar sesión
              </button>
            )}
          </form>
        </div>
      </div>
    </div>
  );
}
