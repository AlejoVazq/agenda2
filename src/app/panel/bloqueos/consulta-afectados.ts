import { sql, type Fragmento, type Tx } from "@/lib/db";
import type { EstadoAccion } from "@/lib/tipos";

export type TurnoAfectado = { id: string; inicio: string; cliente: string; servicio: string };

/** `turnos` trae hasta 10; `total` es cuántos hay. `zona` es la del negocio. */
export type TurnosAfectados = { total: number; turnos: TurnoAfectado[]; zona: string };

export type EstadoConAfectados = EstadoAccion & { afectados?: TurnosAfectados };

/**
 * Turnos por venir de una persona que cumplen la condición (sobre `t`, el turno). Va con el
 * rol del usuario: RLS deja ver solo las agendas que le tocan, y un empleado no lee fichas.
 */
export async function turnosAfectados(
  tx: Tx,
  { negocioId, profesionalId, zona, condicion }: { negocioId: string; profesionalId: string; zona: string; condicion: Fragmento },
): Promise<TurnosAfectados> {
  const filas = await tx.varios<TurnoAfectado & { total: number }>(sql`
    select t.id, t.inicio, coalesce(t.nombre_reserva, c.nombre, 'Cliente') as cliente, s.nombre as servicio,
           count(*) over () as total
    from public.turnos t
    join public.servicios s on s.id = t.servicio_id
    left join public.clientes c on c.id = t.cliente_id
    where t.negocio_id = ${negocioId} and t.profesional_id = ${profesionalId}
      and t.estado in ('pendiente', 'confirmado') and t.inicio > now()
      and ${condicion}
    order by t.inicio
    limit 10`);
  return { total: filas[0]?.total ?? 0, turnos: filas, zona };
}
