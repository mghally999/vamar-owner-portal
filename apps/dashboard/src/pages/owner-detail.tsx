import { zodResolver } from '@hookform/resolvers/zod';
import { Link, useParams } from '@tanstack/react-router';
import { Copy, MessageCircle, Pencil } from 'lucide-react';
import { useState } from 'react';
import { FormProvider, useForm } from 'react-hook-form';
import type { z } from 'zod';
import { useAuth } from '@/lib/auth';
import type { MessageKey } from '@/lib/messages';
import { sharePct, UNIT_TYPES, updateOwnerSchema, type UpdateOwnerInput } from '@vamar/shared';
import { actionErrorKey } from '@/lib/action-errors';
import { ApiRequestError, apiPageUrl } from '@/lib/api';
import { useApiErrorText } from '@/lib/api-errors';
import { fieldError } from '@/lib/form-errors';
import { appInviteText, groupIban, usePeopleI18n, whatsappUrl } from '@/lib/people-messages';
import { useUpdateOwner } from '@/lib/people-queries';
import { useChangeOwnerPhone, useOwner, useSetOwnerStatus } from '@/lib/queries';
import type { OwnerDetail } from '@/lib/types';
import { DetailItem } from '@/ui/detail-item';
import { Dialog } from '@/ui/dialog';
import { EntityDocuments } from '@/ui/entity-documents';
import { OwnerProfileFields } from '@/ui/owner-profile-fields';
import {
  Button,
  Card,
  EmptyState,
  ErrorState,
  Field,
  Input,
  PageHeader,
  SectionTitle,
  Select,
  Skeleton,
  Textarea,
  Toast,
} from '@/ui/primitives';
import { Page } from '@/ui/shell';

