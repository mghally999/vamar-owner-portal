/*
 * UI copy for owner and tenant profiles, their documents, the owner's app access, the unit's
 * owner and tenant card and Vamar's contact details. Arabic and English. Kept out of
 * ./messages.ts so it downloads with the pages that use it, not with the first page.
 */
import { useCallback } from 'react';
import { interpolate, type DocumentKind } from '@vamar/shared';
import { useI18n } from '@/lib/i18n';

const en = {
  // profiles
  people_identity: 'Identity and contact',
  people_bank: 'Bank details',
  people_documents: 'Documents',
  people_edit: 'Edit details',
  people_saved: 'Details saved.',
  people_mobile: 'Mobile',
  people_altPhone: 'Other mobile',
  people_phone_hint: 'International format, such as +971501234567.',
  people_email: 'Email',
  people_emiratesId: 'Emirates ID number',
  people_emiratesId_hint: 'Digits and dashes, such as 784-1985-1234567-1.',
  people_passportNo: 'Passport number',
  people_passportNo_hint: '5 to 20 letters and digits.',
  people_nationality: 'Nationality',
  people_address: 'Address',
  people_bankName: 'Bank name',
  people_bankAccountName: 'Account holder name',
  people_iban: 'IBAN',
  people_iban_hint: 'AE followed by 21 digits; spaces are fine.',
  people_bankAccountNo: 'Account number',
  people_notes: 'Notes (staff only)',
  people_company: 'Company',
  people_name: 'Name',
  people_moreDetails: 'Identity and bank details',
  people_noBank: 'No bank details yet.',
  people_documents_empty:
    'No documents yet. Upload the Emirates ID, passport, agreements and other files.',
  people_documents_upload: 'Upload files',
  people_documents_hint:
    'PDF or images (JPEG, PNG, WEBP, HEIC), up to 10 MB each. You can choose several files at once.',
  people_loadFailed: 'The files could not be loaded.',

  // files
  file_kind: 'Document type',
  file_kind_none: 'Type not set',
  file_kind_of: 'Document type of {name}',
  file_kind_failed: 'The document type could not be changed. {reason}',
  file_download: 'Download',
  file_download_failed: 'The file could not be downloaded. {reason}',
  file_uploading: 'Uploading {done} of {total}…',
  file_waiting: 'Waiting',
  file_inProgress: 'Uploading…',
  file_notUploaded: 'Not uploaded',
  doc_emirates_id: 'Emirates ID',
  doc_passport: 'Passport',
  doc_visa: 'Visa',
  doc_agreement: 'Agreement',
  doc_title_deed: 'Title deed',
  doc_tenancy_contract: 'Tenancy contract',
  doc_cheque_copy: 'Cheque copy',
  doc_bank_letter: 'Bank letter',
  doc_trade_license: 'Trade licence',
  doc_other: 'Other',

  // owner app access
  access_title: 'App access',
  access_hint:
    'Send the owner the install link. Android and iPhone use the same link: it shows the right install for the phone.',
  access_signIn: 'Sign-in mobile',
  access_account: 'Account',
  access_link: 'Install link (Android and iPhone)',
  access_copy: 'Copy link',
  access_copied: 'Link copied.',
  access_copyFailed: 'The link could not be copied. Select it and copy it by hand.',
  access_whatsapp: 'Send on WhatsApp',
  access_disabled: 'This account is disabled. Enable it before sending the link.',

  // tenants
  tenants_title: 'Tenants',
  tenants_search: 'Search by name, phone, email or ID number',
  tenants_empty: 'No tenants yet. Tenants are added with their contracts, or here.',
  tenants_empty_search: 'No tenants match your search.',
  tenants_contracts: 'Contracts',
  tenants_current: 'Current unit',
  tenants_noCurrent: 'No active contract',
  tenant_contracts_empty: 'This tenant has no contracts yet.',
  tenant_notFound: 'This tenant does not exist or was removed.',
  tenant_unit: 'Unit',
  tenant_period: 'Period',
  tenant_rent: 'Annual rent',
  tenant_page: 'Tenant page',
  tenant_files: "Tenant's files",
  tenant_files_empty: 'No files for this tenant yet.',
  contract_files: 'Contract files',
  contract_files_empty: 'No files for this contract yet (signed lease, Ejari...).',
  unit_files: 'Unit files',
  unit_files_empty: 'No files for this unit yet (title deed, floor plan, photos...).',

  // unit
  unit_people: 'Owner and tenant',
  unit_owners: 'Owners',
  unit_tenant: 'Current tenant',
  unit_noTenant: 'No current tenant.',
  unit_contract: 'Current contract',

  // settings
  contact_title: 'Vamar contact details shown in the owner app',
  contact_hint: 'Leave a field empty to hide it in the app.',
  contact_phone: 'Phone',
  contact_whatsapp: 'WhatsApp number',
  contact_email: 'Email',
  contact_address: 'Address',
  contact_phone_hint: 'International format, such as +97143334444.',
};

