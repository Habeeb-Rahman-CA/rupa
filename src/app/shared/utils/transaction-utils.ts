import { TxSource } from '../../core/models/domain.models';

/**
 * Origin tag shown next to a transaction's label: what kind of entry the
 * row is. Plain transactions — typed or spoken — read as TXN; rows
 * created by another screen (debt recording, transfers, the wallet, the
 * subscription manager…) carry their own tag, so a list read weeks later
 * never mistakes them for regular transactions. The badge names the
 * entry type, never the input method.
 */
const ORIGIN_BADGES: Record<TxSource, string> = {
  manual: 'TXN',
  voice: 'TXN',
  debt: 'DEBT',
  opening: 'OPENING',
  transfer: 'TRANSFER',
  wallet_recharge: 'WALLET',
  wallet_spend: 'WALLET',
  subscription: 'SUBSCRIPTION',
};

/** Badge text for a row's source — unknown/legacy sources read as TXN. */
export function txOriginBadge(source: TxSource | null | undefined): string {
  return ORIGIN_BADGES[source ?? 'manual'] ?? 'TXN';
}
