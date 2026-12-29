import { once } from 'node:events';
import {
  serveBrowserIssuer,
  type BrowserIssuerOptions,
} from './oidc-browser-issuer';

async function main() {
  const [options] = (await once(process, 'message')) as [BrowserIssuerOptions];
  const server = await serveBrowserIssuer(options);
  process.send?.({ ready: true });
  await once(process, 'disconnect');
  server.close();
}

void main().catch(() =>
  process.send?.({ ready: false }, () => process.exit(1)),
);
