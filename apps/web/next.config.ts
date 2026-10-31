import path from 'node:path';
import type { NextConfig } from 'next';

const config: NextConfig = {
  output: 'standalone',
  reactStrictMode: true,
  poweredByHeader: false,
  transpilePackages: ['@namma/core'],
  // Monorepo: trace and bundle from the repository root.
  turbopack: { root: path.join(import.meta.dirname, '../..') },
  outputFileTracingRoot: path.join(import.meta.dirname, '../..'),
  async headers() {
    return [
      {
        // Scene, floor plan and nav grid names carry a content hash, so they never change.
        source: '/spaces/:id/:file((?:scene|plan|floorplan|nav)\\.[0-9a-f]+\\.(?:glb|png|webp|json))',
        headers: [{ key: 'Cache-Control', value: 'public, max-age=31536000, immutable' }],
      },
      {
        source: '/spaces/:path*/manifest.json',
        headers: [{ key: 'Cache-Control', value: 'public, max-age=60, stale-while-revalidate=600' }],
      },
      {
        source: '/:path*',
        headers: [
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
        ],
      },
    ];
  },
};

export default config;
