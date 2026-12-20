import { readFile, rename, unlink, writeFile } from 'node:fs/promises';
import { breedCatalogSchema } from '../../src/lib/boarding/breedCatalog';
import { compileCatalog, projectWikidata } from './source';

const version = 2;
const here = new URL('.', import.meta.url);
const output = new URL(
  '../../src/lib/boarding/data/breedCatalog.expanded.json',
  here,
);
const jsonRows = (rows: unknown[]) =>
  rows.map((row) => '  ' + JSON.stringify(row)).join(',\n');

async function main() {
  const [mode, importFile] = process.argv.slice(2);
  if (mode === 'capture' || mode === 'project') {
    let input: unknown;
    if (mode === 'project') {
      if (!importFile)
        throw new Error('Pass a local Wikidata SPARQL JSON response');
      input = JSON.parse(await readFile(importFile, 'utf8'));
    } else {
      const url = new URL('https://query.wikidata.org/sparql');
      url.searchParams.set(
        'query',
        await readFile(new URL('wikidata.rq', here), 'utf8'),
      );
      url.searchParams.set('format', 'json');
      const response = await fetch(url, {
        headers: {
          'User-Agent':
            'HEA-Dogs-Hotel-Catalog/1.0 (https://github.com/shlomoglik/hea-dogs-hotel)',
        },
        signal: AbortSignal.timeout(60_000),
        redirect: 'error',
      });
      if (!response.ok)
        throw new Error('Wikidata HTTP status ' + response.status);
      input = await response.json();
    }
    // Export only identifiers, registry numbers and bilingual names/aliases.
    // No output is written until the complete response has passed validation.
    process.stdout.write('[\n' + jsonRows(projectWikidata(input)) + '\n]\n');
    return;
  }

  if (mode !== 'check' && mode !== 'write')
    throw new Error('Expected capture, project, check or write');
  const [data, drafts] = await Promise.all([
    readFile(new URL('wikidata.snapshot.json', here), 'utf8'),
    readFile(new URL('hebrew-drafts.tsv', here), 'utf8'),
  ]);
  const catalog = compileCatalog(JSON.parse(data), drafts, version);
  const result =
    '{\n  "version": ' +
    catalog.version +
    ',\n  "breeds": [\n' +
    jsonRows(catalog.breeds)
      .split('\n')
      .map((line) => '  ' + line)
      .join('\n') +
    '\n  ]\n}\n';
  const last = await readFile(output, 'utf8').catch(
    (error: NodeJS.ErrnoException) => {
      if (error.code !== 'ENOENT') throw error;
      return undefined;
    },
  );
  if (mode === 'check') {
    if (last !== result)
      throw new Error('Generated catalog differs from the committed snapshot');
  } else if (last !== result) {
    if (last) {
      const previous = breedCatalogSchema.parse(JSON.parse(last));
      const ids = new Set(catalog.breeds.map(({ id }) => id));
      if (previous.breeds.some(({ id }) => !ids.has(id)))
        throw new Error(
          'The refresh removes existing IDs. Review upstream changes before replacing the last good file.',
        );
      if (previous.version >= version)
        throw new Error('A changed catalog must use a newer version.');
    }
    const temp = new URL(output.href + '.' + process.pid + '.tmp');
    await writeFile(temp, result, { flag: 'wx' });
    try {
      await rename(temp, output);
    } catch (error) {
      await unlink(temp);
      throw error;
    }
  }
  console.log(
    'Catalog v' + catalog.version + ': ' + catalog.breeds.length + ' entries',
  );
}

void main().catch((error: Error) => {
  process.stderr.write(error.message + '\n');
  process.exitCode = 1;
});
