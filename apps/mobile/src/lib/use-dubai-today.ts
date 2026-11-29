/**
 * Today in Dubai, read again each time the app comes back to the front: an app left open over a
 * month end moves "this month" on with the calendar instead of keeping the old dates.
 */
import { useEffect, useState } from 'react';
import { AppState } from 'react-native';
import { todayInDubai, type PlainDate } from './shared';

export function useDubaiToday(): PlainDate {
  const [today, setToday] = useState(() => todayInDubai());
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') setToday(todayInDubai());
    });
    return () => {
      sub.remove();
    };
  }, []);
  return today;
}
