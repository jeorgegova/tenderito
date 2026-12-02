export function normalizeDocument(document: string): string {
  return document
    .trim()
    .toUpperCase()
    .replace(/[^0-9A-Z]/g, '');
}

// Supabase Auth necesita un identificador tipo correo. Este correo interno
// nunca se muestra ni se usa para enviar mensajes al cliente.
export function customerAuthEmail(document: string): string {
  return `cliente.${normalizeDocument(document)}@login.tenderito.app`;
}

/**
 * Traduce errores técnicos de Supabase Auth / PostgreSQL a mensajes claros
 * y comprensibles para clientes no técnicos durante la activación de cuenta.
 */
export function getFriendlyActivationError(
  errorMessage?: string | null,
  phoneMasked?: string | null,
): string {
  const msg = (errorMessage || '').toLowerCase();

  if (
    msg.includes('database error saving new user') ||
    msg.includes('los datos del cliente no coinciden')
  ) {
    if (phoneMasked === 'Sin teléfono') {
      return 'Tu cuenta aún no tiene un número de celular registrado en la tienda. Pídele a tu tendero que agregue tu celular para poder activarla.';
    }
    const hint = phoneMasked ? ` (empieza por ${phoneMasked})` : '';
    return `El número de celular que ingresaste no coincide con el que registró tu tendero${hint}. Verifica el número o pídele a tu tendero que lo actualice.`;
  }

  if (
    msg.includes('password') &&
    (msg.includes('least') || msg.includes('weak') || msg.includes('short'))
  ) {
    return 'La contraseña es muy corta o insegura. Debe tener al menos 6 caracteres.';
  }

  if (
    msg.includes('rate limit') ||
    msg.includes('too many requests') ||
    msg.includes('429')
  ) {
    return 'Has hecho demasiados intentos seguidos. Por favor espera un par de minutos e intenta de nuevo.';
  }

  if (
    msg.includes('network') ||
    msg.includes('failed to fetch') ||
    msg.includes('fetch') ||
    msg.includes('timeout')
  ) {
    return 'No pudimos conectarnos a internet. Revisa tu conexión Wi-Fi o datos móviles e intenta de nuevo.';
  }

  if (msg.includes('invalid') && msg.includes('email')) {
    return 'El número de documento debe contener solo números, sin letras ni espacios.';
  }

  return 'No pudimos completar la solicitud en este momento. Verifica tus datos e intenta de nuevo.';
}
