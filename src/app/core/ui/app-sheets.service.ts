import { Injectable, inject } from '@angular/core';
import { MatBottomSheetRef } from '@angular/material/bottom-sheet';
import { Router } from '@angular/router';

import {
  AccountTransfer,
  BankAccount,
  Category,
  CategoryKind,
  Debt,
  DebtDirection,
  MoneyHeldDirection,
  PaymentMode,
  Subscription,
  Wallet,
  WalletTransaction,
  WalletTransactionKind,
} from '@core/models/domain.models';
import { BankAccountsService } from '@core/data/bank-accounts.service';
import { CategoriesService } from '@core/data/categories.service';
import { DebtsService, DebtTransactionImpact } from '@core/data/debts.service';
import {
  CreateInterestEntryInput,
  InterestService,
  RecordInterestDisposalInput,
} from '@core/data/interest.service';
import { MoneyHeldService, newRecordId } from '@core/data/money-held.service';
import { PeopleService } from '@core/data/people.service';
import { SubscriptionsService } from '@core/data/subscriptions.service';
import { TransactionsService } from '@core/data/transactions.service';
import { AccountTransferInput, TransfersService } from '@core/data/transfers.service';
import { WalletTransactionInput, WalletsService } from '@core/data/wallets.service';
import {
  FormSheetComponent,
  FormSheetConfig,
  FormValues,
} from '@shared/overlays/form-sheet.component';
import { NEW_PERSON_SENTINEL } from '@shared/forms/person-picker-field.component';
import { SelectOption } from '@shared/forms/select-field.component';
import { CATEGORY_ICONS } from '@core/config/category-icons';
import { getCategoryIcon } from '@shared/utils/category-utils';
import { todayIso } from '@shared/utils/budget-utils';
import {
  formatInr,
  isEqualCurrency,
  isGreaterCurrency,
  isLessOrEqualCurrency,
  roundCurrency,
} from '@shared/utils/currency-utils';
import { parseIsoDateOrNull, toIsoDate } from '@shared/utils/date-utils';
import { OverlayService } from './overlay.service';
import { ToastService } from './toast.service';

export interface MoneyHeldSheetOptions {
  heldPersonId: string;
  personName: string;
  direction?: MoneyHeldDirection;
}

export interface WalletTransactionSheetOptions {
  wallet: Wallet;
  kind: WalletTransactionKind;
  transaction?: WalletTransaction;
}

/**
 * Single registry configuring every structured bottom sheet in the app
 * (Opening Balance, Transfer, Debt, Money Held, Wallet Transaction, and any
 * future sheets). All of them render through `FormSheetComponent` +
 * `OverlayShellComponent`, so styling, layout, and UX stay 100% consistent.
 */
@Injectable({ providedIn: 'root' })
export class AppSheetsService {
  private readonly overlays = inject(OverlayService);
  private readonly toast = inject(ToastService);
  private readonly router = inject(Router);
  private readonly txService = inject(TransactionsService);
  private readonly bankAccountsService = inject(BankAccountsService);
  private readonly categoriesService = inject(CategoriesService);
  private readonly transfersService = inject(TransfersService);
  private readonly debtsService = inject(DebtsService);
  private readonly interestService = inject(InterestService);
  private readonly peopleService = inject(PeopleService);
  private readonly moneyHeldService = inject(MoneyHeldService);
  private readonly subscriptionsService = inject(SubscriptionsService);
  private readonly walletsService = inject(WalletsService);

  openOpeningBalance(): MatBottomSheetRef<FormSheetComponent> {
    const current = this.txService.openingBalance();
    const config: FormSheetConfig = {
      title: 'Set starting balance',
      subtitle:
        'Set your starting money without distorting your monthly income and expense totals.',
      initialValues: {
        amount: current !== null ? Math.abs(current) : null,
        direction: current !== null && current < 0 ? 'out' : 'in',
      },
      fields: [
        { type: 'amount', key: 'amount', label: 'Starting Balance', autofocus: true },
        {
          type: 'segmented',
          key: 'direction',
          options: [
            { value: 'in', label: 'Cash in bank/hand' },
            { value: 'out', label: 'Overdraft / Debt' },
          ],
        },
        {
          type: 'hint',
          tone: 'surface',
          text: 'This initial balance is recorded as an opening entry dated in the past so it only affects your Total Balance and will not count towards your monthly Income or Expense statistics.',
        },
      ],
      primaryLabel: 'Save Balance',
      canSave: (v) => {
        const amt = v['amount'] as number | null;
        return amt !== null && amt >= 0;
      },
      errorFallback: 'Could not set starting balance.',
      onSubmit: async (v) => {
        const amt = Number(v['amount'] ?? 0);
        const signed = v['direction'] === 'out' ? -amt : amt;
        await this.txService.setOpeningBalance(signed);
        this.toast.success('Starting balance updated.');
      },
    };
    return this.overlays.openFormSheet(config);
  }

