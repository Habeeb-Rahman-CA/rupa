// Shared UI primitives
export { AppAvatarComponent } from './ui/app-avatar.component';
export { AppChipComponent, type ChipStatus } from './ui/app-chip.component';
export { AppNoticeComponent, type NoticeType } from './ui/app-notice.component';
export { AppSectionHeadingComponent } from './ui/app-section-heading.component';
export { AppSectionTabsComponent, type SectionTab } from './ui/app-section-tabs.component';
export { AppSpinnerComponent } from './ui/app-spinner.component';
export { AuthShellComponent } from './ui/auth-shell.component';
export { ButtonComponent } from './ui/button.component';
export { CardSkeletonComponent, type CardSkeletonVariant } from './ui/card-skeleton.component';
export { EmptyStateComponent } from './ui/empty-state.component';
export {
  IconActionButtonComponent,
  type IconActionSize,
  type IconActionTone,
} from './ui/icon-action-button.component';
export { LoadingStateComponent } from './ui/loading-state.component';
export { OverviewCardComponent } from './ui/overview-card.component';
export { PageHeaderComponent } from './ui/page-header.component';

// Shared form controls & action bars
export { AmountFieldComponent } from './forms/amount-field.component';
export { DateFieldComponent } from './forms/date-field.component';
export { FormActionsComponent } from './forms/form-actions.component';
export {
  IconPickerFieldComponent,
  type IconPickerOption,
} from './forms/icon-picker-field.component';
export { PaymentModeFieldComponent } from './forms/payment-mode-field.component';
export {
  NEW_PERSON_SENTINEL,
  PersonPickerFieldComponent,
} from './forms/person-picker-field.component';
export { RadioFieldComponent, type RadioOption } from './forms/radio-field.component';
export { SegmentedFieldComponent, type SegmentedOption } from './forms/segmented-field.component';
export { SelectFieldComponent, type SelectOption } from './forms/select-field.component';
export { TextFieldComponent } from './forms/text-field.component';
export {
  ThemePickerFieldComponent,
  type ThemeSwatchOption,
} from './forms/theme-picker-field.component';

// Shared overlay shells & dialogs
export { AiConsentDialogComponent, openAiConsent } from './overlays/ai-consent-dialog.component';
export {
  ConfirmDialogComponent,
  type ConfirmDialogData,
  openConfirm,
} from './overlays/confirm-dialog.component';
export {
  FormSheetComponent,
  type FormSheetConfig,
  type FormSheetField,
  type FormValues,
} from './overlays/form-sheet.component';
export {
  type OverlayIconTone,
  type OverlayMode,
  OverlayShellComponent,
} from './overlays/overlay-shell.component';

// Shared list composites
export { HistoryListComponent } from './lists/history-list.component';
export { ListRowComponent, type ListRowTone } from './lists/list-row.component';
export { SwipeableRowComponent } from './lists/swipeable-row.component';
