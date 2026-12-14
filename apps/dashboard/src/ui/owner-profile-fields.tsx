/**
 * The owner's identity, contact and bank fields, shared by the create and edit forms. They live
 * in the caller's react-hook-form (FormProvider) and are checked with the shared owner schemas.
 */
import { useFormContext } from 'react-hook-form';
import { fieldError } from '@/lib/form-errors';
import { usePeopleI18n } from '@/lib/people-messages';
import { Field, Input, Textarea } from './primitives';

/** The fields as the form holds them: an empty optional field is null, the texts '' . */
export interface OwnerProfileFormValues {
  altPhone?: string | null | undefined;
  emiratesId?: string | null | undefined;
  passportNo?: string | null | undefined;
  nationality?: string | null | undefined;
  address?: string | undefined;
  bankName?: string | null | undefined;
  bankAccountName?: string | null | undefined;
  iban?: string | null | undefined;
  bankAccountNo?: string | null | undefined;
  notes?: string | undefined;
}

/** An optional field left empty is sent as null (the API clears it). */
export const emptyToNull = (v: unknown) =>
  typeof v === 'string' && v.trim() !== '' ? v.trim() : null;

export function OwnerProfileFields() {
  const { t, p } = usePeopleI18n();
  const {
    register,
    formState: { errors },
  } = useFormContext<OwnerProfileFormValues>();
  const opt = { setValueAs: emptyToNull };
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <Field
        label={p('people_altPhone')}
        hint={p('people_phone_hint')}
        error={fieldError(errors.altPhone, t, 'phone')}
      >
        <Input {...register('altPhone', opt)} invalid={!!errors.altPhone} numeric inputMode="tel" />
      </Field>
      <Field label={p('people_nationality')} error={fieldError(errors.nationality, t)}>
        <Input {...register('nationality', opt)} invalid={!!errors.nationality} />
      </Field>
      <Field
        label={p('people_emiratesId')}
        hint={p('people_emiratesId_hint')}
        error={fieldError(errors.emiratesId, t)}
      >
        <Input {...register('emiratesId', opt)} invalid={!!errors.emiratesId} numeric />
      </Field>
      <Field
        label={p('people_passportNo')}
        hint={p('people_passportNo_hint')}
        error={fieldError(errors.passportNo, t)}
      >
        <Input {...register('passportNo', opt)} invalid={!!errors.passportNo} numeric />
      </Field>
      <div className="sm:col-span-2">
        <Field label={p('people_address')} error={fieldError(errors.address, t)}>
          <Textarea {...register('address')} rows={2} invalid={!!errors.address} />
        </Field>
      </div>
      <Field label={p('people_bankName')} error={fieldError(errors.bankName, t)}>
        <Input {...register('bankName', opt)} invalid={!!errors.bankName} />
      </Field>
      <Field label={p('people_bankAccountName')} error={fieldError(errors.bankAccountName, t)}>
        <Input {...register('bankAccountName', opt)} invalid={!!errors.bankAccountName} />
      </Field>
      <Field
        label={p('people_iban')}
        hint={p('people_iban_hint')}
        error={fieldError(errors.iban, t)}
      >
        <Input {...register('iban', opt)} invalid={!!errors.iban} numeric autoComplete="off" />
      </Field>
      <Field label={p('people_bankAccountNo')} error={fieldError(errors.bankAccountNo, t)}>
        <Input {...register('bankAccountNo', opt)} invalid={!!errors.bankAccountNo} numeric />
      </Field>
      <div className="sm:col-span-2">
        <Field label={p('people_notes')} error={fieldError(errors.notes, t)}>
          <Textarea {...register('notes')} rows={3} invalid={!!errors.notes} />
        </Field>
      </div>
    </div>
  );
}