  openTransfer(transfer?: AccountTransfer): MatBottomSheetRef<FormSheetComponent> {
    const isEdit = !!transfer;
    const accountOptions = (): SelectOption<string>[] =>
      this.bankAccountsService.bankAccounts().map((account: BankAccount) => ({
        value: account.id,
        label: `${account.account_name || account.bank_name} · ${formatInr(Number(account.balance ?? 0))}`,
        icon: account.card_type === 'credit' ? 'credit-card' : 'landmark',
      }));

    const availableBalance = (v: FormValues): number | null => {
      const id = v['sourceAccountId'] as string | null;
      if (!id) return null;
      const account = this.bankAccountsService.bankAccounts().find((a) => a.id === id);
      if (!account) return null;
      let adjustment = 0;
      if (transfer?.source_account_id === id) adjustment += Number(transfer.amount);
      if (transfer?.destination_account_id === id) adjustment -= Number(transfer.amount);
      return Number(account.balance ?? 0) + adjustment;
    };

    const sameAccount = (v: FormValues): boolean =>
      !!v['sourceAccountId'] &&
      !!v['destinationAccountId'] &&
      v['sourceAccountId'] === v['destinationAccountId'];

    const exceedsBalance = (v: FormValues): boolean => {
      const amt = v['amount'] as number | null;
      const avail = availableBalance(v);
      return amt != null && avail != null && amt > avail + 0.000001;
    };

    const config: FormSheetConfig = {
      icon: 'arrow-left-right',
      title: isEdit ? 'Edit transfer' : 'Transfer money',
      subtitle: 'Move money between your accounts without changing income or expense totals.',
      initialValues: {
        sourceAccountId: transfer?.source_account_id ?? null,
        destinationAccountId: transfer?.destination_account_id ?? null,
        amount: transfer?.amount ?? null,
        occurredDate: parseIsoDateOrNull(transfer?.occurred_on) ?? new Date(),
        notes: transfer?.notes ?? '',
      },
      fields: [
        {
          type: 'notice',
          noticeType: 'info',
          icon: 'info',
          message: 'Add at least two bank accounts before creating a transfer.',
          when: () => this.bankAccountsService.bankAccounts().length < 2,
        },
        {
          type: 'select',
          key: 'sourceAccountId',
          label: 'From account',
          placeholder: 'Choose source account',
          options: accountOptions,
          invalid: (v) => !v['sourceAccountId'],
        },
        { type: 'direction-arrow' },
        {
          type: 'select',
          key: 'destinationAccountId',
          label: 'To account',
          placeholder: 'Choose destination account',
          options: accountOptions,
          invalid: (v) => !v['destinationAccountId'] || sameAccount(v),
        },
        {
          type: 'notice',
          noticeType: 'error',
          message: 'Source and destination accounts must be different.',
          when: sameAccount,
        },
        {
          type: 'amount',
          key: 'amount',
          autofocus: true,
          invalid: (v) => !((v['amount'] as number) > 0) || exceedsBalance(v),
          hint: (v) =>
            exceedsBalance(v) && availableBalance(v) != null
              ? `Available balance: ${formatInr(availableBalance(v)!)}`
              : null,
        },
        { type: 'date', key: 'occurredDate', label: 'Date', placeholder: 'Choose transfer date' },
        {
          type: 'text',
          key: 'notes',
          label: 'Note (optional)',
          placeholder: 'e.g. Move savings to emergency fund',
          maxlength: 120,
        },
      ],
      primaryLabel: isEdit ? 'Save changes' : 'Transfer money',
      errorDisplay: 'inline',
      errorFallback: 'Could not save the transfer.',
      canSave: (v) =>
        !!v['sourceAccountId'] &&
        !!v['destinationAccountId'] &&
        !sameAccount(v) &&
        v['occurredDate'] instanceof Date &&
        Number(v['amount']) > 0 &&
        !exceedsBalance(v),
      onSubmit: async (v) => {
        const input: AccountTransferInput = {
          source_account_id: v['sourceAccountId'] as string,
          destination_account_id: v['destinationAccountId'] as string,
          amount: Number(v['amount']),
          occurred_on: toIsoDate(v['occurredDate'] as Date),
          notes: (v['notes'] as string) || '',
        };
        if (transfer) {
          await this.transfersService.update(transfer.id, input);
        } else {
          await this.transfersService.create(input);
        }
      },
    };
    return this.overlays.openFormSheet(config);
  }

