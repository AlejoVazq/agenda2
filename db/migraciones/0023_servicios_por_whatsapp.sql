-- =============================================================================
-- 0023 · Servicios que se coordinan por WhatsApp, aparte de los de emergencia.
--
-- Hasta ahora la única forma de que un servicio no se reservara online era
-- marcarlo de emergencia, y los negocios cargaban ahí tinturas o mechas, que
-- quedaban mezcladas con la urgencia. Ahora:
--   · servicios.por_whatsapp: no se reserva en el calendario, se coordina por
--     WhatsApp (exige contacto_whatsapp). El portal los lista en 'por_whatsapp'.
--   · servicios.emergencia: un por_whatsapp que además va en "¿Necesitás un
--     turno urgente?" ('emergencias'). Siempre es por_whatsapp.
-- Los de emergencia que ya había quedan igual (por_whatsapp = true).
-- =============================================================================

alter table public.servicios add column por_whatsapp boolean not null default false;

update public.servicios set por_whatsapp = true where emergencia;

alter table public.servicios
  drop constraint servicios_emergencia_contacto,
  add constraint servicios_whatsapp_contacto check (not por_whatsapp or contacto_whatsapp is not null),
  add constraint servicios_emergencia_por_whatsapp check (not emergencia or por_whatsapp);

grant update (por_whatsapp) on public.servicios to agenda2_usuario;

-- Horarios libres: los por WhatsApp no tienen (así crear_reserva y dias_disponibles
-- tampoco los aceptan). Igual que en la 0016 en lo demás.
create or replace function public.horarios_libres(
  p_negocio_id     uuid,
  p_servicio_id    uuid,
  p_fecha          date,
  p_profesional_id uuid default null
)
returns table (profesional_id uuid, inicio timestamptz, fin timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  with neg as (
    select n.zona_horaria, n.intervalo_min, n.anticipacion_min_min, n.anticipacion_max_dias
    from public.negocios n
    where n.id = p_negocio_id and n.activo
  ),
  profs as (
    select p.id, coalesce(ps.duracion_min, s.duracion_min) as duracion_min
    from public.profesionales p
    join public.profesional_servicio ps on ps.profesional_id = p.id and ps.servicio_id = p_servicio_id
    join public.servicios s on s.id = ps.servicio_id
    where p.negocio_id = p_negocio_id
      and p.activo
      and s.negocio_id = p_negocio_id and s.activo and not s.por_whatsapp
      and (p_profesional_id is null or p.id = p_profesional_id)
  ),
  candidatos as (
    select
      h.profesional_id,
      (local_ts at time zone neg.zona_horaria) as inicio,
      (local_ts at time zone neg.zona_horaria) + make_interval(mins => profs.duracion_min) as fin
    from public.horarios_profesional h
    join profs on profs.id = h.profesional_id
    cross join neg
    cross join lateral generate_series(
      p_fecha + h.desde,
      p_fecha + h.hasta - make_interval(mins => profs.duracion_min),
      make_interval(mins => neg.intervalo_min)
    ) as local_ts
    where h.dia_semana = extract(dow from p_fecha)
      and p_fecha <= (now() at time zone neg.zona_horaria)::date + neg.anticipacion_max_dias
  )
  select c.profesional_id, c.inicio, c.fin
  from candidatos c
  cross join neg
  where c.inicio >= now() + make_interval(mins => neg.anticipacion_min_min)
    and not exists (
      select 1 from public.turnos t
      where t.profesional_id = c.profesional_id
        and t.estado <> 'cancelado'
        and (t.pago_estado is distinct from 'pendiente' or t.pago_vence_at >= now())
        and tstzrange(t.inicio, t.fin, '[)') && tstzrange(c.inicio, c.fin, '[)')
    )
    and not exists (
      select 1 from public.bloqueos b
      where b.profesional_id = c.profesional_id
        and tstzrange(b.inicio, b.fin, '[)') && tstzrange(c.inicio, c.fin, '[)')
    )
  order by c.inicio, c.profesional_id;
$$;

-- Portal público: suma 'por_whatsapp' (los que se coordinan por WhatsApp y no son
-- de emergencia). Igual que en la 0019 en lo demás.
create or replace function public.negocio_publico(p_slug text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'id', n.id,
    'nombre', n.nombre,
    'slug', n.slug,
    'rubro', n.rubro,
    'telefono', n.telefono,
    'direccion', n.direccion,
    'instagram', n.instagram,
    'descripcion', n.descripcion,
    'zona_horaria', n.zona_horaria,
    'cancelacion_min_horas', n.cancelacion_min_horas,
    'anticipacion_max_dias', n.anticipacion_max_dias,
    'pago_plazo_min', n.pago_plazo_min,
    'reservas_habilitadas',
      plataforma.estado_suscripcion(n.prueba_hasta, n.pagado_hasta, n.suspendido_at) in ('activa', 'prueba', 'gracia'),
    'servicios', coalesce((
      select jsonb_agg(jsonb_build_object(
          'id', s.id,
          'nombre', s.nombre,
          'descripcion', s.descripcion,
          'duracion_min', s.duracion_min,
          'precio', s.precio,
          'sena', nullif(public.monto_sena(n, s.precio), 0),
          'profesional_ids', (
            select jsonb_agg(ps.profesional_id order by p.orden, p.nombre)
            from public.profesional_servicio ps
            join public.profesionales p on p.id = ps.profesional_id and p.activo
            where ps.servicio_id = s.id
          ),
          'por_profesional', (
            select jsonb_object_agg(ps.profesional_id, jsonb_build_object(
                'precio', coalesce(ps.precio, s.precio),
                'duracion_min', coalesce(ps.duracion_min, s.duracion_min),
                'sena', nullif(public.monto_sena(n, coalesce(ps.precio, s.precio)), 0)
              ))
            from public.profesional_servicio ps
            join public.profesionales p on p.id = ps.profesional_id and p.activo
            where ps.servicio_id = s.id
          )
        ) order by s.orden, s.nombre)
      from public.servicios s
      where s.negocio_id = n.id
        and s.activo
        and not s.por_whatsapp
        and exists (
          select 1 from public.profesional_servicio ps
          join public.profesionales p on p.id = ps.profesional_id and p.activo
          where ps.servicio_id = s.id
        )
    ), '[]'::jsonb),
    'emergencias', coalesce((
      select jsonb_agg(jsonb_build_object(
          'id', s.id,
          'nombre', s.nombre,
          'descripcion', s.descripcion,
          'precio', s.precio,
          'whatsapp', s.contacto_whatsapp
        ) order by s.orden, s.nombre)
      from public.servicios s
      where s.negocio_id = n.id
        and s.activo
        and s.emergencia
    ), '[]'::jsonb),
    'por_whatsapp', coalesce((
      select jsonb_agg(jsonb_build_object(
          'id', s.id,
          'nombre', s.nombre,
          'descripcion', s.descripcion,
          'precio', s.precio,
          'whatsapp', s.contacto_whatsapp
        ) order by s.orden, s.nombre)
      from public.servicios s
      where s.negocio_id = n.id
        and s.activo
        and s.por_whatsapp
        and not s.emergencia
    ), '[]'::jsonb),
    'profesionales', coalesce((
      select jsonb_agg(jsonb_build_object('id', p.id, 'nombre', p.nombre) order by p.orden, p.nombre)
      from public.profesionales p
      where p.negocio_id = n.id and p.activo
    ), '[]'::jsonb)
  )
  from public.negocios n
  where n.slug = lower(p_slug) and n.activo;
$$;
