# Mejoras rápidas (2027-01-02)

Rama `mejoras-2027-01`, a partir de `295c4b8` (lo que corre en producción). Sale de una revisión del código en tres partes (página pública, panel y mails, recorridos simulados de dueños y clientes). Nada de esto se publica sin que lo pida el dueño del proyecto.

## Reglas para todas las tareas

- Todo en español rioplatense (voseo): código, nombres, textos, comentarios y commits. Textos cortos y simples, para gente que no es técnica.
- Next.js 16.4.6 cambió APIs: antes de usar una, leer su guía en `node_modules/next/dist/docs/`.
- Capa de datos: `comoUsuario` / `comoAnonimo` / `comoServidor` con la plantilla `` sql`…${valor}…` ``. Nunca concatenar. El panel lee y escribe con `comoUsuario` (RLS). Un empleado no lee fichas de clientes.
- Toda entrada se valida en el servidor con zod.
- Sin dependencias nuevas. Sin migraciones en la tanda 1.
- Cada tarea toca solo sus archivos. Si hace falta cambiar otro, se anota en el informe y no se toca.
- Reusar lo que hay en `src/components/` (`BotonAccion`, `Aviso`, `Campo`, `Modal`, `BotonCopiar`…) y seguir el estilo del archivo.
- No agregar nada que no esté pedido acá.

## Tanda 1: arreglos y detalles (sin cambios en la base)

### Tarea 1. Pago de Mercado Pago que se podía perder

Archivos: `src/lib/mercadopago.ts`, `src/app/api/mercadopago/webhook/route.ts`, `src/app/panel/integraciones/*`.

Si la API de Mercado Pago falla un momento (o el token se rechaza) cuando llega el aviso de un pago, `procesarPago` devuelve `null`, el webhook contesta 200 y Mercado Pago no vuelve a avisar: el pedido vence aunque el cliente pagó.

- `procesarPago` devuelve `null` solo si el pago no existe (404) o no es nuestro. Con cualquier otro error, lanza, y el webhook contesta 500 para que Mercado Pago reintente.
- Sin conexión activa a Mercado Pago también lanza: si se reconecta, el reintento lo acredita.
- Al desconectar Mercado Pago, avisar si hay pedidos pendientes que se iban a pagar por ahí.

### Tarea 2. Reserva y tienda del cliente

Archivos: `src/app/n/[slug]/reserva.tsx`, `src/app/n/[slug]/acciones.ts`, `src/app/n/[slug]/productos/tienda.tsx`.

1. Al cambiar de paso la página salta arriba de todo y en el celular hay que volver a bajar. Tiene que quedar a la vista el comienzo de la tarjeta de la reserva (`scrollIntoView` con margen, sin animación si la persona pidió menos movimiento). En la primera carga no se mueve nada.
2. El día elegido puede quedar fuera de la tira de días: al elegirlo o llegar a ese paso, centrarlo en la tira sin mover la página.
3. "Cambiar" borra todo y vuelve al principio. En "Tus datos" tiene que volver a "Día y horario"; en "Día y horario", a "Servicio". Se conserva lo ya elegido y lo ya escrito.
4. Un error (base caída, sin señal o límite por IP) se ve igual que "no hay horarios". `consultarDias` y `consultarHorarios` tienen que devolver un resultado que distinga `error`, y la pantalla mostrar "No pudimos cargar los horarios." con un botón "Reintentar". Una falla de red al confirmar no puede perder lo escrito: mostrar el error y dejar reintentar.
5. En "no hay horarios" y en el error, ofrecer "Escribile por WhatsApp" si el negocio tiene teléfono.
6. Accesibilidad: `aria-pressed` en días y horarios, `aria-label` con la fecha completa en cada día, y los títulos "Mañana / Tarde / Noche" con contraste suficiente (`text-zinc-500`).
7. Botones chicos ("Cambiar", contador del carrito): al menos 44 px de alto para tocar.
8. El ejemplo del celular usa la característica local (`CARACTERISTICA` de `src/lib/telefono-local.ts`), no 341.
9. En la tienda, el botón atrás del navegador desde "tus datos" saca de la tienda. Tiene que volver al catálogo con el carrito como estaba (mismo patrón `?paso=` de la reserva), sin perder `?turno=`.

