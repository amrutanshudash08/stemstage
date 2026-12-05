import type { NextConfig } from "next";

// DESKTOP_BUILD=1 produces a static export (out/) for the Electron desktop app.
// Without it, this is a normal build (used by the Vercel deployment) — unchanged.
const desktop = process.env.DESKTOP_BUILD === "1";

const nextConfig: NextConfig = desktop
  ? { output: "export", images: { unoptimized: true }, trailingSlash: true }
  : {};

export default nextConfig;
