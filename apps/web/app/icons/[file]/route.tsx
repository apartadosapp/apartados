import { ImageResponse } from "next/og";

// Iconos de la PWA generados al vuelo (sin binarios en el repo): el
// símbolo de Apartados —el mismo de app/icon.svg— sobre el crema de la
// marca. El manifest y el apple-touch-icon apuntan a estas rutas:
//   /icons/icon-192.png           192×192, propósito "any"
//   /icons/icon-512.png           512×512, propósito "any"
//   /icons/icon-maskable-512.png  512×512, con zona segura amplia
//   /icons/apple-touch-icon.png   180×180 para iOS
const SIZES: Record<string, { size: number; padding: number }> = {
  "icon-192.png": { size: 192, padding: 0.14 },
  "icon-512.png": { size: 512, padding: 0.14 },
  // Maskable: el sistema puede recortar en círculo o squircle, así que
  // el símbolo va dentro del 60% central para que nunca se corte.
  "icon-maskable-512.png": { size: 512, padding: 0.2 },
  "apple-touch-icon.png": { size: 180, padding: 0.14 },
};

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ file: string }> },
) {
  const { file } = await params;
  const spec = SIZES[file];
  if (!spec) {
    return new Response("Icono no encontrado", { status: 404 });
  }
  const { size, padding } = spec;
  const inner = Math.round(size * (1 - padding * 2));

  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          backgroundColor: "#f8f7f2",
        }}
      >
        <svg width={inner} height={inner} viewBox="0 0 256 256">
          <path
            d="M78.2222 70.8572H230.603C244.629 70.8572 256 82.2277 256 96.254V197.841C256 211.868 244.629 223.238 230.603 223.238L78.2222 70.8572Z"
            fill="#d56b32"
            fillOpacity="0.74"
          />
          <path
            d="M0 159.746V58.1588C0 44.1325 11.3706 32.762 25.3969 32.762L177.778 185.143H25.3969C11.3706 185.143 0 173.772 0 159.746Z"
            fill="#d57032"
          />
        </svg>
      </div>
    ),
    {
      width: size,
      height: size,
      headers: {
        // El diseño no cambia entre despliegues; caché larga pero con
        // revalidación para no quedarse pegado si algún día cambia.
        "Cache-Control": "public, max-age=86400, stale-while-revalidate=604800",
      },
    },
  );
}