export function OwnerDetailPage() {
  const ownerId = useParams({ strict: false }).ownerId ?? '';
  const { t, p, pick, dateTime, date } = usePeopleI18n();
  const errorText = useApiErrorText();
  const auth = useAuth();
  const q = useOwner(ownerId);
  const setStatus = useSetOwnerStatus(ownerId);
  const changePhone = useChangeOwnerPhone(ownerId);
  const [confirmDisable, setConfirmDisable] = useState(false);
  const [disableError, setDisableError] = useState<string | null>(null);
  const [phoneOpen, setPhoneOpen] = useState(false);
  const [newPhone, setNewPhone] = useState('+971');
  const [reason, setReason] = useState('');
  const [phoneError, setPhoneError] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const isAdmin = auth.hasRole('admin');

  if (q.isError) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  const o = q.data;

  return (
    <Page>
      <PageHeader
        title={o ? pick(o.nameAr, o.nameEn) : ''}
        subtitle={
          o ? (
            <span className="flex flex-wrap gap-x-4">
              <span>{pick(o.nameEn, o.nameAr)}</span>
              <span className="tnum" dir="ltr">
                {o.phoneE164}
              </span>
              {o.email ? <span dir="ltr">{o.email}</span> : null}
              <span>{t(`owner_status_${o.status}` as MessageKey)}</span>
              <span>{o.preferredLang === 'ar' ? 'العربية' : 'English'}</span>
            </span>
          ) : (
            <Skeleton className="h-5 w-80" />
          )
        }
        actions={
          o && auth.hasRole('editor') ? (
            <span className="flex flex-wrap gap-2">
              <Button
                variant="secondary"
                onClick={() => {
                  setNotice(null);
                  setEditing(true);
                }}
              >
                <Pencil className="size-4" aria-hidden />
                {p('people_edit')}
              </Button>
              {/* Access to the app (sign-in phone, enabling and disabling) is the super admin's. */}
              {isAdmin ? (
                <Button
                  variant="secondary"
                  onClick={() => {
                    setNewPhone(o.phoneE164);
                    setReason('');
                    setPhoneError(null);
                    setPhoneOpen(true);
                  }}
                >
                  {t('owner_changePhone')}
                </Button>
              ) : null}
              {!isAdmin ? null : o.status === 'disabled' ? (
                <Button
                  variant="secondary"
                  loading={setStatus.isPending}
                  onClick={() => {
                    setStatus.mutate('active');
                  }}
                >
                  {t('owner_enable')}
                </Button>
              ) : (
                <Button
                  variant="danger"
                  onClick={() => {
                    setDisableError(null);
                    setConfirmDisable(true);
                  }}
                >
                  {t('owner_disable')}
                </Button>
              )}
            </span>
          ) : null
        }
      />
      {notice ? <Toast kind="success">{notice}</Toast> : null}

      <div className="grid gap-6 lg:grid-cols-2">
        <section>
          <SectionTitle>{p('people_identity')}</SectionTitle>
          {!o ? (
            <Skeleton className="h-40 w-full" />
          ) : (
            <Card className="grid gap-x-6 gap-y-4 px-6 py-5 sm:grid-cols-2">
              <DetailItem label={t('owner_phone')} value={o.phoneE164} ltr />
              <DetailItem label={p('people_altPhone')} value={o.altPhone} ltr />
              <DetailItem label={p('people_email')} value={o.email} ltr />
              <DetailItem label={p('people_nationality')} value={o.nationality} />
              <DetailItem label={p('people_emiratesId')} value={o.emiratesId} ltr />
              <DetailItem label={p('people_passportNo')} value={o.passportNo} ltr />
              <div className="sm:col-span-2">
                <DetailItem label={p('people_address')} value={o.address} />
              </div>
            </Card>
          )}
        </section>
        <section>
          <SectionTitle>{p('people_bank')}</SectionTitle>
          {!o ? (
            <Skeleton className="h-40 w-full" />
          ) : !o.bankName && !o.bankAccountName && !o.iban && !o.bankAccountNo ? (
            <Card className="px-5 py-6 text-[15px] text-ink-soft">{p('people_noBank')}</Card>
          ) : (
            <Card className="grid gap-x-6 gap-y-4 px-6 py-5 sm:grid-cols-2">
              <DetailItem label={p('people_bankName')} value={o.bankName} />
              <DetailItem label={p('people_bankAccountName')} value={o.bankAccountName} />
              <DetailItem label={p('people_iban')} value={o.iban ? groupIban(o.iban) : null} ltr />
              <DetailItem label={p('people_bankAccountNo')} value={o.bankAccountNo} ltr />
            </Card>
          )}
        </section>
      </div>

      {o?.notes ? (
        <section>
          <SectionTitle>{p('people_notes')}</SectionTitle>
          <Card className="px-5 py-4 text-[15px] whitespace-pre-line" as="div">
            <bdi>{o.notes}</bdi>
          </Card>
        </section>
      ) : null}

      {o && isAdmin ? <AppAccessCard owner={o} /> : null}

      <section>
        <SectionTitle>{t('owner_units')}</SectionTitle>
        {!o ? (
          <Skeleton className="h-32 w-full" />
        ) : o.holdings.length === 0 ? (
          <EmptyState title={t('owner_holdings_empty')} />
        ) : (
          <Card className="overflow-hidden">
            {o.holdings.map((h) => (
              <div
                key={h.unitId}
                className="row-line flex flex-wrap items-center gap-x-6 gap-y-1 px-4 py-3 last:border-b-0"
              >
                <Link
                  to="/buildings/$buildingId"
                  params={{ buildingId: h.buildingId }}
                  className="min-w-56 flex-1 font-medium hover:underline"
                >
                  {pick(h.buildingNameAr, h.buildingNameEn)} · {h.unitNo}
                </Link>
                <span className="text-ink-soft">
                  {/* A type this dashboard has no label for is shown as it is stored. */}
                  {(UNIT_TYPES as readonly string[]).includes(h.type)
                    ? t(`unit_type_${h.type}` as MessageKey)
                    : h.type}
                </span>
                <span className="tnum">
                  {t('owner_share')} {sharePct(h.shareBp)}%
                </span>
                <span className="tnum text-ink-soft">
                  {t('from')} {date(h.fromDate)}
                </span>
              </div>
            ))}
          </Card>
        )}
      </section>

      <section>
        <SectionTitle>{p('people_documents')}</SectionTitle>
        <EntityDocuments entityType="owner" entityId={ownerId} canEdit={auth.hasRole('editor')} />
      </section>

      <section>
        <SectionTitle>{t('owner_devices')}</SectionTitle>
        {!o ? (
          <Skeleton className="h-20 w-full" />
        ) : o.devices.length === 0 ? (
          <EmptyState title={t('owner_devices_empty')} />
        ) : (
          <Card className="overflow-hidden">
            {o.devices.map((d) => (
              <div
                key={d.id}
                className="row-line flex flex-wrap items-center gap-x-6 gap-y-1 px-4 py-3 last:border-b-0"
              >
                <span className="min-w-48 flex-1 font-medium">{d.model || d.platform}</span>
                <span className="text-ink-soft">
                  {d.platform === 'ios' ? 'iOS' : d.platform === 'web' ? 'Web' : 'Android'}
                </span>
                <span className="tnum text-ink-soft">
                  {t('owner_lastSeen')} {dateTime(d.lastSeen)}
                </span>
                <span className="text-[13px] text-ink-soft">
                  {d.revokedAt
                    ? t('signOut')
                    : d.hasPushToken
                      ? t('owner_pushEnabled')
                      : t('owner_pushDisabled')}
                </span>
              </div>
            ))}
          </Card>
        )}
      </section>

      <Dialog
        open={confirmDisable}
        onOpenChange={setConfirmDisable}
        title={t('owner_disable')}
        description={t('owner_disable_confirm')}
        footer={
          <>
            <Button
              variant="secondary"
              onClick={() => {
                setConfirmDisable(false);
              }}
            >
              {t('cancel')}
            </Button>
            <Button
              variant="danger"
              loading={setStatus.isPending}
              onClick={() => {
                setDisableError(null);
                setStatus
                  .mutateAsync('disabled')
                  .then(() => {
                    setConfirmDisable(false);
                  })
                  // The dialog stays open and says why; the owner is still enabled.
                  .catch((err: unknown) => {
                    setDisableError(errorText(err, t(actionErrorKey(err))));
                  });
              }}
            >
              {t('confirm')}
            </Button>
          </>
        }
      >
        {disableError ? (
          <p role="alert" className="text-[13px] text-danger">
            {disableError}
          </p>
        ) : (
          <span />
        )}
      </Dialog>

      <Dialog
        open={phoneOpen}
        onOpenChange={setPhoneOpen}
        title={t('owner_changePhone')}
        description={t('owner_changePhone_hint')}
        footer={
          <>
            <Button
              variant="secondary"
              onClick={() => {
                setPhoneOpen(false);
              }}
            >
              {t('cancel')}
            </Button>
            <Button
              loading={changePhone.isPending}
              disabled={reason.trim().length < 3 || !/^\+9715\d{8}$/.test(newPhone.trim())}
              onClick={() => {
                setPhoneError(null);
                changePhone
                  .mutateAsync({ phoneE164: newPhone.trim(), reason: reason.trim() })
                  .then(() => {
                    setPhoneOpen(false);
                  })
                  .catch((err: unknown) => {
                    setPhoneError(
                      err instanceof ApiRequestError && err.status === 409
                        ? t('owner_phone_exists')
                        : t('error_generic'),
                    );
                  });
              }}
            >
              {t('confirm')}
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-3">
          <Field
            label={t('owner_phone')}
            required
            hint={t('owner_phone_hint')}
            error={phoneError ?? undefined}
          >
            <Input
              dir="ltr"
              inputMode="tel"
              value={newPhone}
              onChange={(e) => {
                setNewPhone(e.target.value);
              }}
            />
          </Field>
          <Field label={t('owner_changePhone_reason')} required>
            <Textarea
              rows={2}
              value={reason}
              onChange={(e) => {
                setReason(e.target.value);
              }}
            />
          </Field>
        </div>
      </Dialog>

      {o && editing ? (
        <OwnerEditDialog
          owner={o}
          onClose={() => {
            setEditing(false);
          }}
          onSaved={() => {
            setEditing(false);
            setNotice(p('people_saved'));
          }}
        />
      ) : null}
    </Page>
  );
}

/**
 * The install link and how to send it (admin only): one /download link on the API's own address
 * that offers the APK on Android and the web app on iPhone.
 */
function AppAccessCard({ owner: o }: { owner: OwnerDetail }) {
  const { t, p } = usePeopleI18n();
  const [copied, setCopied] = useState<'ok' | 'failed' | null>(null);
  const link = apiPageUrl('/download');
  const text = appInviteText({
    nameAr: o.nameAr,
    nameEn: o.nameEn,
    phone: o.phoneE164,
    link,
  });
  return (
    <section>
      <SectionTitle>{p('access_title')}</SectionTitle>
      <Card className="flex flex-col gap-4 px-6 py-5">
        <p className="text-[13px] text-ink-soft">{p('access_hint')}</p>
        <div className="grid gap-x-6 gap-y-4 sm:grid-cols-2">
          <DetailItem label={p('access_signIn')} value={o.phoneE164} ltr />
          <DetailItem
            label={p('access_account')}
            value={t(`owner_status_${o.status}` as MessageKey)}
          />
        </div>
        <Field label={p('access_link')}>
          <Input
            readOnly
            value={link}
            numeric
            onFocus={(e) => {
              e.target.select();
            }}
          />
        </Field>
        {o.status === 'disabled' ? (
          <p className="text-[13px] text-danger">{p('access_disabled')}</p>
        ) : null}
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="secondary"
            onClick={() => {
              setCopied(null);
              // The clipboard needs a secure page and permission; without it the link stays
              // selectable in the field above.
              Promise.resolve()
                .then(() => navigator.clipboard.writeText(link))
                .then(() => {
                  setCopied('ok');
                })
                .catch(() => {
                  setCopied('failed');
                });
            }}
          >
            <Copy className="size-4" aria-hidden />
            {p('access_copy')}
          </Button>
          <Button asChild>
            <a href={whatsappUrl(o.phoneE164, text)} target="_blank" rel="noopener noreferrer">
              <MessageCircle className="size-4" aria-hidden />
              {p('access_whatsapp')}
            </a>
          </Button>
          {copied ? (
            <span
              role="status"
              className={copied === 'ok' ? 'text-[13px] text-ink-soft' : 'text-[13px] text-danger'}
            >
              {copied === 'ok' ? p('access_copied') : p('access_copyFailed')}
            </span>
          ) : null}
        </div>
      </Card>
    </section>
  );
}

/** Data entry keeps the profile up to date: names, e-mail, language, identity and bank. */
function OwnerEditDialog({
  owner: o,
  onClose,
  onSaved,
}: {
  owner: OwnerDetail;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { t, p } = usePeopleI18n();
  const errorText = useApiErrorText();
  const save = useUpdateOwner(o.id);
  const [serverError, setServerError] = useState<string | null>(null);
  const form = useForm<z.input<typeof updateOwnerSchema>, unknown, UpdateOwnerInput>({
    resolver: zodResolver(updateOwnerSchema),
    defaultValues: {
      nameAr: o.nameAr,
      nameEn: o.nameEn,
      email: o.email,
      preferredLang: o.preferredLang,
      altPhone: o.altPhone,
      emiratesId: o.emiratesId,
      passportNo: o.passportNo,
      nationality: o.nationality,
      address: o.address,
      bankName: o.bankName,
      bankAccountName: o.bankAccountName,
      iban: o.iban,
      bankAccountNo: o.bankAccountNo,
      notes: o.notes,
    },
  });
  const errors = form.formState.errors;
  const submit = form.handleSubmit(async (values) => {
    setServerError(null);
    try {
      await save.mutateAsync(values);
      onSaved();
    } catch (e) {
      setServerError(errorText(e, t(actionErrorKey(e))));
    }
  });
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title={p('people_edit')}
      wide
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t('cancel')}
          </Button>
          <Button type="submit" form="owner-edit-form" loading={save.isPending}>
            {t('save')}
          </Button>
        </>
      }
    >
      <FormProvider {...form}>
        <form
          id="owner-edit-form"
          onSubmit={(e) => void submit(e)}
          className="flex flex-col gap-4"
          noValidate
        >
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={t('owner_nameAr')} required error={fieldError(errors.nameAr, t)}>
              <Input {...form.register('nameAr')} invalid={!!errors.nameAr} dir="rtl" />
            </Field>
            <Field label={t('owner_nameEn')} required error={fieldError(errors.nameEn, t)}>
              <Input {...form.register('nameEn')} invalid={!!errors.nameEn} dir="ltr" />
            </Field>
            <Field label={t('owner_email')} error={fieldError(errors.email, t, 'email')}>
              <Input
                type="email"
                dir="ltr"
                invalid={!!errors.email}
                {...form.register('email', {
                  setValueAs: (v: unknown) =>
                    typeof v === 'string' && v.trim() !== '' ? v.trim() : null,
                })}
              />
            </Field>
            <Field label={t('owner_lang')} required>
              <Select {...form.register('preferredLang')}>
                <option value="ar">العربية</option>
                <option value="en">English</option>
              </Select>
            </Field>
          </div>
          <OwnerProfileFields />
          {serverError ? (
            <p role="alert" className="text-[13px] text-danger">
              {serverError}
            </p>
          ) : null}
        </form>
      </FormProvider>
    </Dialog>
  );
}
