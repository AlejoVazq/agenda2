import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { z } from "zod";
import { BotonAccion } from "@/components/boton-accion";
import { Aviso, EncabezadoPagina, Insignia, Tarjeta } from "@/components/ui";
import { requerirPanel } from "@/lib/auth";
import { comoUsuario, sql } from "@/lib/db";
import { SELECT_TURNO, type TurnoConDetalle } from "@/lib/datos-panel";
import { env } from "@/lib/env";
import { fechaLocalISO, formatFechaCorta, formatFechaLarga, formatHora, formatPrecio } from "@/lib/fechas";
import { mensajeRecordatorio } from "@/lib/mensajes";
import { linkWhatsApp } from "@/lib/whatsapp";
import { ESTADOS_PAGO, ESTADOS_TURNO, type EstadoPago } from "@/lib/tipos";
import { COLUMNAS_TURNO_FIJO, describirTurnoFijo, listarFechas, type TurnoFijo } from "@/lib/turnos-fijos";
import { terminarTurnoFijo } from "../../agenda/acciones";
import { marcarSenaDevuelta, marcarSenaPagada } from "../acciones";
import { EnlaceRecordatorio } from "../avisar/avisar";
import { AccionesEstado, FormularioNotas, FormularioReprogramar } from "../formularios";

export const metadata: Metadata = { title: "Turno" };

const COLOR = { pendiente: "ambar", confirmado: "verde", cancelado: "rojo", completado: "gris", ausente: "rojo" } as const;
const claseMensaje =
  "inline-flex h-9 items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 text-sm font-semibold text-emerald-800 hover:bg-emerald-100";

