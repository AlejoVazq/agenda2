import type { Metadata } from "next";
import QRCode from "qrcode";
import { cx, EncabezadoPagina } from "@/components/ui";
import { estiloTema } from "@/lib/apariencia";
import { requerirPanel } from "@/lib/auth";
import { env } from "@/lib/env";
import { urlLogo, versionLogo } from "@/lib/logo";
import { MARCA } from "@/lib/marca";
import { BotonImprimir } from "./imprimir";

export const metadata: Metadata = { title: "Cartel para el local" };

// El margen de la hoja se anula solo acá: el resto del panel se imprime como siempre.
const ESTILO_IMPRESION = "@page { size: A4; margin: 0 } @media print { html, body { background: #fff } }";

export default async function PaginaCartel() {
  const { negocio } = await requerirPanel();
  const link = `${env.siteUrl}/n/${negocio.slug}`;
  const logo = urlLogo(negocio.slug, await versionLogo(negocio.id));
  const qr = await QRCode.toString(link, { type: "svg", margin: 0, errorCorrectionLevel: "M" });
  const tema = estiloTema(negocio.color);
  const largo = negocio.nombre.length;

  return (
    <div className="space-y-6">
      <style>{ESTILO_IMPRESION}</style>
      <div className="print:hidden">
        <EncabezadoPagina
          titulo="Cartel para el local"
          descripcion="Imprimilo y pegalo donde tus clientes lo vean."
          acciones={<BotonImprimir />}
        />
      </div>

      {/* Las medidas van en cqw (1 % del ancho de la hoja): así la vista previa y el papel salen iguales.
          Nada depende de los fondos, porque muchas impresoras no los imprimen. El alto impreso es
          1 mm menor que A4 para que el redondeo no saque una segunda hoja en blanco. */}
      <div
        className={cx(
          "mx-auto aspect-[210/297] w-full max-w-md overflow-hidden bg-white text-center text-tinta shadow-flotante [container-type:inline-size]",
          "print:aspect-auto print:h-[296mm] print:w-[210mm] print:max-w-none print:shadow-none",
          "[-webkit-print-color-adjust:exact] [print-color-adjust:exact]",
          tema && "tema-negocio",
        )}
        style={tema}
      >
        <div className="flex h-full flex-col items-center justify-between border-t-[3cqw] border-marca-700 px-[7cqw] py-[5cqw]">
          <div className="flex w-full flex-col items-center gap-[2cqw]">
            {logo ? (
              // eslint-disable-next-line @next/next/no-img-element -- imagen propia, ya chica (≤512 px)
              <img src={logo} alt="" className="size-[14cqw] object-contain" />
            ) : (
              <span
                className="grid size-[14cqw] place-items-center rounded-full border-[0.8cqw] border-marca-700 font-display text-[7cqw] font-bold text-marca-700"
                aria-hidden
              >
                {negocio.nombre.trim().charAt(0).toUpperCase()}
              </span>
            )}
            <p
              className={cx(
                "w-full text-balance font-display font-extrabold leading-[1.1] [overflow-wrap:anywhere]",
                largo <= 22 ? "text-[9cqw]" : largo <= 45 ? "text-[7cqw]" : "text-[5.5cqw]",
              )}
            >
              {negocio.nombre}
            </p>
          </div>

          <h2 className="text-balance text-[6cqw] font-bold leading-[1.15] text-marca-700">
            Reservá tu turno desde el celular
          </h2>

          <div
            role="img"
            aria-label={`Código QR para reservar en ${link}`}
            className="w-[50cqw] shrink-0 rounded-[3cqw] border-[0.6cqw] border-marca-700 bg-white p-[4.5cqw] [&_svg]:block [&_svg]:w-full"
            dangerouslySetInnerHTML={{ __html: qr }}
          />

          <ol className="space-y-[1cqw] text-[3.6cqw] font-medium leading-snug">
            <li>1. Apuntá la cámara de tu celular al código.</li>
            <li>2. Elegí el día y la hora, y listo.</li>
          </ol>

          <div className="w-full space-y-[2cqw]">
            <p className="text-[3.8cqw] font-bold leading-snug [overflow-wrap:anywhere]">
              {link.replace(/^https?:\/\//, "")}
            </p>
            <p className="text-[2.4cqw] text-zinc-600">Turnos online con {MARCA.nombre}</p>
          </div>
        </div>
      </div>
    </div>
  );
}
