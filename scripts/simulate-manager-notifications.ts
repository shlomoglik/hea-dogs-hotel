import { runManagerNotificationPass } from '../src/lib/api/managerNotifications';
import { assertIsolated } from '../tests/isolated';

async function simulate() {
  assertIsolated();
  const { checked, failures } = await runManagerNotificationPass();
  console.log(
    `Synthetic notifications checked ${checked}, failures ${failures}`,
  );
  if (failures) process.exitCode = 1;
}

simulate().catch(() => {
  console.error('Simulation requires the isolated demo emulators.');
  process.exitCode = 1;
});
