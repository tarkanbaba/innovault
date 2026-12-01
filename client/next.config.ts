import type { NextConfig } from "next";

const basePath = process.env.APP_BASE_PATH ?? "/innovault";
const apiOrigin = new URL(process.env.API_ORIGIN ?? "http://127.0.0.1:4100").origin;
if (basePath && !/^\/[a-z0-9-]+(?:\/[a-z0-9-]+)*$/.test(basePath)) {
  throw new Error("APP_BASE_PATH kanonik bir yol olmalı.");
}

const config: NextConfig = {
  output: process.env.KASA_STANDALONE === "1" ? "standalone" : undefined,
  basePath,
  distDir: process.env.KASA_LDAP_TEST_UI === "live" ? ".next-ldap-live" : process.env.KASA_LDAP_TEST_UI === "1" ? ".next-ldap" : ".next",
  typedRoutes: false,
  devIndicators: false,
  agentRules: false,
  env: { NEXT_PUBLIC_KASA_API_PATH: `${basePath}/api/v1` },
  async headers() {
    return [{ source: "/:path*", headers: [
      { key: "X-Content-Type-Options", value: "nosniff" },
      { key: "X-Frame-Options", value: "DENY" },
      { key: "Referrer-Policy", value: "same-origin" },
      { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
      { key: "Content-Security-Policy", value: "frame-ancestors 'none'; object-src 'none'; base-uri 'self'" },
    ] }];
  },
  async rewrites() {
    return {
      beforeFiles: [{ source: "/api/v1/:path*", destination: `${apiOrigin}${basePath}/api/v1/:path*` }],
      afterFiles: [],
      fallback: [],
    };
  },
};
export default config;
