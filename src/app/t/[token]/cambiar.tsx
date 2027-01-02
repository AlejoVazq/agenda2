"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { BotonEnviar, MensajeAccion, useFormulario } from "@/components/formularios";
import { DiaYHora, comportamientoScroll, useDiaYHora } from "@/components/horarios";
import { Aviso, Boton } from "@/components/ui";
import { fechaLocalISO, formatFechaLarga, formatHora } from "@/lib/fechas";
import type { EstadoAccion, HorarioLibre } from "@/lib/tipos";
import { cambiarTurno, diasParaCambiar, horariosParaCambiar } from "./acciones";

/** Cambiar el día o la hora: mismo servicio, misma persona y mismo precio. */
export function CambiarTurno({
  token,
  puede,
  inicio,
  tz,
  hoy,
  horizonte,
  telefono,
  negocio,
  confirmaAMano,
  cancelacionMinHoras,
}: {
  token: string;
  /** False si ya no se puede: queda solo el resultado del último cambio. */
  puede: boolean;
  inicio: string;
  tz: string;
  hoy: string;
  horizonte: number;
  telefono: string | null;
  negocio: string;
  /** El negocio confirma a mano: el horario nuevo también lo tiene que confirmar. */
  confirmaAMano: boolean;
  cancelacionMinHoras: number;
}) {
  const [abierto, setAbierto] = useState(false);
  const [elegido, setElegido] = useState<HorarioLibre | null>(null);
  const [avisoHorario, setAvisoHorario] = useState<string | null>(null);
  const { estado, accion } = useFormulario(async (prev: EstadoAccion, formData: FormData) => {
    const resultado = await cambiarTurno(token, prev, formData);
    if (resultado.ok) cerrar();
    // Si otra persona tomó el horario un instante antes, volver a elegir.
    if (resultado.error?.includes("horario")) {
      setAvisoHorario(resultado.error);
      setElegido(null);
    }
    return resultado;
  });
  const selector = useDiaYHora({
    activo: abierto && !elegido,
    pedirDias: useCallback(() => diasParaCambiar(token, hoy, horizonte), [token, hoy, horizonte]),
    pedirHorarios: useCallback((fecha: string) => horariosParaCambiar(token, fecha), [token]),
    fechaInicial: fechaLocalISO(inicio, tz),
  });

  function cerrar() {
    setAbierto(false);
    setElegido(null);
    setAvisoHorario(null);
    selector.olvidar();
  }

  // Al abrir, o al pasar a confirmar y volver, se muestra el comienzo de la tarjeta.
  const tarjeta = useRef<HTMLElement>(null);
  useEffect(() => {
    if (abierto) tarjeta.current?.scrollIntoView({ block: "start", behavior: comportamientoScroll() });
  }, [abierto, elegido]);

  if (!abierto) {
    return (
      <div className="space-y-3">
        {estado.ok ? <MensajeAccion estado={estado} /> : null}
        {puede ? (
          <Boton variante="secundario" className="w-full" onClick={() => setAbierto(true)}>
            Cambiar día u hora
          </Boton>
        ) : null}
      </div>
    );
  }

  const yaNoSeCambia = elegido && Date.parse(elegido.inicio) - cancelacionMinHoras * 3_600_000 < Date.now();

  return (
    <section
      ref={tarjeta}
      aria-labelledby="t-cambiar"
      className="scroll-mt-4 rounded-3xl bg-white p-4 shadow-suave ring-1 ring-zinc-200/60"
    >
      <h2 id="t-cambiar" className="font-display text-xl font-bold">
        {elegido ? "¿Cambiamos tu turno?" : "Elegí el día y la hora nuevos"}
      </h2>

      {elegido ? (
        <form action={accion} className="mt-3 space-y-4">
          <input type="hidden" name="inicio" value={elegido.inicio} />
          <dl className="space-y-3 rounded-2xl bg-marca-50/70 p-4 text-sm ring-1 ring-marca-100">
            <div>
              <dt className="text-marca-900/80">Ahora</dt>
              <dd className="text-zinc-600 line-through first-letter:uppercase">{cuando(inicio, tz)}</dd>
            </div>
            <div>
              <dt className="text-marca-900/80">Queda para</dt>
              <dd className="text-base font-bold text-marca-950 first-letter:uppercase">{cuando(elegido.inicio, tz)}</dd>
            </div>
          </dl>
          {confirmaAMano ? <Aviso tipo="info">{negocio} tiene que confirmar el horario nuevo. Te avisarán.</Aviso> : null}
          {yaNoSeCambia ? (
            <Aviso tipo="alerta">Falta poco para ese horario: después no vas a poder cambiarlo ni cancelarlo online.</Aviso>
          ) : null}
          <MensajeAccion estado={estado} />
          <div className="flex flex-col gap-2 sm:flex-row-reverse">
            <BotonEnviar className="sm:flex-1" pendiente="Cambiando…">
              Cambiar mi turno
            </BotonEnviar>
            <Boton type="button" variante="secundario" className="sm:flex-1" onClick={() => setElegido(null)}>
              Elegir otro
            </Boton>
          </div>
        </form>
      ) : (
        <>
          <p className="mb-4 mt-1 text-sm text-zinc-600">Ahora es {cuando(inicio, tz)}.</p>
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
            telefono={telefono}
            onElegir={(h) => {
              setAvisoHorario(null);
              setElegido(h);
            }}
            sinDias="No hay otros horarios libres en los próximos días."
          />
          <Boton type="button" variante="fantasma" className="mt-4 w-full" onClick={cerrar}>
            Dejarlo como está
          </Boton>
        </>
      )}
    </section>
  );
}

function cuando(inicio: string, tz: string) {
  return `${formatFechaLarga(inicio, tz)}, ${formatHora(inicio, tz)} h`;
}
