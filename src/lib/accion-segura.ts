import { unstable_isUnrecognizedActionError, unstable_rethrow } from "next/navigation";
import type { EstadoAccion } from "@/lib/tipos";

/**
 * Para el `catch` de una Server Action llamada desde el navegador. Sin señal (o si la app se
 * publicó de nuevo con la página abierta) la acción rechaza, y React mostraría la pantalla de
 * error perdiendo lo escrito. Con esto queda un mensaje y se puede volver a intentar.
 */
export function errorDeConexion(e: unknown): EstadoAccion {
  // redirect() y notFound() también llegan como errores: esos los resuelve Next.
  unstable_rethrow(e);
  console.error("[accion]", e);
  return {
    error: unstable_isUnrecognizedActionError(e)
      ? "La app se actualizó. Recargá la página y probá de nuevo."
      : "No pudimos conectarnos. Revisá tu conexión y probá de nuevo.",
  };
}
