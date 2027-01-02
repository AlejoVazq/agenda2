import type { Metadata } from "next";
import Link from "next/link";
import { env } from "@/lib/env";
import { MARCA } from "@/lib/marca";
import { DIAS_GRACIA, DIAS_PRUEBA } from "@/lib/suscripcion";

export const metadata: Metadata = { title: "Términos" };

export default function PaginaTerminos() {
  const contacto = env.contactoEmail ? (
    <a href={`mailto:${env.contactoEmail}`} className="font-semibold text-marca-700 underline">
      {env.contactoEmail}
    </a>
  ) : (
    "el mail de contacto que figura en el sitio"
  );

  return (
    <main className="mx-auto max-w-2xl space-y-5 px-4 py-10 text-sm leading-relaxed text-zinc-700 sm:px-6">
      <h1 className="text-2xl font-bold tracking-tight text-tinta">Términos de uso</h1>
      <p className="text-xs text-zinc-500">Última actualización: 2 de enero de 2027.</p>
      <h2 className="font-bold text-tinta">El servicio</h2>
      <p>
        {MARCA.nombre} es una herramienta para que negocios de servicios (peluquerías, barberías, uñas, estética) tomen y
        organicen turnos online. También pueden mostrar sus productos y recibir pedidos. Hacemos lo posible para que funcione
        siempre, pero puede tener errores o interrupciones, por lo que conviene no depender solo de ella para la agenda de un
        negocio.
      </p>
      <h2 className="font-bold text-tinta">Para los negocios: prueba y plan</h2>
      <p>
        Cada negocio nuevo tiene {DIAS_PRUEBA} días de prueba sin cargo. Después, para seguir usándolo hay que contratar el
        plan mensual. Avisamos por mail unos días antes del vencimiento.
      </p>
      <p>
        Si vence la prueba o el plan, hay {DIAS_GRACIA} días de gracia: el panel queda en solo lectura, pero la página sigue
        tomando reservas y pedidos. Pasado ese plazo la cuenta se apaga: no se puede entrar al panel y la página no toma
        reservas ni pedidos nuevos, hasta que se renueve. Los turnos ya reservados siguen en pie y los datos quedan guardados.
      </p>
      <p>Podemos dar de baja una cuenta por falta de pago o por uso indebido.</p>
      <h2 className="font-bold text-tinta">Cómo pedir la baja</h2>
      <p>
        Podés dejar de usar el servicio cuando quieras escribiendo a {contacto}. Los datos quedan guardados por si volvés,
        salvo que nos pidas borrarlos. Antes podés descargar la lista de tus clientes desde el panel. Si la cuenta ya está
        apagada, pedinos la planilla por mail.
      </p>
      <h2 className="font-bold text-tinta">Reservas</h2>
      <p>
        El servicio contratado con cada turno, su precio y sus condiciones son responsabilidad del negocio que lo ofrece.
        {" "}{MARCA.nombre} solo facilita la reserva.
      </p>
      <p>
        Para evitar abusos, quien no asistió a 3 turnos de un negocio puede tener uno solo reservado a la vez en ese
        negocio, hasta que el negocio quite el límite.
      </p>
      <h2 className="font-bold text-tinta">Precios</h2>
      <p>Los precios que publica cada negocio, de servicios y de productos, tienen que ser finales.</p>
      <h2 className="font-bold text-tinta">Tienda</h2>
      <p>
        La tienda es del negocio. El negocio vende, entrega, cambia y devuelve los productos, y responde por ellos.{" "}
        {MARCA.nombre} solo muestra el catálogo y registra el pedido. Los cambios, las devoluciones y el arrepentimiento de
        la compra que da la ley se piden al negocio.
      </p>
      <h2 className="font-bold text-tinta">Pagos a los negocios</h2>
      <p>
        Si pagás con Mercado Pago, la plata va directo a la cuenta del negocio y el pago lo procesa Mercado Pago, con sus
        propias condiciones. La transferencia y el efectivo se arreglan con el negocio. {MARCA.nombre} no cobra esos pagos
        ni guarda datos de tarjetas. Las devoluciones de dinero las hace el negocio.
      </p>
      <h2 className="font-bold text-tinta">Opiniones</h2>
      <p>
        Las opiniones las escriben personas de afuera y muestran lo que ellas piensan. El negocio las puede responder, ocultar
        el comentario o borrarlas. No se permiten insultos, datos de otras personas ni opiniones falsas.
      </p>
      <h2 className="font-bold text-tinta">Fotos y textos del negocio</h2>
      <p>
        Cada negocio responde por las fotos y los textos que sube. Tiene que tener permiso para usarlos, también el de las
        personas que aparezcan.
      </p>
      <h2 className="font-bold text-tinta">Datos de los clientes de tu negocio</h2>
      <p>
        El negocio es el responsable de los datos de sus clientes. {MARCA.nombre} los trata por encargo suyo, según el
        artículo 25 de la Ley 25.326:
      </p>
      <ul className="list-disc space-y-1 pl-5">
        <li>Solo para dar el servicio.</li>
        <li>Con confidencialidad y medidas de seguridad.</li>
        <li>Sin usarlos para otra cosa ni cederlos a otros.</li>
        <li>
          Cuando termina el servicio, los devolvemos (el negocio puede descargar sus clientes en una planilla) o los borramos
          si lo pide.
        </li>
      </ul>
      <p>
        El negocio tiene que usar esos datos según la ley y atender a los clientes que pidan verlos, corregirlos o borrarlos.
      </p>
      <h2 className="font-bold text-tinta">Servicios de terceros</h2>
      <p>
        Algunas funciones son opcionales y usan servicios de otras empresas, como Google Calendar para sincronizar la
        agenda, WhatsApp para avisos o Mercado Pago para cobrar. Al usarlas, también se aplican las condiciones de esos
        servicios. El negocio las puede desconectar cuando quiera.
      </p>
      <h2 className="font-bold text-tinta">Datos personales</h2>
      <p>
        El uso de tus datos se explica en la{" "}
        <Link href="/privacidad" className="font-semibold text-marca-700 underline">
          política de privacidad
        </Link>
        .
      </p>
    </main>
  );
}
