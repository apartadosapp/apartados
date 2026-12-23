/** @type {import('next').NextConfig} */
const nextConfig = {
  async headers() {
    return [
      {
        // El service worker nunca debe quedar cacheado viejo: si un
        // despliegue lo cambia, el navegador tiene que verlo al momento.
        source: "/sw.js",
        headers: [
          {
            key: "Cache-Control",
            value: "no-cache, no-store, must-revalidate",
          },
          { key: "Service-Worker-Allowed", value: "/" },
        ],
      },
    ];
  },
};

export default nextConfig;
