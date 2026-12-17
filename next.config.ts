import type { NextConfig } from 'next';
import { browserSettings } from './src/lib/firebase/target';

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // AGENTS.md is maintained with the repository.
  agentRules: false,
  compiler: { styledComponents: true },
  env: browserSettings(process.env),
};

export default nextConfig;
