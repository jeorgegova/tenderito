import React, { useState, useRef, useMemo, useCallback, useEffect } from 'react';
import {
  Image,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import Ionicons from '@react-native-vector-icons/ionicons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { DynamicBrandCurves } from '../components/ui/DynamicBrandCurves';
import { Input } from '../components/ui/Input';
import { PrivacyPolicyConsent } from '../components/ui/PrivacyPolicyConsent';
import { showAlert } from '../components/ui/AlertModal';
import { useResponsive } from '../hooks/useResponsive';
import { supabase } from '../lib/supabase';
import { getFriendlySignUpError, EMAIL_ALREADY_REGISTERED_MESSAGE } from '../lib/authErrors';
import { validateReferralCode, registerStoreReferral } from '../services/referrals';
import { Colors } from '../theme';

const PENDING_REFERRAL_KEY = 'pending_referral_code';

export function RegisterScreen({ navigation, route }: any) {
  const insets = useSafeAreaInsets();
  const { isSmall, isCompact, isTablet } = useResponsive();
  const [storeName, setStoreName] = useState('');
  const [phone, setPhone] = useState('');
  const [merchantName, setMerchantName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [referralCode, setReferralCode] = useState('');
  const [referralStatus, setReferralStatus] = useState<'idle' | 'checking' | 'valid' | 'invalid'>('idle');
  const [referralMessage, setReferralMessage] = useState<string | null>(null);
  const [acceptedPrivacy, setAcceptedPrivacy] = useState(false);
  const [loading, setLoading] = useState(false);

  // Validación estilo Formik (touched + errors en tiempo real)
  const [touched, setTouched] = useState<Record<string, boolean>>({});

  const phoneRef = useRef<TextInput>(null);
  const merchantNameRef = useRef<TextInput>(null);
  const emailRef = useRef<TextInput>(null);
  const passwordRef = useRef<TextInput>(null);
  const confirmPasswordRef = useRef<TextInput>(null);
  const referralRef = useRef<TextInput>(null);

  const checkReferralCode = useCallback(async (codeToCheck: string): Promise<boolean> => {
    const trimmed = codeToCheck.trim().toUpperCase();
    if (!trimmed) {
      setReferralStatus('idle');
      setReferralMessage(null);
      return true;
    }
    setReferralStatus('checking');
    setReferralMessage(null);
    const res = await validateReferralCode(trimmed);
    if (res.valid) {
      setReferralStatus('valid');
      setReferralMessage(res.message || 'Código de referido válido');
      return true;
    }
    setReferralStatus('invalid');
    setReferralMessage(res.message || 'Código de referido no válido o inactivo');
    return false;
  }, []);

  useEffect(() => {
    let active = true;
    const paramRef =
      typeof route?.params?.ref === 'string'
        ? route.params.ref.trim().toUpperCase()
        : '';

    const loadReferral = async () => {
      if (paramRef) {
        try {
          await AsyncStorage.setItem(PENDING_REFERRAL_KEY, paramRef);
        } catch {}
        if (!active) return;
        setReferralCode(paramRef);
        await checkReferralCode(paramRef);
        return;
      }

      try {
        const stored = (await AsyncStorage.getItem(PENDING_REFERRAL_KEY))?.trim().toUpperCase() || '';
        if (stored && active) {
          setReferralCode(stored);
          await checkReferralCode(stored);
        }
      } catch {}
    };

    loadReferral();
    return () => {
      active = false;
    };
  }, [route?.params?.ref, checkReferralCode]);

  const logoW = isSmall ? 175 : isCompact ? 200 : 220;
  const logoH = Math.round(logoW * (120 / 220));

  const errors = useMemo(() => {
    const errs: Record<string, string> = {};
    if (!storeName.trim()) {
      errs.storeName = 'El nombre de la tienda es requerido';
    }
    const cleanPhone = phone.replace(/[^0-9]/g, '');
    if (!cleanPhone) {
      errs.phone = 'El teléfono de contacto es requerido';
    } else if (cleanPhone.length < 10 || cleanPhone.length > 12) {
      errs.phone = 'El celular debe tener entre 10 y 12 dígitos';
    }
    if (!merchantName.trim()) {
      errs.merchantName = 'Tu nombre completo es requerido';
    }
    const cleanEmail = email.trim();
    if (!cleanEmail) {
      errs.email = 'El correo electrónico es requerido';
    } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      errs.email = 'Ingresa un correo electrónico válido';
    }
    if (!password) {
      errs.password = 'La contraseña es requerida';
    } else if (password.length < 6) {
      errs.password = 'La contraseña debe tener al menos 6 caracteres';
    }
    if (!confirmPassword) {
      errs.confirmPassword = 'Debes confirmar tu contraseña';
    } else if (confirmPassword !== password) {
      errs.confirmPassword = 'Las contraseñas no coinciden';
    }
    return errs;
  }, [storeName, merchantName, email, password, confirmPassword]);

  const handleBlur = (field: string) => {
    setTouched(prev => ({ ...prev, [field]: true }));
  };

  // Al digitar confirmar contraseña, valida inmediatamente si no coincide
  const confirmPasswordError =
    (touched.confirmPassword || confirmPassword.length > 0) && errors.confirmPassword
      ? errors.confirmPassword
      : undefined;

  const passwordError =
    (touched.password || (password.length > 0 && password.length < 6 && (touched.confirmPassword || confirmPassword.length > 0))) && errors.password
      ? errors.password
      : touched.password && errors.password
      ? errors.password
      : undefined;

  async function onRegister() {
    setTouched({
      storeName: true,
      phone: true,
      merchantName: true,
      email: true,
      password: true,
      confirmPassword: true,
    });

    if (Object.keys(errors).length > 0) {
      const firstError =
        errors.storeName ||
        errors.phone ||
        errors.merchantName ||
        errors.email ||
        errors.password ||
        errors.confirmPassword;
      return showAlert({
        title: 'Verifica los campos',
        message: firstError,
        type: 'warning',
      });
    }
    if (!acceptedPrivacy) {
      return showAlert({
        title: 'Políticas de privacidad',
        message: 'Debes aceptar las Políticas de privacidad para crear tu tienda.',
        type: 'warning',
      });
    }

    const trimmedReferral = referralCode.trim().toUpperCase();
    if (trimmedReferral && referralStatus !== 'valid') {
      const isValidRef = await checkReferralCode(trimmedReferral);
      if (!isValidRef) {
        return showAlert({
          title: 'Código de referido no válido',
          message: 'El código de referido ingresado no es válido o está inactivo. Corrígelo o déjalo vacío para continuar.',
          type: 'warning',
        });
      }
    }

    setLoading(true);
    const cleanPhone = phone.replace(/[^0-9]/g, '');
    const cleanEmail = email.trim();
    const { data, error } = await supabase.auth.signUp({
      email: cleanEmail,
      password,
      options: {
        data: {
          store_name: storeName,
          phone: cleanPhone,
          store_phone: cleanPhone,
          merchant_name: merchantName,
          subscription_plan: 'free',
        },
      },
    });

    const isDuplicateIdentity =
      !error &&
      data.user &&
      Array.isArray(data.user.identities) &&
      data.user.identities.length === 0;

    if (error || !data.user || isDuplicateIdentity) {
      setLoading(false);
      const friendly = isDuplicateIdentity
        ? { message: EMAIL_ALREADY_REGISTERED_MESSAGE, isAlreadyRegistered: true }
        : getFriendlySignUpError(error?.message);

      if (friendly.isAlreadyRegistered) {
        return showAlert({
          title: 'Correo ya registrado',
          message: friendly.message,
          type: 'info',
          buttons: [
            {
              text: 'Iniciar sesión',
              onPress: () =>
                navigation.navigate('Login', {
                  role: 'store',
                  email: cleanEmail,
                }),
            },
            {
              text: 'Recuperar contraseña',
              onPress: () =>
                navigation.navigate('ForgotPassword', {
                  role: 'store',
                  email: cleanEmail,
                }),
            },
            { text: 'Cerrar', style: 'cancel' },
          ],
        });
      }

      return showAlert({
        title: 'No se pudo registrar',
        message: friendly.message,
        type: 'destructive',
      });
    }

    if (data?.session && data?.user) {
      try {
        await supabase
          .from('profiles')
          .update({ phone: cleanPhone })
          .eq('id', data.user.id);
      } catch (_pErr) {}

      try {
        await supabase
          .from('stores')
          .update({ phone: cleanPhone })
          .eq('owner_id', data.user.id);
      } catch (_sErr) {}

      if (trimmedReferral) {
        try {
          const { data: storeRow } = await supabase
            .from('stores')
            .select('id')
            .eq('owner_id', data.user.id)
            .order('created_at', { ascending: false })
            .limit(1)
            .maybeSingle();

          if (storeRow?.id) {
            await registerStoreReferral(storeRow.id, trimmedReferral);
          }
        } catch (_rErr) {}
      }

      try {
        await AsyncStorage.removeItem(PENDING_REFERRAL_KEY);
      } catch {}
    }

    setLoading(false);

    if (!data.session) {
      return showAlert({
        title: 'Revisa tu correo',
        message:
          'Te enviamos un correo de comprobación. Valida tu cuenta para poder iniciar sesión.',
        type: 'info',
        buttons: [
          {
            text: 'Ir al inicio de sesión',
            onPress: () => navigation.replace('Login'),
          },
        ],
      });
    }

    showAlert({
      title: 'Cuenta creada',
      message: 'Tu cuenta ya está lista para usar.',
      type: 'success',
    });
  }

  return (
    <View style={styles.container}>
      {/* ── Curvas abstractas dinámicas de la app ── */}
      <DynamicBrandCurves position="top-right" />

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={[
          styles.wrap,
          { paddingTop: 16, paddingBottom: insets.bottom + 32 },
          isTablet ? { maxWidth: 480, width: '100%', alignSelf: 'center' } : null,
        ]}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}>
        {/* ── Logo nuevo ── */}
        <View style={styles.logoContainer}>
          <Image
            source={require('../assets/NuevoLogo.png')}
            style={{ width: logoW, height: logoH }}
            resizeMode="contain"
          />
        </View>

        {/* ── Tarjeta del formulario ── */}
        <Card style={styles.card}>
          <Text style={styles.title}>Crear mi tienda gratis</Text>
          <Text style={styles.subtitle}>
            Empieza a organizar los fiados y cuentas de tu negocio en segundos.
          </Text>

          <Input
            label="Nombre de tu tienda"
            value={storeName}
            onChangeText={setStoreName}
            onBlur={() => handleBlur('storeName')}
            error={touched.storeName ? errors.storeName : undefined}
            placeholder="Ej: Tienda La Esquina"
            returnKeyType="next"
            onSubmitEditing={() => phoneRef.current?.focus()}
            blurOnSubmit={false}
          />
          <Input
            ref={phoneRef}
            label="Teléfono de contacto"
            value={phone}
            onChangeText={t => setPhone(t.replace(/[^0-9]/g, '').slice(0, 12))}
            onBlur={() => handleBlur('phone')}
            error={touched.phone ? errors.phone : undefined}
            keyboardType="phone-pad"
            maxLength={12}
            placeholder="Ej: 300 123 4567"
            returnKeyType="next"
            onSubmitEditing={() => merchantNameRef.current?.focus()}
            blurOnSubmit={false}
          />
          <Input
            ref={merchantNameRef}
            label="Tu nombre"
            value={merchantName}
            onChangeText={setMerchantName}
            onBlur={() => handleBlur('merchantName')}
            error={touched.merchantName ? errors.merchantName : undefined}
            placeholder="Ej: Doña María"
            returnKeyType="next"
            onSubmitEditing={() => emailRef.current?.focus()}
            blurOnSubmit={false}
          />
          <Input
            ref={emailRef}
            label="Correo electrónico"
            value={email}
            onChangeText={setEmail}
            onBlur={() => handleBlur('email')}
            error={touched.email ? errors.email : undefined}
            autoCapitalize="none"
            keyboardType="email-address"
            placeholder="tutienda@mail.com"
            returnKeyType="next"
            onSubmitEditing={() => passwordRef.current?.focus()}
            blurOnSubmit={false}
          />
          <Input
            ref={passwordRef}
            label="Contraseña"
            value={password}
            onChangeText={setPassword}
            onBlur={() => handleBlur('password')}
            error={passwordError}
            secureTextEntry
            placeholder="Mínimo 6 caracteres"
            returnKeyType="next"
            onSubmitEditing={() => confirmPasswordRef.current?.focus()}
            blurOnSubmit={false}
          />
          <Input
            ref={confirmPasswordRef}
            label="Confirmar contraseña"
            value={confirmPassword}
            onChangeText={setConfirmPassword}
            onBlur={() => handleBlur('confirmPassword')}
            error={confirmPasswordError}
            secureTextEntry
            placeholder="Repite tu contraseña"
            returnKeyType="next"
            onSubmitEditing={() => referralRef.current?.focus()}
            blurOnSubmit={false}
          />
          <View>
            <Input
              ref={referralRef}
              label="Código de referido (opcional)"
              value={referralCode}
              onChangeText={text => {
                setReferralCode(text.toUpperCase());
                setReferralStatus('idle');
                setReferralMessage(null);
              }}
              onBlur={() => {
                if (referralCode.trim()) {
                  checkReferralCode(referralCode);
                }
              }}
              error={
                referralStatus === 'invalid'
                  ? referralMessage || 'Código de referido no válido o inactivo'
                  : undefined
              }
              autoCapitalize="characters"
              placeholder="Ej: TND-482910"
              returnKeyType="done"
              onSubmitEditing={onRegister}
            />
            {referralStatus === 'checking' ? (
              <Text style={{ fontSize: 12, color: Colors.textSecondary, marginTop: 4, fontWeight: '600' }}>
                Validando código de referido…
              </Text>
            ) : null}
            {referralStatus === 'valid' ? (
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 4 }}>
                <Ionicons name="checkmark-circle" size={15} color="#16A34A" />
                <Text style={{ fontSize: 12, color: '#16A34A', fontWeight: '700' }}>
                  {referralMessage || 'Código de referido válido'}
                </Text>
              </View>
            ) : null}
          </View>

          <PrivacyPolicyConsent
            accepted={acceptedPrivacy}
            onToggle={setAcceptedPrivacy}
          />

          <Button
            title={loading ? 'Creando tienda…' : 'Crear mi tienda gratis'}
            onPress={onRegister}
            disabled={loading || !acceptedPrivacy}
          />

          <View style={styles.loginRow}>
            <Text style={styles.loginPrompt}>¿Ya tienes una tienda? </Text>
            <Pressable onPress={() => navigation.navigate('Login', { role: 'store' })}>
              <Text style={styles.loginLink}>Inicia sesión</Text>
            </Pressable>
          </View>
        </Card>

        {/* ── Sellos de confianza ── */}
        <View style={styles.trust}>
          <View style={styles.trustItem}>
            <Ionicons
              name="shield-checkmark-outline"
              size={13}
              color={Colors.textSecondary}
            />
            <Text style={styles.trustText}>Tus datos siempre seguros</Text>
          </View>
          <View style={styles.trustItem}>
            <Ionicons
              name="cloud-offline-outline"
              size={13}
              color={Colors.textSecondary}
            />
            <Text style={styles.trustText}>Funciona sin internet</Text>
          </View>
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Colors.background,
  },
  scroll: {
    flex: 1,
  },
  wrap: {
    flexGrow: 1,
    paddingHorizontal: 24,
    gap: 16,
  },
  logoContainer: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 8,
  },
  logoImage: {
    width: 220,
    height: 120,
  },
  card: {
    gap: 14,
    padding: 22,
    backgroundColor: '#FFFFFF',
    borderRadius: 22,
    borderWidth: 1.5,
    borderColor: Colors.border,
    shadowColor: '#142033',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.06,
    shadowRadius: 14,
    elevation: 2,
  },
  title: {
    fontSize: 22,
    fontWeight: '800',
    color: Colors.text,
    letterSpacing: -0.3,
  },
  subtitle: {
    fontSize: 13.5,
    color: Colors.textSecondary,
    lineHeight: 19,
    marginTop: -4,
    marginBottom: 4,
  },
  loginRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    marginTop: 6,
    paddingVertical: 4,
  },
  loginPrompt: {
    fontSize: 13,
    color: Colors.textSecondary,
    fontWeight: '500',
  },
  loginLink: {
    fontSize: 13,
    color: Colors.primary,
    fontWeight: '700',
  },
  trust: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: 14,
    marginTop: 8,
    paddingVertical: 6,
    paddingHorizontal: 14,
    borderRadius: 999,
    backgroundColor: 'rgba(255, 255, 255, 0.75)',
    alignSelf: 'center',
    maxWidth: '100%',
  },
  trustItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  trustText: {
    fontSize: 11.5,
    color: Colors.textSecondary,
    fontWeight: '600',
  },
});
