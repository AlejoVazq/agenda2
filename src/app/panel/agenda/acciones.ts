"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { sesionParaAccion } from "@/lib/auth";
import { comoServidor, comoUsuario, sql, type Tx } from "@/lib/db";
import { env } from "@/lib/env";
import { mensajeDeError } from "@/lib/errores";
import { formatFechaLarga, formatHora, localADate } from "@/lib/fechas";
import { listarFechas } from "@/lib/turnos-fijos";
import { notificarCambioTurno, notificarConfirmacionCliente } from "@/lib/email/notificar";
import { sincronizarGoogleDespues } from "@/lib/google";
import { linkWhatsApp } from "@/lib/whatsapp";
import {
  datosDeForm,
  erroresDeCampo,
  esquemaEstadoTurno,
  esquemaMoverTurno,
  esquemaTurnoPanel,
} from "@/lib/validaciones";
import type { EstadoAccion, EstadoPago, EstadoTurno, Negocio } from "@/lib/tipos";

/**
 * Libera retenciones de seña vencidas antes de ocupar un horario desde el panel,
 * para que no choquen con un turno que en realidad ya no existe. El negocio sale
 * de la sesión ya verificada.
 */
async function liberarSenasVencidas(negocioId: string) {
  await comoServidor((tx) => tx.ejecutar(sql`select public.vencer_pagos_pendientes(${negocioId})`)).catch(() => null);
}

/** Mover o cambiar la duración de un turno (arrastrar en el calendario). */
export async function moverTurno(entrada: z.input<typeof esquemaMoverTurno>): Promise<EstadoAccion> {
  const sesion = await sesionParaAccion();
  if (!sesion) return { error: "No tenés permiso." };
  const datos = esquemaMoverTurno.safeParse(entrada);
  if (!datos.success) return { error: "Datos inválidos." };
  const { id, inicio, fin, profesional_id, avisar } = datos.data;
  if (new Date(fin) <= new Date(inicio)) return { error: "El horario no es válido." };
  if (profesional_id && !sesion.esDueno) return { error: "Solo el dueño puede pasar un turno a otro profesional." };

  await liberarSenasVencidas(sesion.negocio.id);
  let movido: { cambio: boolean } | null;
  try {
    // RLS: el empleado solo puede modificar turnos de su agenda.
    movido = await comoUsuario(sesion.userId, async (tx) => {
      const antes = await tx.uno<{ inicio: string; profesional_id: string }>(sql`
        select inicio, profesional_id from public.turnos where id = ${id} for update`);
      if (!antes) return null;
      const n = await tx.ejecutar(sql`
        update public.turnos
        set inicio = ${inicio}, fin = ${fin}
            ${profesional_id ? sql`, profesional_id = ${profesional_id}` : sql``}
        where id = ${id} and estado in ('pendiente', 'confirmado')`);
      if (!n) return null;
      const cambio =
        new Date(antes.inicio).getTime() !== new Date(inicio).getTime() ||
        (profesional_id !== undefined && profesional_id !== antes.profesional_id);
      return { cambio };
    });
  } catch (e) {
    return { error: mensajeDeError(e) };
  }
  if (!movido) return { error: "No se pudo mover el turno." };

  if (avisar && movido.cambio) notificarCambioTurno(id, "reprogramado");
  sincronizarGoogleDespues(id);
  revalidatePath("/panel");
  return { ok: true, mensaje: "Turno movido." };
}

const TRANSICIONES: Record<EstadoTurno, EstadoTurno[]> = {
  pendiente: ["confirmado", "cancelado", "ausente"],
  confirmado: ["completado", "cancelado", "ausente"],
  cancelado: ["confirmado"],
  completado: ["confirmado"],
  ausente: ["confirmado"],
};

