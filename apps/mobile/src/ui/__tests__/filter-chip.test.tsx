import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { ScrollView } from 'react-native';
import { FilterChip, FilterChipRow, revealOffset } from '@/ui/filter-chip';
import { renderApp } from '@/test/render';

const labels = ['All statuses', 'Upcoming', 'Deposited', 'Cleared', 'Bounced', 'Replaced'];

function Row({ active }: { active: string }) {
  return (
    <FilterChipRow>
      {labels.map((l) => (
        <FilterChip key={l} label={l} active={l === active} onPress={() => undefined} />
      ))}
    </FilterChipRow>
  );
}

describe('a row of filter chips', () => {
  it('scrolls a chosen chip past the edge into view', async () => {
    const scrollTo = jest.spyOn(
      ScrollView.prototype as unknown as { scrollTo: () => void },
      'scrollTo',
    );
    scrollTo.mockClear();
    await renderApp(<Row active="Bounced" />, { signedIn: false });
    // The chip is laid out first, the row after: it waits for the row's sizes.
    await fireEvent(screen.getByRole('button', { name: 'Bounced' }), 'layout', {
      nativeEvent: { layout: { x: 800, y: 0, width: 100, height: 36 } },
    });
    expect(scrollTo).not.toHaveBeenCalled();
    const row = screen.getByTestId('filter-chip-row');
    await fireEvent(row, 'layout', {
      nativeEvent: { layout: { x: 0, y: 0, width: 300, height: 44 } },
    });
    await fireEvent(row, 'contentSizeChange', 1100, 44);
    await waitFor(() => {
      expect(scrollTo).toHaveBeenCalledWith({ x: 700, animated: true });
    });
    // New data lays the row out again (Android puts it back at its start): shown again.
    scrollTo.mockClear();
    await fireEvent(row, 'contentSizeChange', 1200, 44);
    await waitFor(() => {
      expect(scrollTo).toHaveBeenCalledWith({ x: 700, animated: true });
    });
  });

  it('centres the chip within the row, from either edge', () => {
    const row = { width: 300, contentWidth: 1100 };
    expect(revealOffset({ x: 800, width: 100 }, row)).toBe(700);
    expect(revealOffset({ x: 0, width: 100 }, row)).toBe(0);
    expect(revealOffset({ x: 1000, width: 100 }, row)).toBe(800);
    // A right to left browser page counts from the right edge.
    expect(revealOffset({ x: 1000, width: 100 }, row, true)).toBe(0);
    expect(revealOffset({ x: 0, width: 100 }, row, true)).toBe(-800);
  });
});