  openAddDebt(): MatBottomSheetRef<FormSheetComponent> {
    const config: FormSheetConfig = {
      title: 'Record a debt',
      headerToggle: {
        key: 'direction',
        options: [
          { value: 'they_owe', label: 'They owe you' },
          { value: 'i_owe', label: 'You owe' },
        ],
      },
      initialValues: {
        direction: 'they_owe' as DebtDirection,
        personId: null,
        newPersonName: '',
        amount: null,
        paymentMode: 'cash' as PaymentMode,
        bankAccountId: null,
        reason: '',
        impact: 'default' as DebtTransactionImpact,
      },
      fields: [
        {
          type: 'person-picker',
          personKey: 'personId',
          newPersonKey: 'newPersonName',
          label: 'Person',
          placeholder: 'Pick or add',
        },
        { type: 'amount', key: 'amount' },
        {
          type: 'payment-mode',
          modeKey: 'paymentMode',
          bankAccountKey: 'bankAccountId',
          placeholder: 'Select Bank Account',
          when: (v) => v['impact'] !== 'none',
        },
        {
          type: 'text',
          key: 'reason',
          label: 'Reason (optional)',
          placeholder: 'e.g. Bike loan, dinner IOU',
          maxlength: 120,
        },
        {
          type: 'radio',
          key: 'impact',
          label: 'Balance impact',
          inline: true,
          options: (v) => [
            {
              value: 'default',
              label: 'Default',
              description:
                v['direction'] === 'they_owe'
                  ? 'Logs as an expense and deducts from your balance.'
                  : 'Logs as income and adds to your balance.',
            },
            {
              value: 'none',
              label: 'No transaction',
              description: 'Tracks debt only, bank & cash balance stay unchanged.',
            },
          ],
        },
      ],
      primaryLabel: 'Save',
      canSave: (v) => {
        const hasPerson =
          v['personId'] === NEW_PERSON_SENTINEL
            ? String(v['newPersonName'] ?? '').trim().length > 0
            : !!v['personId'];
        if (!hasPerson || !(Number(v['amount']) > 0)) return false;
        if (
          v['impact'] !== 'none' &&
          v['paymentMode'] === 'bank' &&
          this.bankAccountsService.bankAccounts().length > 0 &&
          !v['bankAccountId']
        ) {
          return false;
        }
        return true;
      },
      onSubmit: async (v) => {
        let personId = v['personId'] as string;
        if (personId === NEW_PERSON_SENTINEL) {
          const created = await this.peopleService.create(String(v['newPersonName'] ?? ''));
          personId = created.id;
        }
        const mode = v['paymentMode'] as PaymentMode;
        await this.debtsService.create({
          person_id: personId,
          direction: v['direction'] as DebtDirection,
          amount: Number(v['amount']),
          reason: (v['reason'] as string) || null,
          impact: v['impact'] as DebtTransactionImpact,
          payment_mode: mode,
          bank_account_id: mode === 'bank' ? (v['bankAccountId'] as string | null) : null,
        });
        this.toast.success('Debt saved to your ledger.');
      },
    };
    return this.overlays.openFormSheet(config);
  }

