/**
 * Para volver a reservar lo mismo: abre la reserva en "Día y horario" con eso elegido. Si el
 * servicio o esa persona ya no están, la reserva arranca desde donde haga falta elegir.
 */
export function rutaReservarDeNuevo(slug: string, servicioId: string, profesionalId: string) {
  return `/n/${slug}?servicio=${servicioId}&profesional=${profesionalId}&paso=horario#reserva`;
}
