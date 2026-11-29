/* Copy for failed actions and the fixes around them. Spread into ./messages; Arabic is formal. */
export const actionMessagesEn = {
  action_failed: 'The action could not be completed. Please try again.',
  action_refused: 'The server refused this change. Check the details and try again.',
  action_notFound: 'This record no longer exists. Refresh the page.',
  action_rateLimited: 'Too many requests. Wait a minute and try again.',
  action_serverError: 'The server had a problem. Please try again in a moment.',
  action_offline: 'The server could not be reached. Check your connection and try again.',
  action_dismiss: 'Dismiss',
  file_openFailed: 'The file could not be opened. {reason}',
  file_deleteConfirm: 'Delete the file {name}? This cannot be undone.',
  expense_deleteConfirm: 'Delete this draft expense? This cannot be undone.',
  expense_post_unsaved:
    'This draft has changes that are not saved. Save them first, then post, so the posted expense is the one you see.',
  import_issue_required: '{field}: required',
  import_issue_tooShort: '{field}: too short',
  import_issue_tooLong: '{field}: too long',
  import_issue_tooSmall: '{field}: too small',
  import_issue_tooBig: '{field}: too large',
  import_issue_notAllowed: '{field}: not one of the allowed values',
  import_issue_format: '{field}: wrong format',
  import_issue_number: '{field}: must be a number',
  import_issue_invalid: '{field}: not valid',
  import_issue_text: '{field}: {text}',
  import_issue_row: 'Row',
  import_readFailed:
    'This file could not be read. Save it as .xlsx from Excel and choose it again.',
  import_failed: 'The import stopped: {reason}',
  import_failedPartly:
    'The import stopped after {done} of {total} batches: {reason} The batches already sent are saved; importing the same file again skips them and sends the rest.',
  staff_totpRequired_trialOnly:
    '2-step login can be switched off only for the demo accounts during the trial.',
  staff_deactivate_body:
    '{name} will be signed out on every device at once and cannot sign in until the account is activated again.',
  staff_inviteExists: 'A staff account with this e-mail already exists.',
  staff_inviteInvalid: 'Check the name and the e-mail address, then try again.',
  bank_delete_mapping_confirm: 'Delete the saved column mapping for {bank}?',
  search_failed: 'The search could not be run.',
  tenant_search: 'Search tenants by name',
} as const;

export const actionMessagesAr: Record<keyof typeof actionMessagesEn, string> = {
  action_failed: 'تعذّر إتمام الإجراء. يرجى المحاولة مرة أخرى.',
  action_refused: 'رفض الخادم هذا التغيير. يرجى مراجعة البيانات والمحاولة مرة أخرى.',
  action_notFound: 'هذا السجل لم يعد موجوداً. يرجى تحديث الصفحة.',
  action_rateLimited: 'طلبات كثيرة جداً. يرجى الانتظار دقيقة ثم المحاولة مرة أخرى.',
  action_serverError: 'حدثت مشكلة في الخادم. يرجى المحاولة مرة أخرى بعد قليل.',
  action_offline: 'تعذّر الاتصال بالخادم. يرجى التحقق من الاتصال والمحاولة مرة أخرى.',
  action_dismiss: 'إغلاق',
  file_openFailed: 'تعذّر فتح الملف. {reason}',
  file_deleteConfirm: 'هل تريد حذف الملف {name}؟ لا يمكن التراجع عن ذلك.',
  expense_deleteConfirm: 'هل تريد حذف مسودة المصروف هذه؟ لا يمكن التراجع عن ذلك.',
  expense_post_unsaved:
    'في هذه المسودة تعديلات غير محفوظة. يرجى حفظها أولاً ثم الترحيل، ليكون المصروف المرحّل هو ما تراه.',
  import_issue_required: '{field}: مطلوب',
  import_issue_tooShort: '{field}: قصير جداً',
  import_issue_tooLong: '{field}: طويل جداً',
  import_issue_tooSmall: '{field}: أصغر من المسموح',
  import_issue_tooBig: '{field}: أكبر من المسموح',
  import_issue_notAllowed: '{field}: ليس من القيم المسموح بها',
  import_issue_format: '{field}: الصيغة غير صحيحة',
  import_issue_number: '{field}: يجب أن يكون رقماً',
  import_issue_invalid: '{field}: غير صالح',
  import_issue_text: '{field}: {text}',
  import_issue_row: 'الصف',
  import_readFailed: 'تعذّرت قراءة هذا الملف. يرجى حفظه بصيغة .xlsx من Excel ثم اختياره مرة أخرى.',
  import_failed: 'توقف الاستيراد: {reason}',
  import_failedPartly:
    'توقف الاستيراد بعد {done} من {total} دفعات: {reason} الدفعات المرسلة محفوظة؛ وعند استيراد الملف نفسه مرة أخرى تُتخطّى ويُرسل الباقي.',
  staff_totpRequired_trialOnly:
    'لا يمكن إيقاف التحقق بخطوتين إلا للحسابات التجريبية خلال الفترة التجريبية.',
  staff_deactivate_body:
    'سيُسجَّل خروج {name} من جميع الأجهزة فوراً، ولن يتمكن من الدخول حتى يُعاد تفعيل الحساب.',
  staff_inviteExists: 'يوجد حساب موظف بهذا البريد الإلكتروني بالفعل.',
  staff_inviteInvalid: 'يرجى التحقق من الاسم والبريد الإلكتروني ثم المحاولة مرة أخرى.',
  bank_delete_mapping_confirm: 'هل تريد حذف مطابقة الأعمدة المحفوظة لبنك {bank}؟',
  search_failed: 'تعذّر تنفيذ البحث.',
  tenant_search: 'البحث عن مستأجر بالاسم',
};
