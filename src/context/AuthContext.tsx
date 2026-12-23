import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react';
import { AppState, AppStateStatus } from 'react-native';
import NetInfo from '@react-native-community/netinfo';
import type { Session, User } from '@supabase/supabase-js';
import { supabase } from '../lib/supabase';
import { performLogout } from '../lib/session';
import { queryClient } from '../lib/queryClient';
import { useStore } from '../store/useStore';
import { handleUserSessionSwitch } from '../services/accountSync';
import { showAlert } from '../components/ui/AlertModal';
import { isStoreInactive, showInactiveStoreAlert } from '../services/storeStatus';
import { clearWidgetCustomers, syncWidgetSession } from '../services/quickCreditWidget';
import { getActiveStoreId } from '../services/storeContext';
import {
  saveOfflineSession,
  markExplicitLogout,
  isExplicitLogout,
  getPersistedOfflineSession,
  buildSyntheticSession,
  resolveUserType,
  type UserType,
} from '../services/sessionPersistence';

export type { UserType };

export interface AuthContextType {
  session: Session | null;
  user: User | null;
  userType: UserType | null;
  isLoading: boolean;
  isAuthenticated: boolean;
  signOut: () => Promise<void>;
  refreshSession: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [userType, setUserType] = useState<UserType | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const sessionExpiredNotifiedRef = useRef(false);
  const userRef = useRef<User | null>(user);
  const userTypeRef = useRef<UserType | null>(userType);

  useEffect(() => {
    userRef.current = user;
    userTypeRef.current = userType;
  }, [user, userType]);

  const handleInactiveStore = useCallback(async () => {
    await markExplicitLogout();
    clearWidgetCustomers();
    setSession(null);
    setUser(null);
    setUserType(null);
    setIsLoading(false);
    try {
      await supabase.auth.signOut({ scope: 'local' });
    } catch {}
    try {
      queryClient.clear();
      useStore.getState().setProfile(null);
      useStore.getState().setCustomerSearch('');
    } catch {}
    showInactiveStoreAlert();
  }, []);

  const notifySessionExpired = useCallback(async () => {
    await markExplicitLogout();
    setSession(null);
    setUser(null);
    setUserType(null);
    if (!sessionExpiredNotifiedRef.current) {
      sessionExpiredNotifiedRef.current = true;
      showAlert({
        title: 'Sesión expirada',
        message: 'Tu sesión expiró o se inició en otro dispositivo. Por favor inicia sesión nuevamente.',
        type: 'warning',
      });
    }
  }, []);

  const applySession = useCallback(async (nextSession: Session | null) => {
    if (nextSession?.user) {
      const currentUser = nextSession.user;
      const type = resolveUserType(currentUser);

      // Bloquear acceso a tiendas inactivas ANTES de actualizar estado o guardar sesión offline
      if (type === 'customer') {
        clearWidgetCustomers();
      } else if (currentUser.id) {
        const inactive = await isStoreInactive(currentUser.id);
        if (inactive) {
          await handleInactiveStore();
          return;
        }
      }

      setSession(nextSession);
      setUser(currentUser);
      setUserType(type);

      // Persistir de inmediato en almacenamiento offline (AsyncStorage y SQLite)
      await saveOfflineSession({
        session: nextSession,
        user: currentUser,
        userType: type,
      });

      if (currentUser.id) {
        try {
          await handleUserSessionSwitch(currentUser.id, type);
        } catch (err) {
          console.warn('[AuthContext] Error verificando usuario asociado:', err);
        }

        if (type === 'store' && nextSession.access_token) {
          getActiveStoreId()
            .then(storeId => {
              if (storeId) {
                syncWidgetSession({
                  accessToken: nextSession.access_token,
                  refreshToken: nextSession.refresh_token,
                  userId: currentUser.id,
                  storeId,
                });
              }
            })
            .catch(() => {});
        }
      }
    } else {
      // Solo se nulifica la sesión si el usuario ejecutó un logout explícito
      const loggedOut = await isExplicitLogout();
      if (loggedOut) {
        setSession(null);
        setUser(null);
        setUserType(null);
      } else {
        // Si Supabase emitió null (por ej: fallo de red o token expirado en segundo plano)
        // pero NO hubo logout explícito, recuperamos o mantenemos la sesión offline
        const offline = await getPersistedOfflineSession();
        if (offline) {
          console.log('[AuthContext] Manteniendo sesión offline para:', offline.userId);
          const synth = buildSyntheticSession(offline);
          setSession(synth);
          setUser(synth.user);
          setUserType(offline.userType);
        } else {
          setSession(null);
          setUser(null);
          setUserType(null);
        }
      }
    }
  }, []);

  const refreshSession = useCallback(async () => {
    try {
      const { data, error } = await supabase.auth.getSession();
      if (!error && data?.session?.user) {
        await applySession(data.session);

        const { data: userData, error: userError } =
          await supabase.auth.getUser();
        if (!userError && userData?.user) {
          setUser(userData.user);
          setUserType(resolveUserType(userData.user));
          await saveOfflineSession({
            session: data.session,
            user: userData.user,
          });
        }
      }
    } catch (err) {
      console.warn('[AuthContext] Error refrescando sesión (manteniendo sesión offline):', err);
    }
  }, [applySession]);

