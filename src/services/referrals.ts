import { supabase } from '../lib/supabase';

export interface ValidateReferralResult {
  valid: boolean;
  message?: string;
}

export interface RegisterReferralResult {
  success: boolean;
  message?: string;
}

export async function validateReferralCode(code: string): Promise<ValidateReferralResult> {
  const cleaned = code.trim().toUpperCase();
  if (!cleaned) {
    return { valid: false, message: 'Ingresa un código de referido' };
  }

  const { data, error } = await supabase.rpc('validate_referral_code', {
    p_code: cleaned,
  });

  if (error) {
    return {
      valid: false,
      message: 'No pudimos validar el código de referido en este momento.',
    };
  }

  const res = data as ValidateReferralResult | null;
  return {
    valid: Boolean(res?.valid),
    message: res?.message,
  };
}

export async function registerStoreReferral(
  storeId: string,
  referralCode: string,
): Promise<RegisterReferralResult> {
  const cleaned = referralCode.trim().toUpperCase();
  if (!storeId || !cleaned) {
    return { success: false, message: 'Código o tienda inválida' };
  }

  const { data, error } = await supabase.rpc('register_store_referral', {
    p_store_id: storeId,
    p_referral_code: cleaned,
  });

  if (error) {
    return {
      success: false,
      message: error.message || 'No se pudo registrar el código de referido',
    };
  }

  const res = data as RegisterReferralResult | null;
  return {
    success: Boolean(res?.success),
    message: res?.message,
  };
}
