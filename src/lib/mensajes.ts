import { fechaLocalISO, formatFechaLarga, formatHora, sumarDias } from "@/lib/fechas";

/** "hoy a las 10:00 h", "mañana, martes 5 de enero, a las 10:00 h" o "el jueves 7 de enero a las 10:00 h". */
export function cuandoEs(inicio: string, tz: string, ahora = new Date()) {
  const hoy = fechaLocalISO(ahora, tz);
  const dia = fechaLocalISO(inicio, tz);
  const hora = `a las ${formatHora(inicio, tz)} h`;
  if (dia === hoy) return `hoy ${hora}`;
  const fecha = formatFechaLarga(inicio, tz).replace(",", "");
  return dia === sumarDias(hoy, 1) ? `mañana, ${fecha}, ${hora}` : `el ${fecha} ${hora}`;
}

/** Recordatorio de un turno, para mandarlo a mano por WhatsApp. */
export function mensajeRecordatorio(t: {
  cliente: string;
  servicio: string;
  inicio: string;
  link: string;
  negocio: { nombre: string; direccion: string | null; zona_horaria: string };
}) {
  const lugar = t.negocio.direccion ? `${t.negocio.nombre} (${t.negocio.direccion})` : t.negocio.nombre;
  return `Hola ${t.cliente.split(" ")[0]}! Te recuerdo tu turno de ${t.servicio} ${cuandoEs(t.inicio, t.negocio.zona_horaria)} en ${lugar}. Si no podés venir, avisame. También podés cambiarlo o cancelarlo acá: ${t.link}`;
}
