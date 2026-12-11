import {
  getAuth,
  signInWithPhoneNumber,
  signOut,
} from '@react-native-firebase/auth';

export type SmsConfirmationResult = Awaited<ReturnType<typeof signInWithPhoneNumber>>;

/**
 * Envía un código SMS OTP al número E.164 usando Firebase Phone Auth (Móvil).
 */
export async function sendFirebaseSmsOtp(phoneE164: string): Promise<SmsConfirmationResult> {
  const auth = getAuth();
  auth.languageCode = 'es';
  try {
    await signOut(auth);
  } catch {
    // ignore
  }
  return await signInWithPhoneNumber(auth, phoneE164);
}

/**
 * Confirma el código OTP de 6 dígitos y retorna el Firebase ID Token firmado.
 * Si Android ya auto-verificó el SMS en segundo plano (consumiendo la sesión),
 * reutiliza el usuario ya autenticado en Firebase Auth antes de cerrar sesión.
 */
export async function confirmFirebaseSmsOtp(
  confirmationResult: SmsConfirmationResult,
  code: string,
): Promise<string> {
  const auth = getAuth();
  try {
    const credential = await confirmationResult.confirm(code.trim());
    if (credential?.user) {
      const idToken = await credential.user.getIdToken();
      await signOut(auth).catch(() => {});
      return idToken;
    }
  } catch (err: any) {
    const errMsg = String(err?.message || err?.code || '').toLowerCase();
    if (
      (errMsg.includes('session-expired') || errMsg.includes('code-expired')) &&
      auth.currentUser
    ) {
      const idToken = await auth.currentUser.getIdToken();
      await signOut(auth).catch(() => {});
      return idToken;
    }
    throw err;
  }

  if (auth.currentUser) {
    const idToken = await auth.currentUser.getIdToken();
    await signOut(auth).catch(() => {});
    return idToken;
  }

  throw new Error('No se pudo verificar el código SMS.');
}
