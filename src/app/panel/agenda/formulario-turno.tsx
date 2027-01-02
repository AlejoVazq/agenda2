"use client";

import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { BotonEnviar, MensajeAccion, useFormulario } from "@/components/formularios";
import { Campo, cx, Input, Select, Textarea } from "@/components/ui";
import { formatDuracion } from "@/lib/fechas";
import { CARACTERISTICA } from "@/lib/telefono-local";
import type { Profesional, Servicio } from "@/lib/tipos";
import { buscarClientes, crearTurnoPanel, type ClienteSugerido, type ResultadoTurno } from "./acciones";

export type ValoresIniciales = {
  fecha: string;
  hora: string;
  profesional_id?: string;
  /** Al pedir un turno desde la ficha de un cliente, llega con sus datos. */
  cliente?: { nombre: string; telefono: string; email: string | null };
};

export function FormularioTurno({
  profesionales,
  servicios,
  asignaciones,
  inicial,
  buscaClientes,
  onListo,
}: {
  profesionales: Pick<Profesional, "id" | "nombre">[];
  servicios: Pick<Servicio, "id" | "nombre" | "duracion_min">[];
  asignaciones: { profesional_id: string; servicio_id: string; duracion_min: number }[];
  inicial: ValoresIniciales;
  /** Solo el dueño lee las fichas de clientes. */
  buscaClientes: boolean;
  onListo: (mensaje?: string, whatsapp?: string) => void;
}) {
  const { estado, accion, valor, intento } = useFormulario(async (prev: ResultadoTurno, formData: FormData) => {
    const r = await crearTurnoPanel(prev, formData);
    if (r.ok) onListo(r.mensaje, r.whatsapp);
    return r;
  });
  const [profesionalId, setProfesionalId] = useState(inicial.profesional_id ?? profesionales[0]?.id ?? "");
  const e = estado.errores ?? {};
  // Controlados acá para que lo elegido de las sugerencias no se pierda si la acción falla.
  const [cliente, setCliente] = useState({
    nombre: inicial.cliente?.nombre ?? "",
    telefono: inicial.cliente?.telefono ?? "",
    email: inicial.cliente?.email ?? "",
  });

  // Primero los servicios que hace el profesional elegido.
  // Con su duración: la propia del profesional o la del servicio.
  const duracionDe = new Map(
    asignaciones.filter((a) => a.profesional_id === profesionalId).map((a) => [a.servicio_id, a.duracion_min]),
  );
  const hace = new Set(duracionDe.keys());
  const ordenados = [...servicios].sort((a, b) => Number(hace.has(b.id)) - Number(hace.has(a.id)));

  return (
    <form key={intento} action={accion} className="space-y-4" noValidate>
      <MensajeAccion estado={estado} />
      {profesionales.length > 1 ? (
        <Campo etiqueta="Profesional" htmlFor="t-prof" errores={e.profesional_id}>
          <Select id="t-prof" name="profesional_id" value={profesionalId} onChange={(ev) => setProfesionalId(ev.target.value)}>
            {profesionales.map((p) => (
              <option key={p.id} value={p.id}>
                {p.nombre}
              </option>
            ))}
          </Select>
        </Campo>
      ) : (
        <input type="hidden" name="profesional_id" value={profesionalId} />
      )}
      <Campo etiqueta="Servicio" htmlFor="t-serv" errores={e.servicio_id}>
        <Select id="t-serv" name="servicio_id" defaultValue={valor("servicio_id", ordenados[0]?.id)} required>
          {ordenados.map((s) => (
            <option key={s.id} value={s.id}>
              {s.nombre} ({formatDuracion(duracionDe.get(s.id) ?? s.duracion_min)}){hace.size && !hace.has(s.id) ? " · no lo hace" : ""}
            </option>
          ))}
        </Select>
      </Campo>
      <div className="grid grid-cols-2 gap-3">
        <Campo etiqueta="Día" htmlFor="t-fecha" errores={e.fecha}>
          <Input id="t-fecha" name="fecha" type="date" defaultValue={valor("fecha", inicial.fecha)} required />
        </Campo>
        <Campo etiqueta="Hora" htmlFor="t-hora" errores={e.hora}>
          <Input id="t-hora" name="hora" type="time" step={300} defaultValue={valor("hora", inicial.hora)} required />
        </Campo>
      </div>
      <Campo
        etiqueta="Repetir"
        htmlFor="t-repetir"
        errores={e.repetir}
        ayuda="Para clientes que vienen siempre el mismo día y horario. Se agendan las próximas 8 semanas y se van sumando solos."
      >
        <Select id="t-repetir" name="repetir" defaultValue={valor("repetir", "0")}>
          <option value="0">No, solo este día</option>
          <option value="1">Todas las semanas (turno fijo)</option>
          <option value="2">Cada 2 semanas (turno fijo)</option>
        </Select>
      </Campo>
      <Campo etiqueta="Cliente" htmlFor="t-cli" errores={e.cliente_nombre}>
        <NombreCliente
          valor={cliente.nombre}
          buscar={buscaClientes}
          onCambiar={(nombre) => setCliente((c) => ({ ...c, nombre }))}
          onElegir={(c) => setCliente({ nombre: c.nombre, telefono: c.telefono, email: c.email ?? "" })}
        />
      </Campo>
      <div className="grid gap-3 sm:grid-cols-2">
        <Campo etiqueta="Celular" htmlFor="t-tel" errores={e.cliente_telefono}>
          <Input
            id="t-tel"
            name="cliente_telefono"
            type="tel"
            inputMode="tel"
            placeholder={`${CARACTERISTICA} 40-1234`}
            value={cliente.telefono}
            onChange={(ev) => setCliente((c) => ({ ...c, telefono: ev.target.value }))}
            required
          />
        </Campo>
        <Campo
          etiqueta="Email"
          htmlFor="t-mail"
          errores={e.cliente_email}
          ayuda="Opcional. Si lo ponés, le llega la confirmación y el recordatorio."
        >
          <Input
            id="t-mail"
            name="cliente_email"
            type="email"
            inputMode="email"
            value={cliente.email}
            onChange={(ev) => setCliente((c) => ({ ...c, email: ev.target.value }))}
          />
        </Campo>
      </div>
      <Campo etiqueta="Notas" htmlFor="t-notas" errores={e.notas} ayuda="Opcional, solo las ve el negocio.">
        <Textarea id="t-notas" name="notas" rows={2} className="min-h-0" defaultValue={valor("notas")} />
      </Campo>
      <BotonEnviar className="w-full" tamano="lg" pendiente="Agendando…">
        Agendar turno
      </BotonEnviar>
    </form>
  );
}

