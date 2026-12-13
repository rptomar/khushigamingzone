import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  eslint: {
    ignoreDuringBuilds: true,
  },
  typescript: {
    ignoreBuildErrors: false,
  },
  serverExternalPackages: [
    "@react-pdf/renderer",
    "@react-pdf/pdfkit",
    "@react-pdf/font",
    "@react-pdf/layout",
    "@react-pdf/render",
    "pdfkit",
  ],
  outputFileTracingIncludes: {
    "/api/**": [
      "./node_modules/.pnpm/pdfkit@*/node_modules/pdfkit/js/**",
      "./node_modules/.pnpm/@react-pdf+*/node_modules/@react-pdf/**",
      "./node_modules/pdfkit/js/**",
    ],
  },
};

export default nextConfig;
