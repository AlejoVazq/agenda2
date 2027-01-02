import "server-only";
import { MARCA } from "@/lib/marca";

export type Email = {
  para: string;
  asunto: string;
  html: string;
  texto: string;
  responderA?: string | null;
  /** En los mails al cliente, el nombre del negocio: se lee "Negocio (Agenda2)". */
  nombreRemitente?: string;
};

/** Cambia solo el nombre a mostrar: la dirección es siempre la de EMAIL_FROM. */
function armarRemitente(remitente: string, nombre?: string) {
  if (!nombre) return remitente;
  const direccion = (/<([^<>\s]+@[^<>\s]+)>\s*$/.exec(remitente) ?? /^\s*([^<>\s"]+@[^<>\s"]+)\s*$/.exec(remitente))?.[1];
  // Lo escribe el usuario: sin nada que pueda romper el encabezado o colar otra dirección.
  const limpio = nombre.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}"<>\\]/gu, " ").replace(/\s+/g, " ").trim();
  const corto = Array.from(limpio).slice(0, 60).join("").trim();
  if (!direccion || !corto) return remitente;
  return `"${corto} (${MARCA.nombre})" <${direccion}>`;
}

/**
 * Envía un mail con Resend (API HTTP, sin SDK). Si RESEND_API_KEY no está
 * configurada, no envía nada y lo deja registrado en consola: así la app
 * funciona igual en desarrollo.
 */
export async function enviarEmail(email: Email): Promise<{ ok: boolean; omitido?: boolean; error?: string }> {
  const apiKey = process.env.RESEND_API_KEY;
  const remitente = process.env.EMAIL_FROM;
  if (!apiKey || !remitente) {
    if (process.env.NODE_ENV === "production") {
      console.warn(`[email omitido: falta RESEND_API_KEY/EMAIL_FROM] para=${email.para} asunto="${email.asunto}"`);
    } else {
      // En desarrollo se muestra entero: así se pueden abrir los links de verificación y recuperación.
      console.info(`\n[email no enviado: falta RESEND_API_KEY] para=${email.para}\nasunto: ${email.asunto}\n${email.texto}\n`);
    }
    return { ok: true, omitido: true };
  }

  try {
    const respuesta = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        from: armarRemitente(remitente, email.nombreRemitente),
        to: [email.para],
        subject: email.asunto,
        html: email.html,
        text: email.texto,
        ...(email.responderA ? { reply_to: email.responderA } : {}),
      }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!respuesta.ok) {
      const detalle = await respuesta.text().catch(() => "");
      console.error(`[email] Resend respondió ${respuesta.status}: ${detalle.slice(0, 300)}`);
      return { ok: false, error: `HTTP ${respuesta.status}` };
    }
    return { ok: true };
  } catch (e) {
    console.error("[email] error de red", e);
    return { ok: false, error: e instanceof Error ? e.message : "error" };
  }
}
