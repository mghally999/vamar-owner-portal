import { useEffect, useState } from 'react';
import { WEEK_STARTS, filsToInputText, parseAmountInput, type WeekStart } from '@vamar/shared';
import { useAuth } from '@/lib/auth';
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
  Toast,
} from '@/ui/primitives';
import { Page } from '@/ui/shell';
import { useApprovalText } from './approvals-messages';
import { useV2 } from './messages';
import { useSettings, useUpdateSettings } from './queries';

/**
 * Admin settings: week start, Hijri display, the fee label, the large-expense alert, invoice files,
 * and owner approval of large repairs (threshold and days before silence counts as approval).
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
  const allValid = valid && approvalValid && daysValid;
  const dirty =
    !!q.data &&
    (weekStart !== q.data.weekStart ||
      hijri !== q.data.hijriDisplay ||
      feeLabel !== q.data.showBeforeFeeLabel ||
      files !== q.data.ownersSeeInvoiceFiles ||
      thresholdFils !== q.data.largeExpenseAlertFils ||
      approvalFils !== q.data.repairApprovalThresholdFils ||
      days !== q.data.repairApprovalSilenceDays);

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
            error={valid ? undefined : lib('error_generic')}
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
            error={approvalValid ? undefined : lib('error_generic')}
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
            error={daysValid ? undefined : lib('error_generic')}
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