export type PeopleMessageKey = keyof typeof en;

const ar: Record<PeopleMessageKey, string> = {
  people_identity: 'الهوية والتواصل',
  people_bank: 'البيانات البنكية',
  people_documents: 'المستندات',
  people_edit: 'تعديل البيانات',
  people_saved: 'تم حفظ البيانات.',
  people_mobile: 'الجوال',
  people_altPhone: 'جوال آخر',
  people_phone_hint: 'بالصيغة الدولية، مثل \u2066+971501234567\u2069.',
  people_email: 'البريد الإلكتروني',
  people_emiratesId: 'رقم الهوية الإماراتية',
  people_emiratesId_hint: 'أرقام وشرطات، مثل \u2066784-1985-1234567-1\u2069.',
  people_passportNo: 'رقم جواز السفر',
  people_passportNo_hint: 'من 5 إلى 20 حرفاً أو رقماً.',
  people_nationality: 'الجنسية',
  people_address: 'العنوان',
  people_bankName: 'اسم البنك',
  people_bankAccountName: 'اسم صاحب الحساب',
  people_iban: 'رقم الآيبان (IBAN)',
  people_iban_hint: 'يبدأ بـ AE ويليه 21 رقماً؛ المسافات مقبولة.',
  people_bankAccountNo: 'رقم الحساب',
  people_notes: 'ملاحظات (للموظفين فقط)',
  people_company: 'الشركة',
  people_name: 'الاسم',
  people_moreDetails: 'بيانات الهوية والبنك',
  people_noBank: 'لا توجد بيانات بنكية بعد.',
  people_documents_empty:
    'لا توجد مستندات بعد. ارفع الهوية وجواز السفر والاتفاقيات وغيرها من الملفات.',
  people_documents_upload: 'رفع ملفات',
  people_documents_hint:
    'ملفات PDF أو صور (JPEG وPNG وWEBP وHEIC)، حتى 10 ميغابايت لكل ملف. يمكنك اختيار عدة ملفات معاً.',
  people_loadFailed: 'تعذّر تحميل الملفات.',

  file_kind: 'نوع المستند',
  file_kind_none: 'النوع غير محدد',
  file_kind_of: 'نوع مستند {name}',
  file_kind_failed: 'تعذّر تغيير نوع المستند. {reason}',
  file_download: 'تنزيل',
  file_download_failed: 'تعذّر تنزيل الملف. {reason}',
  file_uploading: 'جارٍ الرفع: {done} من {total}…',
  file_waiting: 'في الانتظار',
  file_inProgress: 'جارٍ الرفع…',
  file_notUploaded: 'لم يُرفع',
  doc_emirates_id: 'الهوية الإماراتية',
  doc_passport: 'جواز السفر',
  doc_visa: 'التأشيرة',
  doc_agreement: 'اتفاقية',
  doc_title_deed: 'سند الملكية',
  doc_tenancy_contract: 'عقد الإيجار',
  doc_cheque_copy: 'صورة شيك',
  doc_bank_letter: 'خطاب من البنك',
  doc_trade_license: 'الرخصة التجارية',
  doc_other: 'أخرى',

  access_title: 'الدخول إلى التطبيق',
  access_hint:
    'أرسل للمالك رابط التثبيت. الرابط نفسه لأندرويد وآيفون، ويعرض طريقة التثبيت المناسبة للهاتف.',
  access_signIn: 'جوال الدخول',
  access_account: 'الحساب',
  access_link: 'رابط التثبيت (أندرويد وآيفون)',
  access_copy: 'نسخ الرابط',
  access_copied: 'تم نسخ الرابط.',
  access_copyFailed: 'تعذّر نسخ الرابط. حدّده وانسخه يدوياً.',
  access_whatsapp: 'إرسال عبر واتساب',
  access_disabled: 'هذا الحساب معطّل. فعّله قبل إرسال الرابط.',

  tenants_title: 'المستأجرون',
  tenants_search: 'ابحث بالاسم أو الهاتف أو البريد أو رقم الهوية',
  tenants_empty: 'لا يوجد مستأجرون بعد. يُضاف المستأجر مع عقده، أو من هنا.',
  tenants_empty_search: 'لا يوجد مستأجرون مطابقون لبحثك.',
  tenants_contracts: 'العقود',
  tenants_current: 'الوحدة الحالية',
  tenants_noCurrent: 'لا يوجد عقد ساري',
  tenant_contracts_empty: 'لا توجد عقود لهذا المستأجر بعد.',
  tenant_notFound: 'هذا المستأجر غير موجود أو تم حذفه.',
  tenant_unit: 'الوحدة',
  tenant_period: 'المدة',
  tenant_rent: 'الإيجار السنوي',
  tenant_page: 'صفحة المستأجر',
  tenant_files: 'ملفات المستأجر',
  tenant_files_empty: 'لا توجد ملفات لهذا المستأجر بعد.',
  contract_files: 'ملفات العقد',
  contract_files_empty: 'لا توجد ملفات لهذا العقد بعد (العقد الموقّع، إيجاري...).',
  unit_files: 'ملفات الوحدة',
  unit_files_empty: 'لا توجد ملفات لهذه الوحدة بعد (سند الملكية، المخطط، الصور...).',

  unit_people: 'المالك والمستأجر',
  unit_owners: 'الملاك',
  unit_tenant: 'المستأجر الحالي',
  unit_noTenant: 'لا يوجد مستأجر حالياً.',
  unit_contract: 'العقد الحالي',

  contact_title: 'بيانات تواصل فامار في تطبيق الملاك',
  contact_hint: 'اترك الحقل فارغاً لإخفائه من التطبيق.',
  contact_phone: 'الهاتف',
  contact_whatsapp: 'رقم واتساب',
  contact_email: 'البريد الإلكتروني',
  contact_address: 'العنوان',
  contact_phone_hint: 'بالصيغة الدولية، مثل \u2066+97143334444\u2069.',
};