  useEffect(() => {
    let mounted = true;

    // 1. Inicialización resiliente: Supabase + Fallback Offline-First inmediato
    const initAuth = async () => {
      try {
        const { data: { session: initialSession } } = await supabase.auth.getSession();
        if (!mounted) return;

        if (initialSession?.user) {
          await applySession(initialSession);
          setIsLoading(false);

          // Verificación no bloqueante en background (no tumba la sesión si hay 401 o falta de red)
          supabase.auth.getUser().then(async ({ data: { user: verifiedUser }, error: userErr }) => {
            if (!mounted) return;
            if (!userErr && verifiedUser) {
              setUser(verifiedUser);
              setUserType(resolveUserType(verifiedUser));
              await saveOfflineSession({
                session: initialSession,
                user: verifiedUser,
              });
            }
          }).catch(() => { });
          return;
        }

        // Si Supabase no devolvió sesión (reinicio del dispositivo, app offline o token expirado):
        // Consultar el almacenamiento persistente y la BD local
        const offlineSession = await getPersistedOfflineSession();
        if (!mounted) return;

        if (offlineSession?.userId) {
          console.log('[AuthContext] Sesión Supabase ausente al iniciar, restaurando sesión offline:', offlineSession.userId);
          const synthetic = buildSyntheticSession(offlineSession);
          await applySession(synthetic);
          setIsLoading(false);

          // Intentar refresh silencioso en background cuando haya red
          supabase.auth.refreshSession().then(async ({ data: refreshed, error: refErr }) => {
            if (!mounted) return;
            if (!refErr && refreshed?.session) {
              sessionExpiredNotifiedRef.current = false;
              await applySession(refreshed.session);
            } else if (refErr) {
              const net = await NetInfo.fetch().catch(() => null);
              const isOnline = Boolean(net?.isConnected && net?.isInternetReachable !== false);
              const msg = (refErr.message || '').toLowerCase();
              if (
                isOnline &&
                (msg.includes('refresh') ||
                  msg.includes('token') ||
                  msg.includes('session') ||
                  (refErr as any)?.status === 400 ||
                  (refErr as any)?.status === 401)
              ) {
                console.warn('[AuthContext] Token expirado al iniciar con red:', refErr.message);
                await notifySessionExpired();
              }
            }
          }).catch(() => { });
          return;
        }

        // Si no hay datos locales ni sesión previa: mostrar Login
        await applySession(null);
        setIsLoading(false);
      } catch (e) {
        console.warn('[AuthContext] Error en initAuth, intentando recuperar sesión offline:', e);
        if (!mounted) return;
        const offlineSession = await getPersistedOfflineSession();
        if (offlineSession?.userId) {
          const synthetic = buildSyntheticSession(offlineSession);
          await applySession(synthetic);
        } else {
          await applySession(null);
        }
        setIsLoading(false);
      }
    };

    initAuth();

    // 2. Suscribirse a cambios de estado de autenticación de Supabase
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange(async (event, currentSession) => {
      if (!mounted) return;

      if (currentSession?.user) {
        sessionExpiredNotifiedRef.current = false;
        await applySession(currentSession);
        setIsLoading(false);
      } else if (event === 'SIGNED_OUT') {
        // Verificar si fue logout explícito del usuario
        const loggedOut = await isExplicitLogout();
        if (loggedOut) {
          setSession(null);
          setUser(null);
          setUserType(null);
          setIsLoading(false);
        } else {
          const offline = await getPersistedOfflineSession();
          const net = await NetInfo.fetch().catch(() => null);
          const isOnline = Boolean(net?.isConnected && net?.isInternetReachable !== false);

          if (isOnline) {
            if (offline?.accessToken && offline?.refreshToken) {
              try {
                const { data: recovered, error: recErr } = await supabase.auth.setSession({
                  access_token: offline.accessToken,
                  refresh_token: offline.refreshToken,
                });
                if (!recErr && recovered?.session?.user) {
                  sessionExpiredNotifiedRef.current = false;
                  await applySession(recovered.session);
                  setIsLoading(false);
                  return;
                }
              } catch (_e) { }
            }
            console.warn('[AuthContext] Sesión expirada o revocada en el servidor estando en línea.');
            await notifySessionExpired();
            setIsLoading(false);
            return;
          }

          console.log('[AuthContext] Sin red: conservando sesión local offline.');
          if (offline) {
            const synthetic = buildSyntheticSession(offline);
            await applySession(synthetic);
          }
          setIsLoading(false);
        }
      }
    });

    // 3. Manejo del ciclo de vida de la app (AppState) para el refresco del token
    const handleAppStateChange = (state: AppStateStatus) => {
      if (state === 'active') {
        supabase.auth.startAutoRefresh();
        const activeUser = userRef.current;
        if (activeUser?.id && userTypeRef.current === 'store') {
          isStoreInactive(activeUser.id)
            .then(inactive => {
              if (inactive && mounted) {
                handleInactiveStore();
              }
            })
            .catch(() => {});
        }
      } else {
        supabase.auth.stopAutoRefresh();
      }
    };

    const appStateSubscription = AppState.addEventListener(
      'change',
      handleAppStateChange,
    );

    return () => {
      mounted = false;
      subscription.unsubscribe();
      appStateSubscription.remove();
    };
  }, [applySession, handleInactiveStore]);

  const signOut = useCallback(async () => {
    await markExplicitLogout();
    await performLogout();
    setSession(null);
    setUser(null);
    setUserType(null);
  }, []);

  const value: AuthContextType = {
    session,
    user,
    userType,
    isLoading,
    isAuthenticated: !!session && !!user,
    signOut,
    refreshSession,
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextType {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth debe ser utilizado dentro de un AuthProvider');
  }
  return context;
}
