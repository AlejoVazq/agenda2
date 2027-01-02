import type { Metadata } from "next";
import type { ReactNode } from "react";
import Link from "next/link";
import { ConPlataOculta, OjitoPlata, Plata } from "@/components/plata";
import { clasesBoton, cx, EncabezadoPagina, Tarjeta, Vacio } from "@/components/ui";
import { requerirDueno } from "@/lib/auth";
import { fechaLocalISO, formatPrecio, localADate, sumarDias } from "@/lib/fechas";
import { comoUsuario, sql } from "@/lib/db";
import { DIAS_SEMANA } from "@/lib/tipos";
import { z } from "zod";

export const metadata: Metadata = { title: "Estadísticas" };

type Estadisticas = {
  total: number;
  activos: number;
  cancelados: number;
  cancelados_cliente: number;
  online: number;
  ingresos: number;
  /** Turnos confirmados o atendidos de servicios sin precio: no suman a la facturación. */
  sin_precio: number;
  senas: number;
  clientes_nuevos: number;
  por_servicio: { nombre: string; cantidad: number; ingresos: number | null }[];
  por_profesional: { nombre: string; color: string; cantidad: number; ingresos: number | null }[];
  por_dia_semana: { dia: number; cantidad: number }[];
};

const PERIODOS = {
  hoy: "Hoy",
  semana: "Esta semana",
  mes: "Este mes",
  "mes-anterior": "Mes anterior",
  "30d": "Últimos 30 días",
  "90d": "Últimos 90 días",
} as const;
type Periodo = keyof typeof PERIODOS;

function rango(periodo: Periodo, tz: string): [Date, Date] {
  const hoy = fechaLocalISO(new Date(), tz);
  const primeroDelMes = `${hoy.slice(0, 8)}01`;
  switch (periodo) {
    case "hoy":
      return [localADate(hoy, "00:00", tz), localADate(sumarDias(hoy, 1), "00:00", tz)];
    case "semana": {
      // De lunes a domingo (getUTCDay: 0 es domingo).
      const lunes = sumarDias(hoy, -((new Date(`${hoy}T12:00:00Z`).getUTCDay() + 6) % 7));
      return [localADate(lunes, "00:00", tz), localADate(sumarDias(lunes, 7), "00:00", tz)];
    }
    case "mes": {
      const [a, m] = hoy.split("-").map(Number);
      const siguiente = new Date(Date.UTC(a, m, 1)).toISOString().slice(0, 10);
      return [localADate(primeroDelMes, "00:00", tz), localADate(siguiente, "00:00", tz)];
    }
    case "mes-anterior": {
      const [a, m] = hoy.split("-").map(Number);
      const anterior = new Date(Date.UTC(a, m - 2, 1)).toISOString().slice(0, 10);
      return [localADate(anterior, "00:00", tz), localADate(primeroDelMes, "00:00", tz)];
    }
    case "30d":
      return [localADate(sumarDias(hoy, -29), "00:00", tz), localADate(sumarDias(hoy, 1), "00:00", tz)];
    case "90d":
      return [localADate(sumarDias(hoy, -89), "00:00", tz), localADate(sumarDias(hoy, 1), "00:00", tz)];
  }
}

