export interface FriendlySignUpError {
  message: string;
  isAlreadyRegistered: boolean;
}

export const EMAIL_ALREADY_REGISTERED_MESSAGE =
  'Este correo electrónico ya está registrado en Tenderito. Inicia sesión con tu cuenta o usa la opción de recuperar contraseña.';

/**
 * Traduce errores comunes de Supabase Auth durante el registro (signUp)
 * a mensajes claros y amigables en español.
 */
export function getFriendlySignUpError(
  errorMessage?: string | null,
): FriendlySignUpError {
  const msg = (errorMessage || '').toLowerCase();

  if (
    msg.includes('already registered') ||
    msg.includes('already exists') ||
    msg.includes('ya está registrado')
  ) {
    return {
      message: EMAIL_ALREADY_REGISTERED_MESSAGE,
      isAlreadyRegistered: true,
    };
  }

  if (
    msg.includes('password should be at least') ||
    msg.includes('weak password') ||
    (msg.includes('password') && (msg.includes('least') || msg.includes('short')))
  ) {
    return {
      message: 'La contraseña debe tener al menos 6 caracteres.',
      isAlreadyRegistered: false,
    };
  }

  if (
    msg.includes('invalid email') ||
    msg.includes('unable to validate email') ||
    (msg.includes('email') && msg.includes('invalid'))
  ) {
    return {
      message: 'El correo electrónico ingresado no es válido.',
      isAlreadyRegistered: false,
    };
  }

  if (
    msg.includes('rate limit') ||
    msg.includes('too many requests') ||
    msg.includes('429')
  ) {
    return {
      message: 'Se realizaron demasiados intentos. Espera un momento e intenta de nuevo.',
      isAlreadyRegistered: false,
    };
  }

  if (
    msg.includes('network') ||
    msg.includes('failed to fetch') ||
    msg.includes('timeout')
  ) {
    return {
      message: 'No pudimos conectarnos a internet. Revisa tu conexión e intenta de nuevo.',
      isAlreadyRegistered: false,
    };
  }

  return {
    message: 'No se pudo completar el registro. Verifica tus datos e intenta de nuevo.',
    isAlreadyRegistered: false,
  };
}
