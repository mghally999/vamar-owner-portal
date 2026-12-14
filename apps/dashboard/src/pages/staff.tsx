import { Plus } from 'lucide-react';
import { useState } from 'react';
import { actionErrorKey } from '@/lib/action-errors';
import { ApiRequestError } from '@/lib/api';
import { useApiErrorText } from '@/lib/api-errors';
import { useAuth } from '@/lib/auth';
import { useI18n } from '@/lib/i18n';
import { messages } from '@/lib/messages';
import { useStaff, useStaffMutations } from '@/lib/queries';
import type { StaffRow } from '@/lib/types';
import { Dialog } from '@/ui/dialog';
import {
  Button,
  Card,
  EmptyState,
  ErrorState,
  Field,
  Input,
  PageHeader,
  Select,
  SkeletonRows,
  Toast,
} from '@/ui/primitives';
import { Page } from '@/ui/shell';
import { ResponsiveTable } from '@/ui/responsive-table';

/**
 * Roles the client uses: the super admin (`admin`, who alone gives access) and data entry (the
 * `editor` role). `viewer` exists in the API but is hidden here.
 */
const UI_ROLES = ['admin', 'editor'] as const;

/** The role's name as staff read it everywhere: Super admin, Data entry, Viewer. */
export function roleLabel(role: StaffRow['role'], lang: 'ar' | 'en'): string {
  return messages[lang][`role_${role}`];
}

