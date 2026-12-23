import {QueryClientProvider} from '@tanstack/react-query';
import React, {useEffect, useState} from 'react';
import {StatusBar, AppState, DeviceEventEmitter, Linking} from 'react-native';
import {SafeAreaProvider} from 'react-native-safe-area-context';
import {NavigationContainer, type LinkingOptions} from '@react-navigation/native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  getMessaging,
  getToken,
  onMessage,
  onTokenRefresh,
  onNotificationOpenedApp,
  getInitialNotification,
} from '@react-native-firebase/messaging';
import notifee, {AndroidImportance, EventType} from 'react-native-notify-kit';
import {RootNavigator} from './src/navigation/RootNavigator';
import {useDatabase} from './src/hooks/useDatabase';
import {useSync} from './src/hooks/useSync';
import {AlertModal} from './src/components/ui/AlertModal';
import {LogoutConfirmModal} from './src/components/ui/LogoutConfirmModal';
import {Toast} from './src/components/ui/Toast';
import {SplashScreen} from './src/components/ui/SplashScreen';
import {supabase} from './src/lib/supabase';
import {register_fcm_token, syncPendingDeviceToken} from './src/services/deviceService';
import {flushPendingWidgetCredits} from './src/services/quickCreditWidget';
import {createCredit} from './src/services/credits';
import {AuthProvider} from './src/context/AuthContext';
import {SwipeNavigationProvider} from './src/context/SwipeNavigationContext';
import {queryClient} from './src/lib/queryClient';

