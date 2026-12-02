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
  return await signInWithPhoneNumber(auth, phoneE164);
}

/**
 * Confirma el código OTP de 6 dígitos y retorna el Firebase ID Token firmado.
 * Luego cierra la sesión temporal de Firebase Auth.
 */
export async function confirmFirebaseSmsOtp(
  confirmationResult: SmsConfirmationResult,
  code: string,
): Promise<string> {
  const credential = await confirmationResult.confirm(code.trim());
  if (!credential?.user) {
    throw new Error('No se pudo verificar el código SMS.');
  }
  const idToken = await credential.user.getIdToken();
  try {
    await signOut(getAuth());
  } catch {
    // ignore
  }
  return idToken;
}
