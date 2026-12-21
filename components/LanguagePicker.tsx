// Settings' language picker: the shared language screen (LanguageSelect) in a
// full-screen sheet. It closes itself when a row is chosen; the caller then
// confirms and performs the replacement (UISPEC S6.1). In tick-list mode
// (`chosen`) a tap only ticks and the caller's footer button closes it.
import React, { useCallback } from 'react';
import { Modal } from 'react-native';
import LanguageSelect, { type LanguageSelectProps } from '@/components/LanguageSelect';

interface LanguagePickerProps extends Omit<LanguageSelectProps, 'onClose' | 'title'> {
  visible: boolean;
  onClose: () => void;
  title?: string;
}

export default function LanguagePicker({
  visible,
  onClose,
  title = 'Select Language',
  onSelect,
  onSelectManifest,
  onSelectPreloaded,
  ...rest
}: LanguagePickerProps) {
  const closeThen = useCallback(
    <T,>(fn?: (value: T) => void) =>
      fn
        ? (value: T) => {
            fn(value);
            onClose();
          }
        : undefined,
    [onClose],
  );
  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      {/* Mounted only while open, so "See all languages" resets each time. */}
      {visible ? (
        <LanguageSelect
          {...rest}
          title={title}
          onClose={onClose}
          // In tick-list mode a tap only ticks; the footer's Save closes.
          onSelect={(lang) => {
            onSelect(lang);
            if (!rest.chosen) onClose();
          }}
          onSelectManifest={rest.chosen ? onSelectManifest : closeThen(onSelectManifest)}
          onSelectPreloaded={rest.chosen ? onSelectPreloaded : closeThen(onSelectPreloaded)}
        />
      ) : null}
    </Modal>
  );
}
