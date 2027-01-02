import { imagenIcono } from "../imagen";

// Los PNG que pide el manifest del panel.
const ICONOS: Record<string, { lado: number; escala?: number }> = {
  "192.png": { lado: 192 },
  "512.png": { lado: 512 },
  "maskable-512.png": { lado: 512, escala: 0.72 },
};

export const dynamic = "force-static";
export const dynamicParams = false;

export function generateStaticParams() {
  return Object.keys(ICONOS).map((archivo) => ({ archivo }));
}

export async function GET(_: Request, { params }: { params: Promise<{ archivo: string }> }) {
  const icono = ICONOS[(await params).archivo];
  if (!icono) return new Response(null, { status: 404 });
  return imagenIcono(icono.lado, icono.escala);
}
