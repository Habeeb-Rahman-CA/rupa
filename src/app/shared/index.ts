// Shared UI primitives
export { AppAvatarComponent } from './components/app-avatar.component';
export { AppChipComponent, type ChipStatus } from './components/app-chip.component';
export { AppNoticeComponent, type NoticeType } from './components/app-notice.component';
export { AppSectionHeadingComponent } from './components/app-section-heading.component';
export { AppSectionTabsComponent, type SectionTab } from './components/app-section-tabs.component';
export { AppSpinnerComponent } from './components/app-spinner.component';
export { ButtonComponent } from './components/button.component';
export { EmptyStateComponent } from './components/empty-state.component';
export { LoadingStateComponent } from './components/loading-state.component';
export { PageHeaderComponent } from './components/page-header.component';

// Shared form controls & action bars
export { AmountFieldComponent } from './components/amount-field.component';
export { DateFieldComponent } from './components/date-field.component';
export { FormActionsComponent } from './components/form-actions.component';
export { PaymentModeFieldComponent } from './components/payment-mode-field.component';
export {
  NEW_PERSON_SENTINEL,
  PersonPickerFieldComponent,
} from './components/person-picker-field.component';
export {
  SegmentedFieldComponent,
  type SegmentedOption,
} from './components/segmented-field.component';
export { SelectFieldComponent, type SelectOption } from './components/select-field.component';
export { TextFieldComponent } from './components/text-field.component';
export {
  ThemePickerFieldComponent,
  type ThemeSwatchOption,
} from './components/theme-picker-field.component';

// Shared overlay shells & dialogs
export { AiConsentDialogComponent, openAiConsent } from './components/ai-consent-dialog.component';
export {
  ConfirmDialogComponent,
  type ConfirmDialogData,
  openConfirm,
} from './components/confirm-dialog.component';
export {
  FormSheetComponent,
  type FormSheetConfig,
  type FormSheetField,
  type FormValues,
} from './components/form-sheet.component';
export {
  type OverlayIconTone,
  type OverlayMode,
  OverlayShellComponent,
} from './components/overlay-shell.component';

// Shared list composites
export { HistoryListComponent } from './components/history-list.component';
export { ListRowComponent, type ListRowTone } from './components/list-row.component';
export { SwipeableRowComponent } from './components/swipeable-row.component';
