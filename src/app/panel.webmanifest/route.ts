import type { MetadataRoute } from "next";
import { MARCA } from "@/lib/marca";

// No es `app/manifest.ts` porque ese se ofrece en todas las páginas, y este abre el panel:
// solo lo declaran los layouts del panel y del login.
export function GET() {
  const manifiesto: MetadataRoute.Manifest = {
    name: `${MARCA.nombre} · Panel`,
    short_name: MARCA.nombre,
    description: MARCA.descripcion,
    start_url: "/panel",
    display: "standalone",
    background_color: "#f3eee4",
    theme_color: "#1f4d3a",
    lang: "es-AR",
    icons: [
      { src: "/icon.svg", sizes: "any", type: "image/svg+xml" },
      { src: "/iconos/192.png", sizes: "192x192", type: "image/png" },
      { src: "/iconos/512.png", sizes: "512x512", type: "image/png" },
      { src: "/iconos/maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
  return Response.json(manifiesto, { headers: { "Content-Type": "application/manifest+json" } });
}
