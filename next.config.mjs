/** @type {import('next').NextConfig} */
const config = {
  poweredByHeader: false,
  devIndicators: false,
  // The room only uses its own static assets, not a remote image proxy.
  images: { unoptimized: true },
};
export default config;