export default async function PaginaTurno({ params }: PageProps<"/panel/turnos/[id]">) {
  const { id } = await params;
  const { negocio, esDueno, userId } = await requerirPanel();
  if (!z.uuid().safeParse(id).success) notFound();

  // RLS: un empleado no puede leer turnos de otra agenda (devuelve vacío => 404).
  const t = await comoUsuario(userId, (tx) =>
    tx.uno<
      TurnoConDetalle & {
        cancelado_por: string | null;
        created_at: string;
        token_cancelacion: string;
        sena_monto: number | null;
        pago_estado: EstadoPago | null;
        pago_vence_at: string | null;
        google_event_id: string | null;
      }
    >(sql`
      select x.*, t.cancelado_por, t.created_at, t.token_cancelacion, t.sena_monto, t.pago_vence_at, t.google_event_id
      from (${SELECT_TURNO} where t.id = ${id}) x
      join public.turnos t on t.id = x.id`),
  );
  if (!t) notFound();
  const fijo = t.turno_fijo_id
    ? await comoUsuario(userId, (tx) =>
        tx.uno<TurnoFijo>(sql`
          select ${COLUMNAS_TURNO_FIJO} from public.turnos_fijos f
          where f.id = ${t.turno_fijo_id} and f.terminado_at is null`),
      )
    : null;
  const tz = negocio.zona_horaria;
  const activo = t.estado === "pendiente" || t.estado === "confirmado";
  const profesionales =
    esDueno && activo
      ? await comoUsuario(userId, (tx) =>
          tx.varios<{ id: string; nombre: string }>(sql`
            select id, nombre from public.profesionales
            where negocio_id = ${negocio.id} and (activo or id = ${t.profesional_id}) and public.ve_agenda(negocio_id, id)
            order by orden, nombre`),
        )
      : [];
  const futuro = new Date(t.fin) > new Date();
  const linkCliente = `${env.siteUrl}/t/${t.token_cancelacion}`;
  const nombreCliente = t.nombre_reserva ?? t.cliente?.nombre;
  const nombre = nombreCliente?.split(" ")[0] ?? "";
  const cuando = `${formatFechaLarga(t.inicio, tz)} a las ${formatHora(t.inicio, tz)} h`;
  const mensajes =
    t.cliente?.telefono && activo && futuro
      ? [
          t.pago_estado === "pendiente"
            ? {
                titulo: "Pedir la seña",
                texto: `Hola ${nombre}! Para confirmar tu turno de ${t.servicio?.nombre} el ${cuando} falta la seña de ${formatPrecio(t.sena_monto)}. Podés pagarla acá: ${linkCliente}`,
              }
            : {
                titulo: "Confirmar turno",
                texto: `Hola ${nombre}! Te confirmo tu turno de ${t.servicio?.nombre} el ${cuando} en ${negocio.nombre}. Podés verlo, cambiarlo o cancelarlo acá: ${linkCliente}`,
              },
          {
            titulo: "Recordatorio",
            texto: mensajeRecordatorio({
              cliente: nombreCliente ?? "",
              servicio: t.servicio?.nombre ?? "",
              inicio: t.inicio,
              link: linkCliente,
              negocio,
            }),
          },
          {
            titulo: "Avisar un cambio",
            texto: `Hola ${nombre}! Te escribo de ${negocio.nombre} por tu turno del ${cuando}. `,
          },
        ]
      : [];

  return (
    <div className="max-w-2xl space-y-6">
      <EncabezadoPagina
        titulo={nombreCliente ?? "Turno"}
        descripcion={
          <span className="inline-block first-letter:uppercase">
            {formatFechaLarga(t.inicio, tz)} · {formatHora(t.inicio, tz)} a {formatHora(t.fin, tz)} h
          </span>
        }
        volver={{ href: "/panel/turnos", texto: "Turnos" }}
      />

      <Tarjeta className="space-y-5">
        <div className="flex flex-wrap gap-2">
          <Insignia color={COLOR[t.estado]}>{ESTADOS_TURNO[t.estado]}</Insignia>
          <Insignia color={t.origen === "online" ? "violeta" : "gris"}>
            {t.origen === "online" ? "Reserva online" : "Cargado en el panel"}
          </Insignia>
          {t.estado === "cancelado" && t.cancelado_por ? (
            <Insignia>
              {t.cancelado_por === "cliente"
                ? "Canceló el cliente"
                : t.cancelado_por === "sistema"
                  ? "No se pagó la seña"
                  : "Canceló el negocio"}
            </Insignia>
          ) : null}
          {t.pago_estado ? (
            <Insignia color={t.pago_estado === "aprobado" ? "verde" : t.pago_estado === "pendiente" || t.pago_estado === "reembolsar" ? "ambar" : "gris"}>
              {ESTADOS_PAGO[t.pago_estado]}
              {t.sena_monto ? ` · ${formatPrecio(t.sena_monto)}` : ""}
            </Insignia>
          ) : null}
          {t.turno_fijo_id ? <Insignia color="gris">Turno fijo</Insignia> : null}
          {t.google_event_id ? <Insignia color="gris">En Google Calendar</Insignia> : null}
        </div>
        <dl className="grid gap-3 text-sm sm:grid-cols-2">
          <Dato titulo="Servicio">{t.servicio?.nombre}</Dato>
          <Dato titulo="Profesional">{t.profesional?.nombre}</Dato>
          <Dato titulo="Precio">{formatPrecio(t.precio) ?? "—"}</Dato>
          <Dato titulo="Reservado el">
            {new Intl.DateTimeFormat("es-AR", { dateStyle: "medium", timeStyle: "short", timeZone: tz }).format(new Date(t.created_at))}
          </Dato>
          <Dato titulo="Celular">
            {t.cliente?.telefono ? (
              <a href={linkWhatsApp(t.cliente.telefono)} target="_blank" className="text-marca-700 hover:underline">
                {t.cliente.telefono}
              </a>
            ) : (
              "—"
            )}
          </Dato>
          <Dato titulo="Email">{t.email_reserva ?? t.cliente?.email ?? "—"}</Dato>
        </dl>
        {t.pago_estado === "pendiente" && activo ? (
          <Aviso tipo="alerta">
            <p>
              El cliente todavía no pagó la seña. Si no la paga antes de las{" "}
              {t.pago_vence_at ? formatHora(t.pago_vence_at, tz) : "—"} h, el turno se libera solo.
            </p>
            <BotonAccion
              className="mt-2"
              accion={marcarSenaPagada.bind(null, t.id)}
              confirmar="Sí, la cobré"
              pendiente="Guardando…"
            >
              Ya la cobré por otro medio
            </BotonAccion>
          </Aviso>
        ) : null}
        {t.pago_estado === "reembolsar" ? (
          <Aviso tipo="alerta">
            <p>
              El cliente pagó {formatPrecio(t.sena_monto)} de seña pero el turno no quedó vigente. Devolvele la plata desde
              Mercado Pago (Actividad → el pago → Devolver).
            </p>
            <BotonAccion
              className="mt-2"
              accion={marcarSenaDevuelta.bind(null, t.id)}
              confirmar="Sí, ya la devolví"
              pendiente="Guardando…"
            >
              Marcar como devuelta
            </BotonAccion>
          </Aviso>
        ) : null}
        <AccionesEstado id={t.id} estado={t.estado} yaEmpezo={new Date(t.inicio) <= new Date()} />
      </Tarjeta>

      {fijo ? (
        <Tarjeta className="space-y-2">
          <h2 className="font-bold">Turno fijo</h2>
          <p className="text-sm text-zinc-600">
            {describirTurnoFijo(fijo)}. Se agendan las próximas 8 semanas y se van sumando solos. Cancelar o mover este turno
            no cambia los demás.
          </p>
          {fijo.fechas_salteadas.length ? (
            <Aviso tipo="alerta">
              No se pudo agendar el {listarFechas(fijo.fechas_salteadas)}: el horario estaba ocupado o había una ausencia.
            </Aviso>
          ) : null}
          <BotonAccion
            accion={terminarTurnoFijo.bind(null, fijo.id)}
            variante="peligro"
            confirmar="Sí, terminar y cancelar los que vienen"
            pendiente="Terminando…"
          >
            Terminar turno fijo
          </BotonAccion>
        </Tarjeta>
      ) : null}

      {mensajes.length && t.cliente ? (
        <Tarjeta>
          <h2 className="mb-1 font-bold">Escribirle por WhatsApp</h2>
          <p className="mb-3 text-sm text-zinc-600">Abre WhatsApp con el mensaje listo para enviar.</p>
          <div className="flex flex-wrap gap-2">
            {mensajes.map((m) => {
              const href = linkWhatsApp(t.cliente!.telefono, m.texto);
              return m.titulo === "Recordatorio" ? (
                <EnlaceRecordatorio
                  key={m.titulo}
                  id={t.id}
                  whatsapp={href}
                  avisado={t.aviso_wa_at ? `el ${formatFechaCorta(t.aviso_wa_at, tz)}` : null}
                  className={claseMensaje}
                />
              ) : (
                <a key={m.titulo} href={href} target="_blank" className={claseMensaje}>
                  {m.titulo}
                </a>
              );
            })}
          </div>
        </Tarjeta>
      ) : null}

      {activo ? (
        <Tarjeta>
          <h2 className="mb-3 font-bold">Reprogramar</h2>
          <FormularioReprogramar
            id={t.id}
            fecha={fechaLocalISO(t.inicio, tz)}
            hora={formatHora(t.inicio, tz)}
            profesionalId={t.profesional_id}
            profesionales={profesionales}
            puedeAvisar={Boolean(t.cliente?.email) && new Date(t.inicio) > new Date()}
          />
        </Tarjeta>
      ) : null}

      <Tarjeta>
        <FormularioNotas id={t.id} notas={t.notas} />
      </Tarjeta>
    </div>
  );
}

function Dato({ titulo, children }: { titulo: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="text-zinc-500">{titulo}</dt>
      <dd className="font-medium">{children}</dd>
    </div>
  );
}
