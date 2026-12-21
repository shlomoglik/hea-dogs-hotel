# Customer date, time and choice controls

[#11](https://github.com/shlomoglik/hea-dogs-hotel/issues/11) covers the shared customer controls below.

| Entry point | Control |
| --- | --- |
| New booking or draft editor | Shared `DateTimeField` and the stay/handoff pickers for arrival and pickup. Dog selection and agreement acknowledgement keep checkbox semantics. |
| Add or edit a dog, including from a booking | `ChoiceField` for short choices, searchable breed dialog and the age dialog. Birth date and month reuse the shared calendar with the current Jerusalem day as their upper bound. |
| Personal profile | Name, phone, identity number and read-only email are semantic text fields. The image chooser uses file input behind its existing control. No date/time or select widget is needed. |

The date editor keeps typed text while editing. The dog age declaration still sends a canonical ISO date or month and uses the existing evidence validation. Month selection returns year and month, without inventing a day. Booking hours rules stay in #8.

Use [the shared field](../src/lib/components/common/StayField.tsx) for a localized calendar or time dialog with text entry. Use [ChoiceField](../src/lib/components/common/ChoiceField.tsx) for short single choices. Test from the root with `npm run build:demo` and `npm run test:emulator`. The dog age browser tests capture both pickers inside the age dialog in Hebrew mobile and English desktop.
