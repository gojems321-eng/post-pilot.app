/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  // Remote profile pictures come from Instagram's CDN.
  images: {
    remotePatterns: [{ protocol: "https", hostname: "**.cdninstagram.com" }],
  },
};

export default nextConfig;