function useFirebaseNotifications() {
  useEffect(() => {
    let mounted = true;
    let unsubscribeMessage: (() => void) | null = null;
    let unsubscribeRefresh: (() => void) | null = null;
    let unsubscribeOpenedApp: (() => void) | null = null;
    let authSubscription: {unsubscribe: () => void} | null = null;

    const setupNotificationsSafe = async () => {
      try {
        // 1. Configurar Notifee (permisos y canal) de forma protegida
        let channelId = 'mensajes';
        try {
          const settings = await notifee.requestPermission();
          console.log('FCM_PERMISO_STATUS:', (settings as any)?.authorizationStatus);

          await notifee.createChannel({
            id: 'mensajes',
            name: 'Mensajes',
            importance: AndroidImportance.HIGH,
            sound: 'default',
            vibration: true,
          });
          console.log('FCM_CANAL_CREADO: mensajes');
        } catch (notifeeErr) {
          console.warn('Error configurando canal Notifee:', notifeeErr);
        }

        if (!mounted) return;

        // 2. Inicializar Firebase Messaging
        let messaging: any = null;
        try {
          messaging = getMessaging();
        } catch (msgInitErr) {
          console.warn('No se pudo inicializar Firebase Messaging:', msgInitErr);
          return;
        }

        if (!messaging || !mounted) return;

        // 3. Obtener el token FCM de forma segura
        try {
          const token = await getToken(messaging);
          if (mounted && token) {
            console.log('FCM_TOKEN:', token);
            await register_fcm_token(token);
          }
        } catch (tokenError) {
          console.warn('No fue posible obtener el token FCM (posible falta de Google Play Services o red):', tokenError);
        }

        if (!mounted) return;

        // 4. Suscripción a rotación de tokens
        try {
          unsubscribeRefresh = onTokenRefresh(messaging, token => {
            console.log('FCM_TOKEN_REFRESCADO:', token);
            register_fcm_token(token);
          });
        } catch (refreshErr) {
          console.warn('Error en onTokenRefresh:', refreshErr);
        }

        // 5. Suscripción a mensajes en primer plano
        try {
          unsubscribeMessage = onMessage(messaging, async remoteMessage => {
            console.log('FCM_MENSAJE_RECIBIDO:', JSON.stringify(remoteMessage));
            const title = String(
              remoteMessage?.notification?.title ??
                remoteMessage?.data?.title ??
                'Nuevo mensaje',
            );
            const body = String(
              remoteMessage?.notification?.body ??
                remoteMessage?.data?.body ??
                'Tienes un mensaje nuevo.',
            );

            try {
              const notificationId = await notifee.displayNotification({
                title,
                body,
                data: (remoteMessage?.data as any) || {},
                android: {
                  channelId: 'mensajes',
                  pressAction: {id: 'default'},
                },
                ios: {sound: 'default'},
              });
              console.log('FCM_MOSTRADA_ID:', notificationId);
            } catch (notificationError) {
              console.warn('No fue posible mostrar la notificación:', notificationError);
            }

            // Invalidar de inmediato las consultas para actualizar la interfaz en tiempo real
            try {
              await queryClient.invalidateQueries({ queryKey: ['customer-portal'] });
              await queryClient.invalidateQueries({ queryKey: ['customers'] });
              await queryClient.invalidateQueries({ queryKey: ['dashboard'] });
              await queryClient.invalidateQueries({ queryKey: ['customer'] });
              await queryClient.invalidateQueries({ queryKey: ['total-receivable'] });
              await queryClient.invalidateQueries({ queryKey: ['overdue'] });
              await queryClient.invalidateQueries({ queryKey: ['stats'] });
              await queryClient.invalidateQueries({ queryKey: ['profile'] });
              await queryClient.invalidateQueries({ queryKey: ['customer-stores-statuses'] });
              await queryClient.invalidateQueries({ queryKey: ['store-statuses-merchant'] });
            } catch (invErr) {
              console.warn('Error invalidando queries tras notificación FCM:', invErr);
            }
          });
        } catch (onMessageErr) {
          console.warn('Error en onMessage:', onMessageErr);
        }

        // 6. Apertura de la app desde notificación en segundo plano
        try {
          unsubscribeOpenedApp = onNotificationOpenedApp(messaging, remoteMessage => {
            console.log('FCM_ABIERTA_DESDE_BACKGROUND:', JSON.stringify(remoteMessage));
            if (remoteMessage?.data?.type === 'store_status') {
              DeviceEventEmitter.emit('tenderito-open-status', {
                storeId: remoteMessage.data.store_id,
                statusId: remoteMessage.data.status_id,
              });
            }
          });
        } catch (openedAppErr) {
          console.warn('Error en onNotificationOpenedApp:', openedAppErr);
        }

        // 7. Apertura en frío (cold start) desde notificación terminada
        try {
          getInitialNotification(messaging).then(remoteMessage => {
            if (remoteMessage?.data?.type === 'store_status') {
              setTimeout(() => {
                DeviceEventEmitter.emit('tenderito-open-status', {
                  storeId: remoteMessage.data?.store_id,
                  statusId: remoteMessage.data?.status_id,
                });
              }, 1200);
            }
          }).catch(() => {});

          notifee.getInitialNotification().then(initial => {
            if (initial?.notification?.data?.type === 'store_status') {
              setTimeout(() => {
                DeviceEventEmitter.emit('tenderito-open-status', {
                  storeId: initial.notification?.data?.store_id,
                  statusId: initial.notification?.data?.status_id,
                });
              }, 1200);
            }
          }).catch(() => {});
        } catch (_coldErr) {}
      } catch (err) {
        console.warn('Excepción general en setupNotificationsSafe:', err);
      }
    };

    // Actualizar consultas al regresar a la app desde segundo plano
    const syncWidgetQueueAndRefresh = () => {
      flushPendingWidgetCredits(createCredit)
        .then(count => {
          if (count > 0) {
            queryClient.invalidateQueries({ queryKey: ['customers'] });
            queryClient.invalidateQueries({ queryKey: ['dashboard'] });
            queryClient.invalidateQueries({ queryKey: ['total-receivable'] });
            queryClient.invalidateQueries({ queryKey: ['overdue'] });
            queryClient.invalidateQueries({ queryKey: ['stats'] });
          }
        })
        .catch(() => {});
    };

    syncWidgetQueueAndRefresh();

    const appStateSub = AppState.addEventListener('change', nextState => {
      if (nextState === 'active') {
        syncWidgetQueueAndRefresh();
        queryClient.invalidateQueries({ queryKey: ['customer-portal'] });
        queryClient.invalidateQueries({ queryKey: ['customers'] });
        queryClient.invalidateQueries({ queryKey: ['dashboard'] });
        queryClient.invalidateQueries({ queryKey: ['overdue'] });
      }
    });

    // Actualizar cuando se interactúa o recibe evento en primer plano de notificaciones
    let unsubscribeNotifee: (() => void) | null = null;
    try {
      unsubscribeNotifee = notifee.onForegroundEvent(({ type, detail }) => {
        queryClient.invalidateQueries({ queryKey: ['customer-portal'] });
        queryClient.invalidateQueries({ queryKey: ['customers'] });
        queryClient.invalidateQueries({ queryKey: ['dashboard'] });
        queryClient.invalidateQueries({ queryKey: ['customer-stores-statuses'] });
        queryClient.invalidateQueries({ queryKey: ['store-statuses-merchant'] });

        if (type === EventType.PRESS && detail.notification?.data?.type === 'store_status') {
          DeviceEventEmitter.emit('tenderito-open-status', {
            storeId: detail.notification.data.store_id,
            statusId: detail.notification.data.status_id,
          });
        }
      });
    } catch (_e) {}

    // Pequeño retardo (600ms) para garantizar que la Activity nativa esté totalmente lista
    const timer = setTimeout(() => {
      setupNotificationsSafe();
    }, 600);

    const {
      data: {subscription},
    } = supabase.auth.onAuthStateChange((event, session) => {
      if (
        session?.user &&
        (event === 'SIGNED_IN' ||
          event === 'INITIAL_SESSION' ||
          event === 'TOKEN_REFRESHED')
      ) {
        syncPendingDeviceToken();
      }
    });
    authSubscription = subscription;

    return () => {
      mounted = false;
      clearTimeout(timer);
      unsubscribeMessage?.();
      unsubscribeRefresh?.();
      unsubscribeOpenedApp?.();
      authSubscription?.unsubscribe();
      appStateSub.remove();
      unsubscribeNotifee?.();
    };
  }, []);
}


