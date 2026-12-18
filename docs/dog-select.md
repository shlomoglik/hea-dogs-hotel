# Choosing a value on a dog profile

The [dog editor](../src/lib/components/Dogs/DogForm/DogForm.tsx) uses [ChoiceField](../src/lib/components/common/ChoiceField.tsx) for the required sex and sterilization choice. The same editor opens when adding a dog from a new booking. This part of [#11](https://github.com/shlomoglik/hea-dogs-hotel/issues/11) leaves breed, age, other screens and reception hours unchanged.

## Interaction

- Focus the field with Tab. Open with Enter, Space or an arrow key, or tap the field. Use the arrows, Home or End to move, then Enter to select. Escape closes the list without changing the selection. Focus returns to the field.
- The check mark identifies the current selection. The outline shows keyboard focus. Choosing the empty prompt clears the value. Saving still requires a valid choice. If that is the only missing detail, focus moves to the field and the existing validation message appears below it.
- Switching languages preserves the selection and other form input. Saved profiles reopen with the translated label for the stored code.

## Reuse and verification

Use this component for short, single-choice lists whose values are translation keys. Pass the field name, label key and ordered keys. An optional initial value comes from the saved record. Material UI Select supplies the combobox, listbox, keyboard handling and named form input. The [scoped styles](../src/lib/components/common/ChoiceField.module.css) also apply to the menu outside the form. Keep text fields for free-form answers.

The dog editor takes its four codes from [the existing schema](../src/lib/boarding/model.ts). Required status, server validation, ownership and revision checks stay in place. No new packages or translations are needed.

Run `npm run build:demo` then `npm run test:emulator` from the [local setup](../README.md). The [profile test](../tests/e2e/dog-selection.e2e.ts) starts at sign-in in Hebrew and English, checks keyboard and touch, changes languages, creates a dog, edits it and reopens it after reload. Find `dog-required`, `dog-selection`, `dog-options`, `dog-reopened` and the phone-only `dog-landscape` under `.local/screenshots/`. The [multi-dog draft test](../tests/e2e/drafts.e2e.ts) covers the embedded editor.