### Tarea 3. Página de inicio, buscadores, ícono y registro

Archivos: `src/app/page.tsx`, `src/app/_inicio/*`, `src/app/layout.tsx`, `src/app/sitemap.ts` (nuevo), `src/app/robots.ts`, `src/app/manifest.ts`, `src/app/apple-icon.*` e íconos PNG (nuevos), `src/app/n/[slug]/page.tsx`, `src/app/(auth)/registro/page.tsx`, `src/app/(auth)/formularios-auth.tsx`, `src/lib/env.ts`, `.env.example`.

1. Sacar lo que ya no es cierto: "Límite de turnos por cliente" y "cada mail tiene un límite de turnos futuros" (desde la migración 0024 no hay límite; solo quien faltó 3 veces puede tener un turno a la vez).
2. Contar lo que la app ya hace y no dice: turnos fijos, varios profesionales con precio y duración propios, socios que comparten local con números separados, servicios que se coordinan por WhatsApp y urgencias, opiniones, tienda de productos con Mercado Pago, transferencia o efectivo, y página con logo, portada y color propios. Corto: no convertir la página en una lista interminable.
3. Hablarle primero a barberías y peluquerías (ejemplos y capturas), sin sacar los demás rubros.
4. Contacto: si está `NEXT_PUBLIC_CONTACTO_EMAIL` o la nueva `NEXT_PUBLIC_CONTACTO_WHATSAPP`, mostrar cómo escribir. Precio: nueva `NEXT_PUBLIC_PRECIO_MENSUAL` (solo número); si está, se muestra "$X por mes, precio final"; si no, queda como ahora. Demostración: nueva `NEXT_PUBLIC_DEMO_SLUG`; si está, botón "Ver una página de ejemplo". Las tres opcionales y documentadas en `.env.example`.
5. `sitemap.ts` con inicio, términos, privacidad y la página de cada negocio que toma reservas (`plataforma.negocio_toma_reservas`), sin las de prueba apagadas. `robots.ts` con el link al sitemap y sin indexar `/p/` ni `/acceso/`.
6. En `/n/[slug]`: URL canónica y datos estructurados (JSON-LD `HairSalon`, `BarberShop`, `NailSalon` o `BeautySalon` según el rubro) con nombre, dirección, teléfono, imagen y link de reserva. Sin puntaje. Escapar `<` en el JSON.
7. Ícono para iPhone (`apple-icon` 180×180) y PNG de 192 y 512 en el manifest. El manifest abre el panel: solo se ofrece en `/panel` y el login, no en la página de un negocio.
8. En el registro: "Al crear tu cuenta aceptás los Términos y la Política de privacidad", con los links.

### Tarea 4. Textos legales

Archivos: `src/app/terminos/page.tsx`, `src/app/privacidad/page.tsx`.

Borrador para que lo revise un profesional. No tocar la sección de Google (`/privacidad#google`), que está presentada a Google.

- Sumar lo que hoy no figura: pedidos de la tienda (qué datos se guardan, quién vende, quién entrega y quién responde), pagos con Mercado Pago, transferencia y efectivo (Agenda2 no cobra ni guarda tarjetas), opiniones públicas (qué se publica, quién puede borrar) y fotos.
- Aclarar los papeles: de los datos de los clientes de un negocio, el responsable es el negocio y Agenda2 los trata por encargo suyo (art. 25 de la Ley 25.326): solo para dar el servicio, sin cederlos, con devolución o borrado al terminar.
- Cómo se da de baja el servicio y qué pasa con los datos después.
- Nada que la app no haga.

### Tarea 5. Inicio del panel, menú, estadísticas y ayuda

