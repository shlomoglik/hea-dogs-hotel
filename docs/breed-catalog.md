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

On **Add dog** or **Edit dog**, use **Choose a breed from the catalog**. Search in Hebrew or English in either interface. Use Tab and Enter or tap a result to place its localized name in the breed field. The list includes mixed and unknown. Escape cancels, and **Enter breed manually** returns focus to the original field without discarding its text. Switching interface languages keeps the current unsaved breed text.

The existing `dogBread` string remains the value sent to the server. Updates preserve the stored spelling and spacing when the validated breed is unchanged. Existing required-field and length validation still applies. The booking-embedded editor keeps its prior text field. A persistent breed ID requires a separate schema decision. The refresh procedure is a plan for a future loader.

The [browser tests](../tests/e2e/breed-picker.e2e.ts) use synthetic accounts from the root sign-in screen in Hebrew mobile and English desktop. They check catalog selection, the local icon, language changes, manual entry and saved text after reload, including a legacy value.

## Customer breed field

The shared dog form uses the full offline catalog in profile creation, editing and the add-dog booking dialog. Search is local and transient. A catalog choice or explicit manual confirmation sets the field. Closing the dialog keeps the previous value. Manual entry validates the trimmed name before applying it. The dog API still stores a breed string, preserving existing legacy values on unrelated edits. Stable ID persistence, manual-origin recording and a private review queue remain separate #10 work.
