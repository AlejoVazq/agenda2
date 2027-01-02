import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Aviso, BotonLink, Insignia, Logo } from "@/components/ui";
import { BotonCopiar } from "@/components/copiar";
import { env } from "@/lib/env";
import { procesarPagoYAvisar } from "@/lib/eventos";
import { fechaLocalISO, formatFechaHora, formatFechaLarga, formatHora, formatPrecio } from "@/lib/fechas";
import { getTurnoPublico, linkWhatsApp } from "@/lib/publico";
import { rutaReservarDeNuevo } from "@/lib/rutas";
import { comoServidor, sql } from "@/lib/db";
import { ESTADOS_TURNO } from "@/lib/tipos";
import { CambiarTurno } from "./cambiar";
import { CancelarTurno } from "./cancelar";
import { PagarSena } from "./pagar";
import { Opinar } from "./opinar";
import { Recomendados } from "./recomendados";
import { resenaDeTurno } from "@/lib/resenas";

// El token del link es secreto: no indexar ni filtrarlo como referrer.
export const metadata: Metadata = {
  title: "Tu turno",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

function fechaGoogle(iso: string) {
  return new Date(iso).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
}

/**
 * Vuelta desde Mercado Pago: verifica el pago contra la API (no se confía en los
 * parámetros de la URL) antes de mostrar el turno. El webhook hace lo mismo; lo
 * que llegue primero lo registra y el otro no repite nada.
 */
async function verificarVueltaDePago(token: string, pagoId: string) {
  if (!/^\d{1,20}$/.test(pagoId)) return;
  const data = await comoServidor((tx) =>
    tx.uno<{ id: string; negocio_id: string; pago_estado: string | null }>(sql`
      select id, negocio_id, pago_estado from public.turnos where token_cancelacion = ${token}`),
  );
  if (!data || (data.pago_estado !== "pendiente" && data.pago_estado !== "vencido")) return;
  await procesarPagoYAvisar(data.negocio_id, pagoId, data.id).catch((e) => console.error("[pago] vuelta", e));
}

export default async function PaginaTurno({ params, searchParams }: PageProps<"/t/[token]">) {
  const { token } = await params;
  const sp = await searchParams;
  const nueva = sp.nueva;
  const pagoId = typeof sp.payment_id === "string" ? sp.payment_id : typeof sp.collection_id === "string" ? sp.collection_id : null;
  const estadoVuelta = typeof sp.status === "string" ? sp.status : typeof sp.collection_status === "string" ? sp.collection_status : null;

  if (/^[0-9a-f]{64}$/.test(token) && pagoId && pagoId !== "null") await verificarVueltaDePago(token, pagoId);

  const turno = await getTurnoPublico(token);
  if (!turno) notFound();
  const opinion = await resenaDeTurno(token);

  const tz = turno.negocio.zona_horaria;
  const esperandoSena = turno.pago_estado === "pendiente" && turno.estado !== "cancelado";
  const senaVencida = turno.pago_estado === "vencido";
  const activo = (turno.estado === "pendiente" || turno.estado === "confirmado") && !senaVencida;
  const pasado = new Date(turno.inicio) < new Date();
  const link = `${env.siteUrl}/t/${token}`;
  const sena = formatPrecio(turno.sena_monto);
  const recienPagado = Boolean(pagoId) && turno.pago_estado === "aprobado";
  const loQuePuede = turno.puede_cambiar ? "cambiarlo o cancelarlo" : "cancelarlo";

  const googleCal = new URL("https://calendar.google.com/calendar/render");
  googleCal.searchParams.set("action", "TEMPLATE");
  googleCal.searchParams.set("text", `${turno.servicio} - ${turno.negocio.nombre}`);
  googleCal.searchParams.set("dates", `${fechaGoogle(turno.inicio)}/${fechaGoogle(turno.fin)}`);
  if (turno.negocio.direccion) googleCal.searchParams.set("location", turno.negocio.direccion);

  const colorEstado = { pendiente: "ambar", confirmado: "verde", cancelado: "rojo", completado: "gris", ausente: "rojo" } as const;
  const etiquetaEstado = esperandoSena
    ? "Falta la seña"
    : senaVencida && turno.estado !== "cancelado"
      ? "Liberado"
      : ESTADOS_TURNO[turno.estado];

  let encabezado: { titulo: string; texto: string; icono: "ok" | "reloj" } | null = null;
  if (esperandoSena) {
    encabezado = {
      titulo: "¡Ya casi!",
      texto: `Pagá la seña para confirmar tu turno. Te lo guardamos hasta las ${formatHora(turno.pago_vence_at!, tz)} h.`,
      icono: "reloj",
    };
  } else if ((nueva || recienPagado) && activo) {
    encabezado =
      turno.estado === "pendiente"
        ? { titulo: "¡Reserva recibida!", texto: "El negocio la tiene que confirmar. Te avisarán por teléfono o mail.", icono: "ok" }
        : { titulo: "¡Turno reservado!", texto: `Te esperamos, ${turno.cliente.split(" ")[0]}.`, icono: "ok" };
  }

  return (
    <div className="relative min-h-dvh overflow-x-clip bg-fondo">
      <div className="pointer-events-none absolute inset-x-0 top-0 -z-0 h-80 overflow-hidden" aria-hidden>
        <div className="absolute -right-24 -top-32 size-96 rounded-full bg-marca-200/60 blur-3xl" />
        <div className="absolute -left-24 -top-16 size-80 rounded-full bg-acento-100/80 blur-3xl" />
      </div>
      <main className="relative mx-auto max-w-md px-4 pb-16 pt-10">
        {encabezado ? (
          <div className="mb-7 animate-aparecer text-center">
            <span
              className={
                encabezado.icono === "ok"
                  ? "mx-auto grid size-18 animate-sello place-items-center rounded-full bg-gradient-to-br from-emerald-400 to-emerald-600 text-white shadow-[0_12px_30px_-10px_rgb(5_150_105/0.7)] ring-8 ring-emerald-100/70"
                  : "mx-auto grid size-18 animate-sello place-items-center rounded-full bg-gradient-to-br from-amber-300 to-amber-500 text-white shadow-[0_12px_30px_-10px_rgb(217_119_6/0.6)] ring-8 ring-amber-100/70"
              }
              aria-hidden
            >
              {encabezado.icono === "ok" ? (
                <svg viewBox="0 0 24 24" fill="none" className="size-9">
                  <path
                    d="m5 12 5 5L20 7"
                    pathLength={1}
                    strokeDasharray={1}
                    className="animate-trazo"
                    stroke="currentColor"
                    strokeWidth="2.6"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              ) : (
                <svg viewBox="0 0 24 24" fill="none" className="size-8">
                  <circle cx="12" cy="12" r="9" stroke="currentColor" strokeWidth="2" />
                  <path d="M12 7v5l3 2" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
                </svg>
              )}
            </span>
            <h1 className="mt-5 font-display text-3xl font-bold tracking-tight">{encabezado.titulo}</h1>
            <p className="mt-1.5 text-zinc-600">{encabezado.texto}</p>
          </div>
        ) : (
          <h1 className="mb-7 text-center font-display text-3xl font-bold tracking-tight">Tu turno</h1>
        )}

        {esperandoSena && estadoVuelta && estadoVuelta !== "approved" && estadoVuelta !== "null" ? (
          <Aviso tipo="error" className="mb-4">
            El pago no se aprobó. Podés intentarlo de nuevo con otro medio de pago.
          </Aviso>
        ) : null}

        {esperandoSena && !pasado ? (
          <div className="mb-4">
            <PagarSena token={token} monto={sena ?? ""} />
          </div>
        ) : null}

        <div className="animate-aparecer overflow-hidden rounded-[2rem] bg-white shadow-flotante ring-1 ring-zinc-200/60 retraso-1">
          <div className="relative overflow-hidden bg-noche bg-[radial-gradient(ellipse_80%_100%_at_100%_0%,rgb(79_146_114/0.6),transparent)] px-5 pb-6 pt-5 text-white">
            <div className="fondo-grano pointer-events-none absolute inset-0 opacity-60" aria-hidden />
            <div className="relative flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-xs font-semibold uppercase tracking-[0.14em] text-acento-300">{turno.negocio.nombre}</p>
                <p className="mt-1 font-display text-2xl font-bold leading-tight">{turno.servicio}</p>
              </div>
              <Insignia color={esperandoSena ? "ambar" : senaVencida ? "rojo" : colorEstado[turno.estado]}>{etiquetaEstado}</Insignia>
            </div>
            <div className="relative mt-5 flex items-end gap-4">
              <p className="font-display text-5xl font-bold tabular-nums leading-none">{formatHora(turno.inicio, tz)}</p>
              <p className="pb-1 text-sm text-white/70 first-letter:uppercase">{formatFechaLarga(turno.inicio, tz)}</p>
            </div>
          </div>

          {/* Troquelado de ticket */}
          <div className="relative h-0" aria-hidden>
            <span className="absolute -left-3 -top-3 size-6 rounded-full bg-fondo" />
            <span className="absolute -right-3 -top-3 size-6 rounded-full bg-fondo" />
          </div>

          <div className="px-5 pb-5">
          <dl className="mt-5 divide-y divide-dashed divide-zinc-200 text-sm">
            <Fila titulo="Horario">
              {formatHora(turno.inicio, tz)} a {formatHora(turno.fin, tz)} h
            </Fila>
            <Fila titulo="Con">{turno.profesional}</Fila>
            {turno.precio !== null ? <Fila titulo="Precio">{formatPrecio(turno.precio)}</Fila> : null}
            {sena ? (
              <Fila titulo="Seña">
                {sena}{" "}
                {turno.pago_estado === "aprobado" ? (
                  <span className="font-medium text-emerald-700">· pagada</span>
                ) : turno.pago_estado === "pendiente" ? (
                  <span className="font-medium text-amber-700">· pendiente</span>
                ) : null}
              </Fila>
            ) : null}
            {turno.negocio.direccion ? (
              <Fila titulo="Dónde">
                <a
                  href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(turno.negocio.direccion)}`}
                  target="_blank"
                  className="text-marca-700 hover:underline"
                >
                  {turno.negocio.direccion}
                </a>
              </Fila>
            ) : null}
          </dl>

          {activo && !pasado && !esperandoSena ? (
            <div className="mt-6 grid gap-2 sm:grid-cols-2">
              <a
                href={googleCal.toString()}
                target="_blank"
                className="inline-flex h-11 items-center justify-center rounded-xl border border-zinc-200 bg-white text-sm font-semibold shadow-suave transition hover:border-marca-300 hover:bg-marca-50/60"
              >
                Google Calendar
              </a>
              <a
                href={`/t/${token}/ics`}
                className="inline-flex h-11 items-center justify-center rounded-xl border border-zinc-200 bg-white text-sm font-semibold shadow-suave transition hover:border-marca-300 hover:bg-marca-50/60"
              >
                Apple / Outlook
              </a>
              {turno.negocio.telefono ? (
                <a
                  href={linkWhatsApp(
                    turno.negocio.telefono,
                    `Hola! Tengo un turno el ${formatFechaHora(turno.inicio, tz)} (${turno.servicio}).`,
                  )}
                  target="_blank"
                  className="inline-flex h-11 items-center justify-center rounded-xl border border-zinc-200 bg-white text-sm font-semibold shadow-suave transition hover:border-marca-300 hover:bg-marca-50/60 sm:col-span-2"
                >
                  Escribirle al negocio
                </a>
              ) : null}
            </div>
          ) : null}
          </div>
        </div>

        {nueva && activo && !pasado && !esperandoSena ? <Recomendados slug={turno.negocio.slug} token={token} /> : null}

        {!activo || pasado ? (
          <BotonLink
            href={rutaReservarDeNuevo(turno.negocio.slug, turno.servicio_id, turno.profesional_id)}
            variante={opinion.puede && !opinion.resena ? "secundario" : "primario"}
            className="mt-4 w-full"
          >
            Volver a reservar
          </BotonLink>
        ) : null}

        {opinion.puede || opinion.resena ? (
          <Opinar token={token} negocio={turno.negocio.nombre} profesional={turno.profesional} datos={opinion} />
        ) : null}

        {senaVencida ? (
          <Aviso tipo="alerta" className="mt-6">
            Se venció el plazo para pagar la seña y el horario se liberó. Podés reservar otro turno cuando quieras.
          </Aviso>
        ) : null}

        {turno.pago_estado === "reembolsar" ? (
          <Aviso tipo="alerta" className="mt-6">
            <p className="font-semibold">Recibimos tu pago, pero el turno ya no está disponible.</p>
            <p className="mt-0.5">
              {turno.negocio.nombre} se va a comunicar con vos para devolverte la seña
              {turno.negocio.telefono ? " o podés escribirle directamente" : ""}.
            </p>
            {turno.negocio.telefono ? (
              <a
                href={linkWhatsApp(turno.negocio.telefono, `Hola! Pagué una seña para el ${formatFechaHora(turno.inicio, tz)} pero el turno no quedó confirmado.`)}
                target="_blank"
                className="mt-2 inline-block font-semibold underline"
              >
                Escribir por WhatsApp
              </a>
            ) : null}
          </Aviso>
        ) : null}

        {turno.estado === "cancelado" && turno.cancelado_por === "negocio" ? (
          <Aviso tipo="alerta" className="mt-6">
            El negocio canceló este turno.
            {turno.pago_estado === "aprobado" ? " Comunicate con ellos por la devolución de la seña." : ""}
          </Aviso>
        ) : null}

        {activo && !pasado ? (
          <div className="mt-6 space-y-4">
            <Aviso tipo="info">
              <p className="font-semibold">Guardá este link</p>
              <p className="mt-0.5">Con él podés ver, cambiar o cancelar tu turno, sin crear una cuenta.</p>
              <div className="mt-2">
                <BotonCopiar texto={link} />
              </div>
            </Aviso>

            <div className="space-y-2">
              {/* Siempre en la página: después de un cambio muestra el resultado, aunque ya no se pueda otro. */}
              <CambiarTurno
                token={token}
                puede={turno.puede_cambiar}
                inicio={turno.inicio}
                tz={tz}
                hoy={fechaLocalISO(new Date(), tz)}
                horizonte={Math.min(turno.anticipacion_max_dias + 1, 92)}
                telefono={turno.negocio.telefono}
                negocio={turno.negocio.nombre}
                confirmaAMano={turno.confirma_a_mano}
                cancelacionMinHoras={turno.cancelacion_min_horas}
              />
              {turno.puede_cancelar ? (
                <>
                  <CancelarTurno token={token} />
                  <p className="text-center text-xs text-zinc-500">
                    {turno.por_arrepentimiento
                      ? `Como recién reservaste, podés ${loQuePuede} online hasta las ${formatHora(turno.cancelable_hasta, tz)} (15 minutos).`
                      : turno.cancelacion_min_horas > 0
                        ? `Podés ${loQuePuede} online hasta el ${formatFechaHora(turno.cancelable_hasta, tz)}.`
                        : `Podés ${loQuePuede} online hasta el momento del turno.`}
                    {turno.puede_cambiar || esperandoSena ? "" : ` Para cambiar el día o la hora, escribile a ${turno.negocio.nombre}.`}
                    {turno.pago_estado === "aprobado" ? " Si lo cancelás, la devolución de la seña la coordinás con el negocio." : ""}
                  </p>
                </>
              ) : (
                <Aviso tipo="alerta">
                  Ya pasó el plazo para cambiar o cancelar online
                  {turno.cancelacion_min_horas > 0 ? ` (${turno.cancelacion_min_horas} h antes)` : ""}. Si no podés venir, avisale
                  al negocio.
                </Aviso>
              )}
            </div>
          </div>
        ) : null}

        <div className="mt-8 text-center">
          <BotonLink href={`/n/${turno.negocio.slug}`} variante="fantasma">
            Ir a {turno.negocio.nombre}
          </BotonLink>
        </div>
        <footer className="mt-10 flex justify-center">
          <Link href="/" className="inline-flex items-center gap-2 rounded-full px-3 py-1.5 text-xs text-zinc-500 transition hover:bg-white hover:text-tinta">
            Turnos online con <Logo className="origin-left scale-[0.8]" />
          </Link>
        </footer>
      </main>
    </div>
  );
}

function Fila({ titulo, children }: { titulo: string; children: React.ReactNode }) {
  return (
    <div className="flex justify-between gap-4 py-3">
      <dt className="text-zinc-500">{titulo}</dt>
      <dd className="text-right font-semibold">{children}</dd>
    </div>
  );
}
