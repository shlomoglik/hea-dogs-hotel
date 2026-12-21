import type { NextConfig } from 'next';
import { browserSettings } from './src/lib/firebase/target';

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // AGENTS.md is maintained with the repository.
  agentRules: false,
  compiler: { styledComponents: true },
  env: {
    NEXT_PUBLIC_HEA_STAGING_PHOTOS: '',
    NEXT_PUBLIC_HEA_STAGING_SIGN_IN_ORIGIN: '',
    ...browserSettings(process.env),
  },
};

export default nextConfig;
