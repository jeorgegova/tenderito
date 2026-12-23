import React, { useCallback, useEffect, useState, useRef } from 'react';
import {
  BackHandler,
  Dimensions,
  Image,
  NativeScrollEvent,
  NativeSyntheticEvent,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { KeyboardAwareScrollView } from 'react-native-keyboard-aware-scroll-view';
import { useFocusEffect } from '@react-navigation/native';
import Ionicons from '@react-native-vector-icons/ionicons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { Input } from '../components/ui/Input';
import { MagnetRoleSwitch } from '../components/ui/MagnetRoleSwitch';
import { showAlert } from '../components/ui/AlertModal';
import { supabase } from '../lib/supabase';
import { customerAuthEmail } from '../lib/customerAuth';
import { Colors } from '../theme';
import { getSupportWhatsApp } from '../services/plans';
import {
  markExplicitLogout,
  resolveUserType,
} from '../services/sessionPersistence';
import {
  isStoreInactive,
  resetInactiveStoreNotification,
  showInactiveStoreAlert,
} from '../services/storeStatus';
import { Linking } from 'react-native';
import { useResponsive } from '../hooks/useResponsive';
import { getAppVersion } from '../services/deviceService';

export function LoginScreen({ route, navigation }: any) {
  const { isSmall, isCompact, isTablet } = useResponsive();
  const initialRole = route?.params?.role || 'customer';
  const initialDocument = route?.params?.document || '';
  const initialEmail = route?.params?.email || '';
  const [email, setEmail] = useState(initialEmail);
  const [document, setDocument] = useState(initialDocument);
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<'store' | 'customer'>(initialRole);
  const [loading, setLoading] = useState(false);
  const [pagerWidth, setPagerWidth] = useState(() =>
    Math.max(304, Dimensions.get('window').width - 24),
  );
  const customerPasswordRef = useRef<TextInput>(null);
  const storePasswordRef = useRef<TextInput>(null);
  const pagerRef = useRef<ScrollView>(null);
  const insets = useSafeAreaInsets();
  const appVersion = getAppVersion();

  useEffect(() => {
    if (route?.params?.role) {
      const nextRole = route.params.role as 'store' | 'customer';
      setRole(nextRole);
      pagerRef.current?.scrollTo({
        x: nextRole === 'customer' ? 0 : pagerWidth,
        animated: false,
      });
    }
    if (route?.params?.document !== undefined) {
      setDocument(route.params.document);
    }
    if (route?.params?.email !== undefined) {
      setEmail(route.params.email);
    }
  }, [route?.params?.role, route?.params?.document, route?.params?.email, pagerWidth]);

  useEffect(() => {
    if (role === 'store' && pagerWidth > 0) {
      pagerRef.current?.scrollTo({ x: pagerWidth, animated: false });
    }
  }, [pagerWidth]);

  const handleRoleChange = (nextRole: 'store' | 'customer') => {
    setRole(nextRole);
    pagerRef.current?.scrollTo({
      x: nextRole === 'customer' ? 0 : pagerWidth,
      animated: true,
    });
  };

  const handleMomentumScrollEnd = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    if (pagerWidth <= 0) return;
    const index = Math.round(e.nativeEvent.contentOffset.x / pagerWidth);
    const nextRole: 'customer' | 'store' = index === 1 ? 'store' : 'customer';
    if (nextRole !== role) {
      setRole(nextRole);
    }
  };

  // En el login, presionar atrás no debe hacer nada para mantener la app abierta
  useFocusEffect(
    useCallback(() => {
      const onBackPress = () => {
        return true;
      };

      const subscription = BackHandler.addEventListener(
        'hardwareBackPress',
        onBackPress,
      );
      return () => subscription.remove();
    }, []),
  );

  async function onLogin(targetRole: 'store' | 'customer' = role) {
    if (
      (!email && targetRole === 'store') ||
      (!document && targetRole === 'customer') ||
      !password
    ) {
      return showAlert({
        title: 'Faltan datos',
        message: 'Completa tus datos para ingresar',
        type: 'warning',
      });
    }
    setLoading(true);
    resetInactiveStoreNotification();
    const { data, error } = await supabase.auth.signInWithPassword({
      email: targetRole === 'store' ? email.trim() : customerAuthEmail(document),
      password,
    });
    if (error) {
      setLoading(false);
      return showAlert({
        title: 'No pudimos entrar',
        message: 'Verifica tu correo y contraseña.',
        type: 'destructive',
      });
    }

    if (targetRole === 'store' && data?.user && resolveUserType(data.user) === 'store') {
      const inactive = await isStoreInactive(data.user.id);
      if (inactive) {
        await markExplicitLogout();
        await supabase.auth.signOut().catch(() => {});
        setLoading(false);
        showInactiveStoreAlert();
        return;
      }
    }

    setLoading(false);
  }

  const renderRoleCard = (cardRole: 'customer' | 'store') => {
    const isStore = cardRole === 'store';
    const passRef = isStore ? storePasswordRef : customerPasswordRef;

    return (
      <Card style={[styles.form, isSmall && styles.formSmall]}>
        <View style={styles.formHeader}>
          <Text style={[styles.formTitle, isSmall && styles.formTitleSmall]}>
            {isStore ? 'Acceso para tenderos' : 'Acceso para clientes'}
          </Text>
          <Text style={[styles.formSubtitle, isSmall && styles.formSubtitleSmall]}>
            {isStore
              ? 'Administra tu tienda, tus clientes y tus cuentas por cobrar.'
              : 'Consulta tus fiados y movimientos de tu cuenta en tu tienda.'}
          </Text>
        </View>
        {isStore ? (
          <Input
            label="Correo electrónico"
            value={email}
            onChangeText={setEmail}
            autoCapitalize="none"
            keyboardType="email-address"
            placeholder="tutienda@mail.com"
            returnKeyType="next"
            onSubmitEditing={() => passRef.current?.focus()}
            blurOnSubmit={false}
          />
        ) : (
          <Input
            label="Número de identificación"
            value={document}
            onChangeText={setDocument}
            keyboardType="number-pad"
            placeholder="Tu cédula"
            returnKeyType="next"
            onSubmitEditing={() => passRef.current?.focus()}
            blurOnSubmit={false}
          />
        )}
        <Input
          ref={passRef}
          label="Contraseña"
          value={password}
          onChangeText={setPassword}
          secureTextEntry
          placeholder="••••••••"
          returnKeyType="done"
          onSubmitEditing={() => onLogin(cardRole)}
        />
        <Pressable
          onPress={() =>
            navigation.navigate('ForgotPassword', {
              role: cardRole,
              document: !isStore ? document : undefined,
              email: isStore ? email : undefined,
            })
          }
          style={styles.forgotBtn}>
          <Text style={styles.forgotText}>¿Olvidaste tu contraseña?</Text>
        </Pressable>
        <Button
          title={
            loading
              ? 'Entrando…'
              : isStore
                ? 'Entrar a mi tienda'
                : 'Ver mis fiados'
          }
          onPress={() => onLogin(cardRole)}
          disabled={loading}
        />

        {/* ── Registro dentro del mismo recuadro ── */}
        <View style={styles.registerWrap}>
          <View style={styles.divider} />
          <Text style={styles.dividerText}>¿Primera vez?</Text>
          <View style={styles.divider} />
        </View>
        <Button
          title={
            isStore
              ? 'Crear mi tienda gratis'
              : 'Activar mi cuenta de cliente'
          }
          variant="secondary"
          onPress={() =>
            navigation.navigate(
              isStore ? 'Register' : 'CustomerRegister',
            )
          }
        />
      </Card>
    );
  };

  return (
    <View style={styles.container}>
      {/* Fondo completo de la pantalla */}
      <Image
        source={require('../assets/FondoLogin.png')}
        style={styles.bgImage}
        resizeMode="cover"
      />

      <KeyboardAwareScrollView
        style={styles.scroll}
        contentContainerStyle={[
          styles.wrap,
          { paddingTop: Math.max(insets.top, 14) + 24, paddingBottom: insets.bottom + 32, flexGrow: 1 },
        ]}
        enableOnAndroid={true}
        enableAutomaticScroll={true}
        extraScrollHeight={Platform.OS === 'ios' ? 24 : 48}
        extraHeight={Platform.OS === 'ios' ? 24 : 48}
        keyboardOpeningTime={0}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        bounces={false}>
        {/* ── Logo nuevo limpio sin contornos ni textos duplicados ── */}
        <View style={[styles.logoContainer, isSmall && styles.logoContainerSmall]}>
          <Image
            source={require('../assets/NuevoLogo.png')}
            style={[
              styles.logoImage,
              isSmall ? styles.logoImageSmall : isCompact ? styles.logoImageCompact : null,
            ]}
            resizeMode="contain"
          />
        </View>

        {/* ── Contenedor centralizado para tablets ── */}
        <View
          style={[styles.innerContent, isTablet && styles.innerContentTablet]}
          onLayout={e => {
            const w = e.nativeEvent.layout.width + 24;
            if (w > 24 && Math.abs(w - pagerWidth) > 1) {
              setPagerWidth(w);
            }
          }}>
          {/* ── Selector de rol con efecto Magnet ── */}
          <MagnetRoleSwitch role={role} onChange={handleRoleChange} />

          {/* ── Formulario con scroll horizontal entre Cliente y Tendero ── */}
          <ScrollView
            ref={pagerRef}
            horizontal
            pagingEnabled
            showsHorizontalScrollIndicator={false}
            nestedScrollEnabled
            directionalLockEnabled
            keyboardShouldPersistTaps="handled"
            onMomentumScrollEnd={handleMomentumScrollEnd}
            style={{
              width: pagerWidth,
              marginHorizontal: -12,
              marginTop: -6,
              marginBottom: -14,
              backgroundColor: 'transparent',
            }}>
            <View style={{ width: pagerWidth, paddingHorizontal: 12, paddingTop: 6, paddingBottom: 14 }}>
              {renderRoleCard('customer')}
            </View>
            <View style={{ width: pagerWidth, paddingHorizontal: 12, paddingTop: 6, paddingBottom: 14 }}>
              {renderRoleCard('store')}
            </View>
          </ScrollView>
        </View>

        {/* ── Confianza y versión ── */}
        <View style={styles.trustWrap}>
          <View style={styles.trust}>
            <View style={styles.trustItem}>
              <Ionicons
                name="shield-checkmark-outline"
                size={13}
                color={Colors.textMuted}
              />
              <Text style={styles.trustText}>Tus datos siempre seguros</Text>
            </View>
            <View style={styles.trustItem}>
              <Ionicons
                name="cloud-offline-outline"
                size={13}
                color={Colors.textMuted}
              />
              <Text style={styles.trustText}>Funciona sin internet</Text>
            </View>
          </View>
          <Pressable
            onPress={async () => {
              const phone = await getSupportWhatsApp();
              const msg = encodeURIComponent('Hola, necesito ayuda para ingresar a Tenderito.');
              Linking.openURL(`https://wa.me/${phone}?text=${msg}`);
            }}
            style={{ paddingVertical: 6 }}>
            <Text
              style={{
                fontSize: 12.5,
                fontWeight: '700',
                color: Colors.primary,
                textDecorationLine: 'underline',
              }}>
              ¿Necesitas ayuda? Contactar con soporte
            </Text>
          </Pressable>
          <Text style={styles.versionText}>Versión {appVersion}</Text>
        </View>
      </KeyboardAwareScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Colors.background,
  },
  bgImage: {
    ...StyleSheet.absoluteFillObject,
    width: '100%',
    height: '100%',
  },
  scroll: {
    flex: 1,
    backgroundColor: 'transparent',
  },
  wrap: {
    flexGrow: 1,
    paddingHorizontal: 24,
    gap: 16,
  },
  // Logo
  logoContainer: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 14,
  },
  logoContainerSmall: {
    paddingVertical: 6,
  },
  logoImage: {
    width: 250,
    height: 155,
  },
  logoImageCompact: {
    width: 210,
    height: 130,
  },
  logoImageSmall: {
    width: 175,
    height: 105,
  },
  innerContent: {
    width: '100%',
    gap: 16,
  },
  innerContentTablet: {
    maxWidth: 460,
    alignSelf: 'center',
  },
  // Roles
  roleRow: {
    flexDirection: 'row',
    gap: 10,
  },
  roleRowSmall: {
    gap: 6,
  },
  roleBtn: {
    flex: 1,
    flexDirection: 'row',
    gap: 8,
    paddingVertical: 13,
    paddingHorizontal: 8,
    borderRadius: 16,
    backgroundColor: Colors.card,
    borderWidth: 1.5,
    borderColor: Colors.border,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#142033',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 6,
    elevation: 2,
    minHeight: 46,
  },
  roleBtnSmall: {
    paddingVertical: 10,
    paddingHorizontal: 4,
    minHeight: 42,
    gap: 4,
  },
  roleBtnActive: {
    backgroundColor: '#FFF1E5',
    borderColor: Colors.primary,
  },
  roleTxt: {
    fontSize: 14,
    fontWeight: '700',
    color: Colors.textSecondary,
  },
  roleTxtSmall: {
    fontSize: 12.5,
  },
  roleTxtActive: {
    color: Colors.primary,
  },
  // Formulario
  form: {
    gap: 14,
    padding: 22,
    backgroundColor: 'rgba(255, 255, 255, 0.9)',
    borderRadius: 22,
    borderWidth: 1.5,
    borderColor: 'rgba(255, 255, 255, 0.95)',
    shadowColor: '#142033',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.08,
    shadowRadius: 16,
    elevation: 3,
  },
  formSmall: {
    padding: 16,
    gap: 11,
  },
  formHeader: {
    marginBottom: 2,
    alignItems: 'center',
  },
  formTitle: {
    fontSize: 19,
    fontWeight: '800',
    color: Colors.text,
    textAlign: 'center',
    marginBottom: 4,
  },
  formTitleSmall: {
    fontSize: 17,
    marginBottom: 2,
  },
  formSubtitle: {
    fontSize: 13,
    color: Colors.textSecondary,
    textAlign: 'center',
    lineHeight: 18,
    fontWeight: '500',
  },
  formSubtitleSmall: {
    fontSize: 12,
    lineHeight: 16,
  },
  forgotBtn: {
    alignSelf: 'flex-end',
    marginTop: -6,
    paddingVertical: 4,
  },
  forgotText: {
    fontSize: 13,
    color: Colors.primary,
    fontWeight: '700',
  },
  // Registro
  registerWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginTop: 6,
    marginBottom: 2,
  },
  divider: { flex: 1, height: 1, backgroundColor: Colors.border },
  dividerText: {
    fontSize: 12,
    color: Colors.textSecondary,
    fontWeight: '700',
  },
  // Confianza y versión
  trustWrap: {
    alignItems: 'center',
    gap: 6,
    marginTop: 4,
    marginBottom: 6,
  },
  trust: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: 12,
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
  versionText: {
    fontSize: 11,
    color: Colors.textMuted,
    fontWeight: '600',
    letterSpacing: 0.3,
  },
});
