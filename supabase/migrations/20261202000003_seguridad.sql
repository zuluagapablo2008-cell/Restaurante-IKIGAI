-- =====================================================================
-- IKIGAI · Reglas de acceso (Row Level Security)
-- Por defecto nadie puede escribir en las tablas de operación. Todo se
-- hace a través de las funciones de negocio.
-- =====================================================================

alter table public.perfiles enable row level security;
alter table public.configuracion enable row level security;
alter table public.categorias enable row level security;
alter table public.productos enable row level security;
alter table public.promociones enable row level security;
alter table public.mesas enable row level security;
alter table public.zonas_domicilio enable row level security;
alter table public.cajas enable row level security;
alter table public.pedidos enable row level security;
alter table public.comandas enable row level security;
alter table public.pedido_items enable row level security;
alter table public.pagos enable row level security;
alter table public.solicitudes enable row level security;
alter table public.auditoria enable row level security;
alter table public.mensajes enable row level security;

-- Perfiles: cada quien ve el suyo, el personal ve a todos.
-- El rol solo lo cambia el dueño con actualizar_personal.
create policy "ver mi perfil o personal ve todos" on public.perfiles
  for select to authenticated
  using (id = auth.uid() or public.es_staff());
create policy "editar mi perfil" on public.perfiles
  for update to authenticated
  using (id = auth.uid()) with check (id = auth.uid());
revoke update on public.perfiles from authenticated, anon;
grant update (nombre, telefono) on public.perfiles to authenticated;
revoke insert, delete on public.perfiles from authenticated, anon;

-- Configuración: todos leen, solo el dueño cambia
create policy "todos leen configuracion" on public.configuracion
  for select to anon, authenticated using (true);
create policy "dueno cambia configuracion" on public.configuracion
  for update to authenticated using (public.es_dueno()) with check (public.es_dueno());

-- Carta: todos leen, admin y dueño gestionan
create policy "todos leen categorias" on public.categorias
  for select to anon, authenticated using (activo or public.es_staff());
create policy "admin gestiona categorias" on public.categorias
  for all to authenticated using (public.es_admin()) with check (public.es_admin());

create policy "todos leen productos" on public.productos
  for select to anon, authenticated using (activo or public.es_staff());
create policy "admin gestiona productos" on public.productos
  for all to authenticated using (public.es_admin()) with check (public.es_admin());

create policy "todos leen promociones" on public.promociones
  for select to anon, authenticated using (activo or public.es_staff());
create policy "admin gestiona promociones" on public.promociones
  for all to authenticated using (public.es_admin()) with check (public.es_admin());

create policy "todos leen zonas" on public.zonas_domicilio
  for select to anon, authenticated using (activo or public.es_staff());
create policy "admin gestiona zonas" on public.zonas_domicilio
  for all to authenticated using (public.es_admin()) with check (public.es_admin());

create policy "personal lee mesas" on public.mesas
  for select to authenticated using (public.es_staff());
create policy "admin gestiona mesas" on public.mesas
  for all to authenticated using (public.es_admin()) with check (public.es_admin());

-- Los productos no se borran porque los pedidos los referencian; se desactivan
revoke delete on public.productos, public.categorias from authenticated, anon;

-- Caja
create policy "caja y admin ven cajas" on public.cajas
  for select to authenticated using (public.puede_cobrar());

-- Pedidos: el personal ve todo, el cliente ve los suyos
create policy "ver pedidos" on public.pedidos
  for select to authenticated
  using (public.es_staff() or cliente_id = auth.uid());

create policy "ver items" on public.pedido_items
  for select to authenticated
  using (
    public.es_staff()
    or exists (select 1 from public.pedidos p where p.id = pedido_id and p.cliente_id = auth.uid())
  );

create policy "personal ve comandas" on public.comandas
  for select to authenticated using (public.es_staff());

create policy "ver pagos" on public.pagos
  for select to authenticated
  using (
    public.es_staff()
    or exists (select 1 from public.pedidos p where p.id = pedido_id and p.cliente_id = auth.uid())
  );

create policy "personal ve solicitudes" on public.solicitudes
  for select to authenticated using (public.es_staff());

create policy "admin ve auditoria" on public.auditoria
  for select to authenticated using (public.es_admin());

-- Chat
create policy "ver mensajes" on public.mensajes
  for select to authenticated
  using (
    public.es_staff()
    or exists (select 1 from public.pedidos p where p.id = pedido_id and p.cliente_id = auth.uid())
  );
create policy "cliente escribe en su pedido" on public.mensajes
  for insert to authenticated
  with check (
    autor_id = auth.uid() and de_cliente
    and exists (select 1 from public.pedidos p where p.id = pedido_id and p.cliente_id = auth.uid())
  );
create policy "personal escribe" on public.mensajes
  for insert to authenticated
  with check (autor_id = auth.uid() and not de_cliente and public.es_staff());

-- Quitar cualquier escritura directa en tablas de operación
revoke insert, update, delete on
  public.pedidos, public.pedido_items, public.comandas, public.pagos,
  public.cajas, public.solicitudes, public.auditoria
from authenticated, anon;
revoke update, delete on public.mensajes from authenticated, anon;

-- ---------------------------------------------------------------------
-- Tiempo real
-- ---------------------------------------------------------------------
alter publication supabase_realtime add table
  public.pedidos, public.pedido_items, public.comandas, public.solicitudes,
  public.mensajes, public.cajas, public.productos, public.configuracion;

-- ---------------------------------------------------------------------
-- Fotos de productos
-- ---------------------------------------------------------------------
insert into storage.buckets (id, name, public)
values ('productos', 'productos', true)
on conflict (id) do nothing;

create policy "fotos de productos publicas" on storage.objects
  for select to anon, authenticated using (bucket_id = 'productos');
create policy "admin sube fotos" on storage.objects
  for insert to authenticated with check (bucket_id = 'productos' and public.es_admin());
create policy "admin cambia fotos" on storage.objects
  for update to authenticated using (bucket_id = 'productos' and public.es_admin());
create policy "admin borra fotos" on storage.objects
  for delete to authenticated using (bucket_id = 'productos' and public.es_admin());
