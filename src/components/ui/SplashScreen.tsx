import React, {useEffect, useMemo, useRef} from 'react';
import {
  Animated,
  Easing,
  Image,
  ImageSourcePropType,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import {useAuth} from '../../context/AuthContext';
import {useResponsive} from '../../hooks/useResponsive';
import {Colors} from '../../theme';

const LOGO_SOURCE = require('../../assets/NuevoLogo.png');

export interface SplashScreenProps {
  onFinish: () => void;
}

interface PainPointConfig {
  id: string;
  source: ImageSourcePropType;
  edgeSide: 'left' | 'right';
  edgeY: number;
  hoverXFactor: number;
  hoverY: number;
  tilt: string;
  delay: number;
}

const PAIN_POINTS: PainPointConfig[] = [
  {
    id: 'cuadernos',
    source: require('../../assets/splash/pain_notebook.png'),
    edgeSide: 'left',
    edgeY: -185,
    hoverXFactor: -0.26,
    hoverY: -146,
    tilt: '-8deg',
    delay: 0,
  },
  {
    id: 'tachones',
    source: require('../../assets/splash/pain_scribble.png'),
    edgeSide: 'right',
    edgeY: -210,
    hoverXFactor: 0.24,
    hoverY: -168,
    tilt: '8deg',
    delay: 75,
  },
  {
    id: 'perdidas',
    source: require('../../assets/splash/pain_loss.png'),
    edgeSide: 'right',
    edgeY: -105,
    hoverXFactor: 0.28,
    hoverY: -96,
    tilt: '-5deg',
    delay: 150,
  },
  {
    id: 'dudas',
    source: require('../../assets/splash/pain_doubt.png'),
    edgeSide: 'left',
    edgeY: 110,
    hoverXFactor: -0.27,
    hoverY: 102,
    tilt: '6deg',
    delay: 225,
  },
  {
    id: 'demoras',
    source: require('../../assets/splash/pain_slow.png'),
    edgeSide: 'left',
    edgeY: 215,
    hoverXFactor: -0.22,
    hoverY: 174,
    tilt: '-6deg',
    delay: 300,
  },
  {
    id: 'vencidos',
    source: require('../../assets/splash/pain_overdue.png'),
    edgeSide: 'right',
    edgeY: 170,
    hoverXFactor: 0.26,
    hoverY: 138,
    tilt: '6deg',
    delay: 375,
  },
];

const LOGO_TARGET_Y = -14;

/**
 * Splash screen animado de Tenderito:
 * - Si el usuario NO ha iniciado sesión: muestra el logo en el centro y hace
 *   converger ilustraciones 3D de las situaciones cotidianas del fiado
 *   tradicional desde los bordes hacia el logo (efecto imán/solución) antes
 *   de revelar el eslogan.
 * - Si el usuario YA tiene sesión activa: ejecuta una versión rápida (~1.1s)
 *   para no retrasar la apertura diaria en el mostrador.
 */
export function SplashScreen({onFinish}: SplashScreenProps) {
  const {isLoading, isAuthenticated} = useAuth();
  const {width, height, isSmall, isCompact, isTablet} = useResponsive();

  const [exiting, setExiting] = React.useState(false);
  const [mode, setMode] = React.useState<'pending' | 'full' | 'fast'>('pending');

  const logoScale = useRef(new Animated.Value(0.72)).current;
  const logoOpacity = useRef(new Animated.Value(0)).current;
  const glowScale = useRef(new Animated.Value(0.65)).current;
  const glowOpacity = useRef(new Animated.Value(0)).current;

  const ripple1 = useRef(new Animated.Value(0)).current;
  const ripple2 = useRef(new Animated.Value(0)).current;

  const sloganOpacity = useRef(new Animated.Value(0)).current;
  const sloganTranslateY = useRef(new Animated.Value(14)).current;

  const containerOpacity = useRef(new Animated.Value(1)).current;
  const containerScale = useRef(new Animated.Value(1)).current;

  const itemAnims = useRef(
    PAIN_POINTS.map(() => new Animated.Value(0)),
  ).current;

  const entranceDoneRef = useRef(false);
  const sequenceStartedRef = useRef(false);
  const mountedRef = useRef(true);
  const isAuthenticatedRef = useRef(isAuthenticated);
  isAuthenticatedRef.current = isAuthenticated;
  const onFinishRef = useRef(onFinish);
  onFinishRef.current = onFinish;
  const waitTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const holdTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const activeAnimRef = useRef<Animated.CompositeAnimation | null>(null);

  const layout = useMemo(() => {
    const logoWidth = isSmall ? 182 : isCompact ? 206 : isTablet ? 276 : 236;
    const logoHeight = Math.round(logoWidth * 0.65);
    const iconSize = isSmall ? 64 : isCompact ? 70 : isTablet ? 90 : 78;
    const orbitWidth = Math.min(width, 460);
    const edgeOffsetX = width / 2 + iconSize;
    const verticalScale = Math.min(Math.max(height / 760, 0.78), 1.15);

    return {
      logoWidth,
      logoHeight,
      iconSize,
      orbitWidth,
      edgeOffsetX,
      verticalScale,
    };
  }, [width, height, isSmall, isCompact, isTablet]);

  useEffect(() => {
    mountedRef.current = true;

    const entrance = Animated.parallel([
      Animated.timing(logoOpacity, {
        toValue: 1,
        duration: 320,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
      Animated.spring(logoScale, {
        toValue: 1,
        speed: 14,
        bounciness: 9,
        useNativeDriver: true,
      }),
      Animated.timing(glowOpacity, {
        toValue: 1,
        duration: 420,
        useNativeDriver: true,
      }),
      Animated.spring(glowScale, {
        toValue: 1,
        speed: 10,
        bounciness: 6,
        useNativeDriver: true,
      }),
    ]);

    entrance.start(({finished}) => {
      if (!mountedRef.current || !finished) {
        return;
      }
      entranceDoneRef.current = true;
    });

    return () => {
      mountedRef.current = false;
      entrance.stop();
      if (waitTimerRef.current) {
        clearTimeout(waitTimerRef.current);
      }
      if (holdTimerRef.current) {
        clearTimeout(holdTimerRef.current);
      }
      activeAnimRef.current?.stop();
    };
  }, [glowOpacity, glowScale, logoOpacity, logoScale]);

  useEffect(() => {
    if (isLoading || sequenceStartedRef.current) {
      return;
    }

    const runSequence = () => {
      if (!mountedRef.current || sequenceStartedRef.current) {
        return;
      }
      sequenceStartedRef.current = true;
      const authenticated = isAuthenticatedRef.current;
      setMode(authenticated ? 'fast' : 'full');

      const finishSplash = () => {
        if (!mountedRef.current) {
          return;
        }
        setExiting(true);
        const exitAnim = Animated.parallel([
          Animated.timing(containerOpacity, {
            toValue: 0,
            duration: 300,
            easing: Easing.out(Easing.cubic),
            useNativeDriver: true,
          }),
          Animated.timing(containerScale, {
            toValue: 1.03,
            duration: 300,
            easing: Easing.out(Easing.cubic),
            useNativeDriver: true,
          }),
        ]);
        activeAnimRef.current = exitAnim;
        exitAnim.start(({finished}) => {
          if (finished && mountedRef.current) {
            onFinishRef.current();
          }
        });
      };

      if (authenticated) {
        // Opción C: inicio rápido cuando el usuario ya tiene sesión activa
        const fastAnim = Animated.parallel([
          Animated.timing(ripple1, {
            toValue: 1,
            duration: 520,
            easing: Easing.out(Easing.cubic),
            useNativeDriver: true,
          }),
          Animated.sequence([
            Animated.timing(logoScale, {
              toValue: 1.06,
              duration: 170,
              easing: Easing.out(Easing.quad),
              useNativeDriver: true,
            }),
            Animated.spring(logoScale, {
              toValue: 1,
              speed: 18,
              bounciness: 8,
              useNativeDriver: true,
            }),
          ]),
          Animated.timing(sloganOpacity, {
            toValue: 1,
            duration: 280,
            easing: Easing.out(Easing.cubic),
            useNativeDriver: true,
          }),
          Animated.timing(sloganTranslateY, {
            toValue: 0,
            duration: 300,
            easing: Easing.out(Easing.cubic),
            useNativeDriver: true,
          }),
        ]);
        activeAnimRef.current = fastAnim;

        fastAnim.start(({finished}) => {
          if (!finished || !mountedRef.current) {
            return;
          }
          holdTimerRef.current = setTimeout(finishSplash, 260);
        });
        return;
      }

      // Opción A con ilustraciones: situaciones cotidianas saliendo de los bordes hacia el logo
      const itemAnimations = itemAnims.map((anim, idx) =>
        Animated.sequence([
          Animated.delay(PAIN_POINTS[idx].delay),
          Animated.timing(anim, {
            toValue: 1,
            duration: 1220,
            easing: Easing.linear,
            useNativeDriver: true,
          }),
        ]),
      );

      const absorptionPulse = Animated.sequence([
        Animated.delay(1080),
        Animated.parallel([
          Animated.timing(ripple1, {
            toValue: 1,
            duration: 620,
            easing: Easing.out(Easing.cubic),
            useNativeDriver: true,
          }),
          Animated.sequence([
            Animated.delay(140),
            Animated.timing(ripple2, {
              toValue: 1,
              duration: 620,
              easing: Easing.out(Easing.cubic),
              useNativeDriver: true,
            }),
          ]),
          Animated.sequence([
            Animated.timing(logoScale, {
              toValue: 1.09,
              duration: 180,
              easing: Easing.out(Easing.quad),
              useNativeDriver: true,
            }),
            Animated.spring(logoScale, {
              toValue: 1,
              speed: 16,
              bounciness: 10,
              useNativeDriver: true,
            }),
          ]),
        ]),
      ]);

      const sloganReveal = Animated.sequence([
        Animated.delay(1480),
        Animated.parallel([
          Animated.timing(sloganOpacity, {
            toValue: 1,
            duration: 360,
            easing: Easing.out(Easing.cubic),
            useNativeDriver: true,
          }),
          Animated.timing(sloganTranslateY, {
            toValue: 0,
            duration: 380,
            easing: Easing.out(Easing.cubic),
            useNativeDriver: true,
          }),
        ]),
      ]);

      const fullAnim = Animated.parallel([
        ...itemAnimations,
        absorptionPulse,
        sloganReveal,
      ]);
      activeAnimRef.current = fullAnim;

      fullAnim.start(({finished}) => {
        if (!finished || !mountedRef.current) {
          return;
        }
        holdTimerRef.current = setTimeout(finishSplash, 620);
      });
    };

    if (entranceDoneRef.current) {
      runSequence();
    } else {
      waitTimerRef.current = setTimeout(runSequence, 320);
    }
  }, [
    containerOpacity,
    containerScale,
    isLoading,
    itemAnims,
    logoScale,
    ripple1,
    ripple2,
    sloganOpacity,
    sloganTranslateY,
  ]);

  const ripple1Scale = ripple1.interpolate({
    inputRange: [0, 1],
    outputRange: [0.55, 2.05],
  });
  const ripple1Opacity = ripple1.interpolate({
    inputRange: [0, 0.25, 1],
    outputRange: [0, 0.45, 0],
  });

  const ripple2Scale = ripple2.interpolate({
    inputRange: [0, 1],
    outputRange: [0.55, 2.35],
  });
  const ripple2Opacity = ripple2.interpolate({
    inputRange: [0, 0.25, 1],
    outputRange: [0, 0.28, 0],
  });

  return (
    <Animated.View
      pointerEvents={exiting ? 'none' : 'auto'}
      style={[
        styles.overlay,
        {
          opacity: containerOpacity,
          transform: [{scale: containerScale}],
        },
      ]}>
      {/* Acentos suaves en esquinas para mantener identidad de marca */}
      <View pointerEvents="none" style={styles.topRightBlob} />
      <View pointerEvents="none" style={styles.bottomLeftBlob} />

      <View style={styles.centerStage}>
        {/* Resplandor cálido y ondas magnéticas de absorción */}
        <Animated.View
          pointerEvents="none"
          style={[
            styles.glowCircle,
            {
              opacity: glowOpacity,
              transform: [{translateY: LOGO_TARGET_Y}, {scale: glowScale}],
            },
          ]}
        />
        <Animated.View
          pointerEvents="none"
          style={[
            styles.rippleRing,
            {
              opacity: ripple1Opacity,
              transform: [{translateY: LOGO_TARGET_Y}, {scale: ripple1Scale}],
            },
          ]}
        />
        <Animated.View
          pointerEvents="none"
          style={[
            styles.rippleRingSecondary,
            {
              opacity: ripple2Opacity,
              transform: [{translateY: LOGO_TARGET_Y}, {scale: ripple2Scale}],
            },
          ]}
        />

        {/* Ilustraciones 3D de situaciones cotidianas convergiendo hacia el logo */}
        {mode !== 'fast' &&
          PAIN_POINTS.map((item, idx) => {
            const anim = itemAnims[idx];
            const startX =
              item.edgeSide === 'left'
                ? -layout.edgeOffsetX
                : layout.edgeOffsetX;
            const startY = item.edgeY * layout.verticalScale;
            const hoverX = item.hoverXFactor * layout.orbitWidth;
            const hoverY = item.hoverY * layout.verticalScale;

            const translateX = anim.interpolate({
              inputRange: [0, 0.2, 0.48, 0.8, 1],
              outputRange: [startX, hoverX, hoverX * 0.9, hoverX * 0.35, 0],
            });
            const translateY = anim.interpolate({
              inputRange: [0, 0.2, 0.48, 0.8, 1],
              outputRange: [
                startY,
                hoverY,
                hoverY * 0.9,
                hoverY * 0.35 + LOGO_TARGET_Y * 0.65,
                LOGO_TARGET_Y,
              ],
            });
            const scale = anim.interpolate({
              inputRange: [0, 0.18, 0.48, 0.82, 1],
              outputRange: [0.72, 1.06, 1, 0.72, 0.14],
            });
            const opacity = anim.interpolate({
              inputRange: [0, 0.12, 0.55, 0.88, 1],
              outputRange: [0, 1, 1, 0.84, 0],
            });
            const rotate = anim.interpolate({
              inputRange: [0, 0.48, 1],
              outputRange: [item.tilt, item.tilt, '0deg'],
            });

            return (
              <Animated.View
                key={item.id}
                pointerEvents="none"
                style={[
                  styles.painIconWrap,
                  {
                    width: layout.iconSize,
                    height: layout.iconSize,
                    opacity,
                    transform: [
                      {translateX},
                      {translateY},
                      {scale},
                      {rotate},
                    ],
                  },
                ]}>
                <Image
                  source={item.source}
                  style={styles.painIconImage}
                  resizeMode="contain"
                />
              </Animated.View>
            );
          })}

        {/* Logo principal de Tenderito */}
        <Animated.View
          style={[
            styles.logoWrap,
            {
              opacity: logoOpacity,
              transform: [{scale: logoScale}],
            },
          ]}>
          <Image
            source={LOGO_SOURCE}
            style={{
              width: layout.logoWidth,
              height: layout.logoHeight,
            }}
            resizeMode="contain"
          />
        </Animated.View>

        {/* Eslogan final */}
        <View
          pointerEvents="none"
          style={[
            styles.sloganPositioner,
            {transform: [{translateY: Math.round(layout.logoHeight / 2) + 34}]},
          ]}>
          <Animated.View
            style={[
              styles.sloganWrap,
              {
                opacity: sloganOpacity,
                transform: [{translateY: sloganTranslateY}],
              },
            ]}>
            <View style={styles.sloganDivider} />
            <Text
              style={[
                styles.sloganText,
                isSmall && styles.sloganTextSmall,
                isTablet && styles.sloganTextTablet,
              ]}>
              <Text style={styles.sloganHighlight}>Tenderito</Text>
              {', tu tienda, tus cuentas'}
            </Text>
          </Animated.View>
        </View>
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  overlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: '#FFFFFF',
    zIndex: 9999,
    elevation: 9999,
    justifyContent: 'center',
    alignItems: 'center',
    overflow: 'hidden',
  },
  topRightBlob: {
    position: 'absolute',
    top: -110,
    right: -110,
    width: 260,
    height: 260,
    borderRadius: 130,
    backgroundColor: Colors.primaryLight,
    opacity: 0.65,
  },
  bottomLeftBlob: {
    position: 'absolute',
    bottom: -120,
    left: -120,
    width: 280,
    height: 280,
    borderRadius: 140,
    backgroundColor: Colors.primaryLight,
    opacity: 0.55,
  },
  centerStage: {
    width: '100%',
    height: '100%',
    justifyContent: 'center',
    alignItems: 'center',
  },
  glowCircle: {
    position: 'absolute',
    width: 210,
    height: 210,
    borderRadius: 105,
    backgroundColor: Colors.primaryLight,
  },
  rippleRing: {
    position: 'absolute',
    width: 150,
    height: 150,
    borderRadius: 75,
    borderWidth: 2.5,
    borderColor: Colors.primary,
  },
  rippleRingSecondary: {
    position: 'absolute',
    width: 150,
    height: 150,
    borderRadius: 75,
    borderWidth: 1.5,
    borderColor: Colors.primaryMid,
  },
  logoWrap: {
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 5,
  },
  painIconWrap: {
    position: 'absolute',
    zIndex: 4,
    justifyContent: 'center',
    alignItems: 'center',
  },
  painIconImage: {
    width: '100%',
    height: '100%',
  },
  sloganPositioner: {
    position: 'absolute',
    left: 0,
    right: 0,
    alignItems: 'center',
    zIndex: 6,
  },
  sloganWrap: {
    alignItems: 'center',
    paddingHorizontal: 28,
  },
  sloganDivider: {
    width: 34,
    height: 3.5,
    borderRadius: 2,
    backgroundColor: Colors.primary,
    marginBottom: 12,
  },
  sloganText: {
    fontSize: 16.5,
    fontWeight: '700',
    color: Colors.text,
    textAlign: 'center',
    letterSpacing: -0.2,
  },
  sloganTextSmall: {
    fontSize: 15,
  },
  sloganTextTablet: {
    fontSize: 19,
  },
  sloganHighlight: {
    color: Colors.primary,
    fontWeight: '800',
  },
});
