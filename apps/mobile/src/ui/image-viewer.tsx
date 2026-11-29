/**
 * A photo full screen, pinched to zoom and dragged to look around, double tapped to zoom in or
 * back out. It closes with its button or the phone's back button. The gestures run on the UI
 * thread (gesture-handler with reanimated), so they work on Android, where a ScrollView cannot
 * zoom, as well as on iOS.
 */
import { Modal, Platform, Pressable, StyleSheet } from 'react-native';
import { Gesture, GestureDetector, GestureHandlerRootView } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { useI18n } from '@/lib/i18n';
import { AuthImage } from './auth-image';
import { Text } from './index';

const MAX_SCALE = 4;
const DOUBLE_TAP_SCALE = 2.5;

export function ImageViewer({
  uri,
  label,
  onClose,
}: {
  /** The photo to show; null keeps the viewer closed. */
  uri: string | null;
  label: string;
  onClose: () => void;
}) {
  const { t } = useI18n();
  return (
    <Modal visible={uri !== null} transparent animationType="fade" onRequestClose={onClose}>
      {/* Android draws a modal in a window of its own, outside the app's gesture root. */}
      <GestureHandlerRootView style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.95)' }}>
        {uri ? <ZoomableImage uri={uri} label={label} /> : null}
        <Pressable
          accessibilityRole="button"
          hitSlop={8}
          onPress={onClose}
          style={{
            position: 'absolute',
            top: Platform.OS === 'web' ? 12 : 44,
            end: 12,
            minHeight: 44,
            paddingHorizontal: 16,
            borderRadius: 22,
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: 'rgba(255,255,255,0.16)',
          }}
        >
          <Text weight="medium" style={{ color: '#ffffff' }}>
            {t('viewer_close')}
          </Text>
        </Pressable>
      </GestureHandlerRootView>
    </Modal>
  );
}

function ZoomableImage({ uri, label }: { uri: string; label: string }) {
  const scale = useSharedValue(1);
  const savedScale = useSharedValue(1);
  const x = useSharedValue(0);
  const y = useSharedValue(0);
  const savedX = useSharedValue(0);
  const savedY = useSharedValue(0);

  const reset = () => {
    'worklet';
    scale.value = withTiming(1);
    savedScale.value = 1;
    x.value = withTiming(0);
    y.value = withTiming(0);
    savedX.value = 0;
    savedY.value = 0;
  };

  const pinch = Gesture.Pinch()
    .onUpdate((e) => {
      scale.value = Math.min(MAX_SCALE, Math.max(1, savedScale.value * e.scale));
    })
    .onEnd(() => {
      savedScale.value = scale.value;
      if (scale.value <= 1) reset();
    });

  const pan = Gesture.Pan()
    .averageTouches(true)
    .onUpdate((e) => {
      // Only a zoomed photo moves; at its own size there is nothing more to see.
      if (savedScale.value <= 1) return;
      x.value = savedX.value + e.translationX;
      y.value = savedY.value + e.translationY;
    })
    .onEnd(() => {
      savedX.value = x.value;
      savedY.value = y.value;
    });

  const doubleTap = Gesture.Tap()
    .numberOfTaps(2)
    .onEnd(() => {
      if (savedScale.value > 1) {
        reset();
        return;
      }
      scale.value = withTiming(DOUBLE_TAP_SCALE);
      savedScale.value = DOUBLE_TAP_SCALE;
    });

  const style = useAnimatedStyle(() => ({
    transform: [{ translateX: x.value }, { translateY: y.value }, { scale: scale.value }],
  }));

  return (
    <GestureDetector gesture={Gesture.Simultaneous(pinch, pan, doubleTap)}>
      <Animated.View style={[StyleSheet.absoluteFill, { justifyContent: 'center' }, style]}>
        <AuthImage
          uri={uri}
          style={{ width: '100%', aspectRatio: Platform.OS === 'web' ? 0.75 : 0.72 }}
          contentFit="contain"
          accessibilityLabel={label}
        />
      </Animated.View>
    </GestureDetector>
  );
}