const PENDING_REFERRAL_KEY = 'pending_referral_code';

function extractReferralCodeFromUrl(url: string | null): string | null {
  if (!url) return null;
  const match = url.match(/[?&]ref=([^&#]+)/i);
  if (!match?.[1]) return null;
  try {
    const decoded = decodeURIComponent(match[1]).trim().toUpperCase();
    return decoded || null;
  } catch {
    const fallback = match[1].trim().toUpperCase();
    return fallback || null;
  }
}

function normalizeRegistroUrl(url: string): string {
  return url.replace(
    /^((?:https?:\/\/(?:www\.)?tenderito\.online|tenderito:\/?)\/?)registro(?=[/?#]|$)/i,
    '$1register',
  );
}

async function savePendingReferralFromUrl(url: string | null) {
  const ref = extractReferralCodeFromUrl(url);
  if (ref) {
    try {
      await AsyncStorage.setItem(PENDING_REFERRAL_KEY, ref);
    } catch {}
  }
}

const linking: LinkingOptions<any> = {
  prefixes: [
    'tenderito://',
    'https://tenderito.online',
    'https://www.tenderito.online',
  ],
  config: {
    screens: {
      Login: 'login',
      Register: {
        path: 'register',
        parse: {
          ref: (value: string) => value.trim().toUpperCase(),
        },
      },
      CustomerRegister: 'customer-register',
      ForgotPassword: 'forgot-password',
      NewCredit: {
        path: 'new-credit',
        parse: {
          customerId: (value: string) => value,
          amount: (value: string) => value,
          concept: (value: string) => {
            try {
              return decodeURIComponent(value);
            } catch {
              return value;
            }
          },
        },
      },
    },
  },
  async getInitialURL() {
    const url = await Linking.getInitialURL();
    await savePendingReferralFromUrl(url);
    return url ? normalizeRegistroUrl(url) : url;
  },
  subscribe(listener) {
    const subscription = Linking.addEventListener('url', ({url}) => {
      savePendingReferralFromUrl(url);
      listener(normalizeRegistroUrl(url));
    });
    return () => subscription.remove();
  },
};

function AppContent() {
  useDatabase();
  useSync();
  const [splashDone, setSplashDone] = useState(false);

  return (
    <SwipeNavigationProvider>
      <NavigationContainer linking={linking}>
        <RootNavigator />
      </NavigationContainer>
      <AlertModal />
      <LogoutConfirmModal />
      <Toast />
      {!splashDone && <SplashScreen onFinish={() => setSplashDone(true)} />}
    </SwipeNavigationProvider>
  );
}

function App(): React.JSX.Element {
  useFirebaseNotifications();
  return (
    <SafeAreaProvider>
      <QueryClientProvider client={queryClient}>
        <StatusBar
          barStyle="dark-content"
          backgroundColor="#FFFFFF"
          translucent={false}
        />
        <AuthProvider>
          <AppContent />
        </AuthProvider>
      </QueryClientProvider>
    </SafeAreaProvider>
  );
}

export default App;
