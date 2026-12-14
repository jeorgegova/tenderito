import React, { useRef, useState, useEffect } from 'react';
import {
  Animated,
  Dimensions,
  Image,
  PanResponder,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import Ionicons from '@react-native-vector-icons/ionicons';

export interface ZoomableImageViewerProps {
  uri: string;
  onClose: () => void;
}

const MIN_SCALE = 1;
const MAX_SCALE = 4;

function getDistance(touches: readonly { pageX: number; pageY: number }[]): number {
  if (touches.length < 2) return 0;
  const dx = touches[0].pageX - touches[1].pageX;
  const dy = touches[0].pageY - touches[1].pageY;
  return Math.hypot(dx, dy);
}

/**
 * Visor de imágenes en pantalla completa con soporte para zoom por pellizco (pinch-to-zoom),
 * arrastre cuando está ampliada y doble toque para acercar/alejar en Android e iOS.
 */
export function ZoomableImageViewer({ uri, onClose }: ZoomableImageViewerProps) {
  const { width, height } = Dimensions.get('window');

  const scaleAnim = useRef(new Animated.Value(1)).current;
  const panAnim = useRef(new Animated.ValueXY({ x: 0, y: 0 })).current;

  const currentScaleRef = useRef(1);
  const currentPanRef = useRef({ x: 0, y: 0 });
  const pinchBaseDistanceRef = useRef<number | null>(null);
  const pinchBaseScaleRef = useRef(1);
  const dragStartPanRef = useRef({ x: 0, y: 0 });
  const lastTapRef = useRef(0);
  const [zoomLabel, setZoomLabel] = useState('1.0x');

  const clampPan = (x: number, y: number, scale: number) => {
    const maxX = ((scale - 1) * width) / 2;
    const maxY = ((scale - 1) * height * 0.78) / 2;
    return {
      x: Math.max(-maxX, Math.min(maxX, x)),
      y: Math.max(-maxY, Math.min(maxY, y)),
    };
  };

  const applyTransform = (scale: number, panX: number, panY: number) => {
    const clampedScale = Math.max(MIN_SCALE, Math.min(MAX_SCALE, scale));
    const clampedPan =
      clampedScale <= 1.02 ? { x: 0, y: 0 } : clampPan(panX, panY, clampedScale);
    currentScaleRef.current = clampedScale;
    currentPanRef.current = clampedPan;
    scaleAnim.setValue(clampedScale);
    panAnim.setValue(clampedPan);
    setZoomLabel(`${clampedScale.toFixed(1)}x`);
  };

  const resetZoom = () => {
    currentScaleRef.current = 1;
    currentPanRef.current = { x: 0, y: 0 };
    setZoomLabel('1.0x');
    Animated.parallel([
      Animated.spring(scaleAnim, { toValue: 1, useNativeDriver: true }),
      Animated.spring(panAnim, { toValue: { x: 0, y: 0 }, useNativeDriver: true }),
    ]).start();
  };

  useEffect(() => {
    resetZoom();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [uri]);

  const panResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: (_evt, gestureState) =>
        gestureState.numberActiveTouches >= 2 ||
        currentScaleRef.current > 1.02 ||
        Math.abs(gestureState.dx) > 4 ||
        Math.abs(gestureState.dy) > 4,
      onPanResponderGrant: evt => {
        const touches = evt.nativeEvent.touches;
        if (touches.length >= 2) {
          pinchBaseDistanceRef.current = getDistance(touches);
          pinchBaseScaleRef.current = currentScaleRef.current;
        } else {
          pinchBaseDistanceRef.current = null;
          dragStartPanRef.current = { ...currentPanRef.current };

          // Doble toque rápido para alternar zoom 1x <-> 2.2x
          const now = Date.now();
          if (now - lastTapRef.current < 260) {
            lastTapRef.current = 0;
            if (currentScaleRef.current > 1.2) {
              resetZoom();
            } else {
              currentScaleRef.current = 2.2;
              setZoomLabel('2.2x');
              Animated.spring(scaleAnim, { toValue: 2.2, useNativeDriver: true }).start();
            }
          } else {
            lastTapRef.current = now;
          }
        }
      },
      onPanResponderMove: (evt, gestureState) => {
        const touches = evt.nativeEvent.touches;
        if (touches.length >= 2) {
          const dist = getDistance(touches);
          if (!pinchBaseDistanceRef.current) {
            pinchBaseDistanceRef.current = dist;
            pinchBaseScaleRef.current = currentScaleRef.current;
            return;
          }
          const nextScale =
            pinchBaseScaleRef.current * (dist / Math.max(1, pinchBaseDistanceRef.current));
          applyTransform(nextScale, currentPanRef.current.x, currentPanRef.current.y);
        } else if (currentScaleRef.current > 1.02) {
          pinchBaseDistanceRef.current = null;
          applyTransform(
            currentScaleRef.current,
            dragStartPanRef.current.x + gestureState.dx,
            dragStartPanRef.current.y + gestureState.dy,
          );
        }
      },
      onPanResponderRelease: () => {
        pinchBaseDistanceRef.current = null;
        if (currentScaleRef.current <= 1.05) {
          resetZoom();
        }
      },
      onPanResponderTerminate: () => {
        pinchBaseDistanceRef.current = null;
      },
    }),
  ).current;

  return (
    <View style={styles.container}>
      <View style={styles.topBar}>
        <View style={styles.hintPill}>
          <Ionicons name="search-outline" size={14} color="#FFFFFF" />
          <Text style={styles.hintText}>Pellizca para hacer zoom · {zoomLabel}</Text>
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          {currentScaleRef.current > 1.05 && (
            <TouchableOpacity onPress={resetZoom} style={styles.resetBtn}>
              <Text style={styles.resetText}>1x</Text>
            </TouchableOpacity>
          )}
          <TouchableOpacity onPress={onClose} style={styles.closeBtn}>
            <Ionicons name="close" size={24} color="#FFFFFF" />
          </TouchableOpacity>
        </View>
      </View>

      <View style={styles.imageStage} {...panResponder.panHandlers}>
        <Animated.View
          style={{
            width: width * 0.94,
            height: height * 0.78,
            transform: [
              { translateX: panAnim.x },
              { translateY: panAnim.y },
              { scale: scaleAnim },
            ],
          }}>
          <Image
            source={{ uri }}
            resizeMode="contain"
            style={{ width: '100%', height: '100%', borderRadius: 12 }}
          />
        </Animated.View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.92)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  topBar: {
    position: 'absolute',
    top: 44,
    left: 16,
    right: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    zIndex: 20,
  },
  hintPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: 'rgba(255,255,255,0.16)',
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 99,
  },
  hintText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '700',
  },
  resetBtn: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 18,
    backgroundColor: 'rgba(255,255,255,0.2)',
  },
  resetText: {
    color: '#FFFFFF',
    fontSize: 12.5,
    fontWeight: '800',
  },
  closeBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: 'rgba(255,255,255,0.2)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  imageStage: {
    flex: 1,
    width: '100%',
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
});