Archivos: `src/app/panel/page.tsx`, `src/app/panel/layout.tsx`, `src/app/panel/navegacion.tsx`, `src/app/panel/estadisticas/page.tsx`, `src/app/panel/ayuda/page.tsx` (nuevo).

1. La lista de primeros pasos da por hecho lo que falta. "Poné precio a tus servicios" se completa con al menos un servicio activo con precio. "Definí los horarios" lleva a la persona que todavía no los tiene (`/panel/profesionales/[id]`) y se completa cuando todas las personas activas tienen horario. Paso nuevo al final: "Probá tu página: sacá un turno como si fueras un cliente", con link a la página pública, completo cuando hubo algún turno online.
2. En el celular no hay cómo ver la página pública: sumarla al menú "Más", junto con "Ayuda".
3. Estadísticas: períodos "Hoy" y "Esta semana" (de lunes a domingo). El que se abre sigue siendo "Este mes".
4. Página "Ayuda" para todos los roles: cómo poner el link en Instagram, en Google y en la respuesta automática de WhatsApp Business (con textos para copiar), cómo cargar, mover y cancelar un turno, ausencias y un día con otro horario, qué le llega al cliente y cuándo, y cómo pedir ayuda (mail o WhatsApp de contacto si están configurados). Lo que es solo del dueño no se le muestra a un empleado.

### Tarea 6. Ausencias, horarios y productos

Archivos: `src/app/panel/bloqueos/*`, `src/app/panel/profesionales/*`, `src/app/panel/productos/*`.

1. Cargar una ausencia, o un día con otro horario, no avisa si ya hay turnos reservados en ese rato. Después de guardar, avisar cuántos hay y listarlos (hora, cliente y link al turno, hasta 10). No se cancela nada solo.
2. Borrar un producto no avisa si está en pedidos sin entregar: decirlo antes de confirmar.
3. "Quitar" una ausencia o un día especial no muestra nada si falla: usar `BotonAccion`.

### Tarea 7. Agenda y turnos

Archivos: `src/app/panel/agenda/*`, `src/app/panel/turnos/*`, `src/lib/validaciones.ts`, `src/lib/telefono-local.ts`.

1. Arrastrar un turno le manda un mail al cliente en el momento, aunque haya sido sin querer. Al soltarlo, preguntar: "¿Mover el turno de Ana del jue 10:00 al vie 11:00?" con la casilla "Avisarle por mail" (marcada; solo si tiene mail) y los botones "Mover" y "Dejarlo como estaba".
2. Cambiar solo la duración no manda mail. El servidor decide comparando el inicio y el profesional de antes y de después.
3. "Reprogramar" en el detalle: la misma casilla y, para el dueño, elegir otro profesional entre los que ve. El precio y la duración quedan como estaban.
4. Un turno nuevo arranca en la próxima media hora, no a las 10:00. En el celular, al abrir la agenda de hoy, queda a la vista la hora actual.
5. Al cargar un turno a mano, el dueño puede buscar entre sus clientes por nombre o celular y elegir uno: completa nombre, celular y mail. Al empleado no se le ofrece.
6. Un celular escrito sin característica ("15 45-6789" o "456789") se guardaba mal. Se completa con la característica local; si tiene menos de 10 dígitos y no se puede completar, se pide el código de área. `normalizarTelefono` no cambia (es la misma regla que la base).
7. Un turno cargado a mano no le avisaba al cliente. Si tiene mail y es un turno suelto por venir, le llega la confirmación (la ayuda del campo lo dice). En todos los casos, al terminar se ofrece "Mandarle los datos por WhatsApp", con el link del turno.

### Tarea 8. Mails y README

Archivos: `src/lib/email/*`, `README.md`.

1. Los asuntos de los mails al cliente llevan el nombre del negocio, y el remitente se lee "Negocio (Agenda2)" con la misma dirección de siempre.
2. En el cuerpo, cómo escribirle al negocio (WhatsApp con el teléfono del local, si tiene).
3. Recordatorio: decir qué pasa si no avisa ("ese horario lo puede usar otra persona").
4. Un cambio hecho por el negocio puede ser de horario o de profesional: "Tu turno cambió".
5. README: corregir qué pasa durante los días de gracia y cuándo salen los avisos de vencimiento.

