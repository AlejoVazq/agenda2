-- =============================================================================
-- 0024 · Sin límite de turnos por persona, y horario distinto para un día puntual.
--
-- · crear_reserva ya no limita la cantidad: se fueron "un turno por fecha con cada
--   email" (LIMITE_DIARIO) y "hasta 3 turnos futuros por local" (LIMITE_TURNOS).
--   Queda la regla de inasistencias (con 3 sin perdonar, uno a la vez), que el
--   dueño quita desde la ficha.
-- · horarios_fecha: el horario de un profesional para una fecha. Si una fecha tiene
--   filas, reemplazan al horario semanal de ese día (aunque ese día no atienda).
--   Una fila con desde/hasta en null = ese día no atiende.
-- =============================================================================

create table public.horarios_fecha (
  id             uuid primary key default gen_random_uuid(),
  negocio_id     uuid not null,
  profesional_id uuid not null,
  fecha          date not null,
  desde          time,
  hasta          time,
  created_at     timestamptz not null default now(),
  check ((desde is null) = (hasta is null)),
  check (desde < hasta),
  foreign key (negocio_id, profesional_id) references public.profesionales (negocio_id, id) on delete cascade,
  -- Las franjas de una fecha no se superponen; "no atiende" ocupa el día entero.
  exclude using gist (
    profesional_id with =,
    fecha with =,
    public.rango_hora(coalesce(desde, '00:00'), coalesce(hasta, '24:00'), '[)') with &&
  )
);

create index horarios_fecha_negocio_idx on public.horarios_fecha (negocio_id, fecha);

alter table public.horarios_fecha enable row level security;

-- Igual que el horario semanal: se leen todos; los cambia un dueño que ve esa agenda.
create policy horarios_fecha_select on public.horarios_fecha
  for select to agenda2_usuario using (public.es_miembro(negocio_id));
create policy horarios_fecha_insert on public.horarios_fecha
  for insert to agenda2_usuario
  with check (public.es_dueno(negocio_id) and public.ve_agenda(negocio_id, profesional_id));
create policy horarios_fecha_delete on public.horarios_fecha
  for delete to agenda2_usuario
  using (public.es_dueno(negocio_id) and public.ve_agenda(negocio_id, profesional_id));

grant select, insert, delete on public.horarios_fecha to agenda2_usuario;
grant select, insert, update, delete on public.horarios_fecha to agenda2_servidor;

create trigger horarios_fecha_habilitado before insert or update or delete on public.horarios_fecha
  for each row execute function plataforma.tg_exigir_habilitado('negocio_id');

-- Reemplaza el horario de una fecha (atómico). Franjas vacías = ese día no atiende.
-- Errores: SIN_PERMISO; RLS rechaza la agenda de otro dueño.
create or replace function public.guardar_horario_fecha(p_profesional_id uuid, p_fecha date, p_franjas jsonb)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_negocio_id uuid;
begin
  select negocio_id into v_negocio_id from public.profesionales where id = p_profesional_id;
  if v_negocio_id is null or not public.es_dueno(v_negocio_id) then
    raise exception 'SIN_PERMISO' using errcode = '42501';
  end if;
  if p_fecha is null then
    raise exception 'DATOS_INVALIDOS' using errcode = 'P0001';
  end if;

  delete from public.horarios_fecha where profesional_id = p_profesional_id and fecha = p_fecha;

  if jsonb_array_length(coalesce(p_franjas, '[]'::jsonb)) = 0 then
    insert into public.horarios_fecha (negocio_id, profesional_id, fecha)
    values (v_negocio_id, p_profesional_id, p_fecha);
  else
    insert into public.horarios_fecha (negocio_id, profesional_id, fecha, desde, hasta)
    select v_negocio_id, p_profesional_id, p_fecha, (f->>'desde')::time, (f->>'hasta')::time
    from jsonb_array_elements(p_franjas) as f;
  end if;
end;
$$;

grant execute on function public.guardar_horario_fecha(uuid, date, jsonb) to agenda2_usuario;

