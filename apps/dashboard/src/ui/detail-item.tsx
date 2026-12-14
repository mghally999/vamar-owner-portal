/** A label over its value, as on the property records; numbers and addresses read left to right. */
import type { ReactNode } from 'react';

export function DetailItem({
  label,
  value,
  ltr = false,
}: {
  label: string;
  value: ReactNode;
  /** Phone numbers, IBANs, ID numbers and e-mails: left to right inside Arabic too. */
  ltr?: boolean;
}) {
  const empty = value === null || value === undefined || value === '';
  return (
    <div className="min-w-0">
      <p className="text-[13px] text-ink-soft">{label}</p>
      <p className="text-[15px] break-words">
        {empty ? (
          '—'
        ) : ltr ? (
          <bdi dir="ltr" className="tnum">
            {value}
          </bdi>
        ) : (
          <bdi>{value}</bdi>
        )}
      </p>
    </div>
  );
}
