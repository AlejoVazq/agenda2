@AGENTS.md

# Agenda2

App de agenda y reservas online de turnos para negocios de servicios en Argentina (peluquería masculina/femenina, barbería, uñas, estética). El cliente reserva desde el celular sin crear cuenta (`/n/[slug]`) y el negocio gestiona todo desde `/panel`. Antes se llamó "Turnia": el nombre visible está solo en `src/lib/marca.ts`.

- Todo en **español es-AR**: código, nombres de archivos, variables, textos y commits.
- Fechas en UTC (`timestamptz`), se muestran en `America/Argentina/Buenos_Aires` (helpers en `src/lib/fechas.ts`, usa `temporal-polyfill`).
- El README tiene el detalle de cada fase y cómo probarla; `docs/registro-2026-12-03.md`, la última sesión (servicios por WhatsApp, opiniones con turno primero, foto ampliable).

## Stack

- **Next.js 16.4.6** (App Router, Turbopack, React 19.3). Cambia respecto de versiones anteriores: leer `node_modules/next/dist/docs/` antes de tocar APIs. Ejemplo: el middleware ahora es `src/proxy.ts` (función `proxy`, corre en Node.js).
- TypeScript, Tailwind CSS 4 (loader en `next.config.ts`), zod 4 para validar todo input en el servidor.
- **PostgreSQL 18 propio** (en el VPS), con **node-postgres (`pg`) sin ORM**. El esquema vive solo en `db/migraciones/` (SQL puro).
- **Better Auth 1.7** para cuentas y sesiones (sus tablas en el esquema `auth` de la misma base).
- FullCalendar 7 (agenda), Resend (mails), Google Calendar (OAuth), Mercado Pago (seña, hoy oculta), WhatsApp Cloud API (opcional).
- Renderizado dinámico clásico: **sin** Cache Components ni ISR.
- No se usa Supabase (ni cloud ni autohosteado): decisión del 2026-11-11.

## Comandos