  openMoneyHeld(opts: MoneyHeldSheetOptions): MatBottomSheetRef<FormSheetComponent> {
    let recordId: string | null = null;
    const outstanding = () => this.moneyHeldService.balanceFor(opts.heldPersonId);

    const config: FormSheetConfig = {
      title: 'Money held',
      headerToggle: {
        key: 'direction',
        options: () => [
          { value: 'received', label: 'Received' },
          { value: 'returned', label: 'Returned', disabled: outstanding() <= 0 },
        ],
      },
      initialValues: {
        direction: opts.direction ?? 'received',
        amount: null,
        paymentMode: 'cash' as PaymentMode,
        bankAccountId: null,
        notes: '',
      },
      fields: [
        {
          type: 'hint',
          tone: 'accent',
          when: (v) => v['direction'] === 'returned',
          text: () => `Outstanding for ${opts.personName}: ${formatInr(outstanding())}`,
        },
        {
          type: 'amount',
          key: 'amount',
          autofocus: true,
          max: (v) => (v['direction'] === 'returned' ? outstanding() : null),
        },
        { type: 'payment-mode', modeKey: 'paymentMode', bankAccountKey: 'bankAccountId' },
        {
          type: 'text',
          key: 'notes',
          label: 'Note (optional)',
          placeholder: 'e.g. Held for the apartment deposit',
          maxlength: 120,
        },
        {
          type: 'hint',
          text: (v) =>
            v['direction'] === 'received'
              ? `It will not be counted as income.`
              : `It will not be counted as an expense.`,
        },
      ],
      primaryLabel: 'Save record',
      canSave: (v) => {
        const amt = v['amount'] as number | null;
        if (!amt || amt <= 0) return false;
        if (v['direction'] === 'returned' && !isLessOrEqualCurrency(amt, outstanding())) {
          return false;
        }
        return !(
          v['paymentMode'] === 'bank' &&
          this.bankAccountsService.bankAccounts().length > 0 &&
          !v['bankAccountId']
        );
      },
      onSubmit: async (v) => {
        const mode = v['paymentMode'] as PaymentMode;
        await this.moneyHeldService.record({
          id: (recordId ??= newRecordId()),
          held_person_id: opts.heldPersonId,
          direction: v['direction'] as MoneyHeldDirection,
          amount: Number(v['amount']),
          occurred_on: toIsoDate(new Date()),
          payment_mode: mode,
          bank_account_id: mode === 'bank' ? (v['bankAccountId'] as string | null) : null,
          notes: (v['notes'] as string) || null,
        });
        recordId = null;
        this.toast.success('Money-held record saved.');
      },
    };
    return this.overlays.openFormSheet(config);
  }

  openWalletTransaction(
    opts: WalletTransactionSheetOptions,
  ): MatBottomSheetRef<FormSheetComponent> {
    const { wallet, transaction } = opts;
    const isEdit = !!transaction;
    const availableBalance =
      wallet.balance + (transaction?.kind === 'spend' ? transaction.amount : 0);

    const amountValid = (v: FormValues): boolean => {
      const amt = v['amount'] as number | null;
      return !!amt && amt > 0 && (v['kind'] === 'recharge' || amt <= availableBalance + 0.000001);
    };

    const config: FormSheetConfig = {
      icon: 'wallet',
      title: isEdit ? 'Edit wallet entry' : 'Update wallet',
      subtitle: `${wallet.name} · balance ${formatInr(wallet.balance)}`,
      initialValues: {
        kind: transaction?.kind ?? opts.kind,
        amount: transaction?.amount ?? null,
        fundingMode: (transaction?.funding_mode ?? 'cash') as PaymentMode,
        bankAccountId: transaction?.bank_account_id ?? null,
        notes: transaction?.notes ?? '',
      },
      fields: [
        {
          type: 'segmented',
          key: 'kind',
          label: 'Entry type',
          disabled: isEdit,
          options: [
            { value: 'recharge', label: 'Recharge', icon: 'arrow-down' },
            { value: 'spend', label: 'Spending', icon: 'arrow-up' },
          ],
        },
        {
          type: 'amount',
          key: 'amount',
          autofocus: true,
          invalid: (v) => !amountValid(v),
          hint: (v) =>
            v['kind'] === 'spend' && !amountValid(v)
              ? `Available wallet balance: ${formatInr(availableBalance)}`
              : null,
        },
        {
          type: 'payment-mode',
          modeKey: 'fundingMode',
          bankAccountKey: 'bankAccountId',
          label: 'Recharge from',
          placeholder: 'Choose account',
          autoSelectPrimary: !isEdit,
          invalid: (v) => !v['bankAccountId'],
          when: (v) => v['kind'] === 'recharge',
        },
        {
          type: 'text',
          key: 'notes',
          label: 'Note (optional)',
          placeholder: 'Add a note',
          maxlength: 120,
        },
      ],
      primaryLabel: (v) =>
        isEdit ? 'Save changes' : v['kind'] === 'recharge' ? 'Recharge wallet' : 'Record spending',
      errorDisplay: 'inline',
      errorFallback: 'Could not save the wallet entry.',
      canSave: (v) => {
        if (!amountValid(v)) return false;
        if (v['kind'] === 'spend') return true;
        return v['fundingMode'] === 'cash' || !!v['bankAccountId'];
      },
      onSubmit: async (v) => {
        const kind = v['kind'] as WalletTransactionKind;
        const mode = v['fundingMode'] as PaymentMode;
        const input: WalletTransactionInput = {
          wallet_id: wallet.id,
          kind,
          amount: Number(v['amount']),
          occurred_on: transaction?.occurred_on ?? toIsoDate(new Date()),
          funding_mode: kind === 'recharge' ? mode : null,
          bank_account_id:
            kind === 'recharge' && mode === 'bank' ? (v['bankAccountId'] as string | null) : null,
          notes: (v['notes'] as string) || '',
        };
        if (transaction) {
          await this.walletsService.updateTransaction(transaction.id, input);
        } else {
          await this.walletsService.createTransaction(input);
        }
      },
    };
    return this.overlays.openFormSheet(config);
  }

