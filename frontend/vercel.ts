import type { VercelConfig } from "@vercel/config/v1";

const origin = process.env.URBANTWIN_API_ORIGIN;
if (!origin || !/^https:\/\/[a-z0-9-]+\.onrender\.com$/.test(origin)) {
  throw new Error(
    "Set URBANTWIN_API_ORIGIN to the HTTPS Render service origin",
  );
}

export const config: VercelConfig = {
  framework: "vite",
  buildCommand: "npm run build",
  outputDirectory: "dist",
  rewrites: [
    { source: "/api/:path*", destination: origin + "/api/:path*" },
    { source: "/:path*", destination: "/index.html" },
  ],
};
