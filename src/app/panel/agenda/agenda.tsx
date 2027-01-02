"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore, useTransition } from "react";
import Link from "next/link";
import FullCalendar, { type CalendarRef, type EventInput, type EventSourceFuncInfo } from "@fullcalendar/react";
import dayGridPlugin from "@fullcalendar/react/daygrid";
import timeGridPlugin from "@fullcalendar/react/timegrid";
import listPlugin from "@fullcalendar/react/list";
import interactionPlugin from "@fullcalendar/react/interaction";
import formaTheme from "@fullcalendar/react/themes/forma";
import esLocale from "@fullcalendar/react/locales/es";
import "@fullcalendar/react/skeleton.css";
import "@fullcalendar/react/themes/forma/theme.css";
import "@fullcalendar/react/themes/forma/palettes/purple.css";
import { Modal } from "@/components/modal";
import { Aviso, Boton, Casilla, Insignia, Select } from "@/components/ui";
import { errorDeConexion } from "@/lib/accion-segura";
import { fechaLocalISO, formatDuracion, formatFechaCorta, formatFechaLarga, formatHora, formatPrecio, sumarDias } from "@/lib/fechas";
import { linkWhatsAppCliente } from "@/lib/whatsapp";
import { ESTADOS_TURNO, type EstadoTurno, type Profesional, type Servicio } from "@/lib/tipos";
import type { EventoAgenda } from "@/lib/datos-panel";
import { cambiarEstadoTurno, moverTurno } from "./acciones";
import { FormularioTurno, type ValoresIniciales } from "./formulario-turno";
import { useDeslizarAgenda } from "./deslizar";

type Props = {
  tz: string;
  esDueno: boolean;
  miProfesionalId: string | null;
  profesionales: Pick<Profesional, "id" | "nombre" | "color">[];
  servicios: Pick<Servicio, "id" | "nombre" | "duracion_min">[];
  asignaciones: { profesional_id: string; servicio_id: string; duracion_min: number }[];
  abrirNuevo: boolean;
  clienteNuevo?: ValoresIniciales["cliente"];
  nombreNegocio: string;
};

const COLOR_ESTADO: Record<EstadoTurno, "ambar" | "verde" | "rojo" | "gris"> = {
  pendiente: "ambar",
  confirmado: "verde",
  cancelado: "rojo",
  completado: "gris",
  ausente: "rojo",
};

const MOVIL = "(max-width: 640px)";
function suscribirMovil(avisar: () => void) {
  const mq = window.matchMedia(MOVIL);
  mq.addEventListener("change", avisar);
  return () => mq.removeEventListener("change", avisar);
}

/** Con qué día y hora arranca un turno nuevo: la próxima media hora, o las 10 si ya es muy tarde o temprano. */
function proximaMediaHora(tz: string, ahora = new Date()) {
  const fecha = fechaLocalISO(ahora, tz);
  const [h, m] = formatHora(ahora, tz).split(":").map(Number);
  const minutos = Math.ceil(((h % 24) * 60 + m) / 30) * 30;
  if (minutos > 21 * 60 + 30) return { fecha: sumarDias(fecha, 1), hora: "10:00" };
  if (minutos < 8 * 60) return { fecha, hora: "10:00" };
  const dos = (n: number) => String(n).padStart(2, "0");
  return { fecha, hora: `${dos(Math.floor(minutos / 60))}:${dos(minutos % 60)}` };
}

/** "jue, 7 ene a las 10:00". Con la fecha: en la vista de mes se puede pasar a otra semana. */
function diaYHora(instante: Date, tz: string) {
  return `${formatFechaCorta(instante, tz)} a las ${formatHora(instante, tz)}`;
}

/** Un turno arrastrado a otro horario, a la espera de que se confirme. */
type Movimiento = {
  id: string;
  nombre: string;
  inicioViejo: Date;
  inicio: Date;
  fin: Date;
  puedeAvisar: boolean;
  revertir: () => void;
};