  openAddPerson(): MatBottomSheetRef<FormSheetComponent> {
    return this.overlays.openFormSheet({
      title: 'Add Person',
      subtitle: 'Add a friend or family member to your money circle',
      initialValues: { name: '' },
      fields: [
        {
          type: 'text',
          key: 'name',
          label: 'Person Name',
          placeholder: 'e.g. Ahmed, Sarah, John',
          leadIcon: 'circle-user',
          maxlength: 60,
          autofocus: true,
          submitOnEnter: true,
        },
      ],
      primaryLabel: 'Add Person',
      canSave: (v) => String(v['name'] ?? '').trim().length > 0,
      errorFallback: 'Couldn’t add — please try again.',
      onSubmit: async (v) => {
        await this.peopleService.create(String(v['name'] ?? '').trim());
        this.toast.success('Person added.');
      },
    });
  }

  openAddCategory(): MatBottomSheetRef<FormSheetComponent> {
    return this.overlays.openFormSheet({
      title: 'Add Category',
      subtitle: 'Create a new category for your transactions',
      initialValues: { name: '', kind: 'expense' as CategoryKind, icon: 'wallet' },
      fields: [
        {
          type: 'segmented',
          key: 'kind',
          label: 'Category Type',
          options: [
            { value: 'expense', label: 'Expense' },
            { value: 'income', label: 'Income' },
            { value: 'savings', label: 'Savings' },
          ],
        },
        {
          type: 'text',
          key: 'name',
          label: 'Category Name',
          placeholder: 'e.g. Subscriptions, Groceries, Salary',
          leadIcon: 'tags',
          maxlength: 40,
          autofocus: true,
          submitOnEnter: true,
        },
        {
          type: 'icon-picker',
          key: 'icon',
          label: 'Icon',
          options: CATEGORY_ICONS,
        },
      ],
      primaryLabel: 'Add Category',
      canSave: (v) => String(v['name'] ?? '').trim().length > 0,
      errorFallback: 'Couldn’t add — please try again.',
      onSubmit: async (v) => {
        await this.categoriesService.create(
          String(v['name'] ?? '').trim(),
          v['kind'] as CategoryKind,
          (v['icon'] as string | null) ?? null,
        );
        this.toast.success('Category added.');
      },
    });
  }

  openEditCategoryIcon(category: Category): MatBottomSheetRef<FormSheetComponent> {
    return this.overlays.openFormSheet({
      title: category.name,
      subtitle: 'Choose an icon for this category.',
      initialValues: { icon: getCategoryIcon(category.name, category.icon) },
      fields: [
        {
          type: 'icon-picker',
          key: 'icon',
          label: 'Icon',
          options: CATEGORY_ICONS,
        },
      ],
      primaryLabel: 'Save icon',
      canSave: (v) => !!v['icon'],
      errorFallback: 'Couldn’t update icon — please try again.',
      onSubmit: async (v) => {
        await this.categoriesService.updateIcon(category.id, (v['icon'] as string) || null);
        this.toast.success('Category icon updated.');
      },
    });
  }

