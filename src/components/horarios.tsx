"use client";

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { IconoWhatsApp } from "@/components/icono-whatsapp";
import { Boton, cx } from "@/components/ui";
import { formatFechaISO, formatHora, sumarDias } from "@/lib/fechas";
import type { HorarioLibre, RespuestaDias, RespuestaHorarios } from "@/lib/tipos";
import { linkWhatsApp } from "@/lib/whatsapp";

// Elegir día y hora: lo usan la reserva y el cambio de turno del cliente.

/**
 * Los días con lugar y los horarios del día elegido. Consulta mientras está `activo`, y de
 * nuevo si cambian `pedirDias` o `pedirHorarios` (otro servicio, otro profesional): tienen
 * que venir de `useCallback`.
 */
export function useDiaYHora({
  activo,
  pedirDias,
  pedirHorarios,
  fechaInicial = null,
}: {
  activo: boolean;
  pedirDias: () => Promise<RespuestaDias>;
  pedirHorarios: (fecha: string) => Promise<RespuestaHorarios>;
  /** Día que arranca elegido, si tiene lugar. Si no, el primero que tenga. */
  fechaInicial?: string | null;
}) {
  // null = cargando.
  const [dias, setDias] = useState<string[] | "error" | null>(null);
  const [fecha, setFecha] = useState<string | null>(fechaInicial);
  const [horarios, setHorarios] = useState<HorarioLibre[] | "error" | null>(null);
  const [reintentoDias, setReintentoDias] = useState(0);
  const [reintentoHorarios, setReintentoHorarios] = useState(0);
  const [cargandoDias, iniciarDias] = useTransition();
  const [cargandoHorarios, iniciarHorarios] = useTransition();

  useEffect(() => {
    if (!activo) return;
    let vigente = true; // descarta respuestas de selecciones anteriores
    iniciarDias(async () => {
      const respuesta = await pedirDias().catch(() => ({ ok: false as const }));
      if (!vigente) return;
      if (!respuesta.ok) {
        setDias("error");
        return;
      }
      const disponibles = respuesta.dias;
      setDias(disponibles);
      setFecha((actual) => (actual && disponibles.includes(actual) ? actual : (disponibles[0] ?? null)));
    });
    return () => {
      vigente = false;
    };
  }, [activo, pedirDias, reintentoDias]);

  useEffect(() => {
    if (!activo || !fecha) return;
    let vigente = true;
    iniciarHorarios(async () => {
      const respuesta = await pedirHorarios(fecha).catch(() => ({ ok: false as const }));
      if (vigente) setHorarios(respuesta.ok ? respuesta.horarios : "error");
    });
    return () => {
      vigente = false;
    };
  }, [activo, pedirHorarios, fecha, reintentoHorarios]);

  return {
    dias,
    fecha,
    horarios,
    cargandoDias,
    cargandoHorarios,
    elegirFecha(nueva: string) {
      if (nueva === fecha) return;
      setFecha(nueva);
      setHorarios(null);
    },
    /** Lo cargado ya no sirve (cambió lo elegido, o ese horario lo tomó otra persona). */
    olvidar() {
      setDias(null);
      setHorarios(null);
    },
    reintentarDias() {
      setDias(null);
      setHorarios(null);
      setReintentoDias((n) => n + 1);
    },
    reintentarHorarios() {
      setHorarios(null);
      setReintentoHorarios((n) => n + 1);
    },
  };
}

/** La tira de días y los horarios del día elegido. */
export function DiaYHora({
  selector,
  hoy,
  horizonte,
  tz,
  telefono,
  elegido,
  onElegir,
  sinDias,
}: {
  selector: ReturnType<typeof useDiaYHora>;
  hoy: string;
  /** Cuántos días mostrar, contando hoy. */
  horizonte: number;
  tz: string;
  telefono: string | null;
  elegido?: string;
  onElegir: (h: HorarioLibre) => void;
  /** Qué decir si ningún día tiene lugar. */
  sinDias: React.ReactNode;
}) {
  const { dias, fecha, horarios } = selector;
  const todosLosDias = useMemo(() => Array.from({ length: horizonte }, (_, i) => sumarDias(hoy, i)), [hoy, horizonte]);
  const diasLibres = Array.isArray(dias) ? dias : null;

  // Centra el día elegido moviendo solo la tira: scrollIntoView también movería la página.
  const tira = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const contenedor = tira.current;
    const dia = contenedor?.querySelector('[aria-pressed="true"]');
    if (!contenedor || !dia) return;
    const c = contenedor.getBoundingClientRect();
    const d = dia.getBoundingClientRect();
    contenedor.scrollBy({ left: d.left - c.left - (c.width - d.width) / 2, behavior: comportamientoScroll() });
  }, [fecha]);

  return (
    <>
      <div ref={tira} className="-mx-4 overflow-x-auto px-4 pb-2 [scrollbar-width:none]">
        <ul className="flex gap-2">
          {todosLosDias.map((d) => {
            const disponible = diasLibres?.includes(d) ?? false;
            const activo = d === fecha;
            return (
              <li key={d}>
                <button
                  type="button"
                  disabled={!disponible}
                  aria-pressed={activo}
                  aria-label={formatFechaISO(d, { weekday: "long", day: "numeric", month: "long" })}
                  onClick={() => selector.elegirFecha(d)}
                  className={cx(
                    "flex w-16 flex-col items-center rounded-2xl border py-2.5 transition enabled:active:scale-95",
                    activo
                      ? "border-marca-700 bg-marca-700 text-white shadow-[0_8px_18px_-8px_rgb(31_77_58/0.8)]"
                      : disponible
                        ? "border-zinc-200 bg-white hover:border-marca-300 hover:bg-marca-50/50"
                        : "border-transparent bg-zinc-100/70 text-zinc-300",
                    dias === null && "animate-pulse",
                  )}
                >
                  <span className="text-[11px] font-semibold uppercase">
                    {formatFechaISO(d, { weekday: "short" }).replace(".", "")}
                  </span>
                  <span className="font-display text-xl font-bold leading-tight">{formatFechaISO(d, { day: "numeric" })}</span>
                  <span className="text-[11px]">{formatFechaISO(d, { month: "short" }).replace(".", "")}</span>
                </button>
              </li>
            );
          })}
        </ul>
      </div>

      <div className="mt-4">
        {selector.cargandoDias || dias === null ? (
          <Cargando />
        ) : dias === "error" ? (
          <SinHorarios telefono={telefono} onReintentar={selector.reintentarDias}>
            No pudimos cargar los horarios.
          </SinHorarios>
        ) : dias.length === 0 ? (
          <SinHorarios telefono={telefono}>{sinDias}</SinHorarios>
        ) : fecha ? (
          <>
            <p className="mb-3 text-sm font-semibold text-zinc-700 first-letter:uppercase">
              {formatFechaISO(fecha, { weekday: "long", day: "numeric", month: "long" })}
            </p>
            {selector.cargandoHorarios || horarios === null ? (
              <Cargando />
            ) : horarios === "error" ? (
              <SinHorarios telefono={telefono} onReintentar={selector.reintentarHorarios}>
                No pudimos cargar los horarios.
              </SinHorarios>
            ) : horarios.length === 0 ? (
              <SinHorarios telefono={telefono}>Ya no quedan horarios este día. Elegí otro.</SinHorarios>
            ) : (
              <GrillaHorarios horarios={horarios} tz={tz} elegido={elegido} onElegir={onElegir} />
            )}
          </>
        ) : null}
      </div>
    </>
  );
}

