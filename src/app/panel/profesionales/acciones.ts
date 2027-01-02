"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { sesionParaAccion } from "@/lib/auth";
import { comoUsuario, esErrorPg, sql } from "@/lib/db";
import { mensajeDeError } from "@/lib/errores";
import { borrarFoto, FOTO_MAX_BYTES, guardarFoto } from "@/lib/foto-profesional";
import { tipoDeImagen } from "@/lib/logo";
import { MENSAJE_SOLO_LECTURA } from "@/lib/suscripcion";
import { fechaLocalISO, localADate, sumarDias } from "@/lib/fechas";
import { datosDeForm, erroresDeCampo, esquemaFranjas, esquemaHorarioFecha, esquemaProfesional } from "@/lib/validaciones";
import type { EstadoAccion } from "@/lib/tipos";
import { turnosAfectados, type EstadoConAfectados } from "../bloqueos/consulta-afectados";

const SIN_PERMISO: EstadoAccion = { error: "Solo el dueño del negocio puede modificar el equipo." };
const idValido = (id: string) => z.uuid().safeParse(id).success;

export async function guardarProfesional(
  id: string | null,
  _prev: EstadoAccion,
  formData: FormData,
): Promise<EstadoAccion> {
  const sesion = await sesionParaAccion({ soloDueno: true });
  if (!sesion) return SIN_PERMISO;
  if (id && !idValido(id)) return { error: "Profesional inválido." };

  const datos = esquemaProfesional.safeParse(datosDeForm(formData));
  if (!datos.success) return { errores: erroresDeCampo(datos.error) };
  const d = datos.data;

  if (id) {
    try {
      await comoUsuario(sesion.userId, (tx) =>
        tx.ejecutar(sql`
          update public.profesionales
          set nombre = ${d.nombre}, email = ${d.email ?? null}, color = ${d.color}, activo = ${d.activo}
          where id = ${id} and negocio_id = ${sesion.negocio.id}`),
      );
    } catch (e) {
      return { error: mensajeDeError(e) };
    }
    revalidatePath(`/panel/profesionales/${id}`);
    return { ok: true, mensaje: "Datos guardados." };
  }

  let nuevoId: string;
  try {
    nuevoId = await comoUsuario(sesion.userId, async (tx) => {
      const fila = await tx.uno<{ id: string }>(sql`
        insert into public.profesionales (negocio_id, nombre, email, color, activo)
        values (${sesion.negocio.id}, ${d.nombre}, ${d.email ?? null}, ${d.color}, ${d.activo})
        returning id`);
      // Arranca haciendo todos los servicios activos, con lo general; se ajusta en cada servicio.
      await tx.ejecutar(sql`
        insert into public.profesional_servicio (negocio_id, profesional_id, servicio_id)
        select ${sesion.negocio.id}, ${fila!.id}, s.id from public.servicios s
        where s.negocio_id = ${sesion.negocio.id} and s.activo and not s.por_whatsapp`);
      return fila!.id;
    });
  } catch (e) {
    return { error: mensajeDeError(e) };
  }

  revalidatePath("/panel/profesionales");
  redirect(`/panel/profesionales/${nuevoId}?nuevo=1`);
}

export async function guardarHorarios(id: string, _prev: EstadoAccion, formData: FormData): Promise<EstadoAccion> {
  const sesion = await sesionParaAccion({ soloDueno: true });
  if (!sesion) return SIN_PERMISO;
  if (!idValido(id)) return { error: "Profesional inválido." };

  let crudo: unknown;
  try {
    crudo = JSON.parse(String(formData.get("franjas") ?? "[]"));
  } catch {
    return { error: "Formato de horarios inválido." };
  }
  const franjas = esquemaFranjas.safeParse(crudo);
  if (!franjas.success) return { error: franjas.error.issues[0]?.message ?? "Horarios inválidos." };

  try {
    await comoUsuario(sesion.userId, (tx) =>
      tx.ejecutar(sql`select public.guardar_horarios(${id}, ${JSON.stringify(franjas.data)}::jsonb)`),
    );
  } catch (e) {
    return { error: mensajeDeError(e) };
  }

  revalidatePath(`/panel/profesionales/${id}`);
  return { ok: true, mensaje: "Horarios guardados." };
}