  openAddMoneyHeldPerson(): MatBottomSheetRef<FormSheetComponent> {
    let recordId: string | null = null;
    let createdPersonId: string | null = null;

    return this.overlays.openFormSheet({
      title: 'Record money held',
      subtitle: 'Pick a person and record the amount received.',
      initialValues: {
        personId: null,
        newPersonName: '',
        amount: null,
        paymentMode: 'cash' as PaymentMode,
        bankAccountId: null,
        notes: '',
      },
      fields: [
        {
          type: 'person-picker',
          personKey: 'personId',
          newPersonKey: 'newPersonName',
          label: 'Person',
          placeholder: 'Choose or add a person',
          excludeIds: () => new Set(this.moneyHeldService.heldPeople().map((p) => p.person_id)),
        },
        { type: 'amount', key: 'amount' },
        { type: 'payment-mode', modeKey: 'paymentMode', bankAccountKey: 'bankAccountId' },
        {
          type: 'text',
          key: 'notes',
          label: 'Note (optional)',
          placeholder: 'e.g. Held for the apartment deposit',
          maxlength: 120,
        },
        {
          type: 'hint',
          text: 'It will not be counted as income.',
        },
      ],
      primaryLabel: 'Save record',
      canSave: (v) => {
        const hasPerson =
          v['personId'] === NEW_PERSON_SENTINEL
            ? String(v['newPersonName'] ?? '').trim().length > 0
            : !!v['personId'];
        const amt = v['amount'] as number | null;
        if (!hasPerson || !amt || amt <= 0) return false;
        return !(
          v['paymentMode'] === 'bank' &&
          this.bankAccountsService.bankAccounts().length > 0 &&
          !v['bankAccountId']
        );
      },
      errorFallback: 'Couldn’t save — please try again.',
      onSubmit: async (v) => {
        let personId = v['personId'] as string;
        if (personId === NEW_PERSON_SENTINEL) {
          if (!createdPersonId) {
            const person = await this.peopleService.create(String(v['newPersonName'] ?? ''));
            createdPersonId = person.id;
          }
          personId = createdPersonId;
        }
        const heldPerson = await this.moneyHeldService.addPerson(personId);
        const mode = v['paymentMode'] as PaymentMode;
        await this.moneyHeldService.record({
          id: (recordId ??= newRecordId()),
          held_person_id: heldPerson.id,
          direction: 'received',
          amount: Number(v['amount']),
          occurred_on: toIsoDate(new Date()),
          payment_mode: mode,
          bank_account_id: mode === 'bank' ? (v['bankAccountId'] as string | null) : null,
          notes: (v['notes'] as string) || null,
        });
        recordId = null;
        createdPersonId = null;
        this.toast.success('Money-held record saved.');
      },
    });
  }

  openPayDebt(debt: Debt, personName: string): MatBottomSheetRef<FormSheetComponent> {
    const outstanding = Number(debt.outstanding);
    return this.overlays.openFormSheet({
      title: debt.direction === 'i_owe' ? `Pay ${personName} back` : `${personName} paid you`,
      subtitle: 'Record a settlement transaction for this debt',
      initialValues: {
        amount: outstanding,
        paymentMode: 'cash' as PaymentMode,
        bankAccountId: null,
        notes: '',
      },
      fields: [
        {
          type: 'balance-chip',
          icon: 'wallet',
          label: 'Outstanding balance',
          value: formatInr(outstanding),
        },
        { type: 'amount', key: 'amount', max: outstanding, autofocus: true },
        {
          type: 'payment-mode',
          modeKey: 'paymentMode',
          bankAccountKey: 'bankAccountId',
          placeholder: 'Select Bank Account',
        },
        {
          type: 'text',
          key: 'notes',
          label: 'Note (optional)',
          placeholder: 'e.g. Paid via UPI',
          maxlength: 120,
        },
      ],
      primaryLabel: 'Save Payment',
      canSave: (v) => {
        const amt = v['amount'] as number | null;
        if (!amt || amt <= 0) return false;
        if (
          v['paymentMode'] === 'bank' &&
          this.bankAccountsService.bankAccounts().length > 0 &&
          !v['bankAccountId']
        ) {
          return false;
        }
        return isLessOrEqualCurrency(amt, outstanding);
      },
      onSubmit: async (v) => {
        const mode = v['paymentMode'] as PaymentMode;
        await this.debtsService.addPayment({
          debt_id: debt.id,
          amount: Number(v['amount']),
          notes: (v['notes'] as string) || null,
          payment_mode: mode,
          bank_account_id: mode === 'bank' ? (v['bankAccountId'] as string | null) : null,
        });
        this.toast.success('Payment recorded.');
      },
    });
  }

