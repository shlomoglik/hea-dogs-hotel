# Breed catalog foundation

[Issue #10](https://github.com/shlomoglik/hea-dogs-hotel/issues/10) starts with a [local catalog contract and search](../src/lib/boarding/breedCatalog.ts). The profile still reads and writes the existing breed string (`dogBread`).

- A positive manifest version identifies the catalog release. Assign an opaque `breed-…` ID once. Retain it when editing a label or alias, and never reuse a retired ID. Every entry has Hebrew and English labels and aliases. The app supplies separate localized `mixed` and `unknown` choices even with an empty manifest.
- Search accepts both languages and ignores case, diacritics and punctuation. It ranks exact matches, name prefixes and then word prefixes. Ties use the display locale and then the ID. An empty query lists the special choices followed by the manifest in order. Duplicate labels and aliases can match several entries.
- An unmatched legacy value should continue displaying the saved string. A search match alone cannot establish a saved selection. The eventual picker needs to keep manual text entry and persist a stable ID only after an explicit selection, alongside a readable breed value.
- Each thumbnail declares a placeholder or a local raster path with the original source URL, license name and link, plain-text attribution and placeholder fallback. Display the placeholder when a local file is missing or fails to load. The manifest parser checks that these fields are present and shaped correctly. Rights review and file existence require separate checks when preparing the bundle.

## Candidate sources

| Candidate | What the published guidance covers | What to verify before bundling |
| --- | --- | --- |
| [Wikidata structured data](https://www.wikidata.org/wiki/Wikidata:Licensing) | Main-namespace structured data is available under CC0. | Confirm the selected export only includes covered fields. Review breed coverage, variants, Hebrew labels and aliases. Record the source and release for the curated metadata. |
| [Wikimedia Commons files](https://commons.wikimedia.org/wiki/Commons:Reusing_content_outside_Wikimedia) | Each file’s description identifies applicable licensing information. Requirements vary by file and can include attribution and share-alike conditions for modifications. | Check each chosen original and the terms for making and distributing a thumbnail. Record the creator, source, applicable license and changes where required. Use a placeholder when permission or provenance is uncertain. |

Metadata licensing does not authorize reuse of a linked photograph. This slice ships no catalog export or image files. The [tests](../src/lib/boarding/breedCatalog.test.ts) use invented breeds and reserved `example.test` URLs.

The next slice starts with a reviewed local manifest and a verified fallback, then integrates the picker with explicit selection, manual text and saved-string round trips. Any refreshed manifest should be validated before replacing the last valid catalog. Retaining that version on refresh failure belongs to the loader.