function GrillaHorarios({
  horarios,
  tz,
  elegido,
  onElegir,
}: {
  horarios: HorarioLibre[];
  tz: string;
  elegido?: string;
  onElegir: (h: HorarioLibre) => void;
}) {
  const grupos: { titulo: string; lista: HorarioLibre[] }[] = [
    { titulo: "Mañana", lista: [] },
    { titulo: "Tarde", lista: [] },
    { titulo: "Noche", lista: [] },
  ];
  for (const h of horarios) {
    const hora = Number(formatHora(h.inicio, tz).slice(0, 2));
    grupos[hora < 12 ? 0 : hora < 19 ? 1 : 2].lista.push(h);
  }
  // Entran escalonados (18 ms cada uno, hasta 280 ms): se lee el orden sin hacer esperar.
  const orden = new Map(horarios.map((h, i) => [h.inicio, i]));
  return (
    <div className="space-y-4">
      {grupos
        .filter((g) => g.lista.length)
        .map((g) => (
          <div key={g.titulo}>
            <p className="mb-2 text-[11px] font-bold uppercase tracking-[0.14em] text-zinc-500">{g.titulo}</p>
            <ul className="grid grid-cols-4 gap-2 sm:grid-cols-6">
              {g.lista.map((h) => (
                <li
                  key={h.inicio}
                  className="animate-chip"
                  style={{ animationDelay: `${Math.min((orden.get(h.inicio) ?? 0) * 18, 280)}ms` }}
                >
                  <button
                    type="button"
                    onClick={() => onElegir(h)}
                    aria-pressed={h.inicio === elegido}
                    className={cx(
                      "w-full rounded-xl border py-3 text-sm font-semibold tabular-nums transition hover:border-marca-700 hover:bg-marca-700 hover:text-white active:scale-95",
                      h.inicio === elegido ? "border-marca-700 bg-marca-700 text-white" : "border-zinc-200 bg-white",
                    )}
                  >
                    {formatHora(h.inicio, tz)}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        ))}
    </div>
  );
}

function SinHorarios({
  children,
  telefono,
  onReintentar,
}: {
  children: React.ReactNode;
  telefono: string | null;
  onReintentar?: () => void;
}) {
  return (
    <div className="rounded-2xl border border-dashed border-zinc-300 bg-white p-6 text-center text-sm text-zinc-600">
      <p role={onReintentar ? "alert" : undefined}>{children}</p>
      {onReintentar || telefono ? (
        <div className="mt-3 flex flex-wrap items-center justify-center gap-2">
          {onReintentar ? (
            <Boton type="button" variante="secundario" onClick={onReintentar}>
              Reintentar
            </Boton>
          ) : null}
          {telefono ? (
            <a
              href={linkWhatsApp(telefono)}
              target="_blank"
              className="inline-flex min-h-11 items-center gap-1.5 rounded-xl px-3 font-semibold text-marca-700 hover:bg-marca-50"
            >
              <IconoWhatsApp className="size-4" />
              Escribile por WhatsApp
            </a>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

function Cargando() {
  return (
    <div className="grid grid-cols-4 gap-2 sm:grid-cols-6" aria-label="Cargando">
      {Array.from({ length: 8 }).map((_, i) => (
        <span key={i} className="h-11 animate-pulse rounded-xl bg-zinc-100" />
      ))}
    </div>
  );
}

/** Con "reducir movimiento" activado en el celular, se va directo. */
export function comportamientoScroll(): ScrollBehavior {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth";
}
