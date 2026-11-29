/**
 * A row of filter chips that scrolls sideways (properties, statuses, categories): the chosen one
 * filled, every chip a button that says whether it is selected. The row scrolls a chosen chip into
 * view, so a filter set from a link (Home's Bounced) is not hidden past the edge.
 */
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { Platform, Pressable, ScrollView, type LayoutRectangle } from 'react-native';
import { useI18n } from '@/lib/i18n';
import { useTheme } from '@/lib/theme';
import { Text } from './index';

/** The widest a chip gets before a long label wraps onto a second line. */
export const CHIP_MAX_WIDTH = 240;
/** Labels longer than this may take two lines; shorter ones stay on one. */
const LONG_LABEL = 24;

export function FilterChip({
  label,
  active,
  onPress,
}: {
  label: string;
  active: boolean;
  onPress: () => void;
}) {
  const t = useTheme();
  const reveal = useContext(RevealCtx);
  const [frame, setFrame] = useState<LayoutRectangle | null>(null);
  useEffect(() => {
    if (active && frame) reveal(frame.x, frame.width);
  }, [active, frame, reveal]);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: active }}
      onPress={onPress}
      onLayout={(e) => {
        setFrame(e.nativeEvent.layout);
      }}
      style={{
        minHeight: 36,
        maxWidth: CHIP_MAX_WIDTH,
        paddingHorizontal: 14,
        paddingVertical: 6,
        borderRadius: 18,
        justifyContent: 'center',
        backgroundColor: active ? t.colors.primary : t.colors.bgElevated,
        borderWidth: 1,
        borderColor: active ? t.colors.primary : t.colors.border,
      }}
    >
      {/* One line for a usual label: Android otherwise can break it after a redraw and hide its
          last word inside a chip sized for all of it ("This year" drawn as "This"). A long one
          (a category such as "Building staff salaries (guard, cleaners...)") takes a second line
          within the chip's width instead of being cut to "...". */}
      <Text
        variant="caption"
        weight="medium"
        numberOfLines={label.length > LONG_LABEL ? 2 : 1}
        style={{ color: active ? t.colors.onPrimary : t.colors.ink, textAlign: 'center' }}
      >
        {label}
      </Text>
    </Pressable>
  );
}

/** Asks the row to bring a chip (its x and width in the row) into view. */
const RevealCtx = createContext<(x: number, width: number) => void>(() => undefined);

/**
 * The scroll offset that centres a chip, kept within the row. Chip positions and offsets are
 * measured from the row's left edge in either reading direction, as on the phone; a right to left
 * page in a browser counts its offset from the right edge instead (0 there, negative leftwards).
 */
export function revealOffset(
  chip: { x: number; width: number },
  row: { width: number; contentWidth: number },
  rtlWeb = false,
): number {
  const max = Math.max(0, row.contentWidth - row.width);
  const centred = Math.min(max, Math.max(0, chip.x - (row.width - chip.width) / 2));
  return rtlWeb ? centred - max : centred;
}

export function FilterChipRow({ children }: { children: ReactNode }) {
  const { isRTL } = useI18n();
  const scroll = useRef<ScrollView>(null);
  const row = useRef({ width: 0, contentWidth: 0 });
  // The chosen chip, kept: shown again whenever the row is laid out anew (its sizes arrive after
  // the chip's, or new data re-lays the row out and Android puts it back at its start).
  const chosen = useRef<{ x: number; width: number } | null>(null);
  const rtlWeb = Platform.OS === 'web' && isRTL;
  const show = useCallback(() => {
    const chip = chosen.current;
    if (!chip || row.current.width === 0 || row.current.contentWidth === 0) return;
    const x = revealOffset(chip, row.current, rtlWeb);
    // After the frame: a scroll asked for while the row is still being laid out is dropped.
    requestAnimationFrame(() => {
      scroll.current?.scrollTo({ x, animated: true });
    });
  }, [rtlWeb]);
  const reveal = useCallback(
    (x: number, width: number) => {
      chosen.current = { x, width };
      show();
    },
    [show],
  );
  const flush = show;
  return (
    <RevealCtx.Provider value={reveal}>
      <ScrollView
        ref={scroll}
        testID="filter-chip-row"
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={{ gap: 8, paddingVertical: 4 }}
        onLayout={(e) => {
          row.current.width = e.nativeEvent.layout.width;
          flush();
        }}
        onContentSizeChange={(w) => {
          row.current.contentWidth = w;
          flush();
        }}
      >
        {children}
      </ScrollView>
    </RevealCtx.Provider>
  );
}
