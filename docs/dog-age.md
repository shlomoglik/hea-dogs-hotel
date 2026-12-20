# Dog age evidence

[#44](https://github.com/shlomoglik/hea-dogs-hotel/issues/44) defines the versioned dog age record, its calculation, and the shared customer form. Existing text-only records retain their text without guessing when the age was reported.

| Evidence kind | Version 1 fields | Derived display data |
| --- | --- | --- |
| `birth-date` | `date` as ISO `YYYY-MM-DD` | Completed years and months, exact at month resolution |
| `birth-month` | `month` as ISO `YYYY-MM` | Youngest and oldest possible completed ages, always approximate |
| `reported` | Original `years`, `months` (0–11), and server civil `asOf` date | Estimate plus completed months since declaration, with the original reference date |

Use `hotelDay(serverNow)` for the declaration date and `hotelDay(now)` for the day of display. Both use Asia/Jerusalem. Age changes as the civil day advances. A completed month rolls over on the original day number or the last day of a shorter month. For example, Jan 31 rolls over at the end of February and then on Mar 31. A Feb 29 birth reaches one year on Feb 28 in a non-leap year. The rule also applies to estimate reference dates. A month-only birth supplies the age range allowed by that month through the day of display. The range endpoints are calculation bounds and are never persisted as birthdays.

A missing, unrecognized, invalid or unusable evidence object returns the existing age text verbatim. That text has no inferred reference date and never advances automatically. The declaration contract rejects caller-supplied reference dates. The creation helper also rejects future evidence relative to the trusted day. Nonnegative safe integers are accepted for reported years. No business maximum age is assumed.

## Customer form and persistence

The compact age button opens a dialog for a known birth date, a known birth month and year, or reported years and months. Apply previews the selection on the form. Saving sends the declaration to the existing owner-authorized dog API, which validates it against the current Jerusalem civil date. The server stores versioned evidence and a readable compatibility age string. The customer cannot set a report date or supply stored evidence. Cancel or an unrelated edit preserves the stored basis and exact legacy text. The dog age remains required.

The existing save receipt makes a retry of a committed declaration reuse that result. A legacy client submitting the same text leaves the evidence intact. A legacy edit that changes the age string removes the conflicting evidence and keeps the new text unanchored. The dog list and read-only details use the shared localized calculation. Newly written booking snapshots can include evidence when present. Existing snapshots are not rewritten.

Synthetic tests cover both languages, owner-only updates, save/reopen, passage of time and unrelated edits. Leap-day and month-end calculations are tested with fixed civil dates. Hosted behavior requires separate verification.
