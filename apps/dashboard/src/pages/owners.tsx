import { zodResolver } from '@hookform/resolvers/zod';
import { useQueryClient } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { Plus } from 'lucide-react';
import { useState } from 'react';
import { FormProvider, useForm } from 'react-hook-form';
import type { z } from 'zod';
import { createOwnerSchema, type CreateOwnerInput } from '@vamar/shared';
import { ApiRequestError } from '@/lib/api';
import { fieldError } from '@/lib/form-errors';
import { useAuth } from '@/lib/auth';
import { useI18n } from '@/lib/i18n';
import { usePeopleI18n } from '@/lib/people-messages';
import { prefetchOwner, useCreateOwner, useOwners } from '@/lib/queries';
import { useUrlFilters, useUrlSearchText } from '@/lib/url-filters';
import type { MessageKey } from '@/lib/messages';
import { Dialog } from '@/ui/dialog';
import { OwnerProfileFields } from '@/ui/owner-profile-fields';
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
import { LoadMore } from '@/ui/load-more';
import { ResponsiveTable } from '@/ui/responsive-table';
import { SortHeader, useListSort } from '@/ui/sort-header';

/** Kept in the URL so a reload or Back from an owner brings the same list back. */
const FILTERS = { search: '', status: '' };

/** Columns the API sorts this list by (its allow-list). */
const OWNERS_SORT = ['phone', 'units', 'status', 'nameAr', 'nameEn'] as const;

export function OwnersPage() {
  const { t, pick, lang } = useI18n();
  const auth = useAuth();
  const qc = useQueryClient();
  const [{ search: searchTerm, status }, setFilters] = useUrlFilters(FILTERS);
  const [search, setSearch] = useUrlSearchText(searchTerm, (v) => {
    setFilters({ search: v });
  });
  const [creating, setCreating] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const sorting = useListSort(OWNERS_SORT);
  const q = useOwners({
    search: searchTerm || undefined,
    status: status || undefined,
    ...sorting.params,
  });
  const rows = q.data?.pages.flatMap((p) => p.items) ?? [];

  return (
    <Page>
      <PageHeader
        title={t('owners_title')}
        actions={
          // Creating an owner gives them access to the app: the super admin only.
          auth.hasRole('admin') ? (
            <Button
              onClick={() => {
                setCreating(true);
              }}
            >
              <Plus className="size-4" aria-hidden /> {t('owners_new')}
            </Button>
          ) : null
        }
      />
      {notice ? <Toast kind="success">{notice}</Toast> : null}
      <div className="flex flex-wrap gap-3">
        <Input
          placeholder={t('owners_search')}
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
          }}
          className="max-w-sm"
          aria-label={t('search')}
        />
        <Select
          value={status}
          onChange={(e) => {
            setFilters({ status: e.target.value });
          }}
          className="w-44"
          aria-label={t('status')}
        >
          <option value="">{t('all')}</option>
          <option value="invited">{t('owner_status_invited')}</option>
          <option value="active">{t('owner_status_active')}</option>
          <option value="disabled">{t('owner_status_disabled')}</option>
        </Select>
      </div>

      {q.isPending ? (
        <SkeletonRows />
      ) : q.isError ? (
        <ErrorState error={q.error} onRetry={() => void q.refetch()} />
      ) : rows.length === 0 ? (
        <EmptyState
          title={search ? t('owners_empty_search') : t('owners_empty')}
          action={
            !search && auth.hasRole('admin') ? (
              <Button
                onClick={() => {
                  setCreating(true);
                }}
              >
                {t('owners_new')}
              </Button>
            ) : undefined
          }
        />
      ) : (
        <Card className="overflow-x-auto">
          <ResponsiveTable className="w-full min-w-[640px] text-[15px]">
            <thead>
              <tr className="row-line text-start text-[13px] text-ink-soft">
                <SortHeader
                  label={t('owner')}
                  column={lang === 'ar' ? 'nameAr' : 'nameEn'}
                  state={sorting}
                />
                <SortHeader label={t('owner_phone')} column="phone" state={sorting} />
                <SortHeader label={t('owner_units')} column="units" state={sorting} />
                <SortHeader label={t('status')} column="status" state={sorting} />
              </tr>
            </thead>
            <tbody>
              {rows.map((o) => (
                <tr
                  key={o.id}
                  className="row-line hover:bg-sunken last:border-b-0"
                  onMouseEnter={() => {
                    prefetchOwner(qc, o.id);
                  }}
                >
                  <td className="px-4 py-3">
                    <Link
                      to="/owners/$ownerId"
                      params={{ ownerId: o.id }}
                      className="font-medium hover:underline"
                    >
                      {pick(o.nameAr, o.nameEn)}
                    </Link>
                    <span className="block text-[13px] text-ink-soft">
                      {pick(o.nameEn, o.nameAr)}
                    </span>
                  </td>
                  <td className="px-4 py-3 tnum" dir="ltr">
                    {o.phoneE164}
                  </td>
                  <td className="px-4 py-3 tnum">{o.unitCount}</td>
                  <td className="px-4 py-3 text-ink-soft">
                    {t(`owner_status_${o.status}` as MessageKey)}
                  </td>
                </tr>
              ))}
            </tbody>
          </ResponsiveTable>
          <LoadMore query={q} />
        </Card>
      )}

      <OwnerDialog
        open={creating}
        onOpenChange={setCreating}
        onCreated={() => {
          setCreating(false);
          setNotice(t('owner_created'));
        }}
      />
    </Page>
  );
}

