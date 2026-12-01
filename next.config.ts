import type { NextConfig } from "next";

/**
 * AEGIS build config.
 * - The Velocity SDK is Node-only (litesvm, yellowstone gRPC, ws…): it is never
 *   bundled for the browser. It runs inside API routes and stays external there.
 * - The pm-AMM SDK runs in the browser (burner + wallet-adapter signing), so its
 *   Node built-in imports get browser fallbacks.
 */
const browserFallbacks = {
  fs: { browser: "./src/lib/shims/empty.ts" },
  path: { browser: "./src/lib/shims/empty.ts" },
  os: { browser: "./src/lib/shims/empty.ts" },
  net: { browser: "./src/lib/shims/empty.ts" },
  tls: { browser: "./src/lib/shims/empty.ts" },
  crypto: { browser: "./src/lib/shims/empty.ts" },
  child_process: { browser: "./src/lib/shims/empty.ts" },
};

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  reactStrictMode: true,
  transpilePackages: ["@pm-amm/sdk"],
  serverExternalPackages: ["@velocity-exchange/sdk", "litesvm", "@triton-one/yellowstone-grpc", "helius-laserstream"],
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
    resolveAlias: browserFallbacks,
  },
  webpack: (config, { isServer }) => {
    if (!isServer) {
      config.resolve = config.resolve ?? {};
      config.resolve.fallback = {
        ...(config.resolve.fallback ?? {}),
        fs: false,
        path: false,
        os: false,
        net: false,
        tls: false,
        crypto: false,
        child_process: false,
      };
    }
    return config;
  },
};

export default nextConfig;
