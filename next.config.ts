import path from "path";
import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  turbopack: {
    root: path.join(__dirname),
  },
  async redirects() {
    return [
      {
        source: "/",
        has: [{ type: "host", value: "kilowattebanane.vercel.app" }],
        destination: "https://kilowattebanane.it/",
        permanent: true,
      },
      {
        source: "/:path*",
        has: [{ type: "host", value: "kilowattebanane.vercel.app" }],
        destination: "https://kilowattebanane.it/:path*",
        permanent: true,
      },
      {
        source: "/prezzi",
        destination: "/",
        permanent: true,
      },
      {
        source: "/prezzi/:path*",
        destination: "/",
        permanent: true,
      },
      {
        source: "/anno-luce",
        destination: "/stima-luce",
        permanent: true,
      },
      {
        source: "/anno-luce/accedi",
        destination: "/stima-luce/accedi",
        permanent: true,
      },
      {
        source: "/anno-luce/account",
        destination: "/stima-luce/account",
        permanent: true,
      },
      {
        source: "/anno-luce/profilo",
        destination: "/stima-luce/profilo",
        permanent: true,
      },
      {
        source: "/anno-luce/f/:path*",
        destination: "/stima-luce/f/:path*",
        permanent: true,
      },
      {
        source: "/anno-luce/p/:path*",
        destination: "/stima-luce/p/:path*",
        permanent: true,
      },
      {
        source: "/anno-luce/months/:path*",
        destination: "/stima-luce/months/:path*",
        permanent: true,
      },
      {
        source: "/anno-luce/landing-video-preview.jpg",
        destination: "/stima-luce/landing-video-preview.jpg",
        permanent: true,
      },
      {
        source: "/anno-luce/:id",
        destination: "/stima-luce/:id",
        permanent: true,
      },
    ];
  },
};

export default nextConfig;
