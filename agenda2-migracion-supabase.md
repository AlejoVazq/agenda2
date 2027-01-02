# Tarea: sacar Supabase de Agenda2 (PostgreSQL propio + Better Auth)

## Contexto
- Agenda2 se va a publicar en un VPS propio (Hostinger, Ubuntu 26.04, PostgreSQL 18, Node 24, Caddy), en **https://agenda2.tech**. El servidor ya está armado y corre otro proyecto (EnSushi) con Postgres directo.
- **Decisión tomada (2026-11-11, no volver a proponer otra cosa sin que lo pida):** no se usa Supabase, ni cloud ni autohosteado. Todo vive en el PostgreSQL del VPS. El tiempo no importa: la prioridad es que quede excelente, segura y mantenible.
- Antes de nada, leé `CLAUDE.md` / `AGENTS.md`, el `README` y `docs/registro-2026-11-06.md`. Las reglas del proyecto siguen valiendo: todo en es-AR, fechas en UTC, zod en el servidor, y antes de terminar tienen que pasar `test:db`, `typecheck`, `lint` y `build`.

## Objetivo
Reemplazar las tres cosas que hoy da Supabase sin perder funciones ni seguridad:

| Hoy (Supabase) | Después |
|---|---|
| Supabase Auth (registro, confirmación de mail, recuperar contraseña, sesión por cookies con `@supabase/ssr`) | **Better Auth** (librería open source que corre dentro de la app y guarda todo en nuestro Postgres). Mails con Resend. |
| Cliente de Supabase / PostgREST para las consultas | **Postgres directo** con `pg` (node-postgres) o similar, sin ORM. El esquema sigue en SQL puro. |
| RLS con `auth.uid()` y roles `anon` / `authenticated` / `service_role` | **RLS se mantiene.** Cada consulta del usuario corre en una transacción que hace `set_config('app.usuario_id', <id>, true)` + `SET LOCAL ROLE` a un rol sin privilegios. Una función tipo `app.usuario_id()` reemplaza a `auth.uid()`. Lo que hoy usa la service role pasa a un rol de servidor aparte. |

## Requisitos
1. **Seguridad igual o mejor que hoy.** Las tres capas siguen: proxy → verificación de sesión y rol en el layout y las Server Actions → RLS. Las funciones `security definer` del portal público (`negocio_publico`, `horarios_libres`, `dias_disponibles`, `ver_turno`, `cancelar_turno_cliente`, `crear_reserva`) siguen igual. El rol "anónimo" no puede tocar ninguna tabla.
2. **No inventar el login a mano:** usar Better Auth. Revisá su documentación actual antes de usarla. Hay que cubrir mail + contraseña, verificación de mail, recuperar contraseña, invitar empleados y sesiones en cookie httpOnly. Login con Google: opcional, que quede fácil de sumar.
3. **Google Calendar (OAuth para sincronizar) y Mercado Pago no son parte del login:** quedan como están (secretos cifrados con `INTEGRACIONES_CLAVE`). No renombrar `extendedProperties.private.turniaTurnoId`.
4. **Migraciones:** sacarlas de `supabase/migrations/` y pasarlas a un sistema propio con una tabla de versión (como EnSushi: `schema_version`, nunca se edita una migración que ya corrió). Como todavía no hay datos en producción, se puede consolidar en una migración inicial limpia si queda mejor. Todo lo que hoy depende de `auth.users`, `auth.uid()`, `auth.jwt()` y de los grants a `anon` / `authenticated` / `service_role` se reescribe.
5. **Pruebas:** las 44 pruebas con PGlite (`npm run test:db`) se adaptan y siguen pasando, sobre todo las de RLS. Sumá pruebas para el aislamiento entre negocios y entre dueño y empleado.
6. **Desarrollo local sin Docker:** PGlite o un Postgres local; nada de `supabase start`. Actualizá el seed (`demo@turnos.test`, `barbero@turnos.test`).
7. **Bug conocido a resolver acá, ya que se reescribe RLS:** un empleado puede ver los datos de un cliente si conoce su celular (ver `docs/registro-2026-11-06.md`).
8. Borrar las dependencias de Supabase (`@supabase/*`, la carpeta `supabase/`, `src/lib/supabase/`) cuando ya no se usen, y también `vercel.json`.
9. No agregar funciones nuevas: es solo un cambio de infraestructura. La estética y la marca por negocio quedan para después.

## Cómo trabajar
- **Antes de tocar código:** armá un plan con las fases, los archivos afectados, el esquema de roles de Postgres y cómo queda la capa de datos y la de sesión, y mostrámelo para que lo apruebe.
- Avanzá **una fase por vez**, con commit al final de cada una (en una rama, por ejemplo `sin-supabase`), y corré las verificaciones en cada paso.
- Al terminar, probá el flujo completo en local: registro con confirmación de mail, onboarding, servicios y horarios, reserva pública, cancelación desde `/t/[token]`, recordatorio (forzando el cron), recuperar contraseña e invitar un empleado y entrar como empleado.

## Cómo va a quedar en el servidor (para dejar el código listo)
- Usuario de Linux `agenda2`, código en `/srv/agenda2/web`, servicio systemd `agenda2-web` con `next start -H 127.0.0.1 -p 3002`.
- Base `agenda2` en el PostgreSQL 18 local, con su propio rol dueño; la app se conecta por `DATABASE_URL`.
- Caddy hace de proxy y **pisa** `X-Forwarded-For` con la IP real (el límite por IP de `src/lib/limites.ts` sigue funcionando).
- Cron: un timer de systemd va a llamar cada hora a `GET /api/cron` con `Authorization: Bearer <CRON_SECRET>`.
- Backups: `pg_dump` diario, como en EnSushi. Dejá un script `scripts/backup-db.sh` y un `deploy/agenda2-backup.{service,timer}`.
- Variables: salen `NEXT_PUBLIC_SUPABASE_*` y `SUPABASE_SERVICE_ROLE_KEY`; entran `DATABASE_URL`, `BETTER_AUTH_SECRET` y `BETTER_AUTH_URL=https://agenda2.tech`. El resto sigue (`NEXT_PUBLIC_SITE_URL`, `CRON_SECRET`, `RESEND_API_KEY`, `EMAIL_FROM=Agenda2 <turnos@agenda2.tech>`, `INTEGRACIONES_CLAVE`, `NEXT_PUBLIC_CONTACTO_EMAIL`, etc.).
- Si la app necesita crear las tablas al arrancar o con un comando (`npm run db:migrar`), documentalo.

## Al terminar
- Reescribí la sección **"Publicar en un VPS"** de `CLAUDE.md` / `AGENTS.md` y del README con el procedimiento nuevo (sin Supabase).
- Actualizá el **Stack** y la **Arquitectura** en `CLAUDE.md`.
- Dejá anotado en `docs/` qué se hizo y qué quedó pendiente.
- Dejá todo commiteado y pusheado a `main` (después de que lo apruebe) para que se pueda publicar con `git pull` en el servidor.
