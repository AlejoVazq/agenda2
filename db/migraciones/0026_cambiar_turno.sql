-- =============================================================================
-- 0026 · El cliente cambia el día o la hora de su turno desde su link.
--
-- · La cuenta de los horarios libres pasa a horarios_de_agenda (interna), con dos datos
--   más: el turno que se está cambiando (su horario cuenta como libre) y cuánto dura.
--   horarios_libres la usa y devuelve lo mismo que antes.
-- · horarios_para_cambiar, dias_para_cambiar y cambiar_turno_cliente: solo el servidor,
--   para que no se esquive el límite por IP. Mismo servicio, profesional, duración y
--   precio; solo cambian el día y la hora.
-- · por_que_no_cambia es la regla única: la usan esas funciones y ver_turno.
-- · Un pedido en efectivo atado al turno se guarda hasta el final del día nuevo.
-- =============================================================================

-- Horarios libres de un servicio en una fecha: las franjas de esa fecha, si tiene; si no,
-- las de ese día de la semana (igual que en la 0024).
--   p_sin_turno: turno que no cuenta como ocupado (el que se está cambiando).
--   p_duracion:  minutos; null = los del servicio con cada profesional.
-- Interna: sin grants.
create or replace function public.horarios_de_agenda(
  p_negocio_id     uuid,
  p_servicio_id    uuid,
  p_fecha          date,
  p_profesional_id uuid,
  p_sin_turno      uuid,
  p_duracion       integer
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
    select p.id, coalesce(p_duracion, ps.duracion_min, s.duracion_min) as duracion_min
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
        and t.id is distinct from p_sin_turno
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
  select h.profesional_id, h.inicio, h.fin
  from public.horarios_de_agenda(p_negocio_id, p_servicio_id, p_fecha, p_profesional_id, null, null) h
  order by h.inicio, h.profesional_id;
$$;

-- Por qué el cliente no puede cambiar ese turno por su cuenta; null = puede.
-- El plazo es el mismo que para cancelar (cancelable_hasta). Interna: sin grants.
create or replace function public.por_que_no_cambia(p_turno public.turnos)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when p_turno.estado not in ('pendiente', 'confirmado') then 'NO_CAMBIABLE'
    -- Sin la seña, el horario está retenido solo por un rato.
    when p_turno.pago_estado = 'pendiente' then 'NO_CAMBIABLE'
    when now() > public.cancelable_hasta(p_turno.inicio, p_turno.created_at, n.cancelacion_min_horas) then 'FUERA_DE_PLAZO'
    when not n.activo or not plataforma.negocio_toma_reservas(n.id) then 'NEGOCIO_NO_DISPONIBLE'
    -- Cargado a mano con algo que no se reserva online, o que esa persona dejó de hacer.
    when not exists (
      select 1
      from public.profesional_servicio ps
      join public.servicios s on s.id = ps.servicio_id
      join public.profesionales p on p.id = ps.profesional_id
      where ps.servicio_id = p_turno.servicio_id and ps.profesional_id = p_turno.profesional_id
        and s.activo and not s.por_whatsapp and p.activo
    ) then 'NO_CAMBIABLE'
  end
  from public.negocios n
  where n.id = p_turno.negocio_id;
$$;

-- Horarios a los que puede pasar su turno en una fecha (ninguno si no lo puede cambiar).
create or replace function public.horarios_para_cambiar(p_token text, p_fecha date)
returns table (inicio timestamptz, fin timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select h.inicio, h.fin
  from public.turnos t
  cross join lateral public.horarios_de_agenda(
    t.negocio_id, t.servicio_id, p_fecha, t.profesional_id, t.id,
    (extract(epoch from t.fin - t.inicio) / 60)::integer
  ) h
  where p_token ~ '^[0-9a-f]{64}$'
    and t.token_cancelacion = p_token
    and public.por_que_no_cambia(t) is null
    and h.inicio <> t.inicio
  order by h.inicio;
$$;

create or replace function public.dias_para_cambiar(p_token text, p_desde date, p_dias integer default 31)
returns setof date
language sql
stable
security definer
set search_path = ''
as $$
  select d::date
  from generate_series(p_desde, p_desde + (least(greatest(p_dias, 1), 92) - 1), interval '1 day') as d
  where exists (select 1 from public.horarios_para_cambiar(p_token, d::date))
  order by 1;
$$;

-- Pasa el turno a otro horario. Devuelve el horario que tenía y si quedó pendiente de que
-- el negocio lo confirme.
-- Errores: TURNO_NO_ENCONTRADO, NO_CAMBIABLE, FUERA_DE_PLAZO, NEGOCIO_NO_DISPONIBLE,
-- HORARIO_NO_DISPONIBLE.
create or replace function public.cambiar_turno_cliente(p_token text, p_inicio timestamptz)
returns table (turno_id uuid, antes timestamptz, pendiente boolean)
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_neg    public.negocios;
  v_turno  public.turnos;
  v_motivo text;
  v_fin    timestamptz;
begin
  select n.* into v_neg
  from public.turnos t
  join public.negocios n on n.id = t.negocio_id
  where p_token ~ '^[0-9a-f]{64}$' and t.token_cancelacion = p_token;
  if not found then
    raise exception 'TURNO_NO_ENCONTRADO' using errcode = 'P0001';
  end if;

  -- El mismo candado que las reservas de un local: se atienden de a una.
  perform pg_advisory_xact_lock(hashtextextended(v_neg.id::text, 0));
  perform public.vencer_pagos_pendientes(v_neg.id);

  select * into v_turno from public.turnos t where t.token_cancelacion = p_token for update;
  v_motivo := public.por_que_no_cambia(v_turno);
  if v_motivo is not null then
    raise exception '%', v_motivo using errcode = 'P0001';
  end if;

  select h.fin into v_fin
  from public.horarios_para_cambiar(p_token, (p_inicio at time zone v_neg.zona_horaria)::date) h
  where h.inicio = p_inicio;
  if not found then
    raise exception 'HORARIO_NO_DISPONIBLE' using errcode = 'P0001';
  end if;

  turno_id := v_turno.id;
  antes := v_turno.inicio;
  -- Si el negocio confirma a mano, el horario nuevo también lo tiene que confirmar.
  pendiente := v_turno.estado = 'pendiente' or not v_neg.confirmacion_automatica;
  begin
    update public.turnos t
    set inicio = p_inicio,
        fin = v_fin,
        estado = case when pendiente then 'pendiente' else 'confirmado' end::public.estado_turno
    where t.id = v_turno.id;
  exception when exclusion_violation then
    -- El negocio ocupó ese horario desde el panel un instante antes.
    raise exception 'HORARIO_NO_DISPONIBLE' using errcode = 'P0001';
  end;
  return next;
end;
$$;

grant execute on function public.horarios_para_cambiar(text, date) to agenda2_servidor;
grant execute on function public.dias_para_cambiar(text, date, integer) to agenda2_servidor;
grant execute on function public.cambiar_turno_cliente(text, timestamptz) to agenda2_servidor;

-- La página del turno: además, lo que hace falta para cambiarlo (si se puede, hasta qué día
-- y si el negocio confirma a mano) y para volver a reservar lo mismo (los ids).
create or replace function public.ver_turno(p_token text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'id', t.id,
    'estado', t.estado,
    'inicio', t.inicio,
    'fin', t.fin,
    'precio', t.precio,
    'servicio', s.nombre,
    'servicio_id', t.servicio_id,
    'profesional', p.nombre,
    'profesional_id', t.profesional_id,
    'cliente', coalesce(t.nombre_reserva, c.nombre),
    'negocio', jsonb_build_object(
      'nombre', n.nombre, 'slug', n.slug, 'telefono', n.telefono,
      'direccion', n.direccion, 'zona_horaria', n.zona_horaria
    ),
    'cancelacion_min_horas', n.cancelacion_min_horas,
    'cancelable_hasta', public.cancelable_hasta(t.inicio, t.created_at, n.cancelacion_min_horas),
    'por_arrepentimiento', now() > t.inicio - make_interval(hours => n.cancelacion_min_horas)
                           and now() <= public.cancelable_hasta(t.inicio, t.created_at, n.cancelacion_min_horas),
    'cancelado_por', t.cancelado_por,
    'sena_monto', t.sena_monto,
    'pago_estado', case
      when t.pago_estado = 'pendiente' and t.pago_vence_at < now() then 'vencido'
      else t.pago_estado
    end,
    'pago_vence_at', t.pago_vence_at,
    'puede_cancelar', t.estado in ('pendiente', 'confirmado')
                      and now() <= public.cancelable_hasta(t.inicio, t.created_at, n.cancelacion_min_horas),
    'puede_cambiar', public.por_que_no_cambia(t) is null,
    'anticipacion_max_dias', n.anticipacion_max_dias,
    'confirma_a_mano', not n.confirmacion_automatica
  )
  from public.turnos t
  join public.negocios n on n.id = t.negocio_id
  join public.servicios s on s.id = t.servicio_id
  join public.profesionales p on p.id = t.profesional_id
  left join public.clientes c on c.id = t.cliente_id
  where p_token ~ '^[0-9a-f]{64}$'
    and t.token_cancelacion = p_token;
$$;

-- El turno cambió de día: el pedido en efectivo que se paga ahí se guarda hasta el final
-- del día nuevo. Nunca se acorta (al cliente ya se le dijo hasta cuándo) y uno vencido no
-- revive.
create or replace function public.tg_turno_movido_pedidos()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.pedidos p
  set vence_at = greatest(
    p.vence_at,
    ((new.inicio at time zone n.zona_horaria)::date + 1)::timestamp at time zone n.zona_horaria
  )
  from public.negocios n
  where p.turno_id = new.id and p.estado = 'pendiente' and p.medio = 'efectivo' and p.vence_at >= now()
    and n.id = p.negocio_id;
  return null;
end;
$$;

create trigger turnos_movido_pedidos
  after update of inicio on public.turnos
  for each row
  when (new.inicio is distinct from old.inicio and new.estado <> 'cancelado')
  execute function public.tg_turno_movido_pedidos();