export function OwnerDialog({
  open,
  onOpenChange,
  onCreated,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  onCreated: () => void;
}) {
  const { t, p } = usePeopleI18n();
  const create = useCreateOwner();
  const form = useForm<z.input<typeof createOwnerSchema>, unknown, CreateOwnerInput>({
    resolver: zodResolver(createOwnerSchema),
    defaultValues: {
      nameAr: '',
      nameEn: '',
      phoneE164: '+971',
      email: null,
      preferredLang: 'ar',
      altPhone: null,
      emiratesId: null,
      passportNo: null,
      nationality: null,
      address: '',
      bankName: null,
      bankAccountName: null,
      iban: null,
      bankAccountNo: null,
      notes: '',
    },
  });
  const [serverError, setServerError] = useState<string | null>(null);

  const submit = form.handleSubmit(async (values) => {
    setServerError(null);
    try {
      await create.mutateAsync(values);
      form.reset();
      onCreated();
    } catch (e) {
      setServerError(
        e instanceof ApiRequestError && e.status === 409
          ? t('owner_phone_exists')
          : t('error_generic'),
      );
    }
  });

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={t('owners_new')}
      wide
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
          <Button type="submit" form="owner-form" loading={create.isPending}>
            {t('create')}
          </Button>
        </>
      }
    >
      <FormProvider {...form}>
        <form
          id="owner-form"
          onSubmit={(e) => void submit(e)}
          className="flex flex-col gap-4"
          noValidate
        >
          <div className="grid gap-4 sm:grid-cols-2">
            <Field
              label={t('owner_nameAr')}
              required
              error={fieldError(form.formState.errors.nameAr, t)}
            >
              <Input
                {...form.register('nameAr')}
                invalid={!!form.formState.errors.nameAr}
                dir="rtl"
              />
            </Field>
            <Field
              label={t('owner_nameEn')}
              required
              error={fieldError(form.formState.errors.nameEn, t)}
            >
              <Input
                {...form.register('nameEn')}
                invalid={!!form.formState.errors.nameEn}
                dir="ltr"
              />
            </Field>
            <Field
              label={t('owner_phone')}
              required
              hint={t('owner_phone_hint')}
              error={fieldError(form.formState.errors.phoneE164, t, 'phone')}
            >
              <Input
                {...form.register('phoneE164')}
                invalid={!!form.formState.errors.phoneE164}
                numeric
                inputMode="tel"
              />
            </Field>
            <Field
              label={t('owner_email')}
              error={fieldError(form.formState.errors.email, t, 'email')}
            >
              <Input
                type="email"
                dir="ltr"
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
          <h3 className="mt-2 text-[15px] font-semibold">{p('people_moreDetails')}</h3>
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
