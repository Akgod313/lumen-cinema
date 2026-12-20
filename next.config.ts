import type { NextConfig } from "next";
const config: NextConfig = {
  outputFileTracingRoot: process.cwd(),
  devIndicators: false,
  allowedDevOrigins: ["terminal.local"],
  outputFileTracingIncludes: { "/*": ["./drizzle/**/*.sql"] },
  poweredByHeader: false,
};
export default config;
