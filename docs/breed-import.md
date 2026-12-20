# Offline breed import

The version 2 snapshot has 306 selectable breed entries. It covers all 304 distinct items returned by the recorded Wikidata query and keeps two older seed entries outside that result. The catalog search also supplies mixed and unknown. This is complete coverage of that query on 20 December 2026. Wikidata can omit registry entries, include variants and change over time.

## Source decision

| Source checked | Observed coverage | Decision |
| --- | --- | --- |
| Dog API v2 | 283 distinct UUIDs across ten pages. The responses contain 706 English alias occurrences and 2,354 image records, with an image reference on all 283 entries. The docs example says 340. | The [service terms](https://dogapi.dog/terms) limit usage to personal, non-commercial purposes. The [code repository license](https://github.com/kinduff/dogapi.dog/blob/main/LICENSE) is MIT. The service response and images are excluded from the HEA bundle. [API docs](https://dogapi.dog/docs/api-v2) |
| Wikidata structured data | 309 rows, 304 item IDs and 302 distinct raw catalog numbers with all 304 English labels and 102 Hebrew labels. | Use every non-deprecated catalog number (`P528`) qualified with catalog (`P972`) equal to the FCI item (`Q38603`). Preserve all returned entities and catalog numbers, including shared numbers and leading zeros. Use the Q ID for identity. [Licensing](https://www.wikidata.org/wiki/Wikidata:Licensing) · [FCI nomenclature](https://www.fci.be/en/nomenclature/) |

177 Dog API canonical names had exact normalized canonical-name matches in the Wikidata slice. Including aliases on either side raised the count to 210 of 283. This comparison uses name matches and can include ambiguous synonyms. It does not establish matching breed identities or complete coverage of the FCI roster.

Six catalog entries retain their original HEA seed IDs through an explicit Q ID mapping. German Shepherd Dog and Shih Tzu remain as the two seed-only entries. The others use `breed-wd-q…` IDs. Provider-projected fields are restricted to Q IDs, catalog numbers, names and aliases. Photos, description fields and any customer data are excluded.

## Hebrew coverage

- All 306 entries have a Hebrew label. Eight use the starter labels, 96 use Wikidata Hebrew labels and 202 use authored Hebrew draft transliterations or descriptive names. The 202 entries are identified by Q ID in [the draft overlay](../scripts/breed-catalog/hebrew-drafts.tsv) and still need review by a Hebrew-speaking breed specialist.
- The released manifest contains 306 English and 94 Hebrew alias occurrences after combining the source, seed and overlay and excluding aliases equivalent to their displayed label. The overlay contributes 49 draft Hebrew aliases before deduplication. Aliases are intentionally selective. Search accepts either language and returns all matching entries, so ambiguous synonyms stay visible.

## Repeat a refresh

Run these commands from the repository root with the locked dependencies and Node 22. The live capture is a maintenance command. Opening the catalog or typing a search uses local data.

1. Run `node_modules/.bin/tsx scripts/breed-catalog/import.ts capture > candidate.json`. Save the candidate outside tracked product files while reviewing it. An already saved SPARQL JSON response can be projected with `node_modules/.bin/tsx scripts/breed-catalog/import.ts project response.json`.
2. Compare the complete candidate against `scripts/breed-catalog/wikidata.snapshot.json`. Review dropped or renamed Q IDs, duplicate catalog numbers, unexpected entries, and label changes. Update the Hebrew overlay for new gaps and record review decisions by Q ID. Keep missing or ambiguous labels visible in review. The generator refuses missing Hebrew labels, stale draft rows, invalid data and removal of an existing ID.
3. Replace the input snapshot and bump `version` in `scripts/breed-catalog/import.ts`. Keep the previous generated file in place while running `node_modules/.bin/tsx scripts/breed-catalog/import.ts write` so the generator can compare it before replacing it atomically. If capture, validation or generation fails, keep the previous committed catalog. Review corrections as a new version.
4. Run `node_modules/.bin/tsx scripts/breed-catalog/import.ts check` and `npm test -- --runInBand source.test breedCatalog`. The offline consumer helper rejects missing or invalid candidates, stale versions and updates that drop IDs from the last valid catalog. With no prior valid expanded catalog it can use the original seed. The active profile picker is a separate change.

## Image coverage

All 306 entries use a placeholder. No breed photo was individually cleared or bundled. Wikidata’s structured-data license does not cover linked image files. The Dog API response’s image attribution fields are leads for review, and its service terms say that the author’s image license applies.

Before bundling a photo, open its original file page and verify the named author, source, exact license and whether it allows commercial display, caching, redistribution and the intended thumbnail derivative. Record any required share-alike terms and changes, then put the attribution next to the image wherever it is displayed. If any link or permission remains uncertain, keep the local HEA placeholder. [Commons reuse guidance](https://commons.wikimedia.org/wiki/Commons:Reusing_content_outside_Wikimedia)
