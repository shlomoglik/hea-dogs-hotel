import { readFileSync } from 'node:fs';
import { syntheticWorkbook } from './fixture';
import { plan } from './plan';

// No Firebase dependency, remote access, file output, target selector or apply flag.
try {
  const args = process.argv.slice(2);
  if (args.length > 1 || (args.length === 1 && args[0] !== '--stdin'))
    throw new Error('usage');
  const source = args.length
    ? JSON.parse(readFileSync(0, 'utf8'))
    : syntheticWorkbook();
  const { report } = plan(source);
  console.log(
    JSON.stringify(
      { mode: 'dry-run', fixture: !args.length, writes: 0, ...report },
      null,
      2,
    ),
  );
  if (args.length && report.total.exception) process.exitCode = 2;
} catch {
  console.error(
    'Dry run stopped. Check the input contract and arguments. No writes.',
  );
  process.exitCode = 1;
}
