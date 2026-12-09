# rūpa v1.1.4

## Bug Fixes
- Password reset no longer leaks whether an email exists (generic message only)
- Session restore no longer signs you out on transient network errors
- Push notifications cleaned up on sign-out (old device won't receive your notifications)
- Bank account deletion blocked when transactions are linked to it
- Wallet deletion blocked when balance is non-zero or has transactions
- Person deletion blocked when debts or money-held records exist
- Subscription-linked transactions can no longer be deleted directly
- Interest disposal now atomic (all-or-nothing stage sync)
- Money-held delete reconciles balance from server truth on failure
- Budget thresholds validated before save (subset of 50/75/90/100)
- Budget category validated on create
- Chart data points now have accessibility labels for screen readers
- Reports savings rate shows "No income recorded this month" when saved but no income
- Reset data: notification history is now a separate optional group

## Optimized
- Session restore retries on transient errors before giving up
