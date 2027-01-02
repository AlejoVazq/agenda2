"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { BotonEnviar, MensajeAccion, useFormulario } from "@/components/formularios";
import { Estrellas } from "@/components/estrellas";
import { clasesBoton, cx, Insignia, Textarea } from "@/components/ui";
import { errorDeConexion } from "@/lib/accion-segura";
import { formatFechaCorta } from "@/lib/fechas";
import type { EstadoAccion } from "@/lib/tipos";
import { activarResenas, eliminarResena, ocultarComentario, responderResena } from "./acciones";
import type { OpinionDelPanel } from "./page";

export function InterruptorOpiniones({ activas, slug }: { activas: boolean; slug: string }) {
  const [estado, setEstado] = useState<EstadoAccion>({});
  const [pendiente, iniciar] = useTransition();
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="font-semibold">Mostrar y pedir opiniones</p>
          <p className="text-sm text-zinc-600">
            {activas ? (
              <>
                Se ven en{" "}
                <Link href={`/n/${slug}#opiniones`} target="_blank" className="text-marca-700 underline">
                  tu página de reservas
                </Link>
                , cualquiera puede dejar la suya ahí y le pedimos la opinión a cada cliente por mail.
              </>
            ) : (
              "Apagadas: no se muestran ni se piden nuevas. Las que ya hay se guardan."
            )}
          </p>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={activas}
          aria-label="Mostrar y pedir opiniones"
          disabled={pendiente}
          onClick={() => iniciar(async () => setEstado(await activarResenas(!activas).catch(errorDeConexion)))}
          className={cx(
            "relative h-7 w-12 shrink-0 rounded-full transition-colors disabled:opacity-60",
            activas ? "bg-marca-700" : "bg-zinc-300",
          )}
        >
          <span
            className={cx(
              "absolute top-1 size-5 rounded-full bg-white shadow transition-all",
              activas ? "left-6" : "left-1",
            )}
          />
        </button>
      </div>
      <MensajeAccion estado={estado} />
    </div>
  );
}

export function OpinionPanel({ opinion: o, zona }: { opinion: OpinionDelPanel; zona: string }) {
  const [respondiendo, setRespondiendo] = useState(false);
  const [confirmandoBorrar, setConfirmandoBorrar] = useState(false);
  const [estadoOculto, setEstadoOculto] = useState<EstadoAccion>({});
  const [pendiente, iniciar] = useTransition();
  const { estado, accion, valor, intento } = useFormulario(async (prev: EstadoAccion, formData: FormData) => {
    const r = await responderResena(prev, formData);
    if (r.ok) setRespondiendo(false);
    return r;
  });

  return (
    <article className="rounded-3xl bg-white p-4 shadow-suave ring-1 ring-zinc-200/70 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1">
        <div className="min-w-0">
          <p className="font-semibold text-tinta">
            {o.cliente_id ? (
              <Link href={`/panel/clientes/${o.cliente_id}`} className="hover:underline">
                {o.autor}
              </Link>
            ) : (
              o.autor
            )}
          </p>
          <p className="text-xs text-zinc-500">
            {o.turno_inicio
              ? `${o.servicio} con ${o.profesional} · turno del ${formatFechaCorta(o.turno_inicio, zona)}`
              : `Desde tu página${o.profesional ? ` · sobre ${o.profesional}` : ""} · ${formatFechaCorta(o.created_at, zona)}`}
          </p>
        </div>
        <Estrellas valor={o.estrellas} className="size-4.5" />
      </div>

      {o.comentario ? (
        <div className="mt-3">
          {o.comentario_oculto ? (
            <Insignia color="gris">Comentario oculto en tu página</Insignia>
          ) : null}
          <p className={cx("mt-1.5 whitespace-pre-line text-[15px] text-zinc-700", o.comentario_oculto && "text-zinc-400 line-through decoration-zinc-300")}>
            {o.comentario}
          </p>
        </div>
      ) : (
        <p className="mt-3 text-sm italic text-zinc-400">Sin comentario, solo el puntaje.</p>
      )}

      {o.respuesta && !respondiendo ? (
        <div className="mt-3 rounded-xl bg-marca-50/60 px-3.5 py-2.5 text-sm ring-1 ring-marca-100">
          <p className="text-xs font-semibold text-marca-800">Tu respuesta (pública)</p>
          <p className="mt-0.5 whitespace-pre-line text-zinc-700">{o.respuesta}</p>
        </div>
      ) : null}

      {estado.ok && !respondiendo ? <div className="mt-3"><MensajeAccion estado={estado} /></div> : null}
      <MensajeAccion estado={estadoOculto} />

      {respondiendo ? (
        <form key={intento} action={accion} className="mt-3 animate-asomar space-y-2">
          <input type="hidden" name="id" value={o.id} />
          <MensajeAccion estado={estado.ok ? undefined : estado} />
          <Textarea
            name="respuesta"
            rows={3}
            maxLength={600}
            autoFocus
            placeholder="Gracias por venir…"
            defaultValue={valor("respuesta", o.respuesta ?? "")}
            aria-label="Respuesta"
          />
          <p className="text-xs text-zinc-500">Se publica debajo de la opinión. Dejala vacía para borrarla.</p>
          <div className="flex gap-2">
            <BotonEnviar tamano="sm" pendiente="Guardando…">
              Publicar respuesta
            </BotonEnviar>
            <button type="button" onClick={() => setRespondiendo(false)} className={clasesBoton("fantasma", "sm")}>
              Cancelar
            </button>
          </div>
        </form>
      ) : (
        <div className="mt-3 flex flex-wrap gap-2">
          <button type="button" onClick={() => setRespondiendo(true)} className={clasesBoton("secundario", "sm")}>
            {o.respuesta ? "Editar respuesta" : "Responder"}
          </button>
          {o.comentario ? (
            <button
              type="button"
              disabled={pendiente}
              onClick={() => iniciar(async () => setEstadoOculto(await ocultarComentario(o.id, !o.comentario_oculto).catch(errorDeConexion)))}
              className={clasesBoton("fantasma", "sm")}
            >
              {o.comentario_oculto ? "Mostrar comentario" : "Ocultar comentario"}
            </button>
          ) : null}
          {confirmandoBorrar ? (
            <span className="flex animate-asomar flex-wrap items-center gap-2 rounded-xl bg-red-50 px-3 py-1.5 text-sm text-red-800 ring-1 ring-red-100">
              ¿Eliminarla? No se puede deshacer.
              <button
                type="button"
                disabled={pendiente}
                onClick={() => iniciar(async () => setEstadoOculto(await eliminarResena(o.id).catch(errorDeConexion)))}
                className="rounded-lg bg-red-600 px-2.5 py-1 font-semibold text-white transition hover:bg-red-700 disabled:opacity-60"
              >
                {pendiente ? "Eliminando…" : "Sí, eliminar"}
              </button>
              <button
                type="button"
                onClick={() => setConfirmandoBorrar(false)}
                className="rounded-lg px-2 py-1 font-semibold text-red-800 hover:bg-red-100"
              >
                No
              </button>
            </span>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmandoBorrar(true)}
              className={cx(clasesBoton("fantasma", "sm"), "text-red-700 hover:bg-red-50")}
            >
              Eliminar opinión
            </button>
          )}
        </div>
      )}
    </article>
  );
}
