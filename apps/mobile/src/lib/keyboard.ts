/**
 * The height the Android keyboard covers. The app draws edge to edge (android/gradle.properties),
 * so the window no longer shrinks for the keyboard and a reply box at the bottom of a screen ends
 * up under it. Screens add this as bottom room and scroll to it. iOS has its own inset
 * (automaticallyAdjustKeyboardInsets) and the web the browser's, so this is 0 there.
 */
import { useEffect, useState } from 'react';
import { Keyboard, Platform } from 'react-native';

export function useAndroidKeyboardInset(onShow?: () => void): number {
  const [inset, setInset] = useState(0);
  useEffect(() => {
    if (Platform.OS !== 'android') return undefined;
    const shown = Keyboard.addListener('keyboardDidShow', (e) => {
      setInset(e.endCoordinates.height);
      onShow?.();
    });
    const hidden = Keyboard.addListener('keyboardDidHide', () => {
      setInset(0);
    });
    return () => {
      shown.remove();
      hidden.remove();
    };
  }, [onShow]);
  return inset;
}
