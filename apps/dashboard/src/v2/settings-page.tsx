import { useEffect, useState } from 'react';
import {
  WEEK_STARTS,
  filsToInputText,
  parseAmountInput,
  updateSettingsSchema,
  type WeekStart,
} from '@vamar/shared';
import { useAuth } from '@/lib/auth';
import { issueMessageKey, type FieldKind } from '@/lib/form-errors';
import { usePeopleI18n, type PeopleMessageKey } from '@/lib/people-messages';
import {
  Button,
  Card,
  Checkbox,
  ErrorState,
  Field,
  Input,
  PageHeader,
  Select,
  Skeleton,
  Textarea,
  Toast,
} from '@/ui/primitives';
import { Page } from '@/ui/shell';
import { useApprovalText } from './approvals-messages';
import { useV2 } from './messages';
import { useSettings, useUpdateSettings } from './queries';

/** Vamar's contact lines in the owner app: settings key, label, what it holds. */
const CONTACT_FIELDS = [
  ['contactPhone', 'contact_phone', 'phone'],
  ['contactWhatsapp', 'contact_whatsapp', 'phone'],
  ['contactEmail', 'contact_email', 'email'],
  ['contactAddress', 'contact_address', 'text'],
] as const satisfies readonly (readonly [string, PeopleMessageKey, FieldKind])[];
type ContactKey = (typeof CONTACT_FIELDS)[number][0];
type Contact = Record<ContactKey, string>;
const NO_CONTACT: Contact = {
  contactPhone: '',
  contactWhatsapp: '',
  contactEmail: '',
  contactAddress: '',
};

/** The value as it is saved: phone numbers without the spaces people type in them. */
function contactValue(key: ContactKey, text: string): string {
  const v = text.trim();
  return key === 'contactPhone' || key === 'contactWhatsapp' ? v.replace(/[\s-]/g, '') : v;
}

/**
 * Admin settings: week start, Hijri display, the fee label, the large-expense alert, invoice files,
 * owner approval of large repairs (threshold and days before silence counts as approval), and
 * Vamar's contact details shown in the owner app.
 */