/** Horario de un día puntual: reemplaza al semanal ese día. Sin franjas, no atiende. */
export async function guardarHorarioFecha(
  id: string,
  _prev: EstadoConAfectados,
  formData: FormData,
): Promise<EstadoConAfectados> {
  const sesion = await sesionParaAccion({ soloDueno: true });
  if (!sesion) return SIN_PERMISO;
  if (!idValido(id)) return { error: "Profesional inválido." };

  let franjas: unknown = [];
  try {
    franjas = formData.get("cerrado") ? [] : JSON.parse(String(formData.get("franjas") ?? "[]"));
  } catch {
    return { error: "Formato de horarios inválido." };
  }
  const datos = esquemaHorarioFecha.safeParse({ fecha: formData.get("fecha"), franjas });
  if (!datos.success) return { error: datos.error.issues[0]?.message ?? "Horario inválido." };
  const d = datos.data;
  const tz = sesion.negocio.zona_horaria;
  if (d.fecha < fechaLocalISO(new Date(), tz)) return { error: "Elegí una fecha de hoy en adelante." };
  if (!formData.get("cerrado") && d.franjas.length === 0) {
    return { error: "Agregá al menos una franja, o marcá que ese día no atiende." };
  }

  // El día y las franjas son horas locales del negocio: se comparan como instantes.
  const instante = (fecha: string, hora: string) => localADate(fecha, hora, tz).toISOString();
  const franjasDelDia = JSON.stringify(
    d.franjas.map((f) => ({ desde: instante(d.fecha, f.desde), hasta: instante(d.fecha, f.hasta) })),
  );

  let afectados;
  try {
    afectados = await comoUsuario(sesion.userId, async (tx) => {
      await tx.ejecutar(sql`select public.guardar_horario_fecha(${id}, ${d.fecha}::date, ${JSON.stringify(d.franjas)}::jsonb)`);
      // Los de ese día que no quedan enteros dentro de una franja (sin franjas, todos).
      return turnosAfectados(tx, {
        negocioId: sesion.negocio.id,
        profesionalId: id,
        zona: tz,
        condicion: sql`t.inicio >= ${instante(d.fecha, "00:00")} and t.inicio < ${instante(sumarDias(d.fecha, 1), "00:00")}
          and not exists (
            select 1 from jsonb_to_recordset(${franjasDelDia}::jsonb) as f(desde timestamptz, hasta timestamptz)
            where t.inicio >= f.desde and t.fin <= f.hasta
          )`,
      });
    });
  } catch (e) {
    return { error: mensajeDeError(e) };
  }

  revalidatePath(`/panel/profesionales/${id}`);
  return { ok: true, mensaje: "Horario de ese día guardado.", afectados };
}

export async function quitarHorarioFecha(id: string, fecha: string): Promise<EstadoAccion> {
  const sesion = await sesionParaAccion({ soloDueno: true });
  if (!sesion) return SIN_PERMISO;
  if (!idValido(id) || !/^\d{4}-\d{2}-\d{2}$/.test(fecha)) return { error: "Datos inválidos." };

  try {
    // RLS: solo un dueño que ve esa agenda.
    await comoUsuario(sesion.userId, (tx) =>
      tx.ejecutar(sql`
        delete from public.horarios_fecha
        where profesional_id = ${id} and fecha = ${fecha}::date and negocio_id = ${sesion.negocio.id}`),
    );
  } catch (e) {
    return { error: mensajeDeError(e) };
  }

  revalidatePath(`/panel/profesionales/${id}`);
  return { ok: true };
}

export async function eliminarProfesional(id: string): Promise<EstadoAccion> {
  const sesion = await sesionParaAccion({ soloDueno: true });
  if (!sesion) return SIN_PERMISO;
  if (!idValido(id)) return { error: "Profesional inválido." };

  try {
    await comoUsuario(sesion.userId, (tx) =>
      tx.ejecutar(sql`delete from public.profesionales where id = ${id} and negocio_id = ${sesion.negocio.id}`),
    );
  } catch (e) {
    if (esErrorPg(e) && e.code === "23503") {
      return { error: "Este profesional tiene turnos registrados. En lugar de borrarlo, desactivalo." };
    }
    return { error: mensajeDeError(e) };
  }

  revalidatePath("/panel/profesionales");
  redirect("/panel/profesionales");
}

// --- Foto (solo se ve en el panel) ------------------------------------------------------

/** Sesión de un dueño que puede tocar a este profesional de su negocio (RLS). */
async function duenoDelProfesional(id: string) {
  const sesion = await sesionParaAccion({ soloDueno: true });
  if (!sesion) return { error: SIN_PERMISO.error } as const;
  if (!sesion.habilitado) return { error: MENSAJE_SOLO_LECTURA } as const;
  if (!idValido(id)) return { error: "Profesional inválido." } as const;
  const prof = await comoUsuario(sesion.userId, (tx) =>
    tx.uno(sql`select id from public.profesionales where id = ${id} and negocio_id = ${sesion.negocio.id}`),
  );
  return prof ? { sesion } : ({ error: "Profesional inválido." } as const);
}

export async function subirFotoProfesional(id: string, formData: FormData): Promise<EstadoAccion> {
  const r = await duenoDelProfesional(id);
  if ("error" in r) return { error: r.error };

  const archivo = formData.get("foto");
  if (!(archivo instanceof File) || archivo.size === 0) return { error: "Elegí una imagen." };
  if (archivo.size > FOTO_MAX_BYTES) return { error: "La imagen es muy pesada (máximo 512 KB)." };
  const datos = Buffer.from(await archivo.arrayBuffer());
  const tipo = tipoDeImagen(datos);
  if (!tipo) return { error: "Formato no admitido: usá PNG, JPG o WebP." };

  try {
    await guardarFoto(id, tipo, datos);
  } catch (e) {
    return { error: mensajeDeError(e) };
  }
  revalidatePath("/panel", "layout");
  return { ok: true, mensaje: "Foto actualizada." };
}

export async function quitarFotoProfesional(id: string): Promise<EstadoAccion> {
  const r = await duenoDelProfesional(id);
  if ("error" in r) return { error: r.error };
  try {
    await borrarFoto(id);
  } catch (e) {
    return { error: mensajeDeError(e) };
  }
  revalidatePath("/panel", "layout");
  return { ok: true, mensaje: "Foto quitada." };
}