export function StaffPage() {
  const { t, lang, dateTime } = useI18n();
  const errorText = useApiErrorText();
  const auth = useAuth();
  const q = useStaff();
  const m = useStaffMutations();
  const [inviting, setInviting] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [resetFor, setResetFor] = useState<StaffRow | null>(null);
  const [resetError, setResetError] = useState<string | null>(null);
  const [deactivating, setDeactivating] = useState<StaffRow | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  // A refused change says why; the row keeps showing what the server has.
  const change = (id: string, patch: Record<string, unknown>, after?: () => void) => {
    setFailure(null);
    m.update.mutate(
      { id, patch },
      {
        onSuccess: () => after?.(),
        onError: (e) => {
          setFailure(errorText(e, t(actionErrorKey(e))));
          after?.();
        },
      },
    );
  };
  const rows = (q.data ?? []).filter((s) => s.role !== 'viewer');

  return (
    <Page>
      <PageHeader
        title={t('staff_title')}
        actions={
          <Button
            onClick={() => {
              setInviting(true);
            }}
          >
            <Plus className="size-4" aria-hidden /> {t('staff_invite')}
          </Button>
        }
      />
      {notice ? <Toast kind="success">{notice}</Toast> : null}
      {failure ? <Toast kind="error">{failure}</Toast> : null}
      {q.isPending ? (
        <SkeletonRows cols={4} rows={3} />
      ) : q.isError ? (
        <ErrorState error={q.error} onRetry={() => void q.refetch()} />
      ) : rows.length === 0 ? (
        <EmptyState title={t('empty_generic')} />
      ) : (
        <Card className="overflow-x-auto">
          <ResponsiveTable className="w-full min-w-[720px] text-[15px]">
            <thead>
              <tr className="row-line text-[13px] text-ink-soft">
                <th className="px-4 py-2 text-start font-medium">{t('staff_name')}</th>
                <th className="px-4 py-2 text-start font-medium">{t('email')}</th>
                <th className="px-4 py-2 text-start font-medium">{t('staff_role')}</th>
                <th className="px-4 py-2 text-start font-medium">{t('staff_totp')}</th>
                <th className="px-4 py-2 text-start font-medium">{t('status')}</th>
                <th className="px-2 py-2" />
              </tr>
            </thead>
            <tbody>
              {rows.map((s) => {
                const self = s.id === auth.user?.id;
                // Switching 2-step login off is refused by the API except for a demo account
                // during the trial; switching it on is always allowed.
                const totpLocked = self || s.role === 'admin';
                const offRefused = s.totpRequired && s.totpOptional !== true;
                return (
                  <tr key={s.id} className="row-line last:border-b-0">
                    <td className="px-4 py-3 font-medium">{s.name}</td>
                    <td className="px-4 py-3" dir="ltr">
                      {s.email}
                    </td>
                    <td className="px-4 py-3">
                      <Select
                        value={s.role}
                        disabled={self}
                        aria-label={`${t('staff_role')}: ${s.name}`}
                        onChange={(e) => {
                          change(s.id, { role: e.target.value });
                        }}
                        className="h-10 w-44"
                      >
                        {UI_ROLES.map((r) => (
                          <option key={r} value={r}>
                            {roleLabel(r, lang)}
                          </option>
                        ))}
                      </Select>
                    </td>
                    <td className="px-4 py-3 text-ink-soft">
                      <span className="block">
                        {s.totpEnabled ? t('staff_totp_on') : t('staff_totp_off')}
                      </span>
                      <label className="mt-1 flex items-center gap-2 text-[13px]">
                        <input
                          type="checkbox"
                          className="size-5 accent-primary"
                          checked={s.totpRequired}
                          disabled={totpLocked || offRefused}
                          aria-describedby={
                            totpLocked || offRefused ? `totp-why-${s.id}` : undefined
                          }
                          onChange={(e) => {
                            change(s.id, { totpRequired: e.target.checked });
                          }}
                        />
                        {t('staff_totpRequired')}:{' '}
                        {s.totpRequired ? t('staff_totpRequired_on') : t('staff_totpRequired_off')}
                      </label>
                      {totpLocked || offRefused ? (
                        <span id={`totp-why-${s.id}`} className="mt-1 block text-[13px]">
                          {totpLocked
                            ? t('staff_totpRequired_locked')
                            : t('staff_totpRequired_trialOnly')}
                        </span>
                      ) : null}
                    </td>
                    <td className="px-4 py-3">
                      <span className={s.active ? 'text-status-cleared' : 'text-ink-soft'}>
                        {s.active ? t('staff_active') : t('staff_inactive')}
                      </span>
                      <span className="block text-[13px] text-ink-faint tnum">
                        {dateTime(s.createdAt)}
                      </span>
                    </td>
                    <td className="px-2 py-3">
                      <div className="flex justify-end gap-1">
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => {
                            setResetError(null);
                            setResetFor(s);
                          }}
                        >
                          {t('staff_resetTotp')}
                        </Button>
                        {!self ? (
                          <Button
                            size="sm"
                            variant={s.active ? 'danger' : 'secondary'}
                            onClick={() => {
                              // Deactivating signs the person out everywhere: asked first.
                              if (s.active) setDeactivating(s);
                              else change(s.id, { active: true });
                            }}
                          >
                            {s.active ? t('staff_deactivate') : t('staff_activate')}
                          </Button>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </ResponsiveTable>
        </Card>
      )}

      <InviteDialog
        open={inviting}
        onOpenChange={setInviting}
        onDone={() => {
          setInviting(false);
          setNotice(t('staff_invited'));
        }}
      />
      <Dialog
        open={resetFor !== null}
        onOpenChange={(o) => {
          if (!o) setResetFor(null);
        }}
        title={t('staff_resetTotp')}
        description={t('staff_resetTotp_body')}
        footer={
          <>
            <Button
              variant="secondary"
              onClick={() => {
                setResetFor(null);
              }}
            >
              {t('cancel')}
            </Button>
            <Button
              variant="danger"
              loading={m.resetTotp.isPending}
              onClick={() => {
                if (!resetFor) return;
                setResetError(null);
                m.resetTotp
                  .mutateAsync(resetFor.id)
                  .then(() => {
                    setResetFor(null);
                  })
                  .catch((e: unknown) => {
                    setResetError(errorText(e, t(actionErrorKey(e))));
                  });
              }}
            >
              {t('confirm')}
            </Button>
          </>
        }
      >
        <p className="text-[15px]">{resetFor?.name}</p>
        {resetError ? (
          <p role="alert" className="mt-3 text-[13px] text-danger">
            {resetError}
          </p>
        ) : null}
      </Dialog>
      <Dialog
        open={deactivating !== null}
        onOpenChange={(o) => {
          if (!o) setDeactivating(null);
        }}
        title={t('staff_deactivate')}
        description={t('staff_deactivate_body', { name: deactivating?.name ?? '' })}
        footer={
          <>
            <Button
              variant="secondary"
              onClick={() => {
                setDeactivating(null);
              }}
            >
              {t('cancel')}
            </Button>
            <Button
              variant="danger"
              loading={m.update.isPending}
              onClick={() => {
                if (!deactivating) return;
                change(deactivating.id, { active: false }, () => {
                  setDeactivating(null);
                });
              }}
            >
              {t('staff_deactivate')}
            </Button>
          </>
        }
      >
        <p className="text-[15px]" dir="ltr">
          {deactivating?.email}
        </p>
      </Dialog>
    </Page>
  );
}

function InviteDialog({
  open,
  onOpenChange,
  onDone,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  onDone: () => void;
}) {
  const { t, lang } = useI18n();
  const m = useStaffMutations();
  const [email, setEmail] = useState('');
  const [name, setName] = useState('');
  const [role, setRole] = useState<'admin' | 'editor'>('editor');
  const [error, setError] = useState<string | null>(null);
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={t('staff_invite')}
      footer={
        <>
          <Button
            variant="secondary"
            onClick={() => {
              onOpenChange(false);
            }}
          >
            {t('cancel')}
          </Button>
          <Button
            disabled={!email.includes('@') || name.trim().length === 0}
            loading={m.invite.isPending}
            onClick={() => {
              setError(null);
              m.invite
                .mutateAsync({ email: email.trim(), name: name.trim(), role })
                .then(() => {
                  setEmail('');
                  setName('');
                  onDone();
                })
                .catch((e: unknown) => {
                  // 409: the e-mail already has an account; 400 or 422: the details were refused.
                  const status = e instanceof ApiRequestError ? e.status : 0;
                  setError(
                    status === 409
                      ? t('staff_inviteExists')
                      : status === 400 || status === 422
                        ? t('staff_inviteInvalid')
                        : t(actionErrorKey(e)),
                  );
                });
            }}
          >
            {t('staff_invite')}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <Field label={t('staff_name')} required>
          <Input
            value={name}
            onChange={(e) => {
              setName(e.target.value);
            }}
          />
        </Field>
        <Field label={t('email')} required>
          <Input
            type="email"
            dir="ltr"
            value={email}
            onChange={(e) => {
              setEmail(e.target.value);
            }}
          />
        </Field>
        <Field label={t('staff_role')} required>
          <Select
            value={role}
            onChange={(e) => {
              setRole(e.target.value as 'admin' | 'editor');
            }}
          >
            {UI_ROLES.map((r) => (
              <option key={r} value={r}>
                {roleLabel(r, lang)}
              </option>
            ))}
          </Select>
        </Field>
        {error ? (
          <p role="alert" className="text-[13px] text-danger">
            {error}
          </p>
        ) : null}
      </div>
    </Dialog>
  );
}
