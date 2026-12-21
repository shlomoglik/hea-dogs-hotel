# Offline breed thumbnails

This release stores **74 breed photos and 232 placeholders across the 306 catalog entries**. The source files were checked on 20 December 2026. The release lives under `src/lib/boarding/data/breed-thumbnails`, outside the served public directory. The customer picker uses these local files with an adjacent attribution control and uses the HEA mark as its fallback.

| Result | Breeds |
| --- | ---: |
| Verified and packaged | 74 |
| License, authorship, custom credit or another reuse condition not cleared | 160 |
| Commons structured data does not corroborate the breed, or identifies a different catalog breed too | 70 |
| File metadata or original fails the supported format, size or availability checks | 1 |
| No Wikidata P18 image | 1 |

Wikidata returned P18 for 305 breeds, yielding 334 distinct candidate files across the complete list. A Wikidata image statement is a lead. The importer also requires a Commons MediaInfo depicts claim for the same Q ID and rejects conflicting catalog breed claims. I inspected the generated thumbnails for obvious non-photo or non-dog results. This review does not independently certify the pedigree or subtype of each photographed dog.

## License and attribution

The validator accepts clear own-work credits, an attributable author, the Commons file page, the current original URL and revision, and a consistent [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/legalcode), [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/legalcode), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/legalcode), [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0/legalcode) or [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/legalcode) record. These terms permit commercial copying and distribution, including caching and the resize. Attribution is required where the license calls for it. For BY-SA use the same license when distributing the thumbnail. Entries with restrictive licenses, unclear public-domain claims, extra permissions or unsupported custom attribution stay as placeholders. Wikidata's data license is separate from photo rights.

The bundled release contains 52 BY-SA 3.0, 15 BY-SA 4.0, 5 BY 4.0 and 2 BY 3.0 thumbnails. Each manifest row records the author as plain text, the exact license version by URL, the Commons source page, the original file URL and SHA-1, and the derivative filename, SHA-256 and changes. Original bytes were checked against Commons before resizing. The 74 WebP files total 716,334 bytes. Each fits within 240 × 240 and uses at most 17,478 bytes in this release. The pipeline strips metadata and does not retain the originals in the bundle.

The labelled information button next to each credited thumbnail reveals the author, links to the original and versioned license, and the full modification notice. The disclosure opens on hover, keyboard focus or tap. Tab from its button to the links, and press Escape to dismiss. The links and the breed selection are separate controls. Render all imported strings as text. Keep the license and credit with any redistributed files. Recheck flagged files before activating a release. If reuse rights change or a file is challenged, remove that asset from the view and review the release explicitly. Use `/hea.svg` when a verified local file cannot be read.

## Repeat and validate

Only the maintenance commands `capture` and `pack` make network calls. They send an identifying user agent, process requests serially with at least 1.1 seconds between requests, use `maxlag` for Commons metadata, and stop on HTTP or partial API errors. A one-off live probe used 14 batched `imageinfo` and 9 MediaInfo requests. The capture directory is for untrusted public responses in scratch.

```sh
node_modules/.bin/tsx scripts/breed-thumbnails/run.ts capture scratch/breed-photo-capture
node_modules/.bin/tsx scripts/breed-thumbnails/run.ts audit scratch/breed-photo-capture
node_modules/.bin/tsx scripts/breed-thumbnails/run.ts pack scratch/breed-photo-capture scratch/breed-photo-release
node_modules/.bin/tsx scripts/breed-thumbnails/run.ts check scratch/breed-photo-release
node scripts/breed-thumbnails/browser-assets.mjs
npm test -- --runInBand pipeline.test
```

`audit` requires a completed capture. `pack` verifies each original checksum, resizes with the locked Sharp version and stages the entire release before promoting its manifest pointer. A failed refresh leaves the last verified pointer and assets in place. An update that silently drops an existing image is rejected. When a verified prior release has unchanged provenance and cached bytes, `repack CAPTURE_DIR NEW_RELEASE_DIR VERIFIED_RELEASE_DIR` reuses those bytes offline. The committed release was repacked after excluding one file with custom attribution. `check` validates catalog coverage and every local asset checksum without external requests.

References [Wikidata image property](https://www.wikidata.org/wiki/Property:P18) · [MediaWiki imageinfo](https://www.mediawiki.org/wiki/API:Imageinfo) · [Commons reuse guidance](https://commons.wikimedia.org/wiki/Commons:Reusing_content_outside_Wikimedia) · [API etiquette](https://www.mediawiki.org/wiki/API:Etiquette)

Run the browser asset generator from the checkout after validating and promoting a release. Commit the generated index with the release. It creates static imports of the verified images, so browser requests go to the application origin and no image bytes are duplicated in the repository.
