-- Panel de notificaciones: exclusivamente administradores autorizados.
-- No devuelve endpoints, claves ni contenido de tareas o anotaciones.
BEGIN;
CREATE OR REPLACE FUNCTION cofradia_privada.resumen_notificaciones_admin()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if auth.uid() is null or not cofradia_privada.es_admin() then
    raise exception 'Acceso no autorizado' using errcode='42501';
  end if;
  return jsonb_build_object(
    'cofrades', coalesce((select jsonb_agg(to_jsonb(s) order by s.nombre) from (
      select c.id, c.nombre,
        count(p.id) filter(where p.activo)::integer as dispositivos,
        max(p.actualizado_en) filter(where p.activo) as ultima_actualizacion,
        coalesce((select c.id=any(o.cofrade_ids) from public.proximos_organizadores o where o.clave=1 and o.publicado),false) as organizador
      from public.cofrades c left join public.push_suscripciones_organizacion p on p.cofrade_id=c.id
      where c.fecha_baja is null group by c.id,c.nombre
    ) s),'[]'::jsonb),
    'eventos', (select jsonb_build_object('total',count(*),'finalizados',count(*) filter(where finalizado_en is not null),'pendientes',count(*) filter(where finalizado_en is null and intentos<5),'agotados',count(*) filter(where finalizado_en is null and intentos>=5),'ultimo',max(creado_en)) from public.push_eventos_organizacion)
  );
end; $function$;
revoke all on function cofradia_privada.resumen_notificaciones_admin() from public, anon, authenticated;
grant execute on function cofradia_privada.resumen_notificaciones_admin() to authenticated;

CREATE OR REPLACE FUNCTION public.resumen_notificaciones_admin()
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$ select cofradia_privada.resumen_notificaciones_admin() $function$;
revoke all on function public.resumen_notificaciones_admin() from public, anon, authenticated;
grant execute on function public.resumen_notificaciones_admin() to authenticated;
COMMIT;