export default async function PaginaEstadisticas({ searchParams }: PageProps<"/panel/estadisticas">) {
  const { negocio, perfil, userId } = await requerirDueno();
  const { periodo: p, profesional: pr } = await searchParams;
  const periodo: Periodo = typeof p === "string" && Object.hasOwn(PERIODOS, p) ? (p as Periodo) : "mes";
  const [desde, hasta] = rango(periodo, negocio.zona_horaria);

  // Solo las agendas que ve: la titular todas; un socio, la suya y las de empleados.
  const { profesionales, socios, titular } = await comoUsuario(userId, async (tx) => ({
    profesionales: await tx.varios<{ id: string; nombre: string; color: string }>(sql`
      select id, nombre, color from public.profesionales
      where negocio_id = ${negocio.id} and public.ve_agenda(negocio_id, id) order by activo desc, nombre`),
    titular: (await tx.uno<{ t: boolean }>(sql`select public.es_titular(${negocio.id}) as t`))?.t ?? false,
    socios: (await tx.uno<{ n: number }>(sql`
      select count(*)::int as n from public.perfiles where negocio_id = ${negocio.id} and rol = 'dueno'`))?.n ?? 1,
  }));
  // Sin elegir: con socios, cada uno arranca viendo su agenda; si no, todo el negocio.
  const elegido =
    typeof pr === "string"
      ? pr
      : socios > 1 && perfil.profesional_id
        ? perfil.profesional_id
        : "todos";
  const profesional =
    z.uuid().safeParse(elegido).success ? (profesionales.find((x) => x.id === elegido) ?? null) : null;

  const fila = await comoUsuario(userId, (tx) =>
    tx.uno<{ e: Estadisticas }>(sql`
      select public.estadisticas_negocio(
        ${desde.toISOString()}::timestamptz, ${hasta.toISOString()}::timestamptz, ${profesional?.id ?? null}::uuid
      ) as e`),
  ).catch((err) => {
    console.error("[estadisticas]", err);
    return null;
  });
  const e = fila?.e ?? null;
  const enlace = (cambios: { periodo?: Periodo; profesional?: string }) =>
    `/panel/estadisticas?${new URLSearchParams({
      periodo: cambios.periodo ?? periodo,
      profesional: cambios.profesional ?? profesional?.id ?? "todos",
    })}`;

  // `hasta` queda afuera del período; la planilla pide el último día incluido.
  const descarga = `/panel/turnos/exportar?${new URLSearchParams({
    desde: fechaLocalISO(desde, negocio.zona_horaria),
    hasta: sumarDias(fechaLocalISO(hasta, negocio.zona_horaria), -1),
    ...(profesional ? { profesional: profesional.id } : {}),
  })}`;

  const tasaCancelacion = e && e.total ? Math.round((e.cancelados / e.total) * 100) : 0;
  const porcentajeOnline = e && e.activos ? Math.round((e.online / e.activos) * 100) : 0;
  const ausentes = e ? e.total - e.cancelados - e.activos : 0;

  return (
    <ConPlataOculta>
    <div className="max-w-5xl space-y-6">
      <EncabezadoPagina
        acciones={<OjitoPlata />}
        titulo="Estadísticas"
        descripcion={
          profesional
            ? `Cómo viene la agenda de ${profesional.nombre}. Incluye los turnos ya agendados del período.`
            : titular
              ? "Cómo viene tu negocio. Incluye los turnos ya agendados del período."
              : "Cómo vienen tu agenda y las de tus empleados. Incluye los turnos ya agendados del período."
        }
      />

      <nav className="flex flex-wrap gap-2" aria-label="Período">
        {(Object.keys(PERIODOS) as Periodo[]).map((clave) => (
          <Link
            key={clave}
            href={enlace({ periodo: clave })}
            aria-current={clave === periodo ? "page" : undefined}
            className={cx(
              "rounded-full border px-3.5 py-1.5 text-sm font-semibold transition-colors",
              clave === periodo
                ? "border-marca-700 bg-marca-700 text-white"
                : "border-zinc-200 bg-white text-zinc-700 hover:border-marca-300",
            )}
          >
            {PERIODOS[clave]}
          </Link>
        ))}
      </nav>

      {profesionales.length > 1 ? (
        <nav className="flex flex-wrap gap-2" aria-label="Profesional">
          {[{ id: "todos", nombre: titular ? "Todo el negocio" : "Lo mío y empleados", color: null as string | null }, ...profesionales].map((x) => {
            const actual = x.id === (profesional?.id ?? "todos");
            return (
              <Link
                key={x.id}
                href={enlace({ profesional: x.id })}
                aria-current={actual ? "page" : undefined}
                className={cx(
                  "inline-flex items-center gap-2 rounded-full border px-3.5 py-1.5 text-sm font-semibold transition-colors",
                  actual
                    ? "border-tinta bg-tinta text-white"
                    : "border-zinc-200 bg-white text-zinc-700 hover:border-marca-300",
                )}
              >
                {x.color ? <span className="size-2.5 rounded-full" style={{ backgroundColor: x.color }} aria-hidden /> : null}
                {x.nombre}
              </Link>
            );
          })}
        </nav>
      ) : null}

      {!e || e.total === 0 ? (
        <Vacio titulo="Sin turnos en este período" descripcion="Cuando haya reservas, vas a ver acá el resumen." />
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Dato titulo="Turnos" valor={String(e.activos)} detalle={`${e.total} reservados en total${ausentes ? ` · ${ausentes} no asistieron` : ""}`} />
            <Dato titulo="Facturación estimada" valor={<Plata texto={formatPrecio(e.ingresos) ?? "$ 0"} />} detalle={
                e.sin_precio
                  ? `Confirmados y atendidos · ${e.sin_precio} ${e.sin_precio === 1 ? "turno" : "turnos"} sin precio cargado`
                  : "Confirmados y atendidos"
              }
            />
            <Dato
              titulo="Cancelaciones"
              valor={`${tasaCancelacion}%`}
              detalle={`${e.cancelados} turnos · ${e.cancelados_cliente} por el cliente`}
            />
            <Dato titulo="Reservas online" valor={`${porcentajeOnline}%`} detalle={`${e.clientes_nuevos} clientes nuevos`} />
          </div>
          {Number(e.senas) > 0 ? (
            <p className="text-sm text-zinc-600">
              Señas cobradas por Mercado Pago en el período: <strong><Plata texto={formatPrecio(e.senas)} /></strong>
            </p>
          ) : null}

          <div className="grid gap-4 lg:grid-cols-2">
            <Tarjeta className={profesional ? "lg:col-span-2" : undefined}>
              <h2 className="mb-4 font-bold">Servicios más pedidos</h2>
              <Barras filas={e.por_servicio.slice(0, 8).map((s) => ({ etiqueta: s.nombre, valor: s.cantidad, detalle: formatPrecio(s.ingresos) }))} />
            </Tarjeta>
            {profesional ? null : (
              <Tarjeta>
                <h2 className="mb-4 font-bold">Turnos por profesional</h2>
                <Barras
                  filas={e.por_profesional.map((p) => ({
                    etiqueta: p.nombre,
                    valor: p.cantidad,
                    detalle: formatPrecio(p.ingresos),
                    color: p.color,
                  }))}
                />
              </Tarjeta>
            )}
            {periodo === "hoy" ? null : (
              <Tarjeta className="lg:col-span-2">
                <h2 className="mb-4 font-bold">Días con más turnos</h2>
                <Barras
                  filas={[1, 2, 3, 4, 5, 6, 0].map((d) => ({
                    etiqueta: DIAS_SEMANA[d],
                    valor: e.por_dia_semana.find((x) => x.dia === d)?.cantidad ?? 0,
                  }))}
                />
              </Tarjeta>
            )}
          </div>
          <a href={descarga} download className={clasesBoton("secundario", "sm")}>
            Descargar los turnos de este período
          </a>
        </>
      )}
    </div>
    </ConPlataOculta>
  );
}