export function SettingsPage() {
  const { t, lib } = useV2();
  const ap = useApprovalText();
  const auth = useAuth();
  const q = useSettings();
  const save = useUpdateSettings();
  const canEdit = auth.hasRole('admin');
  const [weekStart, setWeekStart] = useState<WeekStart>('monday');
  const [hijri, setHijri] = useState(false);
  const [feeLabel, setFeeLabel] = useState(true);
  const [files, setFiles] = useState(true);
  const [threshold, setThreshold] = useState('5000');
  const [approvalThreshold, setApprovalThreshold] = useState('5000');
  const [silenceDays, setSilenceDays] = useState('3');
  const [contact, setContact] = useState<Contact>(NO_CONTACT);
  const people = usePeopleI18n();
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    if (!q.data) return;
    setWeekStart(q.data.weekStart);
    setHijri(q.data.hijriDisplay);
    setFeeLabel(q.data.showBeforeFeeLabel);
    setFiles(q.data.ownersSeeInvoiceFiles);
    setThreshold(filsToInputText(q.data.largeExpenseAlertFils));
    setApprovalThreshold(filsToInputText(q.data.repairApprovalThresholdFils));
    setSilenceDays(String(q.data.repairApprovalSilenceDays));
    setContact({
      contactPhone: q.data.contactPhone,
      contactWhatsapp: q.data.contactWhatsapp,
      contactEmail: q.data.contactEmail,
      contactAddress: q.data.contactAddress,
    });
  }, [q.data]);

  if (q.isError) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  // parseAmountInput reads Arabic-Indic digits and separators; stripping everything but 0-9 and
  // '.' turned ١٠٠٠٠ into an empty string, saved as 0. An empty alert threshold still means 0.
  const thresholdFils = threshold.trim() === '' ? 0 : parseAmountInput(threshold);
  const valid = thresholdFils !== null;
  const approvalFils = parseAmountInput(approvalThreshold);
  const approvalValid = approvalFils !== null;
  // Whole days, 0 to 60: the range the API accepts.
  const days = /^\d{1,2}$/.test(silenceDays.trim()) ? Number(silenceDays.trim()) : NaN;
  const daysValid = Number.isInteger(days) && days >= 0 && days <= 60;
  // Each contact line is checked with the API's own rule; empty clears it.
  const contactErrors = Object.fromEntries(
    CONTACT_FIELDS.map(([key, , kind]) => {
      const value = contactValue(key, contact[key]);
      const r = updateSettingsSchema.shape[key].safeParse(value);
      const issue = r.success ? undefined : r.error.issues[0];
      return [key, issue ? people.t(issueMessageKey({ ...issue, input: value }, kind)) : undefined];
    }),
  ) as Record<ContactKey, string | undefined>;
  const contactValid = CONTACT_FIELDS.every(([key]) => contactErrors[key] === undefined);
  const contactChanged = CONTACT_FIELDS.filter(
    ([key]) => !!q.data && contactValue(key, contact[key]) !== q.data[key],
  ).map(([key]) => key);
  const allValid = valid && approvalValid && daysValid && contactValid;
  const dirty =
    !!q.data &&
    (weekStart !== q.data.weekStart ||
      hijri !== q.data.hijriDisplay ||
      feeLabel !== q.data.showBeforeFeeLabel ||
      files !== q.data.ownersSeeInvoiceFiles ||
      thresholdFils !== q.data.largeExpenseAlertFils ||
      approvalFils !== q.data.repairApprovalThresholdFils ||
      days !== q.data.repairApprovalSilenceDays ||
      contactChanged.length > 0);

  async function submit() {
    setNotice(null);
    await save.mutateAsync({
      weekStart,
      hijriDisplay: hijri,
      showBeforeFeeLabel: feeLabel,
      ownersSeeInvoiceFiles: files,
      largeExpenseAlertFils: thresholdFils ?? 0,
      repairApprovalThresholdFils: approvalFils ?? 0,
      repairApprovalSilenceDays: days,
      // Only the contact lines that changed are sent.
      ...Object.fromEntries(contactChanged.map((key) => [key, contactValue(key, contact[key])])),
    });
    setNotice(t('settings_saved'));
  }

  return (
    <Page>
      <PageHeader title={t('settings_title')} subtitle={canEdit ? undefined : t('adminOnly')} />
      {notice ? <Toast kind="success">{notice}</Toast> : null}
      {!q.data ? (
        <Skeleton className="h-64 w-full" />
      ) : (
        <Card className="flex max-w-2xl flex-col gap-5 p-6">
          <Field label={t('settings_weekStart')} required>
            <Select
              value={weekStart}
              onChange={(e) => {
                setWeekStart(e.target.value as WeekStart);
              }}
              disabled={!canEdit}
              className="w-56"
            >
              {WEEK_STARTS.map((w) => (
                <option key={w} value={w}>
                  {t(`settings_weekStart_${w}`)}
                </option>
              ))}
            </Select>
          </Field>
          <Checkbox
            label={t('settings_hijri')}
            checked={hijri}
            disabled={!canEdit}
            onChange={(e) => {
              setHijri(e.target.checked);
            }}
          />
          <Checkbox
            label={t('settings_feeLabel')}
            checked={feeLabel}
            disabled={!canEdit}
            onChange={(e) => {
              setFeeLabel(e.target.checked);
            }}
          />
          <Checkbox
            label={t('settings_invoiceFiles')}
            checked={files}
            disabled={!canEdit}
            onChange={(e) => {
              setFiles(e.target.checked);
            }}
          />
          <Field
            label={t('settings_largeExpense')}
            hint={t('settings_largeExpense_hint')}
            required
            error={valid ? undefined : lib('field_amount')}
          >
            <Input
              value={threshold}
              onChange={(e) => {
                setThreshold(e.target.value);
              }}
              numeric
              inputMode="decimal"
              disabled={!canEdit}
              invalid={!valid}
              className="w-56"
            />
          </Field>
          <Field
            label={ap.t('settings_threshold')}
            hint={ap.t('settings_threshold_hint')}
            required
            error={approvalValid ? undefined : lib('field_amount')}
          >
            <Input
              value={approvalThreshold}
              onChange={(e) => {
                setApprovalThreshold(e.target.value);
              }}
              numeric
              inputMode="decimal"
              disabled={!canEdit}
              invalid={!approvalValid}
              className="w-56"
            />
          </Field>
          <Field
            label={ap.t('settings_silence')}
            hint={ap.t('settings_silence_hint')}
            required
            error={daysValid ? undefined : lib('field_days')}
          >
            <Input
              value={silenceDays}
              onChange={(e) => {
                setSilenceDays(e.target.value);
              }}
              numeric
              inputMode="numeric"
              disabled={!canEdit}
              invalid={!daysValid}
              className="w-56"
            />
          </Field>
          <fieldset className="flex flex-col gap-4 border-t border-line pt-5">
            <legend className="float-start mb-1 w-full text-[15px] font-semibold">
              {people.p('contact_title')}
            </legend>
            <p className="text-[13px] text-ink-soft">{people.p('contact_hint')}</p>
            {CONTACT_FIELDS.map(([key, label, kind]) => {
              const error = contactErrors[key];
              const set = (v: string) => {
                setContact((prev) => ({ ...prev, [key]: v }));
              };
              return (
                <Field
                  key={key}
                  label={people.p(label)}
                  hint={kind === 'phone' ? people.p('contact_phone_hint') : undefined}
                  error={error}
                >
                  {key === 'contactAddress' ? (
                    <Textarea
                      value={contact[key]}
                      onChange={(e) => {
                        set(e.target.value);
                      }}
                      rows={2}
                      dir="auto"
                      disabled={!canEdit}
                      invalid={!!error}
                    />
                  ) : (
                    <Input
                      value={contact[key]}
                      onChange={(e) => {
                        set(e.target.value);
                      }}
                      type={kind === 'email' ? 'email' : 'text'}
                      inputMode={kind === 'phone' ? 'tel' : undefined}
                      dir="ltr"
                      numeric={kind === 'phone'}
                      disabled={!canEdit}
                      invalid={!!error}
                      className="max-w-sm"
                    />
                  )}
                </Field>
              );
            })}
          </fieldset>
          {save.isError ? <p className="text-[13px] text-danger">{t('error_generic')}</p> : null}
          {canEdit ? (
            <div>
              <Button
                // A refused save shows its message from save.isError.
                onClick={() => void submit().catch(() => undefined)}
                disabled={!dirty || !allValid}
                loading={save.isPending}
              >
                {t('save')}
              </Button>
            </div>
          ) : null}
        </Card>
      )}
    </Page>
  );
}
