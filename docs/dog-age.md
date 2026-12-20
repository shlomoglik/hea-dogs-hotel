# Dog age evidence

[#44](https://github.com/shlomoglik/hea-dogs-hotel/issues/44) starts with the optional dog record type and a pure calculation. The create/update payload, required legacy `dogAge` string, Firestore readers and writers, booking snapshots, reports and user interface keep their current behavior.

| Evidence kind | Version 1 fields | Derived display data |
| --- | --- | --- |
| `birth-date` | `date` as ISO `YYYY-MM-DD` | Completed years and months, exact at month resolution |
| `birth-month` | `month` as ISO `YYYY-MM` | Youngest and oldest possible completed ages, always approximate |
| `reported` | Original `years`, `months` (0–11), and server civil `asOf` date | Estimate plus completed months since declaration, with the original reference date |

Use `hotelDay(serverNow)` for the declaration date and `hotelDay(now)` for the day of display. Both use Asia/Jerusalem. Age changes as the civil day advances. A completed month rolls over on the original day number or the last day of a shorter month. For example, Jan 31 rolls over at the end of February and then on Mar 31. A Feb 29 birth reaches one year on Feb 28 in a non-leap year. The rule also applies to estimate reference dates. A month-only birth supplies the age range allowed by that month through the day of display. The range endpoints are calculation bounds and are never persisted as birthdays.

A missing, unrecognized, invalid or unusable evidence object returns the existing age text verbatim. That text has no inferred reference date and never advances automatically. The declaration contract rejects caller-supplied reference dates. The creation helper also rejects future evidence relative to the trusted day. Nonnegative safe integers are accepted for reported years. No business maximum age is assumed.

## Integration acceptance for the next slice

- Use one compact localized trigger in add/edit and the booking add-dog dialog. Give full-date, month/year and reported years/months entry explicit precision. Display a range or a labelled approximation for month-only and reported ages, and show the source and declaration date where applicable. Keep untouched legacy text visible with unknown reference date.
- Validate an explicit declaration with the shared contract and invoke `createDogAgeEvidence` with a trusted server day. Protect the update with the existing authorization and revision checks. Preserve the exact old `dogAge` text and stored evidence on unrelated edits, and retain the original reference date on retries of the same committed submission. Only a deliberate re-report receives a new reference date. Keep the required age policy and existing client compatibility. When older clients edit the age, define how conflicting legacy text and evidence are handled before allowing persistence.
- Verify real add/edit and booking-modal flows with synthetic emulator data and browser save/reopen. Cover Hebrew RTL and English LTR, mobile and desktop, keyboard/focus, cancel, locale changes, invalid dates, repeat submissions, unrelated edits, old clients and original snapshots. Migrate live consumers separately and retain historical booking snapshots.
