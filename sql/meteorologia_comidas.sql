-- Cofradía A Mesa Puesta: memoria del tiempo en comidas ya celebradas.
-- La tabla contiene exclusivamente meteorología histórica por comida; no datos personales.
-- Se consulta mediante la función Edge 'meteorologia-comidas', previa validación
-- de la sesión del cofrade, no desde el navegador por PostgREST.
create table if not exists public.meteorologia_comidas (
  comida_id uuid primary key references public.comidas(id) on delete cascade,
  fecha date not null,
  latitud numeric(10,6) not null,
  longitud numeric(10,6) not null,
  codigo_tiempo smallint not null,
  temperatura_max numeric(5,1) not null,
  lluvia_mm numeric(7,1),
  fuente text not null default 'open-meteo-archive',
  calculado_en timestamptz not null default now()
);
comment on table public.meteorologia_comidas is
'Resumen histórico por comida celebrada, reconstruido por Open-Meteo. No contiene datos personales.';
alter table public.meteorologia_comidas enable row level security;
revoke all on public.meteorologia_comidas from public, anon, authenticated;
grant select, insert, update, delete on public.meteorologia_comidas to service_role;
