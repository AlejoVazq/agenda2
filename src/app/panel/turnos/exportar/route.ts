import { NextResponse } from "next/server";
import { z } from "zod";
import { getSesionPanel } from "@/lib/auth";
import { comoUsuario, sql } from "@/lib/db";
import { formatHora, localADate, sumarDias } from "@/lib/fechas";
import { armarCsv } from "@/lib/planilla";
import { estaApagado } from "@/lib/suscripcion";
import { ESTADOS_TURNO, type EstadoTurno } from "@/lib/tipos";

// Exporta los turnos de un período en CSV (para Excel / Google Sheets).

const MAX_DIAS = 400;

const Parametros = z
  .object({
    // `abort`: con una fecha mal escrita no se llega a las cuentas de abajo.
    desde: z.iso.date({ error: "La fecha desde no es válida.", abort: true }),
    hasta: z.iso.date({ error: "La fecha hasta no es válida.", abort: true }),
    profesional: z.uuid("El profesional no es válido.").optional(),
  })
  .refine((p) => p.hasta >= p.desde, { message: "La fecha hasta no puede ser anterior a la fecha desde.", abort: true })
  .refine((p) => p.hasta < sumarDias(p.desde, MAX_DIAS), {
    message: `Podés descargar hasta ${MAX_DIAS} días por vez.`,
  });

export async function GET(pedido: Request) {
  const sesion = await getSesionPanel();
  if (!sesion?.esDueno || estaApagado(sesion.suscripcion.estado)) return NextResponse.json({ error: "No autorizado" }, { status: 403 });

  const consulta = new URL(pedido.url).searchParams;
  const parametros = Parametros.safeParse({
    desde: consulta.get("desde") ?? "",
    hasta: consulta.get("hasta") ?? "",
    profesional: consulta.get("profesional") ?? undefined,
  });
  if (!parametros.success) return NextResponse.json({ error: parametros.error.issues[0].message }, { status: 400 });

  const { desde, hasta, profesional } = parametros.data;
  const tz = sesion.negocio.zona_horaria;
  const inicio = localADate(desde, "00:00", tz).toISOString();
  const fin = localADate(sumarDias(hasta, 1), "00:00", tz).toISOString();

  let data: {
    inicio: string;
    estado: EstadoTurno;
    precio: number | null;
    notas: string | null;
    origen: string;
    cliente: string;
    telefono: string | null;
    email: string | null;
    servicio: string;
    profesional: string;
  }[];
  try {
    data = await comoUsuario(sesion.userId, (tx) =>
      tx.varios(sql`
        select t.inicio, t.estado, t.precio, t.notas, t.origen,
               coalesce(t.nombre_reserva, c.nombre, 'Cliente') as cliente,
               coalesce(t.telefono_reserva, c.telefono) as telefono,
               coalesce(t.email_reserva, c.email) as email,
               s.nombre as servicio, p.nombre as profesional
        from public.turnos t
        join public.servicios s on s.id = t.servicio_id
        join public.profesionales p on p.id = t.profesional_id
        left join public.clientes c on c.id = t.cliente_id
        where t.negocio_id = ${sesion.negocio.id} and t.inicio >= ${inicio} and t.inicio < ${fin}
          ${profesional ? sql`and t.profesional_id = ${profesional}` : sql``}
        order by t.inicio
        limit 20000`),
    );
  } catch (e) {
    console.error("[turnos] exportar", e);
    return NextResponse.json({ error: "No se pudo exportar" }, { status: 500 });
  }

  const fecha = new Intl.DateTimeFormat("es-AR", { day: "2-digit", month: "2-digit", year: "numeric", timeZone: tz });
  const csv = armarCsv(
    ["Fecha", "Hora", "Cliente", "Celular", "Email", "Servicio", "Profesional", "Precio", "Estado", "Cómo se pidió", "Notas"],
    data.map((t) => [
      fecha.format(new Date(t.inicio)),
      formatHora(t.inicio, tz),
      t.cliente,
      t.telefono,
      t.email,
      t.servicio,
      t.profesional,
      t.precio === null ? "" : String(t.precio).replace(".", ","),
      ESTADOS_TURNO[t.estado],
      t.origen === "online" ? "Online" : "Cargado en el panel",
      t.notas,
    ]),
  );

  return new Response(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="turnos-${sesion.negocio.slug}-${desde}-a-${hasta}.csv"`,
      "Cache-Control": "private, no-store",
    },
  });
}
