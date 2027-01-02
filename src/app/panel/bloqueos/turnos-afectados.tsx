import Link from "next/link";
import { Aviso } from "@/components/ui";
import { formatFechaCorta, formatHora } from "@/lib/fechas";
import type { TurnosAfectados } from "./consulta-afectados";

/** Aviso de los turnos que ya estaban reservados en un rato que se acaba de cerrar. */
export function AvisoTurnosAfectados({
  afectados,
  donde,
  queNoCancela,
}: {
  afectados: TurnosAfectados | undefined;
  /** "en ese rato", "ese día fuera del horario nuevo"… */
  donde: string;
  queNoCancela: string;
}) {
  if (!afectados?.total) return null;
  const { total, turnos, zona } = afectados;
  const uno = total === 1;
  return (
    <Aviso tipo="alerta">
      <p className="font-medium">
        Ojo: ya hay {total} {uno ? "turno reservado" : "turnos reservados"} {donde}. {queNoCancela}{" "}
        {uno ? "no lo cancela: avisale o movelo." : "no los cancela: avisales o movelos."}
      </p>
      <ul className="mt-2 space-y-1">
        {turnos.map((t) => (
          <li key={t.id}>
            <Link href={`/panel/turnos/${t.id}`} className="block py-1 underline">
              <span className="inline-block underline first-letter:uppercase">{formatFechaCorta(t.inicio, zona)}</span>{" "}
              {formatHora(t.inicio, zona)} · {t.cliente} · {t.servicio}
            </Link>
          </li>
        ))}
      </ul>
      {total > turnos.length ? <p className="mt-1">y {total - turnos.length} más.</p> : null}
    </Aviso>
  );
}
