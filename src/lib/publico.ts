import "server-only";
import { cache } from "react";
import { comoAnonimo, sql } from "@/lib/db";

export type ServicioPublico = {
  id: string;
  nombre: string;
  descripcion: string | null;
  duracion_min: number;
  precio: number | null;
  /** Seña que se cobra al reservar (null = sin seña). */
  sena: number | null;
  profesional_ids: string[] | null;
  /** Precio, duración y seña de cada profesional (los propios o los del servicio). */
  por_profesional: Record<string, { precio: number | null; duracion_min: number; sena: number | null }> | null;
};

/** Servicio que no se reserva: se coordina por WhatsApp (de emergencia o no). */
export type ServicioEmergencia = {
  id: string;
  nombre: string;
  descripcion: string | null;
  precio: number | null;
  /** Número normalizado de quien hace el servicio. */
  whatsapp: string;
};

export type NegocioPublico = {
  id: string;
  nombre: string;
  slug: string;
  rubro: string;
  telefono: string | null;
  direccion: string | null;
  /** Usuario de Instagram sin @. */
  instagram: string | null;
  descripcion: string | null;
  zona_horaria: string;
  cancelacion_min_horas: number;
  anticipacion_max_dias: number;
  pago_plazo_min: number;
  /** False si la cuenta del negocio está apagada (pasó la gracia) o dada de baja. */
  reservas_habilitadas: boolean;
  servicios: ServicioPublico[];
  /** Destacados en "¿Necesitás un turno urgente?". */
  emergencias: ServicioEmergencia[];
  /** Los demás que se coordinan por WhatsApp (tinturas, mechas…). */
  por_whatsapp: ServicioEmergencia[];
  profesionales: { id: string; nombre: string }[];
};

export type TurnoPublico = {
  id: string;
  estado: "pendiente" | "confirmado" | "cancelado" | "completado" | "ausente";
  inicio: string;
  fin: string;
  precio: number | null;
  servicio: string;
  servicio_id: string;
  profesional: string;
  profesional_id: string;
  cliente: string;
  negocio: { nombre: string; slug: string; telefono: string | null; direccion: string | null; zona_horaria: string };
  cancelacion_min_horas: number;
  cancelable_hasta: string;
  /** Se puede cancelar solo porque reservó hace menos de 15 minutos. */
  por_arrepentimiento: boolean;
  cancelado_por: "cliente" | "negocio" | "sistema" | null;
  sena_monto: number | null;
  pago_estado: "pendiente" | "aprobado" | "vencido" | "reembolsar" | "devuelta" | null;
  pago_vence_at: string | null;
  puede_cancelar: boolean;
  /** Puede pasarlo a otro día u hora por su cuenta (public.por_que_no_cambia). */
  puede_cambiar: boolean;
  anticipacion_max_dias: number;
  /** El negocio confirma cada reserva a mano. */
  confirma_a_mano: boolean;
};

/** Datos públicos del negocio (el rol anónimo no lee tablas: solo esta función). */
export const getNegocioPublico = cache(async (slug: string): Promise<NegocioPublico | null> => {
  if (!/^[a-z0-9-]{3,50}$/.test(slug)) return null;
  try {
    const fila = await comoAnonimo((tx) =>
      tx.uno<{ d: NegocioPublico | null }>(sql`select public.negocio_publico(${slug}) as d`),
    );
    return fila?.d ?? null;
  } catch (e) {
    console.error("[publico] negocio_publico", e);
    return null;
  }
});

export const getTurnoPublico = cache(async (token: string): Promise<TurnoPublico | null> => {
  if (!/^[0-9a-f]{64}$/.test(token)) return null;
  try {
    const fila = await comoAnonimo((tx) => tx.uno<{ d: TurnoPublico | null }>(sql`select public.ver_turno(${token}) as d`));
    return fila?.d ?? null;
  } catch (e) {
    console.error("[publico] ver_turno", e);
    return null;
  }
});

export { linkWhatsApp } from "@/lib/whatsapp";