export const peopleMessages = { ar, en };

/** The lib i18n helpers plus `p` over the people dictionary. */
export function usePeopleI18n() {
  const i18n = useI18n();
  const dict = peopleMessages[i18n.lang];
  const p = useCallback(
    (key: PeopleMessageKey, vars?: Record<string, string | number>) => interpolate(dict[key], vars),
    [dict],
  );
  const docKind = useCallback((k: DocumentKind) => dict[`doc_${k}`], [dict]);
  return { ...i18n, p, docKind };
}

/** An IBAN in groups of four for reading (AE07 0331 2345 6789 0123 456); stored without spaces. */
export function groupIban(iban: string): string {
  return iban
    .replace(/\s+/g, '')
    .toUpperCase()
    .replace(/(.{4})(?=.)/g, '$1 ');
}

/** The invitation sent on WhatsApp: Arabic first, then English, both with the install link. */
export function appInviteText(o: { nameAr: string; nameEn: string; phone: string; link: string }) {
  return [
    `مرحباً ${o.nameAr}،`,
    `تابع وحداتك وشيكاتك في تطبيق ملاك فامار. ثبّت التطبيق من هذا الرابط (أندرويد وآيفون):`,
    o.link,
    // The number is isolated so it reads left to right inside the Arabic sentence.
    `سجّل الدخول برقم جوالك \u2066${o.phone}\u2069.`,
    '',
    `Hello ${o.nameEn},`,
    'Follow your units and cheques in the Vamar Owner app. Install it from this link (Android and iPhone):',
    o.link,
    `Sign in with your mobile number ${o.phone}.`,
  ].join('\n');
}

/** wa.me wants the number as digits only, without + or spaces. */
export function whatsappUrl(phone: string, text: string): string {
  return `https://wa.me/${phone.replace(/\D/g, '')}?text=${encodeURIComponent(text)}`;
}
