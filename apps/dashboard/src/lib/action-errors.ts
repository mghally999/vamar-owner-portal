/**
 * Why an action failed, as one of our own translated messages. The server's text is English and
 * written for developers, so it is never shown as is; the status decides.
 */
import { ApiRequestError } from './api';
import type { MessageKey } from './messages';

export function actionErrorKey(e: unknown): MessageKey {
  if (e instanceof ApiRequestError) {
    if (e.status === 401) return 'session_expired';
    if (e.status === 403) return 'error_forbidden';
    if (e.status === 404) return 'action_notFound';
    if (e.status === 409) return 'error_conflict';
    if (e.status === 429) return 'action_rateLimited';
    if (e.status === 400 || e.status === 422) return 'action_refused';
    if (e.status >= 500) return 'action_serverError';
    return 'action_failed';
  }
  // fetch rejects with a TypeError when the network is down or the server cannot be reached.
  if (e instanceof TypeError) return 'action_offline';
  return 'action_failed';
}