  openAddInterest(): MatBottomSheetRef<FormSheetComponent> {
    const accountOptions = (): SelectOption<string>[] =>
      this.bankAccountsService.bankAccounts().map((account) => ({
        value: account.id,
        label: account.is_primary
          ? `${account.bank_name} · ${account.account_name} ★`
          : `${account.bank_name} · ${account.account_name}`,
        icon: account.card_type === 'credit' ? 'credit-card' : 'landmark',
      }));

    const isDuplicate = (v: FormValues): boolean => {
      const amount = v['amount'] as number | null;
      const on = v['occurredOn'] instanceof Date ? toIsoDate(v['occurredOn']) : null;
      const bankId = v['bankAccountId'] as string | null;
      if (!amount || !on || !bankId) return false;
      return this.interestService
        .entries()
        .some(
          (entry) =>
            entry.occurred_on === on &&
            entry.bank_account_id === bankId &&
            isEqualCurrency(Number(entry.amount), roundCurrency(amount)),
        );
    };

    const accounts = this.bankAccountsService.bankAccounts();
    const defaultBankAccountId = accounts.find((a) => a.is_primary)?.id ?? accounts[0]?.id ?? null;

    return this.overlays.openFormSheet({
      title: 'Add Interest',
      subtitle: 'Record interest actually credited to a bank account.',
      initialValues: {
        amount: null,
        occurredOn: new Date(),
        bankAccountId: defaultBankAccountId,
        notes: '',
      },
      fields: [
        {
          type: 'amount',
          key: 'amount',
          autofocus: true,
          invalid: (v) => !(Number(v['amount']) > 0),
        },
        {
          type: 'date',
          key: 'occurredOn',
          label: 'Date',
          placeholder: 'When it was credited',
          invalid: (v) => !(v['occurredOn'] instanceof Date),
        },
        {
          type: 'select',
          key: 'bankAccountId',
          label: 'Bank account',
          placeholder: 'Select account',
          options: accountOptions,
          invalid: (v) => !v['bankAccountId'],
          when: () => accountOptions().length > 0,
        },
        {
          type: 'action-notice',
          icon: 'alert-circle',
          message: 'No bank accounts added yet.',
          actionLabel: 'Add account',
          onAction: () => void this.router.navigate(['/bank-accounts']),
          when: () => accountOptions().length === 0,
        },
        {
          type: 'text',
          key: 'notes',
          label: 'Notes (optional)',
          placeholder: 'e.g. Savings account quarterly credit',
          leadIcon: 'sticky-note',
          maxlength: 120,
        },
        {
          type: 'notice',
          noticeType: 'info',
          icon: 'shield-check',
          message: 'This is tracked separately and is never treated as personal income.',
        },
        {
          type: 'notice',
          noticeType: 'error',
          icon: 'alert-circle',
          message: 'A matching entry already exists for this date, account, and amount.',
          when: isDuplicate,
        },
      ],
      primaryLabel: 'Add Interest',
      canSave: (v) =>
        Number(v['amount']) > 0 &&
        v['occurredOn'] instanceof Date &&
        !!v['bankAccountId'] &&
        !isDuplicate(v),
      errorFallback: 'Couldn’t save the interest entry.',
      onSubmit: async (v) => {
        await this.interestService.createEntry({
          bank_account_id: v['bankAccountId'] as string,
          amount: Number(v['amount']),
          occurred_on: toIsoDate(v['occurredOn'] as Date),
          notes: String(v['notes'] ?? '').trim() || null,
        } satisfies CreateInterestEntryInput);
        this.toast.success('Interest recorded.');
      },
    });
  }

  openRecordDisposal(): MatBottomSheetRef<FormSheetComponent> {
    const remaining = () => roundCurrency(this.interestService.pendingBalance());
    const overRemaining = (v: FormValues): boolean => {
      const amt = v['amount'] as number | null;
      return !!amt && isGreaterCurrency(roundCurrency(amt), remaining());
    };
    const initial = remaining() > 0 ? remaining() : null;

    return this.overlays.openFormSheet({
      title: 'Record Disposal',
      subtitle: 'Recorded separately from personal expenses.',
      initialValues: {
        amount: initial,
        occurredOn: new Date(),
        notes: '',
      },
      fields: [
        {
          type: 'balance-chip',
          icon: 'wallet',
          label: 'Available balance',
          value: () => formatInr(remaining()),
        },
        {
          type: 'amount',
          key: 'amount',
          max: remaining,
          autofocus: true,
          hint: () => `Available to dispose: ${formatInr(remaining())}`,
          invalid: (v) => !(Number(v['amount']) > 0) || overRemaining(v),
        },
        {
          type: 'date',
          key: 'occurredOn',
          label: 'Date',
          placeholder: 'When it was given',
          invalid: (v) => !(v['occurredOn'] instanceof Date),
        },
        {
          type: 'text',
          key: 'notes',
          label: 'Note (optional)',
          placeholder: 'e.g. who it was given for',
          leadIcon: 'sticky-note',
          maxlength: 120,
        },
        {
          type: 'notice',
          noticeType: 'info',
          icon: 'shield-check',
          message:
            'It is never counted as a personal expense and will not appear in expenses or reports.',
        },
        {
          type: 'notice',
          noticeType: 'error',
          icon: 'alert-circle',
          message: () => `Amount cannot exceed the available balance of ${formatInr(remaining())}.`,
          when: overRemaining,
        },
      ],
      primaryLabel: 'Record Disposal',
      canSave: (v) =>
        remaining() > 0 &&
        Number(v['amount']) > 0 &&
        !overRemaining(v) &&
        v['occurredOn'] instanceof Date,
      errorFallback: 'Couldn’t save the disposal record.',
      onSubmit: async (v) => {
        await this.interestService.recordDisposal({
          amount: Number(v['amount']),
          occurred_on: toIsoDate(v['occurredOn'] as Date),
          notes: String(v['notes'] ?? '').trim() || null,
        } satisfies RecordInterestDisposalInput);
        this.toast.success('Disposal recorded.');
      },
    });
  }

