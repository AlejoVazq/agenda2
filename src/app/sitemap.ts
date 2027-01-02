import type { MetadataRoute } from "next";
import { connection } from "next/server";
import { comoServidor, sql } from "@/lib/db";
import { env } from "@/lib/env";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  // Sin esto la lista de negocios quedaría fija desde la compilación.
  await connection();
  const fijas = ["", "/terminos", "/privacidad"].map((ruta) => ({ url: `${env.siteUrl}${ruta}` }));
  try {
    const negocios = await comoServidor((tx) =>
      tx.varios<{ slug: string }>(sql`
        select n.slug from public.negocios n
        where n.activo and plataforma.negocio_toma_reservas(n.id)
        order by n.slug`),
    );
    return [...fijas, ...negocios.map((n) => ({ url: `${env.siteUrl}/n/${n.slug}` }))];
  } catch (e) {
    console.error("[sitemap] negocios", e);
    return fijas;
  }
}
