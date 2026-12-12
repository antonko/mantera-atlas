import type { NextConfig } from 'next';

const config: NextConfig = {
  allowedDevOrigins: ['127.0.0.1'],
  logging: {
    incomingRequests: {
      ignore: [/\/auth\/callback(?:[/?]|$)/, /\/api\/mcp(?:[/?]|$)/],
    },
  },
  output: 'standalone',
  experimental: {
    isrFlushToDisk: false,
  },
  agentRules: false,
  poweredByHeader: false,
};
export default config;
