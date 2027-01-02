import type { Metadata } from "next";
import Link from "next/link";
import { Aviso, BotonLink, EncabezadoPagina, Insignia, Tarjeta, Vacio } from "@/components/ui";
import { BotonCopiar } from "@/components/copiar";
import { requerirPanel } from "@/lib/auth";
import { comoUsuario, sql } from "@/lib/db";
import { turnosEnRango } from "@/lib/datos-panel";
import { env } from "@/lib/env";
import { fechaLocalISO, formatFechaLarga, formatHora, localADate, sumarDias } from "@/lib/fechas";
import { ESTADOS_TURNO } from "@/lib/tipos";

export const metadata: Metadata = { title: "Panel" };

export default async function InicioPanel({ searchParams }: PageProps<"/panel">) {
  const { bienvenida } = await searchParams;
  const { perfil, negocio, esDueno, userId } = await requerirPanel();
  const tz = negocio.zona_horaria;
  const hoy = fechaLocalISO(new Date(), tz);

  const turnosHoy = await turnosEnRango(localADate(hoy, "00:00", tz), localADate(sumarDias(hoy, 1), "00:00", tz));
  const proximos = await turnosEnRango(localADate(sumarDias(hoy, 1), "00:00", tz), localADate(sumarDias(hoy, 8), "00:00", tz));

  const linkPublico = `${env.siteUrl}/n/${negocio.slug}`;

  // Checklist de configuración (solo dueño).
  let pasos: { texto: string; hecho: boolean; href: string; otraPestana?: boolean }[] = [];
  let aDevolver: { id: string; inicio: string; cliente: { nombre: string } | null }[] = [];
  let pedidos = { pendientes: 0, por_entregar: 0 };
  if (esDueno) {
    const [conteo, sinHorario, devoluciones, conteoPedidos] = await comoUsuario(userId, (tx) =>
      Promise.all([
        tx.uno<{ con_precio: boolean; profesionales: number; asignaciones: number; turno_online: boolean }>(sql`
          select
            exists (
              select 1 from public.servicios s
              left join public.profesional_servicio ps on ps.servicio_id = s.id
              where s.negocio_id = ${negocio.id} and s.activo and coalesce(ps.precio, s.precio) is not null
            ) as con_precio,
            (select count(*) from public.profesionales where negocio_id = ${negocio.id} and activo) as profesionales,
            (select count(*) from public.profesional_servicio where negocio_id = ${negocio.id}) as asignaciones,
            exists (select 1 from public.turnos where negocio_id = ${negocio.id} and origen = 'online') as turno_online`),
        // Solo agendas que ve: el horario de otro dueño lo carga esa persona.
        tx.uno<{ id: string; nombre: string }>(sql`
          select p.id, p.nombre from public.profesionales p
          where p.negocio_id = ${negocio.id} and p.activo and public.ve_agenda(p.negocio_id, p.id)
            and not exists (select 1 from public.horarios_profesional h where h.profesional_id = p.id)
          order by p.orden, p.nombre
          limit 1`),
        tx.varios<(typeof aDevolver)[number]>(sql`
          select t.id, t.inicio, json_build_object('nombre', coalesce(t.nombre_reserva, c.nombre)) as cliente
          from public.turnos t
          left join public.clientes c on c.id = t.cliente_id
          where t.negocio_id = ${negocio.id} and t.pago_estado = 'reembolsar'
          limit 10`),
        tx.uno<typeof pedidos>(sql`
          select count(*) filter (where estado in ('pendiente', 'reembolsar') or pago_duplicado_id is not null)::int as pendientes,
                 count(*) filter (where estado = 'pagado')::int as por_entregar
          from public.pedidos
          where negocio_id = ${negocio.id} and (estado in ('pendiente', 'reembolsar', 'pagado') or pago_duplicado_id is not null)`),
      ]),
    );
    aDevolver = devoluciones;
    if (conteoPedidos) pedidos = conteoPedidos;
    pasos = [
      { texto: "Revisá tus servicios y poneles precio", hecho: Boolean(conteo?.con_precio), href: "/panel/servicios" },
      { texto: "Agregá a las personas que atienden", hecho: (conteo?.profesionales ?? 0) > 0, href: "/panel/profesionales" },
      { texto: "Elegí quién hace cada servicio", hecho: (conteo?.asignaciones ?? 0) > 0, href: "/panel/servicios" },
      {
        texto: sinHorario ? `Cargá los horarios de ${sinHorario.nombre}` : "Definí los horarios de atención",
        hecho: (conteo?.profesionales ?? 0) > 0 && !sinHorario,
        href: sinHorario ? `/panel/profesionales/${sinHorario.id}` : "/panel/profesionales",
      },
      {
        texto: "Probá tu página: sacá un turno como si fueras un cliente",
        hecho: Boolean(conteo?.turno_online),
        href: `/n/${negocio.slug}`,
        otraPestana: true,
      },
    ];
  }
  const pendientes = pasos.filter((p) => !p.hecho);
  const siguiente = proximoTurno([...turnosHoy, ...proximos]);
  const manana = sumarDias(hoy, 1);
  const sinAvisar = proximos.filter(
    (t) => t.estado !== "completado" && !t.aviso_wa_at && fechaLocalISO(t.inicio, tz) === manana,
  ).length;

  return (
    <>
      <EncabezadoPagina
        titulo={`¡Hola, ${perfil.nombre.split(" ")[0]}!`}
        descripcion={<span className="inline-block first-letter:uppercase">{formatFechaLarga(new Date(), tz)}</span>}
        acciones={<BotonLink href="/panel/agenda?nuevo=1">+ Nuevo turno</BotonLink>}
      />

      {bienvenida ? (
        <Aviso tipo="exito" className="mb-6">
          ¡Listo! Tu negocio ya está creado. Completá estos pasos y compartí tu link de reservas.
        </Aviso>
      ) : null}

      {aDevolver.length ? (
        <Aviso tipo="alerta" className="mb-6">
          <p className="font-semibold">
            {aDevolver.length === 1 ? "Hay una seña para devolver" : `Hay ${aDevolver.length} señas para devolver`}
          </p>
          <p className="mt-0.5">Se cobraron pero el turno no quedó vigente (por ejemplo, se pagó fuera de plazo).</p>
          <ul className="mt-2 space-y-1">
            {aDevolver.map((t) => (
              <li key={t.id}>
                <Link href={`/panel/turnos/${t.id}`} className="font-semibold underline">
                  {t.cliente?.nombre ?? "Cliente"} · {formatFechaLarga(t.inicio, tz)}
                </Link>
              </li>
            ))}
          </ul>
        </Aviso>
      ) : null}

      {pedidos.pendientes + pedidos.por_entregar > 0 ? (
        <Link
          href={pedidos.pendientes > 0 ? "/panel/pedidos" : "/panel/pedidos?ver=por-entregar"}
          className="mb-6 flex items-center justify-between gap-3 rounded-2xl border border-marca-100 bg-marca-50 px-4 py-3 text-sm text-marca-900 hover:bg-marca-100"
        >
          <span>
            <span className="font-semibold">
              {pedidos.pendientes === 1 ? "1 pedido pendiente" : `${pedidos.pendientes} pedidos pendientes`}
            </span>
            {" · "}
            {pedidos.por_entregar} por entregar
          </span>
          <span className="font-semibold">Ver pedidos ›</span>
        </Link>
      ) : null}

      {esDueno && pendientes.length > 0 ? (
        <Tarjeta className="mb-6 border-marca-200 bg-marca-50/50">
          <h2 className="text-lg font-bold">Terminá de configurar tu agenda</h2>
          <p className="mt-0.5 text-sm text-zinc-600">
            {pasos.length - pendientes.length} de {pasos.length} pasos completos
          </p>
          <ul className="mt-4 space-y-2">
            {pasos.map((p) => (
              <li key={p.texto}>
                <Link
                  href={p.href}
                  target={p.otraPestana ? "_blank" : undefined}
                  className="flex items-center gap-3 rounded-xl bg-white px-3 py-2.5 text-sm hover:bg-marca-50"
                >
                  <span
                    className={
                      p.hecho
                        ? "grid size-5 shrink-0 place-items-center rounded-full bg-emerald-500 text-[11px] text-white"
                        : "size-5 shrink-0 rounded-full border-2 border-zinc-300"
                    }
                  >
                    {p.hecho ? "✓" : null}
                  </span>
                  <span className={p.hecho ? "text-zinc-500 line-through" : "font-medium"}>{p.texto}</span>
                </Link>
              </li>
            ))}
          </ul>
        </Tarjeta>
      ) : null}

      <div className="mb-6 grid grid-cols-2 gap-3 sm:grid-cols-3">
        <Dato valor={turnosHoy.length} texto={turnosHoy.length === 1 ? "turno hoy" : "turnos hoy"} />
        <Dato valor={proximos.length} texto="en los próximos 7 días" />
        <Dato
          className="col-span-2 sm:col-span-1"
          valor={siguiente ? formatHora(siguiente.inicio, tz) : "—"}
          texto={
            siguiente
              ? `Próximo: ${siguiente.nombre_reserva ?? siguiente.cliente?.nombre ?? "Cliente"}`
              : "Sin turnos por delante"
          }
          destacado
        />
      </div>

      <div className="relative mb-8 flex flex-col gap-4 overflow-hidden rounded-3xl bg-noche bg-[radial-gradient(ellipse_70%_120%_at_100%_0%,rgb(79_146_114/0.55),transparent),radial-gradient(ellipse_50%_100%_at_0%_100%,rgb(130_180_154/0.14),transparent)] p-5 text-white sm:flex-row sm:items-center sm:justify-between sm:p-6">
        <div className="fondo-grano pointer-events-none absolute inset-0 opacity-60" aria-hidden />
        <div className="relative min-w-0">
          <p className="text-xs font-semibold uppercase tracking-[0.14em] text-acento-300">Tu link de reservas</p>
          <a href={linkPublico} target="_blank" className="mt-1 block truncate font-display text-lg font-semibold hover:underline">
            {linkPublico.replace(/^https?:\/\//, "")}
          </a>
          <p className="mt-0.5 text-sm text-white/60">Compartilo en Instagram, WhatsApp y Google.</p>
        </div>
        <div className="relative flex shrink-0 flex-wrap gap-2">
          <Link
            href="/panel/cartel"
            className="inline-flex h-9 items-center rounded-lg bg-white/10 px-3 text-sm font-semibold text-white ring-1 ring-white/20 transition hover:bg-white/20"
          >
            Cartel con QR
          </Link>
          <BotonCopiar texto={linkPublico} />
          <a
            className="inline-flex h-9 items-center rounded-lg bg-emerald-500 px-3 text-sm font-semibold text-white transition hover:bg-emerald-600"
            href={`https://wa.me/?text=${encodeURIComponent(`Reservá tu turno en ${negocio.nombre}: ${linkPublico}`)}`}
            target="_blank"
          >
            Compartir
          </a>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <section className="min-w-0">
          <h2 className="mb-3 flex items-center gap-2 font-bold">
            Hoy <Insignia color="violeta">{turnosHoy.length}</Insignia>
          </h2>
          {turnosHoy.length === 0 ? (
            <Vacio titulo="No hay turnos para hoy" />
          ) : (
            <ListaTurnos turnos={turnosHoy} tz={tz} />
          )}
        </section>
        <section className="min-w-0">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
            <h2 className="flex items-center gap-2 font-bold">
              Próximos 7 días <Insignia>{proximos.length}</Insignia>
            </h2>
            {sinAvisar ? (
              <Link href="/panel/turnos/avisar" className="text-sm font-semibold text-marca-700 hover:underline">
                Avisar a los de mañana ({sinAvisar})
              </Link>
            ) : null}
          </div>
          {proximos.length === 0 ? (
            <Vacio titulo="Sin turnos próximos" descripcion="Compartí tu link para empezar a recibir reservas." />
          ) : (
            <ListaTurnos turnos={proximos.slice(0, 10)} tz={tz} conFecha />
          )}
          {proximos.length > 10 ? (
            <Link href="/panel/turnos" className="mt-3 inline-block text-sm font-semibold text-marca-700 hover:underline">
              Ver todos →
            </Link>
          ) : null}
        </section>
      </div>
    </>
  );
}

function ListaTurnos({
  turnos,
  tz,
  conFecha,
}: {
  turnos: Awaited<ReturnType<typeof turnosEnRango>>;
  tz: string;
  conFecha?: boolean;
}) {
  return (
    <ul className="divide-y divide-zinc-100 overflow-hidden rounded-3xl border border-zinc-200/80 bg-white shadow-suave">
      {turnos.map((t) => (
        <li key={t.id}>
          <Link href={`/panel/turnos/${t.id}`} className="flex items-center gap-3 px-4 py-3 transition-colors hover:bg-marca-50/40">
            <span className="h-10 w-1 shrink-0 rounded-full" style={{ background: t.profesional?.color ?? "#2f7556" }} />
            <div className="w-14 shrink-0">
              <p className="font-bold tabular-nums">{formatHora(t.inicio, tz)}</p>
              {conFecha ? (
                <p className="text-xs text-zinc-500 first-letter:uppercase">
                  {new Intl.DateTimeFormat("es-AR", { weekday: "short", day: "numeric", timeZone: tz }).format(new Date(t.inicio))}
                </p>
              ) : null}
            </div>
            <div className="min-w-0 flex-1">
              <p className="truncate font-medium">{t.nombre_reserva ?? t.cliente?.nombre ?? "Cliente"}</p>
              <p className="truncate text-sm text-zinc-500">
                {t.servicio?.nombre} · {t.profesional?.nombre}
              </p>
            </div>
            {t.pago_estado === "pendiente" ? (
              <Insignia color="ambar">Falta seña</Insignia>
            ) : t.estado === "pendiente" ? (
              <Insignia color="ambar">{ESTADOS_TURNO[t.estado]}</Insignia>
            ) : null}
          </Link>
        </li>
      ))}
    </ul>
  );
}

function Dato({
  valor,
  texto,
  destacado,
  className,
}: {
  valor: string | number;
  texto: string;
  destacado?: boolean;
  className?: string;
}) {
  return (
    <div
      className={
        (destacado
          ? "border-acento-200 bg-gradient-to-br from-acento-50 to-white "
          : "border-zinc-200/80 bg-white ") +
        "rounded-3xl border px-4 py-3.5 shadow-suave " +
        (className ?? "")
      }
    >
      <p className={"font-display text-3xl font-bold tabular-nums " + (destacado ? "text-acento-600" : "text-tinta")}>{valor}</p>
      <p className="truncate text-xs font-medium text-zinc-500">{texto}</p>
    </div>
  );
}

/** El primer turno que todavía no empezó (fuera del render para no llamar a Date.now() en él). */
function proximoTurno<T extends { inicio: string; estado: string }>(turnos: T[]) {
  const ahora = Date.now();
  return turnos.find((t) => new Date(t.inicio).getTime() >= ahora && t.estado !== "cancelado");
}