## Tanda 2: funciones chicas (cada una en su commit)

Salen de la comparación con otras apps de turnos: son las que un local usa todos los días y se hacen en poco tiempo. Las migraciones se prueban primero en `scripts/test-db.mjs` (la prueba se escribe antes y se la ve fallar).

### Tarea 9. Avisar los turnos por WhatsApp, de a uno y sin olvidarse

Archivos: `db/migraciones/0025_aviso_a_mano.sql`, `scripts/test-db.mjs`, `src/lib/mensajes.ts`, `src/app/panel/turnos/avisar/*`, `src/app/panel/turnos/acciones.ts`, `src/app/panel/turnos/page.tsx`, `src/app/panel/turnos/[id]/page.tsx`, `src/app/panel/page.tsx`.

El recordatorio por mail sale solo, pero en la Argentina la gente mira el WhatsApp. El envío automático cuesta plata y pide una cuenta de Meta; esto es gratis: el mensaje ya escrito, un toque por turno.

1. `turnos.aviso_wa_at`: cuándo se le avisó a mano. La escribe el panel (con RLS, cada uno la suya). Si el turno cambia de horario, vuelve a estar sin avisar.
2. Pantalla `/panel/turnos/avisar`: los turnos por venir de un día, con "Avisar" en cada uno (abre WhatsApp con el recordatorio escrito y lo marca). Los ya avisados muestran la hora y se pueden volver a avisar o desmarcar. Arranca en mañana; si mañana no hay turnos, en el primer día con turnos de los próximos.
3. En el inicio, un acceso "Mañana hay N turnos sin avisar". En "Turnos", un botón a la pantalla. "Recordatorio" en el detalle del turno también lo marca.
4. Si el negocio está en solo lectura, WhatsApp se abre igual y avisa que no se pudo marcar.

### Tarea 10. El cliente cambia el día o la hora desde su link

Archivos: `db/migraciones/0026_cambiar_turno.sql`, `scripts/test-db.mjs`, `src/app/t/[token]/*`, `src/lib/publico.ts`, `src/lib/errores.ts`, `src/lib/email/*`, `src/app/n/[slug]/reserva.tsx` (lo que se comparte pasa a `src/components/horarios.tsx`).

Hoy tiene que cancelar y volver a reservar; muchos cancelan y no vuelven.

1. Mismo servicio, mismo profesional, misma duración y mismo precio. Solo cambian el día y la hora.
2. Las mismas reglas que para cancelar (`public.cancelable_hasta`) y los mismos horarios que ofrece la reserva, contando como libre el horario que ya tiene.
3. No se puede si falta pagar la seña, si el negocio no toma reservas, o si el servicio ya no se reserva online con esa persona: ahí la página dice que le escriba al local.
4. Si el negocio confirma a mano, el turno cambiado vuelve a quedar pendiente.
5. Avisa por mail al equipo (con el horario anterior) y al cliente, y actualiza Google. El recordatorio se vuelve a mandar.
6. Solo la ejecuta el servidor, con límite por IP. El candado por local y la restricción de superposición cuidan los cambios simultáneos.
7. Un pedido en efectivo atado al turno acompaña el cambio: se guarda hasta el final del día nuevo.

### Tarea 11. Volver a reservar lo mismo

Archivos: `src/app/n/[slug]/page.tsx`, `src/app/n/[slug]/reserva.tsx`, `src/app/t/[token]/page.tsx`, `src/lib/email/plantillas.ts`.

1. `/n/[slug]?servicio=<id>&profesional=<id>&paso=horario` abre la reserva en "Día y horario" con eso elegido. Si alguno ya no está, arranca desde el principio.
2. En un turno que ya pasó o se canceló, "Volver a reservar" lleva ahí. También en el mail que pide la opinión.