export async function cambiarEstadoTurno(entrada: z.input<typeof esquemaEstadoTurno>): Promise<EstadoAccion> {
  const sesion = await sesionParaAccion();
  if (!sesion) return { error: "No tenés permiso." };
  const datos = esquemaEstadoTurno.safeParse(entrada);
  if (!datos.success) return { error: "Datos inválidos." };
  const { id, estado } = datos.data;

  let anterior: EstadoTurno;
  try {
    const r = await comoUsuario(sesion.userId, async (tx) => {
      // "for update": nadie cambia el turno entre la lectura y la escritura.
      const actual = await tx.uno<{ estado: EstadoTurno; pago_estado: EstadoPago | null }>(sql`
        select estado, pago_estado from public.turnos where id = ${id} for update`);
      if (!actual) return { error: "No se encontró el turno." };
      if (!TRANSICIONES[actual.estado].includes(estado)) return { error: "El turno ya cambió. Recargá la página." };

      // Confirmar o reactivar a mano un turno que esperaba la seña: el negocio
      // decide tomarlo igual, así que deja de vencer.
      const limpiarSena = estado !== "cancelado" && (actual.pago_estado === "pendiente" || actual.pago_estado === "vencido");
      const n = await tx.ejecutar(sql`
        update public.turnos set
          estado = ${estado},
          ${estado === "cancelado"
            ? sql`cancelado_at = now(), cancelado_por = 'negocio'`
            : sql`cancelado_at = null, cancelado_por = null`}
          ${limpiarSena ? sql`, pago_estado = null` : sql``}
        where id = ${id}`);
      if (!n) return { error: "No se encontró el turno." };
      return { anterior: actual.estado };
    });
    if ("error" in r) return { error: r.error };
    anterior = r.anterior;
  } catch (e) {
    // Reactivar un turno cancelado puede chocar con otro que tomó ese horario.
    return { error: mensajeDeError(e) };
  }

  if (estado === "cancelado") notificarCambioTurno(id, "cancelado");
  // Se le había dicho que le iban a avisar, o que el turno estaba cancelado.
  if (estado === "confirmado" && (anterior === "pendiente" || anterior === "cancelado")) {
    notificarCambioTurno(id, "confirmado");
  }
  sincronizarGoogleDespues(id);
  revalidatePath("/panel", "layout");
  return { ok: true, mensaje: "Turno actualizado." };
}

export type ClienteSugerido = { id: string; nombre: string; telefono: string; email: string | null };

/** Sugerencias para cargar un turno a mano. Solo el dueño lee las fichas. */
export async function buscarClientes(texto: string): Promise<ClienteSugerido[]> {
  const sesion = await sesionParaAccion();
  if (!sesion?.esDueno) return [];
  const datos = z.string().trim().max(60).safeParse(texto);
  if (!datos.success) return [];
  const busqueda = datos.data;
  const digitos = busqueda.replace(/\D/g, "");
  if (busqueda.replace(/[^\p{L}]/gu, "").length < 2 && digitos.length < 3) return [];

  // Escapar los comodines de LIKE: lo que escribe el usuario se busca tal cual.
  const seguro = busqueda.replace(/[\\%_]/g, (c) => `\\${c}`);
  const filtro =
    digitos.length >= 3
      ? sql`and (nombre ilike ${`%${seguro}%`} or telefono like ${`%${digitos}%`})`
      : sql`and nombre ilike ${`%${seguro}%`}`;
  return comoUsuario(sesion.userId, (tx) =>
    tx.varios<ClienteSugerido>(sql`
      select id, nombre, telefono, email from public.clientes
      where negocio_id = ${sesion.negocio.id} ${filtro}
      order by nombre
      limit 6`),
  );
}

/** Link para mandarle al cliente, por WhatsApp, los datos del turno que se le cargó. */
async function whatsappDelTurno(tx: Tx, turnoIds: string[], nombre: string, telefono: string, negocio: Negocio) {
  const t = await tx.uno<{ token: string; inicio: string; servicio: string }>(sql`
    select t.token_cancelacion as token, t.inicio, s.nombre as servicio
    from public.turnos t join public.servicios s on s.id = t.servicio_id
    where t.id = any(${turnoIds}::uuid[])
    order by t.inicio
    limit 1`);
  if (!t) return undefined;
  const tz = negocio.zona_horaria;
  return linkWhatsApp(
    telefono,
    `Hola ${nombre.split(" ")[0]}! Te agendé un turno de ${t.servicio} el ${formatFechaLarga(t.inicio, tz)} a las ${formatHora(t.inicio, tz)} h en ${negocio.nombre}. Podés verlo, cambiarlo o cancelarlo acá: ${env.siteUrl}/t/${t.token}`,
  );
}

export type ResultadoTurno = EstadoAccion & { whatsapp?: string };

