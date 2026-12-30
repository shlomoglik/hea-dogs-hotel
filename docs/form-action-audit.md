# Form action placement audit

The baseline is `master` at `d93f90e`. The inventory covers each user-facing Pages Router route, including emulator and flag-dependent views, plus the dialogs opened by those routes. The rule applies to the scope of the action. For example, adding a note saves to a single booking card, and applying a date picker changes a field in the surrounding form.

## Customer and authentication

| Route | Before | After and reason |
| --- | --- | --- |
| `/` (sign-in, registration and optional email-link mode) | The form submit came before account mode switches and alternate sign-in methods. | Mode switches and alternate sign-in methods appear before the fields. The active mode's submit ends the form, after any errors or email-link status. |
| `/auth/email` | Confirmation and Cancel followed the email and error. | Confirmation and Cancel still close the form. This page is gated by the sign-in-methods flag. |
| `/`, `/app` (signed in) | Dashboard links open dog, booking and settings screens. Booking rows open their own records. | Navigation and row links stay near their context. |
| `/app/dogs` | Add Dog and dog cards navigate to their own pages. | Navigation stays at the heading and in the cards. |
| `/app/dogs/new` | Add and Cancel followed the dog and care fields. | Add and Cancel still close the form. The age and breed pickers have their own dialog actions. |
| `/app/dogs/[dogId]` | Save and Cancel followed dog details and care, with booking history farther down the page. | Dog Details opens by default and ends in Save and Cancel. Booking History is a separate, read-only tab with the existing booking links. The optional photo gallery is inside Dog Details, before the form. Photo actions apply to individual images. |
| `/app/invitations` | New Booking navigated to a form. Status and Refresh controlled the list. | Navigation and filters stay with the list. |
| `/app/invitations/new` | Save Draft, Submit and Cancel followed dogs, stay dates, contact details, optional agreement and validation. | The row still ends the form. The inline Add Dog opener belongs to dog selection. Its dialog uses the same DogForm and ends with Add and Cancel. |
| `/app/invitations/[invitationId]` | Edit opened a draft editor. The editor ended with Save Draft, Submit and Cancel. Read-only bookings had an inline disclosure for recorded agreement text. | Edit still opens the editor. The form ends in its action row, and the recorded-copy control stays with its disclosure. |
| `/app/settings`, `/app/settings/me` | The contact Save row preceded the optional account sign-in methods panel. The optional avatar was above both. | Avatar and sign-in methods precede the contact form. The final action saves contact details. Avatar and account-link actions stay with their own panels. |

## Manager

| Route | Before | After and reason |
| --- | --- | --- |
| `/app/admin` | Status controls filter the desk. Each booking card has transitions at the bottom of that card. | Filters and card-level actions stay in place. |
| `/app/admin/invitations` | Search, status, date and sex filters control the list. Transitions follow each booking's details. | Filters and transition actions retain their scopes. |
| `/app/admin/daily` | Search and care groups control the daily view. Booking transitions apply to individual bookings. | Filters and transitions stay with the affected list and card. |
| `/app/admin/calendar` | Month, date and status controls navigate or filter calendar results. Booking transitions apply to individual bookings. | Controls stay with the calendar, filters and booking cards. |
| `/app/admin/reports` | Date and status filters control the report, with actions on individual booking cards. | Filters and booking actions stay with their own content. |
| `/app/admin/dogs` | Read-only directory with search and refresh. | Search and refresh stay with the directory. |
| `/app/admin/users` | Search, pagination and links to individual customers control the directory. | Each control stays with the directory or record it affects. |
| `/app/admin/users/[userId]` | Dog selection filters booking history. Staff notes and transitions act on individual booking cards. | The note action ends the note editor. Transitions end the booking card. |
| `/app/admin/settings` | Update Rule and conflict recovery ended the editor for a selected day. The calendar list has per-day Edit controls. Agreement settings are a separate panel. | The action stays inside the day editor. Calendar Edit selects a day and agreement settings opens its own workflow. |
| `/app/admin/settings/hours` | Weekly rows and date exceptions opened an editor dialog. | Each Edit control stays by its row. The dialog's footer follows the entire rule form and its validation. |
| `/app/admin/settings/terms` | Save Draft, Preview/Review and conflict recovery already ended the locale draft form. Current versions, publication policy and audit history are separate panels. | Actions stay with the draft they affect. A policy change or activation has its own review and confirmation dialog. |
| `/app/admin/settings/breeds` | Refresh and pagination controlled a review list. | List controls are unchanged. |
| `/app/admin/settings/booking-notification?id=…` | Read-only booking summary with a link to requests. | Navigation stays above the read-only summary. |

## Dialogs and other scoped controls