function Dato({ titulo, valor, detalle }: { titulo: string; valor: ReactNode; detalle: string }) {
  return (
    <Tarjeta className="p-4 sm:p-5">
      <p className="text-sm font-medium text-zinc-600">{titulo}</p>
      <p className="mt-1 text-2xl font-extrabold tracking-tight tabular-nums text-tinta sm:text-3xl">{valor}</p>
      <p className="mt-1 text-xs text-zinc-500">{detalle}</p>
    </Tarjeta>
  );
}

/** Barras horizontales de una sola serie, con el valor siempre escrito. */
function Barras({ filas }: { filas: { etiqueta: string; valor: number; detalle?: string | null; color?: string }[] }) {
  const maximo = Math.max(1, ...filas.map((f) => f.valor));
  return (
    <ul className="space-y-3">
      {filas.map((f) => (
        <li key={f.etiqueta} title={`${f.etiqueta}: ${f.valor} turnos`}>
          <div className="mb-1 flex items-baseline justify-between gap-3 text-sm">
            <span className="flex min-w-0 items-center gap-2 truncate font-medium text-tinta">
              {f.color ? <span className="size-2.5 shrink-0 rounded-full" style={{ backgroundColor: f.color }} aria-hidden /> : null}
              {f.etiqueta}
            </span>
            <span className="shrink-0 tabular-nums text-zinc-600">
              {f.valor}
              {f.detalle ? (
                <span className="text-zinc-400">
                  {" · "}
                  <Plata texto={f.detalle} />
                </span>
              ) : null}
            </span>
          </div>
          <div className="h-2 rounded-full bg-zinc-100">
            <div
              className="h-2 rounded-full bg-marca-600"
              style={{ width: `${(f.valor / maximo) * 100}%`, minWidth: f.valor ? "0.5rem" : 0 }}
            />
          </div>
        </li>
      ))}
    </ul>
  );
}
