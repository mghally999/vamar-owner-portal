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
};