| Dialog or control | Placement before and after |
| --- | --- |
| Dog breed chooser and custom breed | Cancel and Use Custom Breed are in the dialog footer. Selecting a listed or suggested breed is a choice on that option. |
| Dog age chooser | Cancel and Apply follow the mode and age inputs in the footer. |
| Stay date and time pickers, including filters | Cancel and Apply follow the picker and any validation in the footer. |
| Inline Add Dog from booking | The nested dog form ends with Add and Cancel. |
| Dog photo and avatar removal | Confirmation follows the prompt and error in the footer. Upload and cover selection belong to the photo section or image. |
| Staff booking decision | Cancel and Confirm follow the booking snapshot, changes, warnings and any errors. The opener affects one booking. |
| Staff note | The Add Note action follows existing notes, input and validation in the note panel. |
| Opening hours rule | Cancel and Save follow the rule fields and validation. The footer is linked to the form. |
| Terms review, activation and policy confirmation | Actions follow the preview or policy details and errors. Read-only preview uses the same footer for dismissal. |
| Menus, disclosures, search, refresh and navigation | Stay at the field, panel, record or list they control. |

## Overlap with booking care

Dog Details uses the shared `DogForm`, including its dog and care panels. New Dog and the booking form's Add Dog dialog use that same component. The tabs are owned by the dog profile page, so those other entry points keep a standalone form.

The [booking field audit](booking-fields.md#decisions-before-changing-behavior) and [issue #9](https://github.com/shlomoglik/hea-dogs-hotel/issues/9) track the pending decision about booking-specific care instructions and required answers for how each dog behaves with people and other dogs. Today, the booking form collects general notes and saves the selected dogs as snapshots. A later booking care accordion belongs before the booking form's action row. The existing field, label and panel components can be reused once the owner approves the questions, storage and validation.

## Local verification

The production build verifies the ordinary build path. The emulator build uses only `demo-hea-boarding`, with Auth on `127.0.0.1:9099`, Firestore on `127.0.0.1:8180` and Storage on `127.0.0.1:9199`. Use Node 22, Java 21 and Chromium. The browser fixtures and captured account, dog and booking data are synthetic.

```sh
corepack yarn@1.22.22 install --frozen-lockfile --non-interactive
npm run type-check
npm run lint
npm test -- --runInBand
npm run migration:dry-run
npm run build
HEA_CHROMIUM=/usr/bin/chromium npm run test:staging:offline
npm run build:demo
HEA_CHROMIUM=/usr/bin/chromium npm run test:emulator
```

The [booking journey](../tests/e2e/booking.e2e.ts) starts at `/` in Hebrew and English at both 390 × 844 and 1360 × 920. It checks the form footer, arrow direction, focus, draft preservation, Cancel, Save, history navigation and denial for a different account. The [history state test](../tests/e2e/dog-history.e2e.ts) delays and fails one local history request and checks that retry reaches the empty state. The [profile test](../tests/e2e/profile-avatar.e2e.ts) checks root sign-in and that sign-in methods precede the final contact form with the optional features enabled. The booking and profile tests capture screenshots under `.local/screenshots`.

### Results on 2026-12-30

The last implementation commit tested was `e13de467fab4017b858a251af7e70ceb20c7226c`. Later commits document the work. The local environment used Node 22.24.0, Java 21.0.13 and Chromium 156.0.8078.79.

| Command | Outcome |
| --- | --- |
| `npm run type-check` and `npm run lint` | Passed. |
| `npm test -- --runInBand` | 178 tests in 23 suites passed. |
| `npm run migration:dry-run` | 12 synthetic inputs and zero writes. |
| `npm run build` and `npm run build:demo` | Both passed. |
| `HEA_CHROMIUM=/usr/bin/chromium npm run test:staging:offline` | 3 passed with fixtures and browser requests isolated. |
| `firebase emulators:exec --project demo-hea-boarding --only auth,firestore,storage 'playwright test booking.e2e.ts dog-history.e2e.ts profile-avatar.e2e.ts'` | 10 passed, including the existing weekend booking file matched by the booking filter. |
| `HEA_CHROMIUM=/usr/bin/chromium npm run test:emulator` | 110 passed. The seven existing Google sign-in cases stopped on HTTP 403 when the restricted Cloud network blocked the public script at `apis.google.com/js/api.js`. |
| `firebase emulators:exec --project demo-hea-boarding --only auth,firestore,storage 'playwright test --config=.local/playwright.audit.config.ts'` | 4 route audits passed. Hebrew mobile and English desktop opened the customer and manager pages listed above and checked the relevant form and hours-dialog footers. The separate existing manager notification test opened the synthetic deep link on Hebrew mobile. |

The route audit config and fixtures are in the local verification archive. The route audit and existing journeys together exercised all 24 listed routes in Chromium. The dog tab and booking journeys ran in all four combinations of language and viewport. Device sizes are simulated in Chromium. Google popup behavior requires a separate rerun with its public script available.
