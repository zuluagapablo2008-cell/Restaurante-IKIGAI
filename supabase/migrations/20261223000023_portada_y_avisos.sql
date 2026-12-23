-- =====================================================================
-- IKIGAI · Portada de la app del cliente y avisos
-- 1. Contenido de la portada que el dueño edita: frase, historia,
--    horario, redes y fotos del lugar. La frase queda igual hasta que el
--    dueño elija la nueva
-- 2. Avisos que administración pone en la app: una franja arriba o una
--    ventana al entrar, por fechas y días
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Portada
-- ---------------------------------------------------------------------
alter table public.configuracion
  add column if not exists frase_portada text not null default 'Lo extraordinario está en el detalle',
  add column if not exists historia_titulo text not null default 'Nuestra historia',
  add column if not exists historia_texto text default
    'Ikigai es cocina fusión en Envigado. Mezclamos la tradición japonesa con los sabores de nuestra tierra. Cada plato se prepara al momento, con producto fresco y mucho detalle.',
  add column if not exists horario text,
  add column if not exists instagram text,
  add column if not exists whatsapp text,
  add column if not exists fotos_lugar text[] not null default '{}';

alter table public.configuracion
  add constraint configuracion_frase check (char_length(trim(frase_portada)) between 3 and 60),
  add constraint configuracion_historia check (historia_texto is null or char_length(historia_texto) <= 1500),
  add constraint configuracion_fotos check (coalesce(array_length(fotos_lugar, 1), 0) <= 12);

-- ---------------------------------------------------------------------
-- 2. Avisos de la app
-- ---------------------------------------------------------------------
create table if not exists public.avisos_app (
  id bigint generated always as identity primary key,
  titulo text not null check (char_length(trim(titulo)) between 2 and 70),
  texto text check (texto is null or char_length(texto) <= 240),
  -- franja: arriba de la portada. ventana: sale una vez al día al entrar
  estilo text not null default 'franja' check (estilo in ('franja', 'ventana')),
  enlace_texto text check (enlace_texto is null or char_length(enlace_texto) <= 30),
  enlace text check (enlace is null or enlace ~ '^/[a-z0-9/_-]*$'),
  -- 0 domingo a 6 sábado. Vacío o nulo es todos los días
  dias smallint[] check (dias is null or dias <@ array[0, 1, 2, 3, 4, 5, 6]::smallint[]),
  desde date,
  hasta date,
  activo boolean not null default true,
  orden integer not null default 0,
  creado_por uuid default auth.uid(),
  created_at timestamptz not null default now(),
  constraint aviso_fechas check (hasta is null or desde is null or hasta >= desde)
);

alter table public.avisos_app enable row level security;
create policy "todos leen avisos activos" on public.avisos_app
  for select to anon, authenticated using (activo or public.es_admin());
create policy "administracion gestiona avisos" on public.avisos_app
  for all to authenticated using (public.es_admin()) with check (public.es_admin());
grant select on public.avisos_app to anon, authenticated;
grant insert, update, delete on public.avisos_app to authenticated;

drop trigger if exists auditar_cambios on public.avisos_app;
create trigger auditar_cambios after insert or update or delete on public.avisos_app
  for each row execute function public._auditar_catalogo();
