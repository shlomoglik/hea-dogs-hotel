# Booking dates and times

The [booking form](../src/lib/components/InvitationForm/InvitationForm.tsx) uses [StayField](../src/lib/components/common/StayField.tsx) for arrival and departure. The booking-specific rules remain separate from staff reporting and reception hours (#8). [PR #34](https://github.com/shlomoglik/hea-dogs-hotel/pull/34) extends the same controls to staff dates and opening-hour clocks.

## Using the fields

- Type a date as `DD/MM/YYYY` or `YYYY-MM-DD` and a local time as `HH:mm`. Single-digit days, months and hours work too. Leaving the field shows a localized preview. Returning to it reveals the original text.
- Use the calendar or clock button, or press Alt + Down (Option + Down on Mac). Navigate with arrows and Enter or tap the desired day, hour and minute. Use Tab to move between the clock columns. Apply confirms the preview. Cancel and Escape keep the previous text. Clear empties the field. Closing the dialog returns focus to the control that opened it.
- Both dates are required. Times can be blank on multi-day stays. A same-day visit needs both times with departure later than arrival. Errors on save or submit focus the affected field and describe the problem in the selected language.

## Reusing the pattern

Staff screens use `DateTimeField` with `allowPast` for date filters, restrictions and exceptions. Opening-hour boundaries use the same clock with the existing four-digit typing shortcut. Staff filters normalize complete dates before filtering and reject malformed text instead of interpreting it as an empty filter. Booking `StayField` retains its original required markers, titles and no-past picker policy.

Keep the raw strings in the parent form across language changes. Pass the stay key, text and change handler to `StayField`. The arrival day gives an empty departure calendar a starting point without filling it in. [StayPicker](../src/lib/components/common/StayPicker.tsx) holds temporary choices in a Material UI dialog. It uses the MIT edition of MUI X Date Pickers 9.10.1, already in the lockfile, with the existing Day.js adapter. The calendar follows the locale and the numeric clock reads hours then minutes in both directions.

[Normalization](../src/lib/boarding/formDates.ts) converts complete values to ISO dates and 24-hour times for date flags and saving. It preserves malformed text for the [shared validator](../src/lib/boarding/dates.ts). The server still checks the stay in `Asia/Jerusalem`, including missing and repeated times during clock changes. No new opening hours, time increments or default appointment times apply.

Run `npm run build:demo` and `npm run test:emulator` as in the [local setup](../README.md). The [root workflow](../tests/e2e/booking-dates.e2e.ts) covers both languages and viewports, keyboard and touch, focus, validation, locale switching and reopening a saved draft. Look for `booking-controls`, `calendar-choice`, `clock-choice`, `booking-time-error` and `booking-draft-reopened` under `.local/screenshots/`. The `compact-error` and `landscape-clock` images show how a same-day warning and selected clock values fit on a small phone.