| Comando | Qué hace |
| --- | --- |
| `npm run db:local` | Postgres 18 local embebido en `.pgdata/` (sin Docker). La primera vez crea roles, base, tablas y seed. Queda en primer plano |
| `npm run dev` | Desarrollo (http://localhost:3000) |
| `npm run build` / `npm start` | Build y servidor de producción |
| `npm run typecheck` | `next typegen` + `tsc --noEmit` |
| `npm run lint` | ESLint |
| `npm run test:db` | 86 pruebas de migraciones, roles, RLS, suscripciones, admin y pedidos con PGlite |
| `npm run db:migrar` | Aplica migraciones pendientes (usa `DATABASE_URL_MIGRAR`) |
| `npm run db:seed` / `db:reset` | Datos demo / borrar todo y volver a migrar + seed (solo contra una base local) |
| `npm run admin -- agregar <mail>` | Hace admin de la plataforma a una cuenta (también `listar`, `quitar`, `quitar-2fa`). Usa `DATABASE_URL_MIGRAR` |

Antes de dar algo por terminado: `test:db`, `typecheck`, `lint` y `build`.

Local: `npm run db:local` en una terminal y `npm run dev` en otra. Variables en `.env.development.local` (o `.env.local`), ver `.env.example`. Sin `RESEND_API_KEY` los mails salen enteros en la consola de `npm run dev` (ahí están los links de verificación y de recuperación). Seed: `demo@turnos.test / demo1234` → `/n/estudio-luna`; `barbero@turnos.test / demo1234` → `/n/peluqueria-caballeros`; `admin@turnos.test / demo1234` → `/admin` (pide configurar el segundo factor).

## Arquitectura (lo que no se ve a simple vista)

- **Tres capas de seguridad**: `src/proxy.ts` (valida la sesión contra la base en `/panel` y `/onboarding`) → layout y Server Actions verifican sesión y rol (`src/lib/auth.ts`: `requerirPanel`, `requerirDueno`, `sesionParaAccion`) → **RLS**, que es la que importa.
- **Roles de Postgres** (`db/roles.sql`, prefijo `agenda2_` porque los roles son de todo el servidor):
  - `agenda2_dueno`: dueño de la base, esquemas, tablas y funciones `security definer`. Solo para migraciones.
  - `agenda2_app`: con el que se conecta la app (`DATABASE_URL`). **NOINHERIT**: por sí solo no puede leer nada; si una consulta no cambia de rol, falla (falla cerrado).
  - `agenda2_usuario` (panel, con RLS), `agenda2_anonimo` (portal público: solo 5 funciones, ninguna tabla), `agenda2_servidor` (BYPASSRLS, reservas/cron/integraciones; no lee contraseñas ni sesiones), `agenda2_auth` (Better Auth, solo el esquema `auth`).
- **Capa de datos** (`src/lib/db`): `comoUsuario(id, tx => …)`, `comoAnonimo(…)`, `comoServidor(…)`. Cada una abre una transacción con `SET LOCAL ROLE` y, para el panel, `set_config('app.usuario_id', id, true)`. `app.usuario_id()` reemplaza a `auth.uid()`. Consultas siempre con la plantilla `` sql`…${valor}…` `` (parámetros, nunca concatenado). Los tipos vuelven como antes con PostgREST: timestamptz en ISO con microsegundos, numeric como number.
- **Sesión** (`src/lib/better-auth.ts`): registro con verificación de mail obligatoria, login, recuperar contraseña, cookie httpOnly (prefijo `agenda2`, `Secure` en producción). Las pantallas usan Server Actions con zod y límite por IP que llaman a `auth.api.*`; por `/api/auth` solo pasan los links de los mails (`verify-email`, `reset-password/*`), el resto está cerrado. Login con Google: comentado en `better-auth.ts`, fácil de sumar.
- **Accesos del equipo** (`src/lib/accesos.ts`, tabla `accesos`): el dueño crea el usuario del empleado y le pasa a mano un link de un solo uso `/acceso/[token]` (24 h, se guarda solo el hash) para elegir la contraseña; el mismo mecanismo sirve si la olvida.
- Roles del panel: **dueño** (todo su negocio, `negocio_id = mi_negocio_id()`) y **empleado** (solo su agenda y sus turnos). **Un empleado no lee fichas de clientes**: de sus turnos ve los datos con que se pidieron (`nombre_reserva`, `email_reserva`, `telefono_reserva`). Los avisos al cliente se leen con el rol del servidor.
- El portal público usa funciones `security definer` (`negocio_publico`, `horarios_libres`, `dias_disponibles`, `ver_turno`, `cancelar_turno_cliente`). `crear_reserva` **solo la ejecuta el servidor** (`comoServidor`), así no se esquiva el límite por IP.
- Migraciones (`db/migrar.mjs`): tabla `app.schema_version` con checksum; **nunca se edita una migración aplicada**, se crea una nueva `NNNN_nombre.sql`. Cada una corre en su transacción, con candado.
- Ninguna función nueva queda ejecutable por `public` (`alter default privileges` en la migración 0001): cada permiso se da explícito. `test:db` verifica que el anónimo ejecute solo las 5 públicas.
- Anti-superposición: `EXCLUDE USING gist` por profesional en `turnos`. Candado por local para reservas simultáneas.
- Reglas de reserva online: email obligatorio y **sin límite de cantidad por persona** (desde la migración 0024, 2026-12-10, pedido del usuario: se fueron "1 por fecha" y "máx. 3 futuros"); solo queda que con 3 inasistencias se tiene 1 a la vez (el dueño lo quita con "Quitar límite"). Cancelados no cuentan; el panel no tiene límites. El límite compara el mail con `public.clave_email` (sin `+etiqueta`; en Gmail, sin puntos). Cancelar online: hasta el plazo del negocio o, si es más tarde, dentro de los 15 minutos de haber reservado (`public.cancelable_hasta`). Límite por IP (hash) en `src/lib/limites.ts`.
- **Borrar un cliente** (migración 0009, `public.borrar_cliente`, solo el dueño): se borra la ficha (contacto y notas) pero sus turnos quedan en la agenda y las estadísticas con `nombre_reserva` y el precio, sin celular ni mail; `turnos.cliente_id` queda en null (por eso las consultas que leen turnos usan `left join` a clientes). No se puede si tiene turnos por venir.
- **Socios** (migración 0010, 2026-11-17): un negocio puede tener varios `dueno` (p. ej. dos peluqueros que comparten local pero facturan cada uno lo suyo). Se invitan desde `/panel/equipo` eligiendo "Socio/a" (mismo link de acceso que un empleado), cada uno con su agenda. El titular es el dueño más antiguo: solo él quita socios; a un socio que ya entró no se le genera link (usa "Olvidé mi contraseña"). `/panel/estadisticas?profesional=<id|todos>` filtra todos los números por agenda (con socios, cada uno arranca viendo la suya). Los mails de la membresía van a todos los dueños; los de reservas, a cada socio solo los de su agenda y los de agendas que no son de otro socio. La lista de clientes sigue siendo una sola.
- **Agendas por jerarquía** (migración 0017, 2026-11-21): el **titular** (dueño más antiguo, `public.es_titular`) ve todas las agendas; un **socio**, la suya y las que no son de ningún dueño (empleados y profesionales sin usuario); un empleado, la suya. Lo decide `public.ve_agenda(negocio, profesional)`, usada por RLS de `turnos`, `turnos_fijos`, `bloqueos`, escrituras de `horarios_profesional` e `integraciones`, y por `crear_turno_panel`, `crear_turno_fijo` y `terminar_turno_fijo`. Las estadísticas se filtran solas (security invoker); para un socio, "Todos" es "Lo mío y empleados". Los listados de profesionales del panel (agenda, turnos, ausencias, estadísticas, integraciones) filtran con `ve_agenda`. Sigue compartido: servicios, profesionales, clientes (la ficha muestra solo turnos visibles; el límite de inasistencias cuenta todo el local) y Mi negocio. En `/panel/estadisticas` los montos arrancan tapados con un ojito (`src/components/plata.tsx`, recordado en localStorage).
- **Foto de profesional** (migración 0017, `src/lib/foto-profesional.ts`): tabla `profesional_fotos` (como los logos: solo el servidor, ≤512 KB). La suben los dueños en Profesionales → persona; se sirve en `/panel/profesionales/[id]/foto` solo a miembros del negocio y se ve **solo en el panel** (Profesionales y Accesos). El achicado en el navegador está en `src/lib/achicar-imagen.ts` (también lo usa el logo).
- **Horario de un día puntual** (migración 0024, 2026-12-10): tabla `horarios_fecha` (profesional + fecha + franjas; `desde`/`hasta` en null = ese día no atiende). Si una fecha tiene filas, reemplazan al horario semanal ese día (también abre un día que normalmente no atiende); lo aplica `horarios_libres`. Se carga en Profesionales → persona ("Un día con otro horario", `public.guardar_horario_fecha`, dueño que ve esa agenda). Los turnos ya reservados no se tocan.
- Celulares normalizados (`normalizarTelefono` en TS y `normalizar_telefono` en SQL).
- Turno del cliente: `/t/[token]` (64 hex, `noindex`), con cancelación, `.ics` y pago.
- Secretos de terceros (tokens de Google y MP) cifrados AES-256-GCM con `INTEGRACIONES_CLAVE` en `integraciones_secretos` (solo el rol del servidor).
- Tareas periódicas: **un solo endpoint** `GET /api/cron` con `Authorization: Bearer <CRON_SECRET>` (señas vencidas, recordatorios por mail y WhatsApp, sincronización con Google, limpieza de límites y links vencidos). En el servidor lo llama `deploy/agenda2-cron.timer` cada hora.
- Se usa `after()` para mandar mails y sincronizar con Google después de responder.
- Integraciones opcionales: si falta su variable, la función se oculta (`integracionesDisponibles()` en `src/lib/env.ts`).
- **Suscripciones** (migraciones 0002 y 0007, `src/lib/suscripcion.ts`): plan mensual, pagos registrados a mano desde `/admin`. El estado **se calcula** con `prueba_hasta` (7 días desde el alta), `pagado_hasta` y `suspendido_at` (`plataforma.estado_suscripcion`). Etapas (decididas por el usuario el 2026-11-13):
  - **prueba / activa**: todo funciona. Mail de aviso 4 días antes de vencer en el plan (día 26 de 30) y 2 días antes en la prueba.
  - **gracia** (5 días desde que vence): panel en **solo lectura**, pero la página **sigue tomando reservas**.
  - **vencida = apagada**: no se entra al panel (`requerirPanel` redirige a `/pausado`) y la página no toma reservas. Los datos quedan; si paga, vuelve todo.
  - **suspendida = "dada de baja"** por el admin: igual que apagada, sin importar lo pagado. Se puede reactivar.
  - En la base: `plataforma.negocio_habilitado` (escrituras del panel: prueba/activa) y `plataforma.negocio_toma_reservas` (turnos online: prueba/activa/gracia), aplicados por el trigger `plataforma.tg_exigir_habilitado` (`NEGOCIO_NO_HABILITADO`). Siguen andando la cancelación del cliente, el cron y el admin. Las acciones que escriben con el rol del servidor chequean `sesion.habilitado`. El dueño no puede cambiar esas columnas. El cron manda los mails `por_vencer`, `vencio` y `bloqueado` (apagado) con `plataforma.reclamar_avisos_suscripcion`.
- **Panel de la plataforma `/admin`** (`src/lib/admin.ts`, `src/app/admin`): lista de negocios, detalle (suscripción, pagos, configuración en solo lectura, contacto, notas, historial) y acciones (registrar/anular pago, extender o **terminar la prueba** (migración 0022, `plataforma.admin_terminar_prueba`: la prueba termina hoy y los pagos encolados detrás se adelantan; "Registrar pago" trae la casilla "Terminar la prueba: el plan arranca hoy", marcada mientras está en prueba), dar de baja/reactivar (en su propia tarjeta: apaga el negocio entero), cambiar dirección, link de contraseña para el dueño, reenviar verificación, **eliminar**). El detalle muestra la línea de tiempo de la membresía (día X de N, aviso, vencimiento, gracia, apagado; `src/app/admin/membresia.tsx`). **Eliminar** (`plataforma.admin_eliminar`, 0007): casillas para borrar el negocio con todos sus datos y/o las cuentas del dueño y su equipo; pide el nombre exacto, nunca borra un admin y deja un resumen en la auditoría, que `/admin` lista en "Eliminados". **Aviso por WhatsApp al dueño** (`src/app/admin/aviso-whatsapp.ts`): en la lista y en el detalle, si está por vencer (≤ 7 días), en gracia, apagado o dado de baja, un botón abre `wa.me` al teléfono del negocio con el mensaje de esa etapa ya escrito; lo manda el admin a mano y queda `aviso_whatsapp` en el historial. Automático no: haría falta una plantilla aprobada de WhatsApp Cloud API. **Nunca muestra clientes, turnos uno por uno ni precios.** Esquema `plataforma` (administradores, pagos, notas, auditoría, últimos ingresos) sin grants a la app: todo pasa por funciones `plataforma.admin_*` que verifican en la base que `app.usuario_id()` sea admin y dejan auditoría. A quien no es admin, `/admin` le da 404. **Segundo factor (TOTP, plugin `twoFactor` de Better Auth) obligatorio** para los admins; el login pide el código en `/login/codigo`. Los admins se agregan solo desde el servidor (`npm run admin -- agregar`) y conviene que sean cuentas sin negocio.
- **Identidad visual** (2026-11-12, rama `identidad-visual`): paleta verde pino y hueso. Tokens en `src/app/globals.css` (`marca-*` verde pino, `acento-*` naranja quemado, `arena`, `zinc-*` reemplazado por neutros cálidos tipo papel, `fondo`, `tinta`, `noche`; sombras `shadow-suave`/`shadow-flotante`; animaciones `animate-aparecer`, `retraso-N`). Títulos con Bricolage Grotesque (`font-display`, aplicado a h1-h3 en la capa base), texto con Plus Jakarta Sans. Isotipo = una A con el 2 entrelazado (la base del 2 es la barra de la A): trazos en `src/lib/isotipo.ts`, usados por `Isotipo`/`Logo` (`src/components/ui.tsx`), `src/app/icon.svg` y las imágenes OG. Las maquetas de la landing están en `src/app/_inicio/`. Los mails usan los mismos colores en hex.
- **Logo de cada negocio** (migración 0006, `src/lib/logo.ts`): tabla `negocio_logos` (bytea, PNG/JPEG/WebP, máx. 512 KB, sin SVG); solo el rol del servidor la lee y escribe (las acciones de `/panel/negocio` verifican dueño y `sesion.habilitado`). El navegador la achica a 512 px antes de subirla. Se sirve en `/n/[slug]/logo?v=<versión>` (cache inmutable) y se muestra en el portal, el panel y la imagen OG del negocio.
- **Portada y color de la página de reservas** (migración 0011, 2026-11-17): `negocios.color` (#rrggbb, null = verde de la marca; solo colores con contraste ≥ 4.5 contra blanco, `src/lib/apariencia.ts`) y tabla `negocio_portadas` (como los logos: solo el servidor, JPG achicado a 1600 px en el navegador, máx. 900 KB, servida en `/n/[slug]/portada`). Se cambian en `/panel/negocio` (tarjeta "Tu página de reservas", con vista previa). En el portal, la clase `tema-negocio` (globals.css) rearma la escala `marca-*` con `color-mix`, así botones y elegidos toman el color; la portada va de fondo en la cabecera con `velo-portada`.
- **Reseñas** (migraciones 0012 y 0018, `src/lib/resenas.ts`): **desde 2026-11-21 cualquiera opina** desde `/n/[slug]` sin turno (`public.dejar_resena_libre`, solo el servidor: nombre, estrellas, comentario y profesional opcional; campo trampa `sitio` y límite por IP de 5 por hora y 2 por día por negocio); esas no tienen `turno_id`, y las de turno se muestran con "Tuvo turno acá". El dueño **elimina** cualquier opinión desde `/panel/opiniones` (grant `delete` + RLS `es_dueno`). En el portal salen **primero las de turno** (verificadas) y después las libres, cada grupo de la más nueva a la más vieja (`resenasPublicas`, `order by r.turno_id is null`). Las de turno: quien tuvo un turno `confirmado`/`completado` que ya terminó (hasta 60 días), desde `/t/[token]` (`public.dejar_resena`, solo el servidor, límite por IP). Una por turno; volver a opinar la actualiza. 1 a 5 estrellas y comentario opcional (≤ 600); se publica como "Nombre I." (`public.autor_resena`). El cron manda un mail pidiéndola 2 a 48 h después del turno (`reclamar_pedidos_resena`, marca `turnos.resena_pedida_at`). El portal muestra ★ en la cabecera, "Opiniones" abajo, el puntaje por profesional y `/n/[slug]/opiniones` (20 por página). El dueño, en `/panel/opiniones`: responde en público, oculta un comentario (las estrellas siguen contando: no tiene grant sobre `estrellas`) y apaga todo con `negocios.resenas_activas`. Lectura pública con el rol del servidor: el anónimo sigue con sus 5 funciones.
- **Reserva: profesional primero** (2026-11-17): pasos Profesional → Servicio → Día y horario → Tus datos. Con un solo profesional (con servicios) se saltea. "Cualquiera" muestra todos los servicios; si el servicio lo hace una sola persona, se fija esa.
- **Servicios por WhatsApp y de emergencia** (migraciones 0013, 0014 y 0023, 2026-12-03): en el servicio, "¿Cómo se pide?" = Turno online / Se coordina por WhatsApp / Urgencia por WhatsApp. `servicios.por_whatsapp` = no se reserva online (`horarios_libres` no le da horarios, así `crear_reserva` lo rechaza) y exige `contacto_whatsapp` (check `servicios_whatsapp_contacto`: el número de quien lo hace, sin respaldo en el del negocio); `servicios.emergencia` es un por WhatsApp (check `servicios_emergencia_por_whatsapp`) que además va destacado en "¿Necesitás un turno urgente?". Se separó porque los negocios cargaban tinturas y mechas como emergencia y la urgencia no se distinguía. El portal muestra `negocio_publico.por_whatsapp` ("Se coordinan por WhatsApp") y `negocio_publico.emergencias` (recuadro naranja), en `src/app/n/[slug]/emergencias.tsx`. Desde la agenda del panel se cargan a mano como cualquier servicio.
- **Turnos fijos** (migración 0015, 2026-11-20, `src/lib/turnos-fijos.ts`): para clientes que vienen siempre el mismo día y hora, todas las semanas o cada 2. Se crean desde "+ Turno" con "Repetir" (dueño, o empleado en su agenda). La regla (`turnos_fijos`, con los datos del cliente como `*_reserva`) genera **turnos reales** para las próximas 8 semanas (`turnos.turno_fijo_id`; `origen` sigue `'panel'`) y el cron completa con `public.completar_turnos_fijos()` (solo negocios que toman reservas). Una fecha que choca con otro turno o una ausencia se saltea y queda en `fechas_salteadas` (se muestra en el detalle del turno y la ficha). Una fecha ya generada no se recrea aunque se cancele (`generado_hasta`). "Terminar turno fijo" cancela los turnos por venir sin mandar mails. Para cambiar día u hora: terminar y crear otro.
- **Precio y duración por profesional** (migración 0016, 2026-11-21): `profesional_servicio.precio` y `.duracion_min` (null = los del servicio). Lo que vale para un turno es `coalesce(ps.x, s.x)` del profesional que lo atiende (o los del servicio si no lo tiene asignado, posible desde el panel); lo usan `horarios_libres`, `crear_reserva`, `crear_turno_panel`, `crear_turno_fijo` y `generar_turnos_fijos`. Quién hace cada servicio se elige **en la pantalla del servicio** ("¿Quién lo hace?", `public.guardar_profesionales_servicio`); Profesionales solo muestra el resumen. Un profesional nuevo arranca con todos los servicios activos. El portal muestra el precio del profesional elegido o "desde $X" con "Cualquiera" (`negocio_publico.servicios[].por_profesional`). `guardar_servicios_profesional` quedó sin uso en la app.
- **Teléfonos de la ciudad** (2026-11-18): el teléfono del negocio (obligatorio en el alta y en Mi negocio, no se puede borrar) y el WhatsApp de emergencia solo aceptan la característica `2478` (`CARACTERISTICA` en `src/lib/telefono-local.ts`; el campo `InputTelefonoLocal` la muestra fija y pide los 6 dígitos). Es provisorio: para sumar ciudades se cambia ahí. Los celulares de los clientes no tienen esta regla.
- **Productos y pedidos** (migraciones 0020 y 0021, 2026-11-24, publicado): tienda en la página de reservas, gestionada solo por los dueños. Tablas `productos` (`stock` = disponible, check ≥ 0), `producto_fotos` (como los logos: solo el servidor, ≤512 KB, servida en `/n/[slug]/productos/[id]/foto` y `/panel/productos/[id]/foto`), `pedidos` (`numero` correlativo por negocio, `token` 64 hex, `turno_id` opcional, `medio` mercadopago/transferencia/efectivo, `estado` pendiente/pagado/entregado/cancelado/vencido/reembolsar, `vence_at`) y `pedido_items` (copian nombre y precio). Configuración en `negocios` (`tienda_activa`, `tienda_medios`, alias/CBU/titular, `transferencia_plazo_horas`, `efectivo_plazo_dias`), desde Mi negocio → Tienda. Funciones solo del servidor: `crear_pedido` (valida tienda + `negocio_toma_reservas`, **aparta el stock al crear**, total en la base, máx. 3 pendientes por `clave_email`; `SIN_STOCK`, `LIMITE_PEDIDOS`, `TIENDA_NO_DISPONIBLE`), `ver_pedido`, `cancelar_pedido_cliente`, `registrar_pago_pedido` (idempotente; un pago tardío reaparta solo si venció o lo canceló el cliente, si no o si no hay stock queda `reembolsar`; **otro pago aprobado con el pedido ya pagado/entregado/a devolver** queda en `pedidos.pago_duplicado_id` y devuelve `duplicado`) y `liberar_pedidos_vencidos` (cron, devuelve el stock); del panel (dueños): `pedido_marcar_pagado/entregado/devuelto`, `pedido_cancelar` y `pedido_duplicado_devuelto` ("Ya lo devolví", limpia el duplicado). Si se cancela el turno de un pedido en efectivo pendiente, el trigger `turnos_cancelado_pedidos` le saca la extensión hasta el día del turno (vuelve a `efectivo_plazo_dias` desde que se hizo). Plazos: Mercado Pago 30 min, transferencia 48 h (1–168), efectivo 3 días (1–14) o hasta el fin del día del turno si se pidió desde un turno. Portal: sección Productos en `/n/[slug]` y tienda con carrito (localStorage `carrito:<slug>`) en `/n/[slug]/productos` (límite por IP `pedido:<negocio>`, 10 por hora); página del pedido `/p/[token]` (noindex, alias/CBU para copiar, WhatsApp "Te transferí el pedido #N", reintento de pago, cancelar mientras está pendiente). En `/t/[token]?nueva=1` se recomiendan hasta 4 productos → `/n/[slug]/productos?turno=<token>` (precarga los datos y asocia el pedido al turno). Mercado Pago se conecta sin seña: Checkout Pro con `external_reference = "pedido:<id>"`, mismo webhook y verificación por API (`procesarPago` distingue pedido o turno). Mails (`after()`): al cliente siempre "Recibimos tu pedido"; a los dueños al crearlo si no es MP, y con MP al acreditarse; "Pago confirmado"; al cliente si el dueño cancela (al vencer, no); a los dueños: pago duplicado ("hay que devolverlo desde Mercado Pago"), pago para devolver (`reembolsar`) y cliente que canceló (solo transferencia/efectivo, los que ya tenían "Nuevo pedido"). Al editar un producto se guarda la diferencia de stock con lo que se vio al abrir (no pisa lo pedido mientras tanto). La foto pública y la tienda solo con `tienda_activa`; `/n/[slug]/productos?turno=` va con `noindex` y `no-referrer`. Panel: `/panel/productos` y `/panel/pedidos` (pendientes, por entregar, historial). Empleados no ven nada de esto.
- **Seña con Mercado Pago apagada** (desde 2026-11-24, también en la base): `public.monto_sena` devuelve 0 siempre (migración 0020) y `SENA_ACTIVA = false` en `src/lib/env.ts` oculta su configuración. Conectar Mercado Pago (Integraciones) ya **no** prende la seña: sirve para cobrar pedidos de la tienda. No se borró nada del flujo de la seña; para volver a usarla hay que reponer `monto_sena` en una migración nueva y pasar `SENA_ACTIVA` a `true`.
- En Google, los eventos creados por la app tienen id fijo `tn` + id del turno sin guiones (`idEvento`): así se reconocen para no importarlos como "ocupados" (desde 2026-11-12 ya no se lee `extendedProperties`). **No cambiar ese formato de id.** También llevan `extendedProperties.private.turniaTurnoId`, solo como referencia.
- **Google Calendar y su verificación:** permiso `calendar.events.owned` (solo el calendario principal), se leen únicamente id/estado/inicio/fin/ocupado. Lo que se presenta a Google y por qué está en `docs/verificacion-google.md`; si cambia lo que se hace con datos de Google, actualizar a la vez `src/lib/google.ts`, `/privacidad#google`, el aviso de Integraciones y ese documento.

## Estado (2026-11-18)

- Fases 1 a 6 y extras hechas. Supabase reemplazado por Postgres propio + Better Auth (rama `sin-supabase`), probado en local de punta a punta.
- Objetivo: que un amigo peluquero masculino la pruebe en su local. Google Calendar puede quedar sin conectar.
- **Publicada en https://agenda2.tech** (VPS Hostinger `187.53.106.37`, SSH como `root`) desde el 2026-11-11. El repo está en GitHub (`AlejoVazq/agenda2`). `RESEND_API_KEY` cargada (clave de solo envío). Falta la prueba completa del paso 7.
- Mail de contacto de `/privacidad`: `vaztechcontact@gmail.com`.
- Publicado al 2026-11-12: migraciones 0001 a 0006 (suscripciones, `/admin` con admin ya cargado, identidad visual verde pino, logo por negocio) y el 404 real en `/n/[slug]` (082be58). El `revoke connect` en la base de EnSushi ya se hizo.
- En producción hay **un solo negocio real: el del amigo peluquero** (desde 2026-11-18; cuidar sus datos: backup antes de cada deploy, nada destructivo). Los demás son pruebas del usuario; `pollobarber` **no se borra**, es el que usa para probar. No tocar EnSushi. No agregar otras funciones sin que el usuario lo pida.
- **Publicado al 2026-12-03** (todo en `main`, que es lo que corre el VPS): hasta la migración **0023** (servicios por WhatsApp aparte de los de emergencia), opiniones con turno primero, descripción de servicios a lo ancho y foto de producto ampliable; antes, 0019 a 0022 (Instagram, productos y pedidos, terminar la prueba desde el admin). En krubarber, "Global" y "Mechas" se pasaron a mano de emergencia a por WhatsApp. Mercado Pago para cobrar la tienda: probado y andando (confirmado por el usuario el 2026-12-03).
- Publicado al 2026-11-21: todo hasta la migración 0018 (opiniones abiertas y borrado por el dueño); antes, hasta la 0017 (reseñas, profesional primero, servicio de emergencia, teléfonos 2478, turnos fijos, precio/duración por profesional, agendas por jerarquía, ojito y foto de profesionales).

## Pendiente (rumbo, al 2026-11-18)

Ir en este orden salvo que el usuario diga otra cosa.

1. **Prueba completa del paso 7** (abajo) con mails reales; el recordatorio por mail nunca se probó de punta a punta.
2. **Revisión de textos legales** (`/privacidad`, `/terminos`) antes de sumar más locales.
3. **Detalles anotados el 2026-11-06**: resueltos el 2026-11-13 (migración 0008 y app): alias de mail (`public.clave_email`), aviso y "Quitar límite" de la ficha con la misma regla que la reserva, "+ Turno" desde la ficha con los datos del cliente, botón atrás en la reserva (`?paso=`), 90 días de anticipación (tope 92), estadísticas sin "$ 0" para servicios sin precio. Ya no pasaban: el link de confirmación (con Better Auth se puede abrir varias veces en 24 h) y el celular ya registrado (el turno usa `nombre_reserva`). **Quedan, a decidir con el usuario** (son funciones nuevas o reglas):
   - ~~el negocio no recibe aviso cuando un cliente cancela~~: hecho el 2026-11-13 (`notificarCancelacionCliente`, mail al dueño y al profesional de esa agenda);
   - ~~con menos de 2 h de anticipación no se puede cancelar online~~: hecho el 2026-11-13, 15 minutos para arrepentirse;
   - ~~no hay botón para borrar un cliente~~: hecho el 2026-11-13 (migración 0009).
4. **Ideas conversadas, sin hacer**: tiempos de espera en servicios de peluquería (tintura), login con Google (comentado en `better-auth.ts`), ~~productos~~: hecho el 2026-11-24 como tienda con pedidos aparte (ver Arquitectura).
5. **Integraciones sin probar con cuentas reales**: Google Calendar (conectar y pasar la verificación, `docs/verificacion-google.md`), WhatsApp Cloud API (opcional). ~~Mercado Pago~~: probado con la tienda (2026-12-03); la seña sigue apagada a propósito con `SENA_ACTIVA`.
6. **Mantenimiento**: copiar los backups fuera del VPS cada tanto; borrar restos locales de Supabase (variables viejas en `.env.local`, carpeta `supabase/`, `agenda2-migracion-supabase.md` suelto en la raíz).

Historial de cada sesión en `docs/registro-*.md`.

## Publicar en el VPS

El servidor ya corre EnSushi con Postgres directo. Agenda2 va al lado: usuario Linux `agenda2`, código en `/srv/agenda2/web`, servicio `agenda2-web` en `127.0.0.1:3002`, base `agenda2` en el mismo PostgreSQL 18. Los archivos de systemd y Caddy están en `deploy/`.

### 1. Usuario y código (una vez)

```bash
sudo adduser --system --group --home /srv/agenda2 agenda2
sudo -u agenda2 git clone https://github.com/AlejoVazq/agenda2.git /srv/agenda2/web
```

Node 24 tiene que estar en `/usr/bin/node` (si no, ajustar `deploy/agenda2-web.service`). El servidor necesita **2 GB de RAM (o 1 GB + 2 GB de swap)** para el `next build`. Firewall: solo 22, 80 y 443; el 3002 no se abre.

### 2. Base de datos (una vez)

Generar dos contraseñas largas y crear roles y base como superusuario:

```bash
node -e "console.log(require('crypto').randomBytes(24).toString('hex'))"   # dos veces
cd /srv/agenda2/web
sudo -u postgres psql -v ON_ERROR_STOP=1 -v clave_dueno='<clave1>' -v clave_app='<clave2>' -f db/roles.sql
```

`db/roles.sql` crea los roles `agenda2_*`, la base `agenda2` (orden alfabético en español, ICU `es-AR`) y le saca el `connect` a `public`. Conviene hacer lo mismo con la base de EnSushi (`revoke connect on database <base_ensushi> from public;`) para que ningún rol de un proyecto pueda entrar a la base del otro.

Comprobar: `sudo -u postgres psql -d agenda2 -c "select rolname, rolinherit, rolbypassrls from pg_roles where rolname like 'agenda2_%'"`.

### 3. Variables de entorno

`/srv/agenda2/web/.env.production.local` (chmod 600, dueño `agenda2`; nunca en git):

| Variable | Obligatoria | Nota |
| --- | --- | --- |
| `DATABASE_URL` | sí | `postgres://agenda2_app:<clave2>@127.0.0.1:5432/agenda2` |
| `BETTER_AUTH_SECRET` | sí | ≥32 caracteres al azar. Si cambia, se cierran todas las sesiones |
| `BETTER_AUTH_URL` | sí | `https://agenda2.tech` |
| `NEXT_PUBLIC_SITE_URL` | sí | `https://agenda2.tech`, sin `/` final |
| `CRON_SECRET` | sí | string al azar largo |
| `RESEND_API_KEY`, `EMAIL_FROM` | sí | `EMAIL_FROM="Agenda2 <turnos@agenda2.tech>"` (dominio verificado en Resend). Sin esto nadie puede confirmar su cuenta |
| `NEXT_PUBLIC_CONTACTO_EMAIL` | recomendada | aparece en `/privacidad` |
| `INTEGRACIONES_CLAVE` | para Google/MP | ≥32 caracteres; si se pierde, hay que reconectar todo |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | opcional | redirect autorizada: `https://agenda2.tech/api/google/callback` |
| `WHATSAPP_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_PLANTILLA_*` | opcional | ver README |

`/srv/agenda2/web/.env.migrar.local` (chmod 600): solo `DATABASE_URL_MIGRAR=postgres://agenda2_dueno:<clave1>@127.0.0.1:5432/agenda2`. Va aparte para que el proceso de la app no tenga la conexión del dueño.

`/srv/agenda2/cron.env` (chmod 600): `CRON_SECRET=<el mismo>`.

Generar secretos: `node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"`. Las `NEXT_PUBLIC_*` se fijan **al compilar**: si cambian, hay que volver a hacer `npm run build`.

### 4. Build, migraciones y servicio

```bash
cd /srv/agenda2/web
sudo -u agenda2 npm ci
sudo -u agenda2 npm run db:migrar      # crea las tablas (y aplica las nuevas en cada actualización)
sudo -u agenda2 npm run build
sudo cp deploy/agenda2-*.service deploy/agenda2-*.timer /etc/systemd/system/
sudo install -m 755 scripts/backup-db.sh /usr/local/bin/agenda2-backup-db
sudo mkdir -p /var/backups/agenda2 && sudo chown postgres:postgres /var/backups/agenda2 && sudo chmod 700 /var/backups/agenda2
sudo systemctl daemon-reload
sudo systemctl enable --now agenda2-web agenda2-cron.timer agenda2-backup.timer
```

El seed **no** se carga en producción. Con un solo proceso no hace falta `NEXT_SERVER_ACTIONS_ENCRYPTION_KEY` ni `deploymentId`; sí si algún día hay varias instancias.

Actualizar: `cd /srv/agenda2/web && sudo -u agenda2 git pull && sudo -u agenda2 npm ci && sudo -u agenda2 npm run db:migrar && sudo -u agenda2 npm run build && sudo systemctl restart agenda2-web`.

### 5. Caddy (HTTPS)

Copiar `deploy/Caddyfile` a `/etc/caddy/sitios/agenda2.caddy` (el Caddyfile global lo importa y define el snippet `comun`), `caddy validate --config /etc/caddy/Caddyfile` y `sudo systemctl reload caddy`. DNS: registro A de `agenda2.tech` (y `www`) a `187.53.106.37`.

- **IP real del cliente**: `src/lib/limites.ts` y Better Auth toman el primer valor de `X-Forwarded-For`. El bloque lo pisa con `header_up X-Forwarded-For {client_ip}`. El Caddyfile global solo confía en los rangos de Cloudflare (`trusted_proxies` + `CF-Connecting-IP`, puesto por EnSushi); **no sumar otros `trusted_proxies`**, o cualquiera esquiva el límite por IP inventando el header.
- `flush_interval -1` para el streaming de `loading.tsx`.

### 6. Cron y backups

- `agenda2-cron.timer`: cada hora llama a `http://127.0.0.1:3002/api/cron` con el secreto de `/srv/agenda2/cron.env`. Forzar una corrida: `sudo systemctl start agenda2-cron.service && journalctl -u agenda2-cron -n 5`.
- `agenda2-backup.timer`: `pg_dump` diario a `/var/backups/agenda2` (se guardan 14 días). Restaurar: ver `scripts/backup-db.sh`. Copiar los backups fuera del VPS cada tanto.

### 7. Después de publicar

Prueba completa antes de pasársela al peluquero: registro con mail real (llega el link de confirmación), onboarding, servicios y horarios, reserva desde un celular real, mail de confirmación, cancelación desde `/t/[token]`, recordatorio (forzar el cron con un turno de mañana reservado hace más de 3 h), recuperar contraseña e invitar un empleado y entrar como empleado.
