/**
 * Text staff write for an owner (a case note, a job description, a history note), shown in its
 * own direction: an Arabic note reads right to left with its full stop at its end in the English
 * app too, and sits at the right, as message bubbles do. Text without letters follows the app.
 */
import type { ComponentProps } from 'react';
import { Platform } from 'react-native';
import { textDirection } from '@/lib/bidi';
import { useI18n } from '@/lib/i18n';
import { Text } from './index';

export function FreeText({
  children,
  style,
  ...rest
}: Omit<ComponentProps<typeof Text>, 'children'> & { children: string }) {
  const { isRTL } = useI18n();
  // Typed by staff: a line break left at the end drew an empty line under the text.
  const text = children.trim();
  const dir = textDirection(text) ?? (isRTL ? 'rtl' : 'ltr');
  // Native swaps left and right in a right-to-left layout, so "left" is the reading start there.
  // The web takes its alignment from the direction itself.
  const align =
    Platform.OS === 'web' ? null : { textAlign: (dir === 'rtl') === isRTL ? 'left' : 'right' };
  return (
    <Text {...rest} style={[{ writingDirection: dir }, align as object, style]}>
      {text}
    </Text>
  );
}
