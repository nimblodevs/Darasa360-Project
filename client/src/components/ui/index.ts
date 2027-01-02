// Core Darasa360° UI primitives
export {
  Button,
  BUTTON_BASE_CLS,
  BUTTON_SIZE_CLS,
  BUTTON_VARIANT_CLS,
  BTN_PRIMARY,
  BTN_SECONDARY,
  BTN_OUTLINE,
  BTN_GHOST,
  BTN_DANGER,
  type ButtonProps,
  type ButtonSize,
  type ButtonVariant,
} from './Button.tsx';

export {
  Field,
  Input,
  Select,
  Textarea,
  INPUT_CLS,
  SELECT_CLS,
  TEXTAREA_CLS,
  LABEL_CLS,
  type FieldProps,
  type InputProps,
  type SelectProps,
  type TextareaProps,
} from './FormControls.tsx';

export {
  SectionCard,
  CARD_SURFACE_CLS,
  type SectionCardProps,
} from './SectionCard.tsx';

export { EmptyState, type EmptyStateProps } from './EmptyState.tsx';

export {
  SegmentedTabs,
  type SegmentedTabItem,
  type SegmentedTabsProps,
} from './SegmentedTabs.tsx';

export {
  StatusText,
  humanizeStatus,
  statusToneClass,
  toneFromStatus,
  type StatusTextProps,
  type StatusTone,
} from './StatusText.tsx';

export {
  SearchableSelect,
  type SearchableOption,
  type SearchableSelectProps,
} from './SearchableSelect.tsx';

// Re-export existing shared Darasa360° components for single-import convenience
export {
  InfoCard,
  InfoCardStrip,
  type InfoCardItem,
  type InfoCardTone,
} from '../InfoCard.tsx';
export {
  PageHeader,
  PAGE_HEADER_PRIMARY_BTN,
  PAGE_HEADER_SECONDARY_BTN,
} from '../PageHeader.tsx';
export {
  LoadingState,
  TableSkeletonRows,
  type LoadingStateProps,
  type TableSkeletonColumn,
} from '../LoadingState.tsx';
export { SearchField, type SearchFieldProps } from '../SearchField.tsx';
export { FormModal } from '../FormModal.tsx';
export { ConfirmDialog } from '../ConfirmDialog.tsx';
export { DataTable } from '../DataTable.tsx';
export { FormFieldLabel } from '../FormFieldLabel.tsx';
export { FieldError } from '../FieldError.tsx';
export {
  DatePicker,
  type DatePickerDisplayFormat,
  type DatePickerProps,
} from '../DatePicker.tsx';
export {
  TimePicker,
  type TimePickerClockFormat,
  type TimePickerPreset,
  type TimePickerProps,
} from '../TimePicker.tsx';