/** Campo "Cliente" con sugerencias de las fichas mientras se escribe. */
function NombreCliente({
  valor,
  buscar,
  onCambiar,
  onElegir,
}: {
  valor: string;
  buscar: boolean;
  onCambiar: (nombre: string) => void;
  onElegir: (cliente: ClienteSugerido) => void;
}) {
  const [sugerencias, setSugerencias] = useState<ClienteSugerido[]>([]);
  const [marcada, setMarcada] = useState(-1);
  const espera = useRef<ReturnType<typeof setTimeout>>(undefined);
  // Número de la última búsqueda pedida: las respuestas de las anteriores se descartan.
  const pedido = useRef(0);
  useEffect(() => () => clearTimeout(espera.current), []);
  const abierto = sugerencias.length > 0;

  function cerrar() {
    clearTimeout(espera.current);
    pedido.current++;
    setSugerencias([]);
    setMarcada(-1);
  }

  function escribir(texto: string) {
    onCambiar(texto);
    if (!buscar) return;
    clearTimeout(espera.current);
    const numero = ++pedido.current;
    setMarcada(-1);
    if (texto.replace(/[^\p{L}]/gu, "").length < 2 && texto.replace(/\D/g, "").length < 3) {
      setSugerencias([]);
      return;
    }
    espera.current = setTimeout(async () => {
      const r = await buscarClientes(texto).catch(() => []);
      if (numero === pedido.current) setSugerencias(r);
    }, 250);
  }

  function elegir(cliente: ClienteSugerido) {
    onElegir(cliente);
    cerrar();
  }

  function alPresionar(ev: KeyboardEvent<HTMLInputElement>) {
    if (!abierto) return;
    if (ev.key === "ArrowDown" || ev.key === "ArrowUp") {
      ev.preventDefault();
      const paso = ev.key === "ArrowDown" ? 1 : -1;
      setMarcada((i) => (i < 0 && paso < 0 ? sugerencias.length - 1 : (i + paso + sugerencias.length) % sugerencias.length));
    } else if (ev.key === "Enter" && marcada >= 0) {
      ev.preventDefault();
      elegir(sugerencias[marcada]);
    } else if (ev.key === "Escape") {
      // Que Escape cierre solo la lista y no el formulario entero.
      ev.stopPropagation();
      cerrar();
    }
  }

  return (
    <div>
      <Input
        id="t-cli"
        name="cliente_nombre"
        autoComplete="off"
        placeholder={buscar ? "Nombre o celular" : "Nombre y apellido"}
        value={valor}
        onChange={(ev) => escribir(ev.target.value)}
        onKeyDown={alPresionar}
        onBlur={cerrar}
        required
        {...(buscar
          ? {
              role: "combobox",
              "aria-autocomplete": "list" as const,
              "aria-expanded": abierto,
              "aria-controls": "t-cli-lista",
              "aria-activedescendant": marcada >= 0 ? `t-cli-${sugerencias[marcada].id}` : undefined,
            }
          : {})}
      />
      {buscar ? (
        <ul
          id="t-cli-lista"
          role="listbox"
          aria-label="Clientes"
          hidden={!abierto}
          className="mt-1 divide-y divide-zinc-100 overflow-hidden rounded-xl border border-zinc-200 bg-white shadow-suave"
        >
          {sugerencias.map((c, i) => (
            <li
              key={c.id}
              id={`t-cli-${c.id}`}
              role="option"
              aria-selected={i === marcada}
              // Sin esto el campo pierde el foco y la lista se cierra antes del clic.
              onMouseDown={(ev) => ev.preventDefault()}
              onClick={() => elegir(c)}
              className={cx("flex min-h-11 cursor-pointer items-center justify-between gap-3 px-3.5 py-2 text-sm hover:bg-marca-50", i === marcada && "bg-marca-50")}
            >
              <span className="truncate font-medium">{c.nombre}</span>
              <span className="shrink-0 text-zinc-500">{c.telefono}</span>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