-- Horarios libres: las franjas de esa fecha, si tiene; si no, las de ese día de la
-- semana. Igual que en la 0023 en lo demás.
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
  franjas as (
    select hf.profesional_id, hf.desde, hf.hasta
    from public.horarios_fecha hf
    join profs on profs.id = hf.profesional_id
    where hf.fecha = p_fecha and hf.desde is not null
    union all
    select h.profesional_id, h.desde, h.hasta
    from public.horarios_profesional h
    join profs on profs.id = h.profesional_id
    where h.dia_semana = extract(dow from p_fecha)
      and not exists (
        select 1 from public.horarios_fecha hf
        where hf.profesional_id = h.profesional_id and hf.fecha = p_fecha
      )
  ),
  candidatos as (
    select
      f.profesional_id,
      (local_ts at time zone neg.zona_horaria) as inicio,
      (local_ts at time zone neg.zona_horaria) + make_interval(mins => profs.duracion_min) as fin
    from franjas f
    join profs on profs.id = f.profesional_id
    cross join neg
    cross join lateral generate_series(
      p_fecha + f.desde,
      p_fecha + f.hasta - make_interval(mins => profs.duracion_min),
      make_interval(mins => neg.intervalo_min)
    ) as local_ts
    where p_fecha <= (now() at time zone neg.zona_horaria)::date + neg.anticipacion_max_dias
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

-- Reserva online: sin límite de cantidad (ni por fecha ni de futuros). Queda el de
-- inasistencias. Igual que en la 0016 en todo lo demás.
-- Errores: DATOS_INVALIDOS, NEGOCIO_NO_DISPONIBLE, HORARIO_NO_DISPONIBLE, LIMITE_AUSENCIAS.
create or replace function public.crear_reserva(
  p_negocio_id     uuid,
  p_servicio_id    uuid,
  p_profesional_id uuid,
  p_inicio         timestamptz,
  p_nombre         text,
  p_telefono       text,
  p_email          text default null
)
returns table (turno_id uuid, token text, sena numeric)
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_neg        public.negocios;
  v_srv        public.servicios;
  v_nombre     text := trim(coalesce(p_nombre, ''));
  v_tel        text := public.normalizar_telefono(p_telefono);
  v_email      text := nullif(lower(trim(coalesce(p_email, ''))), '');
  v_clave      text := public.clave_email(p_email);
  v_fecha      date;
  v_cliente_id uuid;
  v_prof       record;
  v_sena       numeric;
  v_estado     public.estado_turno;
  v_ausencias  integer;
  v_futuros    integer;
begin
  -- Validación de input (también se valida en la app con zod).
  if char_length(v_nombre) not between 2 and 80
     or v_tel is null or v_tel !~ '^[0-9]{8,15}$'
     or v_email is null or char_length(v_email) > 254 or v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'
     or p_inicio is null then
    raise exception 'DATOS_INVALIDOS' using errcode = 'P0001';
  end if;

  select * into v_neg from public.negocios where id = p_negocio_id and activo;
  if not found then
    raise exception 'NEGOCIO_NO_DISPONIBLE' using errcode = 'P0001';
  end if;

  select * into v_srv from public.servicios
  where id = p_servicio_id and negocio_id = p_negocio_id and activo;
  if not found then
    raise exception 'HORARIO_NO_DISPONIBLE' using errcode = 'P0001';
  end if;

  -- Las reservas de un local se atienden de a una: el límite de inasistencias cruza
  -- email y celular, así que un candado por cada dato dejaría pasar pedidos simultáneos.
  perform pg_advisory_xact_lock(hashtextextended(p_negocio_id::text, 0));

  -- Liberar retenciones de seña vencidas antes de contar y de insertar.
  perform public.vencer_pagos_pendientes(p_negocio_id);

  v_fecha := (p_inicio at time zone v_neg.zona_horaria)::date;

  select
    count(*) filter (where t.estado = 'ausente' and t.inicio > coalesce(c.ausencias_perdonadas_at, '-infinity')),
    count(*) filter (where t.estado in ('pendiente', 'confirmado') and t.inicio > now())
  into v_ausencias, v_futuros
  from public.turnos t
  join public.clientes c on c.id = t.cliente_id
  where t.negocio_id = p_negocio_id
    and (c.telefono = v_tel or public.clave_email(c.email) = v_clave or public.clave_email(t.email_reserva) = v_clave);

  if v_ausencias >= 3 and v_futuros >= 1 then
    raise exception 'LIMITE_AUSENCIAS' using errcode = 'P0001';
  end if;

  -- Una ficha existente no se toca: quien reserva es anónimo y no prueba ser su dueño.
  insert into public.clientes (negocio_id, nombre, telefono, email)
  values (p_negocio_id, v_nombre, v_tel, v_email)
  on conflict (negocio_id, telefono)
    do update set telefono = public.clientes.telefono
  returning id into v_cliente_id;

  -- Candidatos: profesionales libres exactamente en ese horario. Con "cualquiera"
  -- se prioriza al que tiene menos turnos ese día. Si dos personas reservan a la
  -- vez, la restricción de exclusión rechaza a una y se prueba con el siguiente.
  for v_prof in
    select h.profesional_id, h.fin, coalesce(ps.precio, v_srv.precio) as precio
    from public.horarios_libres(p_negocio_id, p_servicio_id, v_fecha, p_profesional_id) h
    join public.profesional_servicio ps on ps.profesional_id = h.profesional_id and ps.servicio_id = p_servicio_id
    where h.inicio = p_inicio
    order by (
      select count(*) from public.turnos t
      where t.profesional_id = h.profesional_id
        and t.estado <> 'cancelado'
        and (t.inicio at time zone v_neg.zona_horaria)::date = v_fecha
    ), random()
  loop
    v_sena := public.monto_sena(v_neg, v_prof.precio);
    -- Con seña, el turno queda pendiente hasta que se pague.
    v_estado := case
      when v_sena = 0 and v_neg.confirmacion_automatica then 'confirmado'
      else 'pendiente'
    end::public.estado_turno;
    begin
      insert into public.turnos (
        negocio_id, profesional_id, servicio_id, cliente_id, inicio, fin, estado, precio, origen,
        sena_monto, pago_estado, pago_vence_at, email_reserva, nombre_reserva, telefono_reserva
      ) values (
        p_negocio_id, v_prof.profesional_id, p_servicio_id, v_cliente_id,
        p_inicio, v_prof.fin,
        v_estado, v_prof.precio, 'online',
        nullif(v_sena, 0),
        case when v_sena > 0 then 'pendiente' end,
        case when v_sena > 0 then now() + make_interval(mins => v_neg.pago_plazo_min) end,
        v_email, v_nombre, v_tel
      )
      returning id, token_cancelacion into turno_id, token;
      sena := v_sena;
      return next;
      return;
    exception when exclusion_violation then
      -- Otro cliente ganó ese horario un instante antes: probar el siguiente.
      null;
    end;
  end loop;

  raise exception 'HORARIO_NO_DISPONIBLE' using errcode = 'P0001';
end;
$$;
