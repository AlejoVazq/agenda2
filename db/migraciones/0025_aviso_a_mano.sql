-- =============================================================================
-- 0025 · Avisar los turnos a mano por WhatsApp.
--
-- · turnos.aviso_wa_at: cuándo el negocio abrió WhatsApp para recordarle el turno al
--   cliente (pantalla "Avisar turnos"). No tiene que ver con recordatorio_wa_enviado_at,
--   que es el envío automático por la API de WhatsApp.
-- · La escribe el panel, con la misma RLS que el resto del turno.
-- · Si el turno cambia de horario, el aviso ya no vale: vuelve a null, como las marcas
--   de los recordatorios.
-- =============================================================================

alter table public.turnos add column aviso_wa_at timestamptz;

grant update (aviso_wa_at) on public.turnos to agenda2_usuario;

-- Igual que en la 0001, más la marca del aviso a mano.
create or replace function public.validar_estado_turno()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.estado in ('ausente', 'completado') and new.inicio > now() then
    raise exception 'TURNO_FUTURO' using errcode = 'P0001';
  end if;
  if tg_op = 'UPDATE' and new.inicio is distinct from old.inicio then
    new.recordatorio_enviado_at := null;
    new.recordatorio_wa_enviado_at := null;
    new.aviso_wa_at := null;
  end if;
  return new;
end;
$$;
