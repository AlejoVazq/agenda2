"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import { BotonEnviar, MensajeAccion, useFormulario } from "@/components/formularios";
import { DiaYHora, comportamientoScroll, useDiaYHora } from "@/components/horarios";
import { Aviso, Campo, Input, cx } from "@/components/ui";
import { formatDuracion, formatFechaLarga, formatHora, formatPrecio } from "@/lib/fechas";
import type { NegocioPublico, ServicioPublico } from "@/lib/publico";
import { Estrellas } from "@/components/estrellas";
import { CARACTERISTICA, DIGITOS_NUMERO } from "@/lib/telefono-local";
import type { EstadoAccion, HorarioLibre } from "@/lib/tipos";
import { consultarDias, consultarHorarios, reservar } from "./acciones";
import { Emergencias, PorWhatsapp } from "./emergencias";

type Paso = "profesional" | "servicio" | "horario" | "datos";
const PASOS: Paso[] = ["profesional", "servicio", "horario", "datos"];
const CUALQUIERA = "cualquiera";

export function Reserva({
  negocio,
  hoy,
  valoraciones = {},
  inicial = {},
}: {
  negocio: NegocioPublico;
  hoy: string;
  /** Lo que viene elegido en el link de "Volver a reservar", sin validar. */
  inicial?: { servicio?: unknown; profesional?: unknown };
  /** Promedio de reseñas por profesional (vacío si el negocio no las muestra). */
  valoraciones?: Record<string, { promedio: number; cantidad: number }>;
}) {
  const tz = negocio.zona_horaria;
  // Profesionales que hacen al menos un servicio reservable online.
  const profesionales = useMemo(() => {
    const conServicios = new Set(negocio.servicios.flatMap((s) => s.profesional_ids ?? []));
    return negocio.profesionales.filter((p) => conServicios.has(p.id));
  }, [negocio]);
  // Con un solo profesional no se pregunta "¿con quién?".
  const conPasoProfesional = profesionales.length > 1;
  const pasos = conPasoProfesional ? PASOS : PASOS.slice(1);
  // null = todavía no eligió; CUALQUIERA = le da lo mismo.
  const [profesionalId, setProfesionalId] = useState<string | null>(
    conPasoProfesional
      ? (profesionales.find((p) => p.id === inicial.profesional)?.id ?? null)
      : (profesionales[0]?.id ?? CUALQUIERA),
  );
  const [servicio, setServicio] = useState<ServicioPublico | null>(
    () => negocio.servicios.find((s) => s.id === inicial.servicio && profesionalId && s.profesional_ids?.includes(profesionalId)) ?? null,
  );
  const [horario, setHorario] = useState<HorarioLibre | null>(null);
  // Lo escrito se guarda acá para que siga estando al ir y volver entre pasos.
  const [datos, setDatos] = useState({ nombre: "", telefono: "", email: "" });
  // El paso va en la dirección (?paso=…) para que el botón atrás del celular vuelva al
  // paso anterior en lugar de salir de la página. Si falta lo elegido antes, se retrocede.
  const pedido = useSearchParams().get("paso") as Paso | null;
  const primerPaso = pasos[0]!;
  const pasoUrl: Paso = pedido && pasos.includes(pedido) ? pedido : primerPaso;
  const paso: Paso =
    profesionalId === null
      ? "profesional"
      : !servicio
        ? pasoUrl === "profesional" ? "profesional" : "servicio"
        : pasoUrl === "datos" && !horario
          ? "horario"
          : pasoUrl;
  function setPaso(nuevo: Paso, reemplazar = false) {
    const url = nuevo === primerPaso ? window.location.pathname : `?paso=${nuevo}`;
    if (reemplazar) window.history.replaceState(null, "", url);
    else window.history.pushState(null, "", url);
  }
  const [avisoHorario, setAvisoHorario] = useState<string | null>(null);
  const [inicioIntentado, setInicioIntentado] = useState<string | null>(null);
  const nombresProf = useMemo(() => new Map(negocio.profesionales.map((p) => [p.id, p.nombre])), [negocio]);
  const profesionalesDelServicio = (servicio?.profesional_ids ?? []).filter((id) => nombresProf.has(id));
  // Con "cualquiera", si el servicio lo hace una sola persona, es esa.
  const profesionalEfectivo =
    profesionalId === CUALQUIERA || profesionalId === null
      ? profesionalesDelServicio.length === 1
        ? profesionalesDelServicio[0]!
        : CUALQUIERA
      : profesionalId;
  const elegido = servicio ? valoresDe(servicio, profesionalEfectivo === CUALQUIERA ? null : profesionalEfectivo) : null;
  const serviciosVisibles =
    profesionalId && profesionalId !== CUALQUIERA
      ? negocio.servicios.filter((s) => s.profesional_ids?.includes(profesionalId))
      : negocio.servicios;
  const horizonte = Math.min(negocio.anticipacion_max_dias + 1, 92);

  // Qué se consulta al elegir día y hora (null = falta elegir el servicio).
  const consulta = useMemo(
    () =>
      servicio && {
        negocio_id: negocio.id,
        servicio_id: servicio.id,
        profesional_id: profesionalEfectivo === CUALQUIERA ? null : profesionalEfectivo,
      },
    [servicio, profesionalEfectivo, negocio.id],
  );
  const selector = useDiaYHora({
    activo: paso === "horario" && consulta !== null,
    pedirDias: useCallback(
      async () => (consulta ? consultarDias({ ...consulta, desde: hoy, dias: horizonte }) : { ok: false as const }),
      [consulta, hoy, horizonte],
    ),
    pedirHorarios: useCallback(
      async (fecha: string) => (consulta ? consultarHorarios({ ...consulta, fecha }) : { ok: false as const }),
      [consulta],
    ),
  });

  const { estado, accion } = useFormulario(async (prev: EstadoAccion, formData: FormData) => {
    // Antes de esperar: si la acción no llega, el error de conexión lo arma useFormulario.
    setInicioIntentado(String(formData.get("inicio")));
    const resultado = await reservar(prev, formData);
    // Si otro cliente tomó el horario un instante antes, volver a elegir.
    if (resultado.error?.includes("horario")) {
      setAvisoHorario(resultado.error);
      setHorario(null);
      selector.olvidar();
      setPaso("horario", true);
    }
    return resultado;
  });

  // Al cambiar de paso (también con el botón atrás) se muestra el comienzo de la reserva.
  const tarjeta = useRef<HTMLDivElement>(null);
  const pasoAnterior = useRef(paso);
  useEffect(() => {
    if (pasoAnterior.current === paso) return;
    pasoAnterior.current = paso;
    tarjeta.current?.scrollIntoView({ block: "start", behavior: comportamientoScroll() });
  }, [paso]);

  function elegirProfesional(id: string) {
    if (id === profesionalId) {
      setPaso("servicio");
      return;
    }
    setProfesionalId(id);
    // Si el servicio elegido antes no lo hace esta persona, se vuelve a elegir.
    if (servicio && id !== CUALQUIERA && !servicio.profesional_ids?.includes(id)) setServicio(null);
    setHorario(null);
    selector.olvidar();
    setPaso("servicio");
  }

  function elegirServicio(s: ServicioPublico) {
    if (s.id === servicio?.id) {
      setPaso("horario");
      return;
    }
    setServicio(s);
    setHorario(null);
    selector.olvidar();
    setPaso("horario");
  }

  function elegirHorario(h: HorarioLibre) {
    setAvisoHorario(null);
    setHorario(h);
    setPaso("datos");
  }

  return (
    <div ref={tarjeta} className="scroll-mt-8">
      <Pasos paso={paso} pasos={pasos} />

      {(paso === "horario" || paso === "datos") && servicio ? (
        <Resumen
          servicio={servicio}
          valores={elegido!}
          profesional={profesionalEfectivo === CUALQUIERA ? "Cualquier profesional" : (nombresProf.get(profesionalEfectivo) ?? "")}
          horario={horario}
          tz={tz}
          onCambiar={() => setPaso(paso === "datos" ? "horario" : "servicio")}
        />
      ) : null}

      {paso === "profesional" ? (
        <section aria-labelledby="t-prof" className="animate-paso">
          <h2 id="t-prof" className="mb-4 font-display text-xl font-bold">
            ¿Con quién te querés atender?
          </h2>
          <ul className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
            {[CUALQUIERA, ...profesionales.map((p) => p.id)].map((id) => {
              const nombre = id === CUALQUIERA ? "Cualquiera" : (nombresProf.get(id) ?? "");
              const val = valoraciones[id];
              const elegido = id === profesionalId;
              return (
                <li key={id}>
                  <button
                    onClick={() => elegirProfesional(id)}
                    aria-pressed={elegido}
                    className={cx(
                      "flex h-full w-full flex-col items-center gap-2 rounded-2xl border bg-white p-4 transition hover:-translate-y-px hover:border-marca-300 hover:shadow-flotante active:scale-[0.98]",
                      elegido ? "border-marca-600 ring-2 ring-marca-600/20" : "border-zinc-200/90",
                    )}
                  >
                    <span
                      className={cx(
                        "grid size-14 place-items-center rounded-full font-display text-xl font-bold",
                        id === CUALQUIERA
                          ? "bg-acento-100 text-acento-600"
                          : "bg-gradient-to-br from-marca-500 to-marca-800 text-white shadow-[0_8px_18px_-8px_rgb(31_77_58/0.7)]",
                      )}
                      aria-hidden
                    >
                      {id === CUALQUIERA ? "★" : iniciales(nombre)}
                    </span>
                    <span className="text-center text-sm font-semibold leading-tight">{nombre}</span>
                    {id === CUALQUIERA ? (
                      <span className="-mt-1.5 text-xs text-zinc-500">Más horarios</span>
                    ) : val ? (
                      <span className="-mt-1 inline-flex items-center gap-1 text-xs text-zinc-600">
                        <Estrellas valor={val.promedio} className="size-3" />
                        <span className="font-semibold tabular-nums text-tinta">{val.promedio.toFixed(1).replace(".", ",")}</span>
                        <span className="tabular-nums">({val.cantidad})</span>
                      </span>
                    ) : null}
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}

      {paso === "servicio" ? (
        <section aria-labelledby="t-servicio" className="animate-paso">
          {conPasoProfesional ? (
            <div className="mb-4 flex items-center justify-between gap-3 rounded-2xl bg-marca-50/70 px-4 py-1 text-sm ring-1 ring-marca-100">
              <p className="min-w-0 truncate text-marca-900">
                {profesionalId === CUALQUIERA ? "Con cualquier profesional" : <>Con <strong>{nombresProf.get(profesionalId ?? "")}</strong></>}
              </p>
              <button onClick={() => setPaso(primerPaso)} className="min-h-11 shrink-0 rounded-lg px-2 font-semibold text-marca-700 hover:bg-white">
                Cambiar
              </button>
            </div>
          ) : null}
          <h2 id="t-servicio" className="mb-4 font-display text-xl font-bold">
            ¿Qué te querés hacer?
          </h2>
          {serviciosVisibles.length === 0 ? (
            <p className="rounded-2xl border border-dashed border-zinc-300 bg-white p-6 text-center text-sm text-zinc-600">
              Este negocio todavía no publicó servicios para reservar online.
            </p>
          ) : (
            <ul className="space-y-2.5">
              {serviciosVisibles.map((s) => {
                const v = valoresDe(s, profesionalId === CUALQUIERA ? null : profesionalId);
                return (
                <li key={s.id}>
                  <button
                    onClick={() => elegirServicio(s)}
                    className="group block w-full rounded-2xl border border-zinc-200/90 bg-white p-4 text-left transition hover:-translate-y-px hover:border-marca-300 hover:shadow-flotante active:scale-[0.99]"
                  >
                    <div className="flex items-center gap-3">
                    <div className="min-w-0 flex-1">
                      <p className="font-semibold text-tinta">{s.nombre}</p>
                      <p className="mt-1.5 inline-flex items-center gap-1 text-xs font-medium text-zinc-500">
                        <svg viewBox="0 0 24 24" fill="none" className="size-3.5" aria-hidden>
                          <circle cx="12" cy="12" r="9" stroke="currentColor" strokeWidth="2" />
                          <path d="M12 7v5l3 2" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
                        </svg>
                        {textoDuracion(v)}
                      </p>
                    </div>
                    {v.precio !== null ? (
                      <p className="shrink-0 rounded-full bg-marca-50 px-3 py-1 text-sm font-bold tabular-nums text-marca-800">
                        {textoPrecio(v)}
                      </p>
                    ) : null}
                    <span
                      className="grid size-8 shrink-0 place-items-center rounded-full bg-zinc-100 text-zinc-500 transition group-hover:bg-marca-700 group-hover:text-white"
                      aria-hidden
                    >
                      <svg viewBox="0 0 24 24" fill="none" className="size-4">
                        <path d="m9 6 6 6-6 6" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
                      </svg>
                    </span>
                    </div>
                    {/* Debajo y a lo ancho: al lado del precio, en un celular entraban 5 palabras. */}
                    {s.descripcion ? <p className="mt-2 line-clamp-2 text-sm text-zinc-500">{s.descripcion}</p> : null}
                  </button>
                </li>
                );
              })}
            </ul>
          )}
          <PorWhatsapp servicios={negocio.por_whatsapp ?? []} />
          <Emergencias servicios={negocio.emergencias} />
        </section>
      ) : null}

      {paso === "horario" ? (
        <section aria-labelledby="t-horario" className="animate-paso">
          <h2 id="t-horario" className="mb-4 font-display text-xl font-bold">
            Elegí día y horario
          </h2>
          {avisoHorario ? (
            <Aviso tipo="error" className="mb-3">
              {avisoHorario}
            </Aviso>
          ) : null}
          <DiaYHora
            selector={selector}
            hoy={hoy}
            horizonte={horizonte}
            tz={tz}
            telefono={negocio.telefono}
            elegido={horario?.inicio}
            onElegir={elegirHorario}
            sinDias={
              <>
                No hay horarios disponibles en los próximos días.
                {profesionalEfectivo !== CUALQUIERA && conPasoProfesional
                  ? " Probá con otro profesional."
                  : negocio.telefono
                    ? ""
                    : " Comunicate con el negocio."}
              </>
            }
          />
        </section>
      ) : null}

      {paso === "datos" && servicio && horario ? (
        <section aria-labelledby="t-datos" className="animate-paso">
          <h2 id="t-datos" className="mb-1 font-display text-xl font-bold">
            Tus datos
          </h2>
          <p className="mb-4 text-sm text-zinc-600">No hace falta crear una cuenta.</p>
          <form action={accion} className="space-y-4" noValidate>
            <input type="hidden" name="negocio_id" value={negocio.id} />
            <input type="hidden" name="servicio_id" value={servicio.id} />
            <input type="hidden" name="profesional_id" value={profesionalEfectivo} />
            <input type="hidden" name="inicio" value={horario.inicio} />
            {estado.error?.includes("horario") || inicioIntentado !== horario.inicio ? null : <MensajeAccion estado={estado} />}
            <Campo etiqueta="Nombre y apellido" htmlFor="nombre" errores={estado.errores?.nombre}>
              <Input
                id="nombre"
                name="nombre"
                autoComplete="name"
                value={datos.nombre}
                onChange={(e) => setDatos({ ...datos, nombre: e.target.value })}
                required
              />
            </Campo>
            <Campo
              etiqueta="Celular"
              htmlFor="telefono"
              errores={estado.errores?.telefono}
              ayuda={`Con código de área, sin 0 ni 15. Ej: ${CARACTERISTICA} ${"123456789".slice(0, DIGITOS_NUMERO)}`}
            >
              <Input
                id="telefono"
                name="telefono"
                type="tel"
                inputMode="tel"
                autoComplete="tel"
                value={datos.telefono}
                onChange={(e) => setDatos({ ...datos, telefono: e.target.value })}
                required
              />
            </Campo>
            <Campo
              etiqueta="Email"
              htmlFor="email"
              errores={estado.errores?.email}
              ayuda="Para enviarte la confirmación y recordatorios."
            >
              <Input
                id="email"
                name="email"
                type="email"
                inputMode="email"
                autoComplete="email"
                value={datos.email}
                onChange={(e) => setDatos({ ...datos, email: e.target.value })}
                required
              />
            </Campo>
            {elegido?.sena ? (
              <div className="flex gap-3 rounded-2xl border border-sky-100 bg-sky-50 p-4 text-sm text-sky-950">
                <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-sky-600 text-white" aria-hidden>
                  <svg viewBox="0 0 24 24" fill="none" className="size-5">
                    <rect x="3" y="6" width="18" height="13" rx="2" stroke="currentColor" strokeWidth="2" />
                    <path d="M3 10h18M7 15h3" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
                  </svg>
                </span>
                <p>
                  Para confirmar el turno se pide una <strong>seña de {formatPrecio(elegido.sena)}</strong> con Mercado Pago.
                  Te guardamos el horario {negocio.pago_plazo_min} minutos mientras pagás.
                </p>
              </div>
            ) : null}
            <BotonEnviar tamano="lg" className="w-full" pendiente={elegido?.sena ? "Preparando el pago…" : "Reservando…"}>
              {elegido?.sena ? "Continuar al pago" : "Confirmar turno"}
            </BotonEnviar>
            <p className="text-center text-xs text-zinc-500">
              {negocio.cancelacion_min_horas > 0
                ? `Podés cambiarlo o cancelarlo online hasta ${negocio.cancelacion_min_horas} ${negocio.cancelacion_min_horas === 1 ? "hora" : "horas"} antes (o en los 15 minutos después de reservar).`
                : "Podés cambiarlo o cancelarlo online hasta el momento del turno."}{" "}
              Usamos tus datos para gestionar tu turno y sus avisos.{" "}
              <Link href="/privacidad" target="_blank" className="underline">
                Ver privacidad
              </Link>
            </p>
          </form>
        </section>
      ) : null}
    </div>
  );
}

const NOMBRES_PASO: Record<Paso, string> = {
  profesional: "Profesional",
  servicio: "Servicio",
  horario: "Día y horario",
  datos: "Tus datos",
};

function iniciales(nombre: string) {
  return (
    nombre
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((p) => p[0]!.toUpperCase())
      .join("") || "·"
  );
}

function Pasos({ paso, pasos: orden }: { paso: Paso; pasos: Paso[] }) {
  const actual = orden.indexOf(paso);
  return (
    <div className="mb-5" aria-hidden>
      <p className="mb-2 flex items-center justify-between text-xs font-semibold text-zinc-500">
        <span>
          Paso {actual + 1} de {orden.length}
        </span>
        <span className="text-marca-700">{NOMBRES_PASO[paso]}</span>
      </p>
      <div className="flex gap-1.5">
        {orden.map((p, i) => (
          <span
            key={p}
            className={cx(
              "h-1.5 flex-1 rounded-full transition-colors duration-500",
              i < actual ? "bg-marca-600" : i === actual ? "bg-gradient-to-r from-marca-600 to-acento-500" : "bg-zinc-200",
            )}
          />
        ))}
      </div>
    </div>
  );
}

function Resumen({
  servicio,
  valores,
  profesional,
  horario,
  tz,
  onCambiar,
}: {
  servicio: ServicioPublico;
  valores: ReturnType<typeof valoresDe>;
  profesional: string;
  horario: HorarioLibre | null;
  tz: string;
  onCambiar: () => void;
}) {
  return (
    <div className="mb-6 flex items-start gap-3 rounded-2xl bg-gradient-to-br from-marca-50 to-acento-50/70 p-4 ring-1 ring-marca-100">
      <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-white text-marca-700 shadow-suave" aria-hidden>
        <svg viewBox="0 0 24 24" fill="none" className="size-5">
          <path d="m5 12 5 5L20 7" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </span>
      <div className="min-w-0 flex-1 text-sm">
        <p className="font-bold text-marca-950">{servicio.nombre}</p>
        <p className="text-marca-900/80">
          {textoDuracion(valores)}
          {valores.precio !== null ? ` · ${textoPrecio(valores)}` : ""} · {profesional}
        </p>
        {valores.sena ? <p className="text-marca-900/80">Seña: {formatPrecio(valores.sena)}</p> : null}
        {horario ? (
          <p className="mt-1 font-semibold text-marca-900 first-letter:uppercase">
            {formatFechaLarga(horario.inicio, tz)} · {formatHora(horario.inicio, tz)} h
          </p>
        ) : null}
      </div>
      <button onClick={onCambiar} className="min-h-11 shrink-0 rounded-lg px-2 text-sm font-semibold text-marca-700 hover:bg-white">
        Cambiar
      </button>
    </div>
  );
}

/**
 * Precio, duración y seña de un servicio con un profesional. Sin profesional
 * ("cualquiera"), si no todos cobran o tardan lo mismo, lo más bajo con "desde".
 */
function valoresDe(s: ServicioPublico, profesionalId: string | null) {
  const propio = profesionalId ? s.por_profesional?.[profesionalId] : undefined;
  if (propio) return { ...propio, precioDesde: false, duracionDesde: false };
  const todos = Object.values(s.por_profesional ?? {});
  if (todos.length === 0) return { precio: s.precio, duracion_min: s.duracion_min, sena: s.sena, precioDesde: false, duracionDesde: false };
  const precios = todos.map((v) => v.precio).filter((p): p is number => p !== null);
  const duraciones = todos.map((v) => v.duracion_min);
  const precio = precios.length ? Math.min(...precios) : null;
  return {
    precio,
    duracion_min: Math.min(...duraciones),
    sena: new Set(todos.map((v) => v.sena)).size === 1 ? todos[0]!.sena : s.sena,
    precioDesde: new Set(todos.map((v) => v.precio)).size > 1,
    duracionDesde: new Set(duraciones).size > 1,
  };
}

function textoPrecio(v: ReturnType<typeof valoresDe>) {
  return v.precio === null ? null : `${v.precioDesde ? "desde " : ""}${formatPrecio(v.precio)}`;
}

function textoDuracion(v: ReturnType<typeof valoresDe>) {
  return `${v.duracionDesde ? "desde " : ""}${formatDuracion(v.duracion_min)}`;
}
