-- Pausa administrativa sin modificar permisos ni suscripciones de los dispositivos.
BEGIN;
create table if not exists public.push_control_global (
  clave boolean primary key default true check(clave),
  permitido boolean not null default true,
  actualizado_en timestamptz not null default now(),
  reanudado_en timestamptz
);
insert into public.push_control_global(clave) values(true) on conflict do nothing;
create table if not exists public.push_control_cofrades (
  cofrade_id uuid primary key references public.cofrades(id) on delete cascade,
  permitido boolean not null,
  actualizado_en timestamptz not null default now(),
  reanudado_en timestamptz
);
alter table public.push_control_global enable row level security;
alter table public.push_control_cofrades enable row level security;
revoke all on public.push_control_global,public.push_control_cofrades from public,anon,authenticated,service_role;
grant select on public.push_control_global,public.push_control_cofrades to service_role;
create or replace function cofradia_privada.control_notificaciones_admin(p_permitido boolean default null,p_cofrade_id uuid default null)
returns jsonb language plpgsql security definer set search_path='' as $$
begin
  if auth.uid() is null or not cofradia_privada.es_admin() then
    raise exception 'Acceso no autorizado' using errcode='42501';
  end if;
  if p_permitido is not null then
    if p_cofrade_id is null then
      update public.push_control_global g set permitido=p_permitido,actualizado_en=clock_timestamp(),
        reanudado_en=case when p_permitido then clock_timestamp() else g.reanudado_en end
      where clave and g.permitido is distinct from p_permitido;
    else
      if not exists(select 1 from public.cofrades where id=p_cofrade_id and fecha_baja is null) then
        raise exception 'Cofrade no activo' using errcode='22023';
      end if;
      insert into public.push_control_cofrades as c(cofrade_id,permitido,actualizado_en,reanudado_en)
        values(p_cofrade_id,p_permitido,clock_timestamp(),null)
      on conflict(cofrade_id) do update set permitido=excluded.permitido,actualizado_en=clock_timestamp(),
        reanudado_en=case when excluded.permitido then clock_timestamp() else c.reanudado_en end
      where c.permitido is distinct from excluded.permitido;
    end if;
  end if;
  return jsonb_build_object(
    'global', (select permitido from public.push_control_global where clave),
    'pausados',coalesce((select jsonb_agg(cofrade_id) from public.push_control_cofrades where not permitido),'[]'::jsonb));
end; $$;
revoke all on function cofradia_privada.control_notificaciones_admin(boolean,uuid) from public,anon,authenticated;
grant execute on function cofradia_privada.control_notificaciones_admin(boolean,uuid) to authenticated;
create or replace function public.control_notificaciones_admin(p_permitido boolean default null,p_cofrade_id uuid default null)
returns jsonb language sql security invoker set search_path='' as $$ select cofradia_privada.control_notificaciones_admin(p_permitido,p_cofrade_id) $$;
revoke all on function public.control_notificaciones_admin(boolean,uuid) from public,anon,authenticated;
grant execute on function public.control_notificaciones_admin(boolean,uuid) to authenticated;
create or replace function public.push_envio_permitido_servidor(p_cofrade_id uuid,p_evento bigint default null)
returns boolean language sql stable security invoker set search_path='' as $$
  select coalesce((select g.permitido and coalesce(c.permitido,true)
    and (p_evento is null or exists(select 1 from public.push_eventos_organizacion e
      where e.id=p_evento and e.creado_en>=greatest(coalesce(g.reanudado_en,'-infinity'::timestamptz),coalesce(c.reanudado_en,'-infinity'::timestamptz))))
    from public.push_control_global g left join public.push_control_cofrades c on c.cofrade_id=p_cofrade_id where g.clave),false)
    and exists(select 1 from public.cofrades where id=p_cofrade_id and fecha_baja is null)
$$;
revoke all on function public.push_envio_permitido_servidor(uuid,bigint) from public,anon,authenticated,service_role;
grant execute on function public.push_envio_permitido_servidor(uuid,bigint) to service_role;
COMMIT;