  openRenewSubscription(subscription: Subscription): MatBottomSheetRef<FormSheetComponent> {
    const expiryDate = parseIsoDateOrNull(subscription.next_renewal_date);
    const expiryLabel = expiryDate
      ? expiryDate.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
      : subscription.next_renewal_date;
    const newExpiryValid = (v: FormValues): boolean =>
      v['newExpiryDate'] instanceof Date && toIsoDate(v['newExpiryDate']) >= todayIso();

    return this.overlays.openFormSheet({
      title: `Renew ${subscription.name}`,
      subtitle: 'Pushes the expiry date forward.',
      initialValues: {
        amount: Number(subscription.amount),
        paymentMode: (subscription.payment_account_id ? 'bank' : 'cash') as PaymentMode,
        bankAccountId: subscription.payment_account_id,
        newExpiryDate: defaultExpiryDate(subscription),
        notes: '',
      },
      fields: [
        {
          type: 'summary-row',
          leftLabel: 'Renewal due',
          leftValue: expiryLabel,
          rightLabel: 'Plan amount',
          rightValue: formatInr(Number(subscription.amount)),
        },
        { type: 'amount', key: 'amount', label: 'Payment amount' },
        {
          type: 'payment-mode',
          modeKey: 'paymentMode',
          bankAccountKey: 'bankAccountId',
          placeholder: 'Choose an account',
          autoSelectPrimary: !subscription.payment_account_id,
          invalid: (v) => !v['bankAccountId'],
        },
        {
          type: 'date',
          key: 'newExpiryDate',
          label: 'New expiry date',
          placeholder: 'When the renewed plan ends',
          invalid: (v) => !newExpiryValid(v),
        },
        {
          type: 'text',
          key: 'notes',
          label: 'Note (optional)',
          placeholder: 'e.g. Paid after renewal reminder',
          maxlength: 160,
        },
      ],
      primaryLabel: 'Renew',
      canSave: (v) => {
        if (!(Number(v['amount']) > 0) || !newExpiryValid(v)) return false;
        return (
          v['paymentMode'] !== 'bank' ||
          this.bankAccountsService.bankAccounts().length === 0 ||
          !!v['bankAccountId']
        );
      },
      errorFallback: 'Could not renew the subscription.',
      onSubmit: async (v) => {
        const mode = v['paymentMode'] as PaymentMode;
        await this.subscriptionsService.recordPayment({
          subscription_id: subscription.id,
          amount: Number(v['amount']),
          paid_on: todayIso(),
          new_expiry_date: toIsoDate(v['newExpiryDate'] as Date),
          payment_mode: mode,
          bank_account_id: mode === 'bank' ? (v['bankAccountId'] as string | null) : null,
          notes: String(v['notes'] ?? '').trim() || null,
        });
        this.toast.success('Renewed — payment recorded and expiry extended.');
      },
    });
  }
}

/** Natural next expiry: one billing cycle past the current expiry (or today if already past). */
function defaultExpiryDate(subscription: Subscription): Date {
  const cycle = subscription.billing_cycle;
  const current =
    parseIsoDateOrNull(subscription.end_date) ?? parseIsoDateOrNull(subscription.next_renewal_date);
  const today = new Date();
  const base = current && current >= today ? current : today;
  const next = new Date(base);
  if (cycle === 'weekly') next.setDate(next.getDate() + 7);
  if (cycle === 'monthly') next.setMonth(next.getMonth() + 1);
  if (cycle === 'quarterly') next.setMonth(next.getMonth() + 3);
  if (cycle === 'yearly') next.setFullYear(next.getFullYear() + 1);
  return next;
}