### Tarea 12. Clientes que hace rato no vienen

Archivos: `src/app/panel/clientes/*`, `src/lib/clientes.ts`.

1. En Clientes, la vista "Hace rato no vienen" (solo dueños): quienes no tienen turno por venir y ya pasaron su ritmo. El ritmo es el promedio de días entre sus visitas; se los muestra cuando pasó una vez y media ese tiempo (mínimo 10 días más). Con una sola visita, a los 45 días. Quien no viene hace más de un año no aparece.
2. Cada uno con cada cuánto venía, hace cuánto no viene y un botón de WhatsApp con un mensaje escrito y el link para reservar.

### Tarea 13. Cartel con código QR

Archivos: `src/app/panel/cartel/*`, `src/app/panel/layout.tsx` y `navegacion.tsx` (solo ocultarlos al imprimir), `src/app/panel/ayuda/page.tsx`.

1. `/panel/cartel`: una hoja A4 vertical lista para imprimir: logo o inicial, nombre del negocio, "Reservá tu turno desde el celular", el código QR grande, cómo se usa en dos pasos y el link escrito. Usa el color del negocio si eligió uno.
2. Botón "Imprimir". Al imprimir sale solo la hoja, sin el menú ni los botones.
3. El código se dibuja en el servidor como SVG (`qrcode`, que ya está), negro sobre blanco y con margen blanco alrededor.
4. En Ayuda, dentro de "Compartí tu link de reservas", un tema "Cartel para el local" con el acceso.

### Tarea 14. Planillas: descargar turnos y cargar clientes

Archivos: `src/lib/planilla.ts`, `src/app/panel/turnos/exportar/route.ts`, `src/app/panel/clientes/exportar/route.ts`, `src/app/panel/estadisticas/page.tsx`; para cargar clientes, `db/migraciones/0027_importar_clientes.sql`, `scripts/test-db.mjs`, `src/app/panel/clientes/importar/*`, `src/app/panel/clientes/acciones.ts`.

1. Descargar turnos (solo dueños, cada uno los que ve): `GET /panel/turnos/exportar?desde=AAAA-MM-DD&hasta=AAAA-MM-DD&profesional=<id>`, los dos días incluidos y hasta 400 días. Columnas: Fecha, Hora, Cliente, Celular, Email, Servicio, Profesional, Precio, Estado, Cómo se pidió, Notas. El mismo formato que la planilla de clientes (`;`, BOM, sin fórmulas).
2. Se baja desde Estadísticas, con el período y el profesional que se están mirando.
3. Cargar clientes: se pega lo copiado de una planilla o se sube un CSV. Reconoce las columnas por el encabezado (nombre, apellido, celular, mail, notas; también las de Google Contactos), muestra cómo quedan antes de guardar y después dice cuántos se cargaron, cuántos ya estaban y qué filas no sirvieron y por qué.
4. Un cliente que ya existe (mismo celular) no se pisa. Hasta 2000 filas por vez. Solo dueños.

### Queda para proponer (no se hace acá)

Comisiones y caja diaria, paquetes y abonos, recursos compartidos (un lavacabezas, una camilla), tiempos de espera dentro de un servicio, volver a prender la seña, WhatsApp automático, conectar Mercado Pago sin pegar claves y cobrar la suscripción sola. Son decisiones de producto: van en el plan de mejoras, con su costo y su porqué.

## Verificación

`test:db`, `typecheck`, `lint` y `build` después de cada tanda, y las pantallas cambiadas miradas en el navegador contra una base de prueba aparte.

## Avance

- [x] Tarea 1
- [x] Tarea 2
- [x] Tarea 3
- [x] Tarea 4
- [x] Tarea 5
- [x] Tarea 6
- [x] Tarea 7
- [x] Tarea 8
- [x] Tarea 9
- [x] Tarea 10
- [x] Tarea 11
- [ ] Tarea 12
- [x] Tarea 13
- [ ] Tarea 14
