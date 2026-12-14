/**
 * Adds a tenant or edits one: name, contact, company, identity and notes, checked with the shared
 * tenant schema. An edit sends every field (the same rules; nothing left out by accident).
 */
import { zodResolver } from '@hookform/resolvers/zod';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import type { z } from 'zod';
import { createTenantSchema, type CreateTenantInput } from '@vamar/shared';
import { actionErrorKey } from '@/lib/action-errors';
import { useApiErrorText } from '@/lib/api-errors';
import { fieldError } from '@/lib/form-errors';
import { usePeopleI18n } from '@/lib/people-messages';
import { useCreateTenantProfile, useUpdateTenant } from '@/lib/people-queries';
import type { Tenant } from '@/lib/types';
import { Dialog } from './dialog';
import { emptyToNull } from './owner-profile-fields';
import { Button, Field, Input, Textarea } from './primitives';

export function TenantDialog({
  tenant,
  onClose,
  onSaved,
}: {
  /** The tenant to edit; without one a new tenant is added. */
  tenant?: Tenant;
  onClose: () => void;
  onSaved: (saved: Tenant) => void;
}) {
  const { t, p } = usePeopleI18n();
  const errorText = useApiErrorText();
  const create = useCreateTenantProfile();
  const update = useUpdateTenant(tenant?.id ?? '');
  const [serverError, setServerError] = useState<string | null>(null);
  const form = useForm<z.input<typeof createTenantSchema>, unknown, CreateTenantInput>({
    resolver: zodResolver(createTenantSchema),
    defaultValues: {
      name: tenant?.name ?? '',
      phone: tenant?.phone ?? null,
      email: tenant?.email ?? null,
      company: tenant?.company ?? null,
      emiratesId: tenant?.emiratesId ?? null,
      passportNo: tenant?.passportNo ?? null,
      nationality: tenant?.nationality ?? null,
      notes: tenant?.notes ?? '',
    },
  });
  const errors = form.formState.errors;
  const opt = { setValueAs: emptyToNull };
  const pending = create.isPending || update.isPending;

  const submit = form.handleSubmit(async (values) => {
    setServerError(null);
    try {
      onSaved(tenant ? await update.mutateAsync(values) : await create.mutateAsync(values));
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
      title={tenant ? p('people_edit') : t('tenant_new')}
      wide
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t('cancel')}
          </Button>
          <Button type="submit" form="tenant-form" loading={pending}>
            {tenant ? t('save') : t('create')}
          </Button>
        </>
      }
    >
      <form
        id="tenant-form"
        onSubmit={(e) => void submit(e)}
        className="grid gap-4 sm:grid-cols-2"
        noValidate
      >
        <Field label={t('tenant_name')} required error={fieldError(errors.name, t)}>
          <Input {...form.register('name')} invalid={!!errors.name} dir="auto" />
        </Field>
        <Field label={p('people_company')} error={fieldError(errors.company, t)}>
          <Input {...form.register('company', opt)} invalid={!!errors.company} dir="auto" />
        </Field>
        <Field
          label={p('people_mobile')}
          hint={p('people_phone_hint')}
          error={fieldError(errors.phone, t, 'phone')}
        >
          <Input
            {...form.register('phone', opt)}
            invalid={!!errors.phone}
            numeric
            inputMode="tel"
          />
        </Field>
        <Field label={p('people_email')} error={fieldError(errors.email, t, 'email')}>
          <Input {...form.register('email', opt)} invalid={!!errors.email} type="email" dir="ltr" />
        </Field>
        <Field
          label={p('people_emiratesId')}
          hint={p('people_emiratesId_hint')}
          error={fieldError(errors.emiratesId, t)}
        >
          <Input {...form.register('emiratesId', opt)} invalid={!!errors.emiratesId} numeric />
        </Field>
        <Field
          label={p('people_passportNo')}
          hint={p('people_passportNo_hint')}
          error={fieldError(errors.passportNo, t)}
        >
          <Input {...form.register('passportNo', opt)} invalid={!!errors.passportNo} numeric />
        </Field>
        <Field label={p('people_nationality')} error={fieldError(errors.nationality, t)}>
          <Input {...form.register('nationality', opt)} invalid={!!errors.nationality} />
        </Field>
        <div className="sm:col-span-2">
          <Field label={p('people_notes')} error={fieldError(errors.notes, t)}>
            <Textarea {...form.register('notes')} rows={3} invalid={!!errors.notes} />
          </Field>
        </div>
        {serverError ? (
          <p role="alert" className="text-[13px] text-danger sm:col-span-2">
            {serverError}
          </p>
        ) : null}
      </form>
    </Dialog>
  );
}
