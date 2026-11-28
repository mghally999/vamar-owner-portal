import { describe, expect, it } from 'vitest';
import {
  chequeStatusFromParam,
  chequeStatusParam,
  chequeStatusQuery,
  chequesHref,
} from './cheque-filter';

describe('the Cheques status filter in the address', () => {
  it('names a status on every link from Home, "all" included', () => {
    expect(chequesHref('cleared')).toEqual({
      pathname: '/(tabs)/cheques',
      params: { status: 'cleared' },
    });
    // Without a status the tab would keep the filter of the previous visit.
    expect(chequesHref()).toEqual({ pathname: '/(tabs)/cheques', params: { status: 'all' } });
  });

  it('reads every value back, and anything unknown as every status', () => {
    expect(chequeStatusFromParam('bounced')).toBe('bounced');
    expect(chequeStatusFromParam(chequeStatusParam(undefined))).toBeUndefined();
    expect(chequeStatusFromParam(chequeStatusParam('upcoming'))).toBe('upcoming');
    expect(chequeStatusFromParam(undefined)).toBeUndefined();
    expect(chequeStatusFromParam('nonsense')).toBeUndefined();
    expect(chequeStatusFromParam(['cleared'])).toBeUndefined();
    expect(chequeStatusFromParam(chequeStatusParam('pending'))).toBe('pending');
  });

  it("asks for every cheque behind Home's Outstanding figure: upcoming and deposited", () => {
    expect(chequesHref('pending')).toEqual({
      pathname: '/(tabs)/cheques',
      params: { status: 'pending' },
    });
    expect(chequeStatusQuery('pending')).toBe('upcoming,deposited');
    expect(chequeStatusQuery('bounced')).toBe('bounced');
    expect(chequeStatusQuery(undefined)).toBeUndefined();
  });
});
