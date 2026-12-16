/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  // AGENTS.md is maintained with the repository.
  agentRules: false,
  compiler: { styledComponents: true },
};

module.exports = nextConfig;
