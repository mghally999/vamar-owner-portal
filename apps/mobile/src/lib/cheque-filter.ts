/**
 * The Cheques tab's status filter as it travels in the address. Home always names a status, "all"
 * included: a link without one would leave the tab on the filter of the previous visit, since
 * the router keeps (or merges) the params of a tab it returns to.
 */
import { isChequeStatus, PENDING_CHEQUE_STATUSES, type ChequeStatus } from './shared';

/** The param value for "every status". */
export const ALL_STATUSES = 'all';

/**
 * The param value for the cheques still to come in: upcoming and deposited, the two statuses
 * that make up Home's "Outstanding" figure (expected less collected less bounced).
 */
export const PENDING = 'pending';

/** One status, or every cheque not yet in the bank. */
export type ChequeStatusFilter = ChequeStatus | typeof PENDING;

export function chequeStatusParam(status: ChequeStatusFilter | undefined): string {
  return status ?? ALL_STATUSES;
}

/** The filter a `status` param asks for; "all", nothing or anything unknown means every status. */
export function chequeStatusFromParam(param: unknown): ChequeStatusFilter | undefined {
  return param === PENDING || isChequeStatus(param) ? param : undefined;
}

/** The statuses the API is asked for, comma separated as its `status` parameter takes them. */
export function chequeStatusQuery(status: ChequeStatusFilter | undefined): string | undefined {
  return status === PENDING ? PENDING_CHEQUE_STATUSES.join(',') : status;
}

/** Where Home's rent figures take the owner: the Cheques tab, filtered (or not) on purpose. */
export function chequesHref(status?: ChequeStatusFilter) {
  return { pathname: '/(tabs)/cheques' as const, params: { status: chequeStatusParam(status) } };
}
