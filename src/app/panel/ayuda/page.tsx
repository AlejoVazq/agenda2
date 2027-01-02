import type { Metadata } from "next";
import type { ReactNode } from "react";
import { BotonCopiar } from "@/components/copiar";
import { BotonLink, EncabezadoPagina } from "@/components/ui";
import { requerirPanel } from "@/lib/auth";
import { env, integracionesDisponibles } from "@/lib/env";

export const metadata: Metadata = { title: "Ayuda" };

export default async function PaginaAyuda() {
  const { negocio, esDueno } = await requerirPanel();
  const link = `${env.siteUrl}/n/${negocio.slug}`;
  const fraseInstagram = "Sacá tu turno online, a cualquier hora, en el link de abajo 👇";
  const mensajeWhatsApp = `¡Hola! Gracias por escribir a ${negocio.nombre}. Podés sacar tu turno online cuando quieras acá: ${link}\nTe contestamos apenas podamos.`;
  const horas = negocio.recordatorio_horas;
  const porWhatsApp = horas > 0 && negocio.whatsapp_avisos && integracionesDisponibles().whatsapp;

  return (
    <div className="max-w-3xl space-y-6">
      <EncabezadoPagina titulo="Ayuda" descripcion="Tocá un tema para ver cómo se hace." />

      <Grupo titulo="Compartí tu link de reservas">
        <Tema titulo="El link de tu página">
          <Copiable texto={link} etiqueta="Copiar link" />
        </Tema>
        <Tema titulo="Ponerlo en Instagram">
          <ol className="list-decimal space-y-1 pl-5">
            <li>En tu perfil, tocá “Editar perfil”.</li>
            <li>En “Enlaces”, agregá un enlace externo y pegá tu link.</li>
            <li>En la biografía, pegá esta frase.</li>
          </ol>
          <Copiable texto={link} etiqueta="Copiar link" />
          <Copiable texto={fraseInstagram} etiqueta="Copiar frase" />
        </Tema>
        <Tema titulo="Respuesta automática de WhatsApp Business">
          <p>
            En WhatsApp Business entrá a “Herramientas para la empresa” y elegí “Mensaje de bienvenida” o “Mensaje de
            ausencia”. Activalo y pegá este texto.
          </p>
          <Copiable texto={mensajeWhatsApp} etiqueta="Copiar mensaje" />
        </Tema>
        <Tema titulo="Ponerlo en Google">
          <p>
            Buscá tu negocio en Google con la cuenta que maneja el Perfil de Empresa. Tocá “Editar perfil” y pegá tu link
            en el campo para turnos o reservas.
          </p>
          <Copiable texto={link} etiqueta="Copiar link" />
        </Tema>
        <Tema titulo="Cartel para el local">
          <p>
            Una hoja con un código QR para pegar en el local. Tus clientes lo apuntan con la cámara del celular y sacan
            el turno.
          </p>
          <BotonLink href="/panel/cartel" variante="secundario" tamano="sm">
            Ver el cartel
          </BotonLink>
        </Tema>
      </Grupo>

      <Grupo titulo="Turnos">
        <Tema titulo="Cargar un turno">
          <p>
            En “Agenda”, tocá “+ Nuevo turno” o un hueco libre. Completá los datos y tocá “Agendar turno”. Al terminar
            podés mandarle los datos al cliente por WhatsApp.
          </p>
          <p>Si viene siempre el mismo día y horario, elegí una opción en “Repetir” y queda como turno fijo.</p>
        </Tema>
        <Tema titulo="Recordar los turnos por WhatsApp">
          <p>
            En “Turnos”, tocá “Avisar por WhatsApp” y elegí el día. “Avisar” abre WhatsApp con el recordatorio ya
            escrito: solo tenés que enviarlo. Queda anotado a quién le avisaste.
          </p>
        </Tema>
        <Tema titulo="Mover un turno">
          <p>
            En “Agenda”, arrastrá el turno al nuevo horario (en el celular, primero mantenelo apretado). Antes de
            moverlo te pregunta si querés avisarle por mail.
          </p>
          <p>
            También podés tocar el turno, entrar a “Ver detalle completo” y usar “Reprogramar”.
            {esDueno ? " Ahí además podés pasarlo a otro profesional." : ""}
          </p>
        </Tema>
        <Tema titulo="Cancelar un turno">
          <p>Tocá el turno en la “Agenda”, después “Cancelar turno” y confirmá con “Sí, cancelar”.</p>
          <p>
            En un turno fijo, eso cancela solo ese día. Para cortarlo del todo, entrá a “Ver detalle completo” y tocá
            “Terminar turno fijo” (no le manda mail al cliente).
          </p>
        </Tema>
      </Grupo>

      <Grupo titulo="Cuando cambian tus horarios">
        <Tema titulo="Cargar una ausencia">
          <p>
            Para vacaciones, un feriado o un trámite. Entrá a “Ausencias” (en el celular está en “Más”), poné desde y
            hasta cuándo y tocá “Guardar ausencia”.
          </p>
          <p>Ese rato deja de ofrecerse online. Los turnos ya reservados no se cancelan solos.</p>
        </Tema>
        {esDueno ? (
          <Tema titulo="Un día con otro horario">
            <p>
              Entrá a “Profesionales”, elegí a la persona y buscá “Un día con otro horario”. Elegí el día, cargá las
              horas (o marcá “Ese día no atiende”) y tocá “Guardar horario de ese día”.
            </p>
            <p>Los turnos ya reservados no se tocan.</p>
          </Tema>
        ) : null}
      </Grupo>

      <Grupo titulo="Qué le llega a tu cliente">
        <Tema titulo="Los mails y cuándo salen">
          <p>Los mails le llegan solo si dejó su email. Para reservar online es obligatorio.</p>
          <ul className="list-disc space-y-1 pl-5">
            <li>
              <strong>Al reservar online:</strong>{" "}
              {negocio.confirmacion_automatica
                ? "la confirmación, con un link para ver, cambiar o cancelar el turno."
                : "un aviso de que recibiste la reserva, y otro cuando la confirmás."}
            </li>
            <li>
              <strong>Si cargás el turno a mano:</strong> la confirmación, si es un turno suelto y todavía no pasó. Los
              turnos fijos no la mandan.
            </li>
            <li>
              <strong>Si movés o cancelás el turno:</strong> un aviso del cambio. Al moverlo, vos elegís si se manda.
            </li>
            <li>
              <strong>Recordatorio:</strong>{" "}
              {horas > 0
                ? `cuando faltan ${horas} horas o menos. No sale si el turno se sacó hace menos de 3 horas.`
                : "ahora está apagado."}
              {porWhatsApp ? " También le llega por WhatsApp." : ""}
              {esDueno ? " Se cambia en “Mi negocio”." : ""}
            </li>
            {negocio.resenas_activas ? (
              <li>
                <strong>Después del turno:</strong> entre 2 y 48 horas más tarde, un pedido para que deje su opinión.
              </li>
            ) : null}
          </ul>
        </Tema>
        <Tema titulo="Si el cliente quiere cambiar o cancelar">
          <p>
            Lo hace desde el link de su turno,{" "}
            {negocio.cancelacion_min_horas > 0
              ? `hasta ${negocio.cancelacion_min_horas} horas antes, o dentro de los 15 minutos de haber reservado.`
              : "hasta el momento del turno."}{" "}
            El horario que tenía queda libre y te llega un mail.
          </p>
          <p>
            Si lo cambia, elige entre tus horarios libres: sigue siendo el mismo servicio, con la misma persona y al
            mismo precio.{negocio.confirmacion_automatica ? "" : " Queda pendiente hasta que lo confirmes."}
          </p>
        </Tema>
      </Grupo>

      {env.contactoEmail ? (
        <Grupo titulo="¿Necesitás ayuda?">
          <p className="px-4 py-3.5 text-sm">
            Escribinos a{" "}
            <a href={`mailto:${env.contactoEmail}`} className="break-all font-semibold text-marca-700 underline">
              {env.contactoEmail}
            </a>{" "}
            y contanos qué te pasa.
          </p>
        </Grupo>
      ) : null}
    </div>
  );
}

function Grupo({ titulo, children }: { titulo: string; children: ReactNode }) {
  return (
    <section>
      <h2 className="mb-3 font-bold">{titulo}</h2>
      <div className="divide-y divide-zinc-100 overflow-hidden rounded-2xl border border-zinc-200 bg-white">{children}</div>
    </section>
  );
}

function Tema({ titulo, children }: { titulo: string; children: ReactNode }) {
  return (
    <details>
      <summary className="cursor-pointer px-4 py-3.5 text-sm font-semibold hover:bg-zinc-50">{titulo}</summary>
      <div className="space-y-3 px-4 pb-4 text-sm text-zinc-700">{children}</div>
    </details>
  );
}

function Copiable({ texto, etiqueta }: { texto: string; etiqueta: string }) {
  return (
    <div className="space-y-2 rounded-xl bg-zinc-50 p-3">
      <p className="whitespace-pre-line break-words">{texto}</p>
      <BotonCopiar texto={texto} etiqueta={etiqueta} />
    </div>
  );
}
