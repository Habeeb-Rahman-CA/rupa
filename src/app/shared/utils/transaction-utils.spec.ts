import { txOriginBadge } from './transaction-utils';

describe('txOriginBadge', () => {
  it('labels plain entries — typed or spoken — as TXN', () => {
    expect(txOriginBadge('manual')).toBe('TXN');
    expect(txOriginBadge('voice')).toBe('TXN');
  });

  it('labels entries created by another screen with their entry type', () => {
    expect(txOriginBadge('debt')).toBe('DEBT');
    expect(txOriginBadge('opening')).toBe('OPENING');
    expect(txOriginBadge('transfer')).toBe('TRANSFER');
    expect(txOriginBadge('wallet_recharge')).toBe('WALLET');
    expect(txOriginBadge('wallet_spend')).toBe('WALLET');
    expect(txOriginBadge('subscription')).toBe('SUBSCRIPTION');
  });

  it('falls back to TXN for missing or unknown sources', () => {
    expect(txOriginBadge(null)).toBe('TXN');
    expect(txOriginBadge(undefined)).toBe('TXN');
    expect(txOriginBadge('event' as never)).toBe('TXN');
  });
});
