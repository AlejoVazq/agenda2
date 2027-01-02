"use client";

import Link from "next/link";
import { useOptimistic, useState, useTransition } from "react";
import { IconoWhatsApp } from "@/components/icono-whatsapp";
import { errorDeConexion } from "@/lib/accion-segura";
import { marcarAvisado } from "../acciones";

/** Anota que se abrió WhatsApp para recordar el turno. `avisado`: cuándo, ya escrito, o null. */
function useAviso(id: string, avisado: string | null) {
  const [cuando, mostrar] = useOptimistic(avisado);
  const [error, setError] = useState<string>();
  const [, iniciar] = useTransition();

  function anotar(si: boolean) {
    iniciar(async () => {
      mostrar(si ? "recién" : null);
      const r = await marcarAvisado(id, si).catch(errorDeConexion);
      setError(r.error && `No quedó anotado. ${r.error}`);
    });
  }
  return { cuando, error, anotar };
}

export type FilaAAvisar = {
  id: string;
  hora: string;
  nombre: string;
  /** "Corte de pelo · Mateo" */
  detalle: string;
  color: string;
  avisado: string | null;
  mailEnviado: boolean;
  /** WhatsApp con el recordatorio escrito; null si el turno no tiene celular. */
  whatsapp: string | null;
};

export function FilaAviso({ turno: t }: { turno: FilaAAvisar }) {
  const { cuando, error, anotar } = useAviso(t.id, t.avisado);
  return (
    <li className="px-4 py-3">
      <div className="flex items-center gap-3">
        <span className="h-10 w-1 shrink-0 rounded-full" style={{ background: t.color }} />
        <p className="w-12 shrink-0 font-bold tabular-nums">{t.hora}</p>
        <div className="min-w-0 flex-1">
          <Link href={`/panel/turnos/${t.id}`} className="block truncate font-medium hover:underline">
            {t.nombre}
          </Link>
          <p className="truncate text-sm text-zinc-500">{t.detalle}</p>
          {cuando && t.whatsapp ? (
            <p className="flex flex-wrap items-center gap-x-3 text-sm">
              <span className="font-semibold text-emerald-700">✓ Avisado {cuando}</span>
              <a
                href={t.whatsapp}
                target="_blank"
                onClick={() => anotar(true)}
                aria-label={`Avisar otra vez a ${t.nombre}`}
                className="py-1 font-medium text-zinc-500 hover:text-tinta hover:underline"
              >
                Otra vez
              </a>
              <button
                type="button"
                onClick={() => anotar(false)}
                aria-label={`Desmarcar a ${t.nombre}`}
                className="py-1 font-medium text-zinc-500 hover:text-tinta hover:underline"
              >
                Desmarcar
              </button>
            </p>
          ) : t.mailEnviado ? (
            <p className="text-xs text-zinc-500">Ya le llegó el mail</p>
          ) : null}
        </div>
        {!t.whatsapp ? (
          <p className="shrink-0 text-sm text-zinc-500">Sin celular</p>
        ) : cuando ? null : (
          <a
            href={t.whatsapp}
            target="_blank"
            onClick={() => anotar(true)}
            aria-label={`Avisar a ${t.nombre} por WhatsApp`}
            className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 text-sm font-semibold text-white transition hover:bg-emerald-700 active:scale-[0.98]"
          >
            <IconoWhatsApp className="size-4" />
            Avisar
          </a>
        )}
      </div>
      {error ? (
        <p role="alert" className="mt-2 text-sm text-red-700">
          {error}
        </p>
      ) : null}
    </li>
  );
}

/** El "Recordatorio" del detalle del turno: el mismo aviso, con el aspecto de los demás mensajes. */
export function EnlaceRecordatorio({
  id,
  whatsapp,
  avisado,
  className,
}: {
  id: string;
  whatsapp: string;
  avisado: string | null;
  className: string;
}) {
  const { cuando, error, anotar } = useAviso(id, avisado);
  return (
    <>
      <a href={whatsapp} target="_blank" onClick={() => anotar(true)} className={className}>
        Recordatorio{cuando ? ` · avisado ${cuando}` : ""}
      </a>
      {error ? (
        <p role="alert" className="w-full text-sm text-red-700">
          {error}
        </p>
      ) : null}
    </>
  );
}