export async function crearTurnoPanel(_prev: ResultadoTurno, formData: FormData): Promise<ResultadoTurno> {
  const sesion = await sesionParaAccion();
  if (!sesion) return { error: "No tenés permiso." };

  const datos = esquemaTurnoPanel.safeParse(datosDeForm(formData));
  if (!datos.success) return { errores: erroresDeCampo(datos.error) };
  const d = datos.data;

  if (!sesion.esDueno && d.profesional_id !== sesion.perfil.profesional_id) {
    return { error: "Solo podés agendar turnos en tu propia agenda." };
  }

  await liberarSenasVencidas(sesion.negocio.id);
  const inicio = localADate(d.fecha, d.hora, sesion.negocio.zona_horaria).toISOString();

  if (d.repetir) {
    let fijo: { turnos: string[]; salteadas: string[] } | null;
    let whatsapp: string | undefined;
    try {
      fijo = await comoUsuario(sesion.userId, async (tx) => {
        const creado = await tx.uno<{ turnos: string[]; salteadas: string[] }>(sql`
          select turnos, salteadas::text[] as salteadas
          from public.crear_turno_fijo(
            ${d.profesional_id}, ${d.servicio_id}, ${inicio}::timestamptz, ${d.repetir},
            ${d.cliente_nombre}, ${d.cliente_telefono}, ${d.cliente_email ?? null}, ${d.notas ?? null}
          )`);
        if (creado?.turnos.length) {
          whatsapp = await whatsappDelTurno(tx, creado.turnos, d.cliente_nombre, d.cliente_telefono, sesion.negocio);
        }
        return creado;
      });
    } catch (e) {
      return { error: mensajeDeError(e) };
    }
    for (const id of fijo?.turnos ?? []) sincronizarGoogleDespues(id);
    revalidatePath("/panel", "layout");
    const n = fijo?.turnos.length ?? 0;
    const salteadas = fijo?.salteadas ?? [];
    return {
      ok: true,
      whatsapp,
      mensaje:
        `Turno fijo creado: ${n} ${n === 1 ? "turno agendado" : "turnos agendados"} para las próximas semanas.` +
        (salteadas.length ? ` No se pudo el ${listarFechas(salteadas)} (horario ocupado o ausencia).` : ""),
    };
  }

  // Un turno que ya pasó se carga para el registro: al cliente no se le manda nada.
  const porVenir = new Date(inicio) > new Date();
  let nuevoId: string | undefined;
  let whatsapp: string | undefined;
  try {
    await comoUsuario(sesion.userId, async (tx) => {
      const fila = await tx.uno<{ id: string }>(sql`
        select public.crear_turno_panel(
          ${d.profesional_id}, ${d.servicio_id}, ${inicio}::timestamptz,
          ${d.cliente_nombre}, ${d.cliente_telefono}, ${d.cliente_email ?? null}, ${d.notas ?? null}
        ) as id`);
      nuevoId = fila?.id;
      if (nuevoId && porVenir) {
        whatsapp = await whatsappDelTurno(tx, [nuevoId], d.cliente_nombre, d.cliente_telefono, sesion.negocio);
      }
    });
  } catch (e) {
    return { error: mensajeDeError(e) };
  }

  if (nuevoId) {
    sincronizarGoogleDespues(nuevoId);
    if (d.cliente_email && porVenir) notificarConfirmacionCliente(nuevoId);
  }
  revalidatePath("/panel", "layout");
  return { ok: true, mensaje: "Turno agendado.", whatsapp };
}

/** Termina un turno fijo: cancela sus turnos por venir (sin avisar al cliente por mail). */
export async function terminarTurnoFijo(id: string): Promise<EstadoAccion> {
  const sesion = await sesionParaAccion();
  if (!sesion) return { error: "No tenés permiso." };
  if (!z.uuid().safeParse(id).success) return { error: "Datos inválidos." };

  let cancelados: string[];
  try {
    const fila = await comoUsuario(sesion.userId, (tx) =>
      tx.uno<{ ids: string[] }>(sql`select public.terminar_turno_fijo(${id}) as ids`),
    );
    cancelados = fila?.ids ?? [];
  } catch (e) {
    return { error: mensajeDeError(e) };
  }

  for (const t of cancelados) sincronizarGoogleDespues(t);
  revalidatePath("/panel", "layout");
  const n = cancelados.length;
  return {
    ok: true,
    mensaje: n ? `Turno fijo terminado. Se ${n === 1 ? "canceló 1 turno" : `cancelaron ${n} turnos`} por venir.` : "Turno fijo terminado.",
  };
}
