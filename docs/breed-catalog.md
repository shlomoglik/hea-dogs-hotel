# Breed catalog foundation

[Issue #10](https://github.com/shlomoglik/hea-dogs-hotel/issues/10) starts with a [local catalog contract and search](../src/lib/boarding/breedCatalog.ts). The profile still reads and writes the existing breed string (`dogBread`).

- A positive manifest version identifies the catalog release. Assign an opaque `breed-…` ID once. Retain it when editing a label or alias, and never reuse a retired ID. Every entry has Hebrew and English labels and aliases. The app supplies separate localized `mixed` and `unknown` choices even with an empty manifest.
- Search accepts both languages and ignores case, diacritics and punctuation. It ranks exact matches, name prefixes and then word prefixes. Ties use the display locale and then the ID. An empty query lists the special choices followed by the manifest in order. Duplicate labels and aliases can match several entries.
- An unmatched legacy value continues displaying the saved string in the customer editor. A search match alone cannot establish a saved selection. Only a deliberate pick copies the displayed label to the breed field.
- Each thumbnail declares a placeholder or a local raster path with the original source URL, license name and link, plain-text attribution and placeholder fallback. Display the placeholder when a local file is missing or fails to load. The manifest parser checks that these fields are present and shaped correctly. Rights review and file existence require separate checks when preparing the bundle.

## Starter catalog

The [bundled version 1](../src/lib/boarding/breedCatalogSeed.ts) contains eight familiar breeds as a starting point. The catalog contract also supplies mixed and unknown. The list is intentionally small and does not measure breed prevalence among hotel customers.

The American Kennel Club’s breed pages were checked for the English breed names. The Hebrew labels and search aliases are authored for HEA. The seed includes no copied descriptions, photos or imported dataset.

| Stable ID | Name reference |
| --- | --- |
| `breed-beagle` | [Beagle](https://www.akc.org/dog-breeds/beagle/) |
| `breed-dachshund` | [Dachshund](https://www.akc.org/dog-breeds/dachshund/) |
| `breed-french-bulldog` | [French Bulldog](https://www.akc.org/dog-breeds/french-bulldog/) |
| `breed-german-shepherd` | [German Shepherd Dog](https://www.akc.org/dog-breeds/german-shepherd-dog/) |
| `breed-golden-retriever` | [Golden Retriever](https://www.akc.org/dog-breeds/golden-retriever/) |
| `breed-labrador-retriever` | [Labrador Retriever](https://www.akc.org/dog-breeds/labrador-retriever/) |
| `breed-shih-tzu` | [Shih Tzu](https://www.akc.org/dog-breeds/shih-tzu/) |
| `breed-yorkshire-terrier` | [Yorkshire Terrier](https://www.akc.org/dog-breeds/yorkshire-terrier/) |

All entries use the existing HEA dog mark at `/hea.svg` as the local placeholder. Actual breed thumbnails need a verified rights record for each image before inclusion.

## Candidate sources

| Candidate | What the published guidance covers | What to verify before bundling |
| --- | --- | --- |
| [Wikidata structured data](https://www.wikidata.org/wiki/Wikidata:Licensing) | Main-namespace structured data is available under CC0. | Confirm the selected export only includes covered fields. Review breed coverage, variants, Hebrew labels and aliases. Record the source and release for the curated metadata. |
| [Wikimedia Commons files](https://commons.wikimedia.org/wiki/Commons:Reusing_content_outside_Wikimedia) | Each file’s description identifies applicable licensing information. Requirements vary by file and can include attribution and share-alike conditions for modifications. | Check each chosen original and the terms for making and distributing a thumbnail. Record the creator, source, applicable license and changes where required. Use a placeholder when permission or provenance is uncertain. |

Metadata licensing does not authorize reuse of a linked photograph. The [foundation tests](../src/lib/boarding/breedCatalog.test.ts) use invented breeds and reserved `example.test` URLs. The [seed tests](../src/lib/boarding/breedCatalogSeed.test.ts) exercise the bundled manifest against the existing contract and use synthetic search inputs.

## Review and refresh procedure

1. For each added breed, verify the name against a registry or breed club. Keep a reference by stable ID in this guide or the next release’s change record. Write Hebrew labels and aliases independently and review ambiguous matches before release.
2. For each candidate image, record the original file page, creator, exact license and link, required credit, and any crop or resize. Verify that the license covers distribution and offline caching of the derivative. Keep the applicable license and attribution with the release. If rights or provenance are unresolved, leave that entry as a placeholder.
3. Bump the manifest version and run `npm test -- --runInBand breedCatalog`. Review ID continuity and the paths of any local assets before bundling a release. Keep the previous validated manifest and assets available for recovery.
4. The customer picker starts with the bundled manifest. If a later loader supports refresh, check updates separately from search against a first-party release. Validate the candidate manifest before replacing the last valid copy. A failed refresh or invalid payload leaves the current copy available. A missing or broken image falls back locally without blocking breed selection. Publish a correction with a higher version when replacing a bad release.

## Customer breed selection

The shared Breed field opens the same dialog from **Add dog**, **Edit dog** and the add-dog dialog inside a booking. Search the 306-entry offline catalog in either language. Use Tab and Enter or tap to select a result. Mixed and Unknown remain available. The [verified local thumbnails](breed-thumbnails.md) display their credits alongside the images. The HEA mark fills the remaining cases.

Search text is transient. **Not found? Enter manually** opens a separate input inside the dialog. Confirm a valid trimmed name to change the value. Escape or Cancel keeps the previous value, and switching interface language preserves the current selection and other form details.

The API still stores the `dogBread` string, including legacy spelling and spacing on unrelated edits. Stable ID persistence, manual-origin recording and a private review queue remain separate #10 work.

The [browser tests](../tests/e2e/breed-picker.e2e.ts) cover the flow from synthetic sign-in. The [booking draft tests](../tests/e2e/drafts.e2e.ts) cover the form inside booking.

## Saved choices and the manager queue

A catalog choice stores its stable ID and origin with the selected `dogBread` label. An explicit manual choice stores its manual origin. Older clients can still send the original text-only payload. When the text is unchanged, the exact stored spelling and spacing and any prior selection survive. If an older client changes the text, stale evidence is cleared. The service accepts a catalog ID only with one of that entry's two localized labels. Manual names must satisfy the existing length limit, have a letter and contain no control characters.

A successful save of a new manual breed may contribute one vote per account for that normalized name. Names and known aliases already in the catalog and values with contact-like punctuation or digits stay out of the queue. Only the aggregate name, distinct-account count and pending status appear under **Settings → Breed suggestions**. The per-account marker and save receipt remain private server records. A custom breed may be used on several dogs without increasing that account's vote. Votes represent proposals received, so changing a dog's breed later leaves its past vote in the count.

The dog write, retry receipt and any vote are committed together. Replaying the same request key and payload returns the original result. A changed payload under the same key conflicts. An older client without a request key keeps the existing create/update behavior, and vote deduplication still applies. The manager list requires the manageBreeds capability and exposes no account, dog, original text or profile fields. The queue supports review only. It has no publication or catalog editing action. Use synthetic entries to test before any separate hosted rollout.
