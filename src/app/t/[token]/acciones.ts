"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { comoAnonimo, comoServidor, sql } from "@/lib/db";
import { notificarCambioDelCliente, notificarCancelacionCliente } from "@/lib/email/notificar";
import { sincronizarGoogleDespues } from "@/lib/google";
import { crearPagoSena } from "@/lib/mercadopago";
import { mensajeDeError } from "@/lib/errores";
import { formatFechaLarga, formatHora } from "@/lib/fechas";
import { dentroDelLimite } from "@/lib/limites";
import {
  datosDeForm,
  erroresDeCampo,
  esquemaCambioTurno,
  esquemaHorariosCambio,
  esquemaResena,
  token as esquemaToken,
} from "@/lib/validaciones";
import type { EstadoAccion, RespuestaDias, RespuestaHorarios } from "@/lib/tipos";

/** Id del turno de un token (consulta fija: quien tiene el token ya ve el turno). */
async function turnoIdDeToken(token: string) {
  const fila = await comoServidor((tx) =>
    tx.uno<{ id: string }>(sql`select id from public.turnos where token_cancelacion = ${token}`),
  );
  return fila?.id ?? null;
}

export async function cancelarTurno(token: string, _prev: EstadoAccion): Promise<EstadoAccion> {
  if (!esquemaToken.safeParse(token).success) return { error: "No encontramos el turno." };

  try {
    // La función valida estado y política de cancelación del negocio.
    await comoAnonimo((tx) => tx.ejecutar(sql`select public.cancelar_turno_cliente(${token})`));
  } catch (e) {
    return { error: mensajeDeError(e) };
  }

  const id = await turnoIdDeToken(token);
  if (id) {
    sincronizarGoogleDespues(id);
    notificarCancelacionCliente(id);
  }

  revalidatePath(`/t/${token}`);
  return { ok: true, mensaje: "Tu turno fue cancelado." };
}

/** Días con algún horario al que pasar el turno. */
export async function diasParaCambiar(token: string, desde: string, dias: number): Promise<RespuestaDias> {
  const datos = esquemaHorariosCambio.safeParse({ token, fecha: desde, dias });
  if (!datos.success) return { ok: false };
  const d = datos.data;
  if (!(await dentroDelLimite("consultar", 240, 600))) return { ok: false };
  const filas = await comoServidor((tx) =>
    tx.varios<{ dia: string }>(sql`select public.dias_para_cambiar(${d.token}, ${d.fecha}::date, ${d.dias}) as dia`),
  ).catch((e) => {
    console.error("[turno] dias_para_cambiar", e);
    return null;
  });
  return filas ? { ok: true, dias: filas.map((f) => String(f.dia)) } : { ok: false };
}

export async function horariosParaCambiar(token: string, fecha: string): Promise<RespuestaHorarios> {
  const datos = esquemaHorariosCambio.safeParse({ token, fecha, dias: 1 });
  if (!datos.success) return { ok: false };
  const d = datos.data;
  if (!(await dentroDelLimite("consultar", 240, 600))) return { ok: false };
  const filas = await comoServidor((tx) =>
    tx.varios<{ inicio: string; fin: string }>(sql`
      select inicio, fin from public.horarios_para_cambiar(${d.token}, ${d.fecha}::date)`),
  ).catch((e) => {
    console.error("[turno] horarios_para_cambiar", e);
    return null;
  });
  if (!filas) return { ok: false };
  return {
    ok: true,
    horarios: filas.map((h) => ({ inicio: new Date(h.inicio).toISOString(), fin: new Date(h.fin).toISOString() })),
  };
}

/** Pasa el turno a otro día u hora (la base valida el plazo y que siga libre). */
export async function cambiarTurno(token: string, _prev: EstadoAccion, formData: FormData): Promise<EstadoAccion> {
  const datos = esquemaCambioTurno.safeParse({ token, inicio: formData.get("inicio") });
  if (!datos.success) return { error: "Elegí de nuevo el día y la hora." };
  const d = datos.data;
  // No está abierta al público, para que este límite no se pueda esquivar: cada cambio manda mails.
  if (!(await dentroDelLimite("cambiar", 10, 3600))) {
    return { error: "Hiciste muchos cambios seguidos. Esperá un rato o comunicate con el negocio." };
  }

  let fila: { turno_id: string; antes: string; pendiente: boolean; zona_horaria: string } | null;
  try {
    fila = await comoServidor((tx) =>
      tx.uno<{ turno_id: string; antes: string; pendiente: boolean; zona_horaria: string }>(sql`
        select c.turno_id, c.antes, c.pendiente, n.zona_horaria
        from public.cambiar_turno_cliente(${d.token}, ${d.inicio}::timestamptz) c
        join public.turnos t on t.id = c.turno_id
        join public.negocios n on n.id = t.negocio_id`),
    );
  } catch (e) {
    return { error: mensajeDeError(e, "No pudimos cambiar el turno. Probá de nuevo.") };
  }
  if (!fila) return { error: "No pudimos cambiar el turno. Probá de nuevo." };

  sincronizarGoogleDespues(fila.turno_id);
  notificarCambioDelCliente(fila.turno_id, fila.antes);
  revalidatePath(`/t/${d.token}`);
  const cuando = `${formatFechaLarga(d.inicio, fila.zona_horaria).replace(",", "")} a las ${formatHora(d.inicio, fila.zona_horaria)} h`;
  return {
    ok: true,
    mensaje: `Listo, tu turno pasó al ${cuando}.${fila.pendiente ? " Falta que el negocio lo confirme." : ""} Si lo tenías en tu calendario, cambialo ahí también.`,
  };
}

/** Reintentar el pago de la seña (si Mercado Pago falló o el cliente volvió sin pagar). */
export async function pagarSena(token: string, _prev: EstadoAccion): Promise<EstadoAccion> {
  if (!esquemaToken.safeParse(token).success) return { error: "No encontramos el turno." };
  const id = await turnoIdDeToken(token);
  if (!id) return { error: "No encontramos el turno." };

  const url = await crearPagoSena(id).catch(() => null);
  if (!url) {
    return { error: "No pudimos iniciar el pago. Puede que haya vencido el plazo: recargá la página o comunicate con el negocio." };
  }
  redirect(url);
}

/** Deja o cambia la opinión del turno (la base valida que el turno ya haya pasado). */
export async function opinar(token: string, _prev: EstadoAccion, formData: FormData): Promise<EstadoAccion> {
  const datos = esquemaResena.safeParse({ ...datosDeForm(formData), token });
  if (!datos.success) return { errores: erroresDeCampo(datos.error) };
  const d = datos.data;
  if (!(await dentroDelLimite("resena", 10, 3600))) {
    return { error: "Hiciste muchos intentos seguidos. Probá de nuevo en un rato." };
  }

  let slug: string | null = null;
  try {
    const fila = await comoServidor(async (tx) => {
      await tx.ejecutar(sql`select public.dejar_resena(${d.token}, ${d.estrellas}, ${d.comentario})`);
      return tx.uno<{ slug: string }>(sql`
        select n.slug from public.turnos t join public.negocios n on n.id = t.negocio_id
        where t.token_cancelacion = ${d.token}`);
    });
    slug = fila?.slug ?? null;
  } catch (e) {
    return { error: mensajeDeError(e) };
  }

  revalidatePath(`/t/${token}`);
  if (slug) {
    revalidatePath(`/n/${slug}`);
    revalidatePath(`/n/${slug}/opiniones`);
  }
  return { ok: true, mensaje: "¡Gracias por tu opinión!" };
}
