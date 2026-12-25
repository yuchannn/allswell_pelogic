import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // The wall is a full-screen display with something to read in every corner, also while developing.
  devIndicators: false,
  images: {
    // The wall shows screen-sized renditions of the uploaded JPEGs, made on demand by the
    // image optimizer. Uploaded photos are the only thing it is allowed to resize.
    localPatterns: [{ pathname: "/api/photos/*/image", search: "" }],
    // Renditions are small; keep their cache from competing with the photos for disk space.
    maximumDiskCacheSize: 1_000_000_000,
  },
};

export default nextConfig;
