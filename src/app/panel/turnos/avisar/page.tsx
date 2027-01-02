import type { Metadata } from "next";
import Link from "next/link";
import { cx, EncabezadoPagina, Vacio } from "@/components/ui";
import { requerirPanel } from "@/lib/auth";
import { comoUsuario, sql } from "@/lib/db";
import { env } from "@/lib/env";
import { fechaLocalISO, formatFechaCorta, formatFechaISO, formatHora, localADate, sumarDias } from "@/lib/fechas";
import { mensajeRecordatorio } from "@/lib/mensajes";
import { linkWhatsApp } from "@/lib/whatsapp";
import { FilaAviso } from "./avisar";

export const metadata: Metadata = { title: "Avisar turnos" };

type TurnoAAvisar = {
  id: string;
  inicio: string;
  nombre: string;
  telefono: string | null;
  servicio: string;
  profesional: string;
  color: string;
  token: string;
  aviso_wa_at: string | null;
  mail_enviado: boolean;
};

export default async function PaginaAvisar({ searchParams }: PageProps<"/panel/turnos/avisar">) {
  const { dia: pedido } = await searchParams;
  const { negocio, userId } = await requerirPanel();
  const tz = negocio.zona_horaria;
  const hoy = fechaLocalISO(new Date(), tz);
  const manana = sumarDias(hoy, 1);

  // Los de una semana, de hoy en adelante. RLS: cada uno ve los de su agenda.
  const turnos = await comoUsuario(userId, (tx) =>
    tx.varios<TurnoAAvisar>(sql`
      select t.id, t.inicio, coalesce(t.nombre_reserva, c.nombre, 'Cliente') as nombre,
             coalesce(t.telefono_reserva, c.telefono) as telefono, s.nombre as servicio,
             p.nombre as profesional, p.color, t.token_cancelacion as token, t.aviso_wa_at,
             t.recordatorio_enviado_at is not null as mail_enviado
      from public.turnos t
      join public.servicios s on s.id = t.servicio_id
      join public.profesionales p on p.id = t.profesional_id
      left join public.clientes c on c.id = t.cliente_id
      where t.negocio_id = ${negocio.id}
        and t.inicio > now() and t.inicio < ${localADate(sumarDias(hoy, 8), "00:00", tz).toISOString()}
        and t.estado in ('pendiente', 'confirmado')
        and t.pago_estado is distinct from 'pendiente'
      order by t.inicio`),
  );

  const porDia = new Map<string, TurnoAAvisar[]>();
  for (const t of turnos) {
    const d = fechaLocalISO(t.inicio, tz);
    porDia.set(d, [...(porDia.get(d) ?? []), t]);
  }
  // Por defecto, mañana; si mañana no hay turnos (domingo, feriado), el primer día con turnos.
  const dias = [...porDia.keys()];
  const dia =
    typeof pedido === "string" && porDia.has(pedido)
      ? pedido
      : porDia.has(manana)
        ? manana
        : (dias.find((d) => d > hoy) ?? dias[0]);
  const lista = dia ? porDia.get(dia)! : [];
  const nombreDia = (d: string) =>
    d === hoy ? "Hoy" : d === manana ? "Mañana" : formatFechaISO(d, { weekday: "long", day: "numeric" });

  return (
    <div className="max-w-2xl">
      <EncabezadoPagina
        titulo="Avisar turnos"
        descripcion="“Avisar” abre WhatsApp con el recordatorio ya escrito: solo tenés que enviarlo."
        volver={{ href: "/panel/turnos", texto: "Turnos" }}
      />

      {dias.length === 0 ? (
        <Vacio titulo="No hay turnos en los próximos 7 días" />
      ) : (
        <>
          <nav className="mb-5 flex flex-wrap gap-2" aria-label="Día">
            {dias.map((d) => {
              const faltan = porDia.get(d)!.filter((t) => !t.aviso_wa_at).length;
              return (
                <Link
                  key={d}
                  href={`/panel/turnos/avisar?dia=${d}`}
                  aria-current={d === dia ? "page" : undefined}
                  className={cx(
                    "rounded-full border px-3.5 py-1.5 text-sm font-semibold transition-colors first-letter:uppercase",
                    d === dia
                      ? "border-marca-700 bg-marca-700 text-white"
                      : "border-zinc-200 bg-white text-zinc-700 hover:border-marca-300",
                  )}
                >
                  {nombreDia(d)} {faltan ? `(${faltan})` : "✓"}
                </Link>
              );
            })}
          </nav>
          <ul className="divide-y divide-zinc-100 overflow-hidden rounded-3xl border border-zinc-200/80 bg-white shadow-suave">
            {lista.map((t) => (
              <FilaAviso
                key={t.id}
                turno={{
                  id: t.id,
                  hora: formatHora(t.inicio, tz),
                  nombre: t.nombre,
                  detalle: `${t.servicio} · ${t.profesional}`,
                  color: t.color,
                  avisado: t.aviso_wa_at ? cuandoSeAviso(t.aviso_wa_at, hoy, tz) : null,
                  mailEnviado: t.mail_enviado,
                  whatsapp: t.telefono
                    ? linkWhatsApp(
                        t.telefono,
                        mensajeRecordatorio({
                          cliente: t.nombre,
                          servicio: t.servicio,
                          inicio: t.inicio,
                          link: `${env.siteUrl}/t/${t.token}`,
                          negocio,
                        }),
                      )
                    : null,
                }}
              />
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

/** "a las 14:32" si fue hoy; si no, el día. */
function cuandoSeAviso(iso: string, hoy: string, tz: string) {
  return fechaLocalISO(iso, tz) === hoy ? `a las ${formatHora(iso, tz)}` : `el ${formatFechaCorta(iso, tz)}`;
}
