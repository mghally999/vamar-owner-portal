/** The notices of failed actions (lib/mutation), stacked at the bottom of the window. */
import { X } from 'lucide-react';
import { useEffect, useSyncExternalStore } from 'react';
import { actionErrorKey } from '@/lib/action-errors';
import { useI18n } from '@/lib/i18n';
import {
  dismissActionNotice,
  getActionNotices,
  subscribeActionNotices,
  type ActionNotice,
} from '@/lib/mutation';

/** How long a notice stays before it closes on its own. */
const NOTICE_MS = 10_000;

export function ActionNotices() {
  const notices = useSyncExternalStore(subscribeActionNotices, getActionNotices, getActionNotices);
  if (notices.length === 0) return null;
  return (
    <div className="pointer-events-none fixed inset-x-4 bottom-4 z-[60] flex flex-col items-center gap-2">
      {notices.map((n) => (
        <Notice key={n.id} notice={n} />
      ))}
    </div>
  );
}

function Notice({ notice }: { notice: ActionNotice }) {
  const { t } = useI18n();
  useEffect(() => {
    const id = window.setTimeout(() => {
      dismissActionNotice(notice.id);
    }, NOTICE_MS);
    return () => {
      window.clearTimeout(id);
    };
  }, [notice.id]);
  return (
    <div
      role="alert"
      className="card pointer-events-auto flex w-full max-w-md items-start gap-3 border-status-bounced px-4 py-3 text-[15px] text-danger"
    >
      <p className="flex-1">{t(actionErrorKey(notice.error))}</p>
      <button
        type="button"
        onClick={() => {
          dismissActionNotice(notice.id);
        }}
        aria-label={t('action_dismiss')}
        className="-me-2 -mt-1 flex size-8 shrink-0 items-center justify-center rounded-md text-ink-soft hover:bg-sunken"
      >
        <X className="size-4" aria-hidden />
      </button>
    </div>
  );
}