export function Agenda(props: Props) {
  const { tz, esDueno, miProfesionalId, profesionales, servicios, asignaciones, nombreNegocio } = props;
  const calendario = useRef<CalendarRef>(null);
  const [filtro, setFiltro] = useState<string>(esDueno ? "" : (miProfesionalId ?? ""));
  const [seleccionado, setSeleccionado] = useState<EventoAgenda | null>(null);
  const [nuevo, setNuevo] = useState<ValoresIniciales | null>(() =>
    props.abrirNuevo
      ? { ...proximaMediaHora(tz), profesional_id: miProfesionalId ?? undefined, cliente: props.clienteNuevo }
      : null,
  );
  const [movimiento, setMovimiento] = useState<Movimiento | null>(null);
  const [avisar, setAvisar] = useState(true);
  const [moviendo, iniciarMovimiento] = useTransition();
  // Aparte de `aviso`: queda hasta que lo cierren o agenden otro turno.
  const [agendado, setAgendado] = useState<{ texto: string; whatsapp: string } | null>(null);
  const yaMostroAhora = useRef(false);
  const [aviso, setAviso] = useState<{ tipo: "error" | "exito"; texto: string } | null>(null);
  const [pendiente, iniciar] = useTransition();
  // null mientras no se sabe (en el servidor y al hidratar): recién ahí se arma el calendario.
  // Así arranca en la vista que toca, y sus fechas no se escriben en el servidor, donde
  // Intl puede usar otros espacios que el navegador y React rearmaría la página.
  const esMovil = useSyncExternalStore(suscribirMovil, () => window.matchMedia(MOVIL).matches, () => null);
  const [confirmarCancelar, setConfirmarCancelar] = useState(false);
  const zonaDeslizable = useRef<HTMLDivElement>(null);
  // Mientras FullCalendar arrastra un turno o elige un horario, deslizar no cambia de día.
  const arrastrando = useRef(false);

  useDeslizarAgenda(zonaDeslizable, {
    anterior: () => calendario.current?.getApi().prev(),
    siguiente: () => calendario.current?.getApi().next(),
    ocupado: arrastrando,
  });

  const vistaInicial = esMovil ? "timeGridDay" : "timeGridWeek";
  const calendarioListo = esMovil !== null;
  useEffect(() => {
    // Solo si cambia el ancho (girar el celular, achicar la ventana).
    const api = calendario.current?.getApi();
    if (api && api.view.type !== vistaInicial) api.changeView(vistaInicial);
  }, [vistaInicial]);

  useEffect(() => {
    if (!aviso) return;
    const t = setTimeout(() => setAviso(null), 4000);
    return () => clearTimeout(t);
  }, [aviso]);

  const refrescar = useCallback(() => calendario.current?.getApi().refetchEvents(), []);

  const cargarEventos = useCallback(
    async (info: EventSourceFuncInfo): Promise<EventInput[]> => {
      const parametros = new URLSearchParams({ desde: info.start.toISOString(), hasta: info.end.toISOString() });
      if (filtro) parametros.set("profesional_id", filtro);
      const respuesta = await fetch(`/api/agenda/eventos?${parametros}`, { cache: "no-store" });
      if (!respuesta.ok) throw new Error(`Error ${respuesta.status} al cargar la agenda`);
      const eventos: EventoAgenda[] = await respuesta.json();
      return eventos.map((e) => ({
        id: e.id,
        title: e.titulo,
        start: e.inicio,
        end: e.fin,
        color: e.color,
        display: e.tipo === "bloqueo" ? "background" : undefined,
        editable:
          (e.turno?.estado === "pendiente" || e.turno?.estado === "confirmado") && (esDueno || e.profesional_id === miProfesionalId),
        extendedProps: { evento: e },
      }));
    },
    [filtro, esDueno, miProfesionalId],
  );

  // Se registra acá y no con la prop `events`: con la prop, FullCalendar pide los
  // eventos al renderizar y la respuesta puede llegar antes de que se monte.
  useEffect(() => {
    if (!calendarioListo) return;
    const fuente = calendario.current?.getApi().addEventSource(cargarEventos);
    return () => fuente?.remove();
  }, [cargarEventos, calendarioListo]);

  function abrirNuevo(inicio: Date) {
    if (!puedeAgendar) return;
    setNuevo({
      fecha: fechaLocalISO(inicio, tz),
      hora: formatHora(inicio, tz),
      profesional_id: filtro || miProfesionalId || undefined,
    });
  }

  function dejarComoEstaba() {
    if (!movimiento || moviendo) return;
    movimiento.revertir();
    setMovimiento(null);
  }

  function confirmarMovimiento() {
    if (!movimiento) return;
    const { id, inicio, fin, puedeAvisar, revertir } = movimiento;
    iniciarMovimiento(async () => {
      const r = await moverTurno({
        id,
        inicio: inicio.toISOString(),
        fin: fin.toISOString(),
        avisar: puedeAvisar && avisar,
      }).catch(errorDeConexion);
      setMovimiento(null);
      if (r.error) {
        revertir();
        setAviso({ tipo: "error", texto: r.error });
      } else {
        setAviso({ tipo: "exito", texto: `Turno movido a las ${formatHora(inicio, tz)}` });
        refrescar();
      }
    });
  }

  /**
   * En el celular, al entrar, deja a la vista la hora actual. El calendario no tiene
   * scroll propio, así que se desplaza la página hasta la línea de "ahora".
   */
  function mostrarAhora(linea: HTMLElement, intentos = 60) {
    if (yaMostroAhora.current || !linea.isConnected || !esMovil) return;
    // La línea se monta antes de que FullCalendar mida la grilla y la ubique.
    if (!linea.style.top) {
      if (intentos > 0) requestAnimationFrame(() => mostrarAhora(linea, intentos - 1));
      return;
    }
    yaMostroAhora.current = true;
    const horaActual = Number(formatHora(new Date(), tz).slice(0, 2)) % 24;
    if (horaActual < 7 || horaActual >= 23) return;
    const arriba = window.scrollY + linea.getBoundingClientRect().top - window.innerHeight / 2;
    window.scrollTo({ top: arriba, behavior: "instant" });
  }

  function cambiarEstado(id: string, estado: EstadoTurno) {
    setConfirmarCancelar(false);
    iniciar(async () => {
      const r = await cambiarEstadoTurno({ id, estado }).catch(errorDeConexion);
      setAviso(r.error ? { tipo: "error", texto: r.error } : { tipo: "exito", texto: r.mensaje ?? "Listo" });
      if (!r.error) {
        setSeleccionado(null);
        refrescar();
      }
    });
  }

  const profesionalesParaNuevo = esDueno ? profesionales : profesionales.filter((p) => p.id === miProfesionalId);
  const puedeAgendar = profesionalesParaNuevo.length > 0 && servicios.length > 0;
  const turno = seleccionado?.turno;
  const yaEmpezo = turno ? new Date(turno.inicio) <= new Date() : false;

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        {esDueno && profesionales.length > 1 ? (
          <Select
            aria-label="Filtrar por profesional"
            value={filtro}
            onChange={(e) => setFiltro(e.target.value)}
            className="w-auto min-w-44"
          >
            <option value="">Todo el equipo</option>
            {profesionales.map((p) => (
              <option key={p.id} value={p.id}>
                {p.nombre}
              </option>
            ))}
          </Select>
        ) : null}
        <div className="flex-1" />
        <Boton
          disabled={!puedeAgendar}
          onClick={() => setNuevo({ ...proximaMediaHora(tz), profesional_id: filtro || miProfesionalId || undefined })}
        >
          + Nuevo turno
        </Boton>
      </div>

      {esDueno && profesionales.length > 1 ? (
        <div className="mb-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-zinc-600">
          {profesionales.map((p) => (
            <span key={p.id} className="inline-flex items-center gap-1.5">
              <span className="size-2.5 rounded-full" style={{ background: p.color }} />
              {p.nombre}
            </span>
          ))}
        </div>
      ) : null}

      {aviso || agendado ? (
        <div className="fixed inset-x-4 bottom-24 z-40 space-y-2 sm:inset-x-auto sm:right-6 sm:w-96 lg:bottom-6">
          {agendado ? (
            <Aviso tipo="exito" className="shadow-lg">
              <div className="flex items-start justify-between gap-2">
                <p>{agendado.texto}</p>
                <button
                  type="button"
                  aria-label="Cerrar aviso"
                  onClick={() => setAgendado(null)}
                  className="-m-2 grid size-9 shrink-0 place-items-center rounded-full hover:bg-black/5"
                >
                  ✕
                </button>
              </div>
              <a
                href={agendado.whatsapp}
                target="_blank"
                className="mt-2 inline-flex h-11 w-full items-center justify-center rounded-xl bg-emerald-600 text-sm font-semibold text-white hover:bg-emerald-700"
              >
                Mandarle los datos por WhatsApp
              </a>
            </Aviso>
          ) : null}
          {aviso ? (
            <Aviso tipo={aviso.tipo} className="shadow-lg">
              {aviso.texto}
            </Aviso>
          ) : null}
        </div>
      ) : null}

      {esMovil ? <p className="mb-2 text-center text-xs text-zinc-500">Deslizá a los costados para cambiar de día</p> : null}

      <div className="overflow-hidden rounded-2xl border border-zinc-200 bg-white p-2 sm:p-4">
        <div ref={zonaDeslizable} className="touch-pan-y touch-pinch-zoom">
        {calendarioListo ? (
        <FullCalendar
          ref={calendario}
          plugins={[formaTheme, dayGridPlugin, timeGridPlugin, listPlugin, interactionPlugin]}
          locale={esLocale}
          timeZone={tz}
          initialView={vistaInicial}
          headerToolbar={{ start: "prev,next today", center: "title", end: "timeGridDay,timeGridWeek,listWeek" }}
          height="auto"
          allDaySlot={false}
          nowIndicator
          nowIndicatorLineDidMount={(info) => mostrarAhora(info.el)}
          slotMinTime="07:00:00"
          slotMaxTime="23:00:00"
          slotDuration="00:15:00"
          scrollTime="08:00:00"
          firstDay={1}
          editable
          selectable
          longPressDelay={350}
          // Solo impide superponer turnos del mismo profesional (la base lo valida igual).
          eventOverlap={(fijo, movido) =>
            fijo.display === "background" ||
            (fijo.extendedProps.evento as EventoAgenda | undefined)?.profesional_id !==
              (movido?.extendedProps.evento as EventoAgenda | undefined)?.profesional_id
          }
          eventDragStart={() => (arrastrando.current = true)}
          eventDragStop={() => (arrastrando.current = false)}
          eventResizeStart={() => (arrastrando.current = true)}
          eventResizeStop={() => (arrastrando.current = false)}
          eventSourceFailure={() => setAviso({ tipo: "error", texto: "No pudimos cargar la agenda. Recargá la página." })}
          eventClick={(info) => {
            const ev = info.event.extendedProps.evento as EventoAgenda | undefined;
            if (ev?.tipo === "turno") setSeleccionado(ev);
          }}
          // En pantallas táctiles, select pide mantener apretado; dateClick responde a un toque.
          dateClick={(info) => abrirNuevo(info.date)}
          select={(info) => {
            abrirNuevo(info.start);
            calendario.current?.getApi().unselect();
          }}
          eventDrop={(info) => {
            const t = (info.event.extendedProps.evento as EventoAgenda).turno!;
            setAvisar(true);
            setMovimiento({
              id: info.event.id,
              nombre: t.nombre_reserva ?? t.cliente?.nombre ?? "este cliente",
              inicioViejo: info.oldEvent.start!,
              inicio: info.event.start!,
              fin: info.event.end!,
              puedeAvisar: Boolean(t.cliente?.email) && new Date(t.inicio) > new Date(),
              revertir: info.revert,
            });
          }}
          eventResize={async (info) => {
            const r = await moverTurno({
              id: info.event.id,
              inicio: info.event.start!.toISOString(),
              fin: info.event.end!.toISOString(),
            }).catch(errorDeConexion);
            if (r.error) {
              info.revert();
              setAviso({ tipo: "error", texto: r.error });
            } else {
              const minutos = Math.round((info.event.end!.getTime() - info.event.start!.getTime()) / 60000);
              setAviso({ tipo: "exito", texto: `Ahora dura ${formatDuracion(minutos)}` });
              refrescar();
            }
          }}
        />
        ) : (
          <div role="status" aria-label="Cargando la agenda" className="h-[70dvh] animate-pulse rounded-xl bg-zinc-100" />
        )}
        </div>
      </div>

      <Modal abierto={Boolean(nuevo)} onCerrar={() => setNuevo(null)} titulo="Nuevo turno">
        {nuevo ? (
          <FormularioTurno
            key={`${nuevo.fecha}-${nuevo.hora}`}
            profesionales={profesionalesParaNuevo}
            servicios={servicios}
            asignaciones={asignaciones}
            inicial={nuevo}
            buscaClientes={esDueno}
            onListo={(mensaje = "Turno agendado.", whatsapp) => {
              setNuevo(null);
              setAgendado(whatsapp ? { texto: mensaje, whatsapp } : null);
              setAviso(whatsapp ? null : { tipo: "exito", texto: mensaje });
              refrescar();
            }}
          />
        ) : null}
      </Modal>

      <Modal abierto={Boolean(movimiento)} onCerrar={dejarComoEstaba} titulo="Mover turno">
        {movimiento ? (
          <div className="space-y-4">
            <p>
              ¿Mover el turno de {movimiento.nombre} del {diaYHora(movimiento.inicioViejo, tz)} al{" "}
              {diaYHora(movimiento.inicio, tz)}?
            </p>
            {movimiento.puedeAvisar ? (
              <Casilla
                etiqueta="Avisarle por mail"
                checked={avisar}
                disabled={moviendo}
                onChange={(e) => setAvisar(e.target.checked)}
              />
            ) : null}
            <div className="grid grid-cols-2 gap-2">
              <Boton variante="secundario" disabled={moviendo} onClick={dejarComoEstaba}>
                Dejarlo como estaba
              </Boton>
              <Boton disabled={moviendo} onClick={confirmarMovimiento}>
                {moviendo ? "Moviendo…" : "Mover"}
              </Boton>
            </div>
          </div>
        ) : null}
      </Modal>

      <Modal
        abierto={Boolean(turno)}
        onCerrar={() => {
          setSeleccionado(null);
          setConfirmarCancelar(false);
        }}
        titulo={turno?.nombre_reserva ?? turno?.cliente?.nombre ?? "Turno"}
      >
        {turno ? (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center gap-2">
              <Insignia color={COLOR_ESTADO[turno.estado]}>{ESTADOS_TURNO[turno.estado]}</Insignia>
              {turno.origen === "online" ? <Insignia color="violeta">Reserva online</Insignia> : null}
              {turno.turno_fijo_id ? <Insignia color="gris">Turno fijo</Insignia> : null}
            </div>
            <dl className="space-y-2 text-sm">
              <Fila titulo="Cuándo">
                <span className="inline-block first-letter:uppercase">{formatFechaLarga(turno.inicio, tz)}</span>, {formatHora(turno.inicio, tz)} a{" "}
                {formatHora(turno.fin, tz)} h
              </Fila>
              <Fila titulo="Servicio">{turno.servicio?.nombre}</Fila>
              <Fila titulo="Profesional">{turno.profesional?.nombre}</Fila>
              {turno.precio !== null ? <Fila titulo="Precio">{formatPrecio(turno.precio)}</Fila> : null}
              <Fila titulo="Celular">{turno.cliente?.telefono}</Fila>
              {turno.cliente?.email ? <Fila titulo="Email">{turno.cliente.email}</Fila> : null}
              {turno.notas ? <Fila titulo="Notas">{turno.notas}</Fila> : null}
            </dl>
            {turno.cliente?.telefono ? (
              <a
                href={linkWhatsAppCliente(
                  turno.cliente.telefono,
                  `Hola ${(turno.nombre_reserva ?? turno.cliente.nombre).split(" ")[0]}! Te escribimos de ${nombreNegocio} por tu turno del ${formatFechaLarga(turno.inicio, tz)} a las ${formatHora(turno.inicio, tz)} h.`,
                )}
                target="_blank"
                className="inline-flex h-11 w-full items-center justify-center rounded-xl bg-emerald-600 text-sm font-semibold text-white hover:bg-emerald-700"
              >
                Escribir por WhatsApp
              </a>
            ) : null}
            <div className="grid grid-cols-2 gap-2">
              {turno.estado === "pendiente" ? (
                <Boton disabled={pendiente} onClick={() => cambiarEstado(turno.id, "confirmado")}>
                  Confirmar
                </Boton>
              ) : null}
              {yaEmpezo && turno.estado === "confirmado" ? (
                <Boton variante="secundario" disabled={pendiente} onClick={() => cambiarEstado(turno.id, "completado")}>
                  Marcar atendido
                </Boton>
              ) : null}
              {yaEmpezo && (turno.estado === "pendiente" || turno.estado === "confirmado") ? (
                <Boton variante="secundario" disabled={pendiente} onClick={() => cambiarEstado(turno.id, "ausente")}>
                  No asistió
                </Boton>
              ) : null}
              {turno.estado === "pendiente" || turno.estado === "confirmado" ? (
                confirmarCancelar ? (
                  <Boton variante="peligro" disabled={pendiente} onClick={() => cambiarEstado(turno.id, "cancelado")}>
                    Sí, cancelar
                  </Boton>
                ) : (
                  <Boton variante="peligro" disabled={pendiente} onClick={() => setConfirmarCancelar(true)}>
                    Cancelar turno
                  </Boton>
                )
              ) : null}
            </div>
            <Link href={`/panel/turnos/${turno.id}`} className="block text-center text-sm font-semibold text-marca-700 hover:underline">
              Ver detalle completo
            </Link>
          </div>
        ) : null}
      </Modal>
    </div>
  );
}

function Fila({ titulo, children }: { titulo: string; children: React.ReactNode }) {
  return (
    <div className="flex gap-3">
      <dt className="w-24 shrink-0 text-zinc-500">{titulo}</dt>
      <dd className="min-w-0 font-medium">{children}</dd>
    </div>
  );
}
