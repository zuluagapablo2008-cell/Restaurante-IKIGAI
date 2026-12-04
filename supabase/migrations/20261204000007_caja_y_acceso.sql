-- =====================================================================
-- IKIGAI · Ajustes de la tercera ronda
-- 1. El cliente entra solo con nombre y apellido con una cuenta anónima
--    de Supabase guardada en su celular. No necesita cambios aquí: el
--    perfil se crea igual y el nombre sigue fijo
-- 2. La carta, los agotados y las promociones se manejan desde caja
-- 3. El mesero solo atiende mesas. Los domicilios de la app son de caja
-- 4. Cotización por barrio cuando Google no está disponible
-- 5. Dirección del restaurante en Envigado
-- =====================================================================

-- ---------------------------------------------------------------------
-- Cotización sin distancia: el servidor cobra el valor del barrio
-- cuando no hay llave de Google o Google no responde
-- ---------------------------------------------------------------------
alter table public.cotizaciones_domicilio
  alter column distancia_km drop not null,
  add column if not exists metodo text not null default 'distancia' check (metodo in ('distancia', 'barrio'));

-- ---------------------------------------------------------------------
-- Carta desde caja: cajero, administrador y dueño
-- ---------------------------------------------------------------------
drop policy if exists "admin gestiona categorias" on public.categorias;
drop policy if exists "admin gestiona productos" on public.productos;
drop policy if exists "admin gestiona promociones" on public.promociones;
create policy "caja gestiona categorias" on public.categorias
  for all to authenticated using (public.puede_cobrar()) with check (public.puede_cobrar());
create policy "caja gestiona productos" on public.productos
  for all to authenticated using (public.puede_cobrar()) with check (public.puede_cobrar());
create policy "caja gestiona promociones" on public.promociones
  for all to authenticated using (public.puede_cobrar()) with check (public.puede_cobrar());

drop policy if exists "admin sube fotos" on storage.objects;
drop policy if exists "admin cambia fotos" on storage.objects;
drop policy if exists "admin borra fotos" on storage.objects;
create policy "caja sube fotos" on storage.objects
  for insert to authenticated with check (bucket_id = 'productos' and public.puede_cobrar());
create policy "caja cambia fotos" on storage.objects
  for update to authenticated using (bucket_id = 'productos' and public.puede_cobrar());
create policy "caja borra fotos" on storage.objects
  for delete to authenticated using (bucket_id = 'productos' and public.puede_cobrar());

-- ---------------------------------------------------------------------
-- Domicilios de la app solo para caja y administración
-- ---------------------------------------------------------------------
create or replace function public.aceptar_pedido_app(p_pedido_id bigint)
returns bigint
language plpgsql security definer
set search_path = public
as $$
declare
  v_pedido public.pedidos;
  v_comanda_id bigint;
  v_items jsonb;
begin
  if not public.puede_cobrar() then
    raise exception 'Los domicilios los atiende caja';
  end if;
  select * into v_pedido from public.pedidos where id = p_pedido_id for update;
  if not found or v_pedido.estado <> 'pendiente' then
    raise exception 'Este pedido ya fue atendido';
  end if;

  update public.pedidos set estado = 'abierto', aceptado_at = now(), mesero_id = auth.uid() where id = p_pedido_id;

  select coalesce(jsonb_agg(jsonb_build_object('nombre', nombre, 'variante', variante, 'cantidad', cantidad, 'notas', notas) order by id), '[]')
  into v_items
  from public.pedido_items where pedido_id = p_pedido_id and estado = 'activo';

  insert into public.comandas (pedido_id, tipo, detalle, creada_por)
  values (p_pedido_id, 'comanda', public._encabezado_comanda(p_pedido_id) || jsonb_build_object('items', v_items), auth.uid())
  returning id into v_comanda_id;

  update public.pedido_items set comanda_id = v_comanda_id where pedido_id = p_pedido_id and comanda_id is null;

  perform public._auditar('aceptar_pedido_app', p_pedido_id, jsonb_build_object('comanda_id', v_comanda_id));
  return v_comanda_id;
end;
$$;

create or replace function public.actualizar_estado_pedido(p_pedido_id bigint, p_estado public.estado_pedido)
returns void
language plpgsql security definer
set search_path = public
as $$
declare
  v_pedido public.pedidos;
begin
  if not public.es_staff() then
    raise exception 'No autorizado';
  end if;
  select * into v_pedido from public.pedidos where id = p_pedido_id for update;
  if not found then
    raise exception 'Pedido no encontrado';
  end if;
  if v_pedido.canal = 'app' and not public.puede_cobrar() then
    raise exception 'Los domicilios los atiende caja';
  end if;

  if p_estado = 'listo' and v_pedido.estado = 'abierto' then
    update public.pedidos set estado = 'listo', listo_at = now() where id = p_pedido_id;
  elsif p_estado = 'en_camino' and v_pedido.estado in ('abierto', 'listo') and v_pedido.tipo_entrega = 'domicilio' then
    update public.pedidos set estado = 'en_camino', despachado_at = now() where id = p_pedido_id;
  elsif p_estado = 'abierto' and v_pedido.estado = 'listo' then
    update public.pedidos set estado = 'abierto' where id = p_pedido_id;
  else
    raise exception 'Cambio de estado no permitido';
  end if;

  perform public._auditar('cambiar_estado', p_pedido_id, jsonb_build_object('de', v_pedido.estado, 'a', p_estado));
end;
$$;

-- Corregir e imprimir la factura del domicilio también es de caja
create or replace function public.editar_datos_factura(
  p_pedido_id bigint,
  p_nombre text,
  p_telefono text,
  p_direccion text,
  p_detalle_direccion text,
  p_referencia text,
  p_metodo_pago public.metodo_pago,
  p_paga_con integer,
  p_notas text
)
returns void
language plpgsql security definer
set search_path = public
as $$
declare
  v_antes public.pedidos;
begin
  if not public.puede_cobrar() then
    raise exception 'No autorizado';
  end if;
  select * into v_antes from public.pedidos where id = p_pedido_id for update;
  if not found then
    raise exception 'El pedido no existe';
  end if;
  if v_antes.estado in ('cerrado', 'anulado', 'rechazado') then
    raise exception 'Este pedido ya está cerrado';
  end if;
  if length(trim(coalesce(p_nombre, ''))) < 2 then
    raise exception 'Escribe el nombre del cliente';
  end if;
  update public.pedidos set
    cliente_nombre = left(trim(p_nombre), 120),
    cliente_telefono = nullif(trim(coalesce(p_telefono, '')), ''),
    direccion = case when tipo_entrega = 'domicilio' then nullif(left(trim(coalesce(p_direccion, '')), 200), '') else direccion end,
    detalle_direccion = case when tipo_entrega = 'domicilio' then nullif(left(trim(coalesce(p_detalle_direccion, '')), 200), '') else detalle_direccion end,
    referencia_direccion = case when tipo_entrega = 'domicilio' then nullif(left(trim(coalesce(p_referencia, '')), 300), '') else referencia_direccion end,
    metodo_pago_previsto = coalesce(p_metodo_pago, metodo_pago_previsto),
    paga_con = p_paga_con,
    notas = nullif(left(trim(coalesce(p_notas, '')), 500), '')
  where id = p_pedido_id;
  perform public._auditar('editar_factura', p_pedido_id, jsonb_build_object(
    'antes', jsonb_build_object('nombre', v_antes.cliente_nombre, 'telefono', v_antes.cliente_telefono,
      'direccion', v_antes.direccion, 'metodo', v_antes.metodo_pago_previsto, 'paga_con', v_antes.paga_con),
    'despues', jsonb_build_object('nombre', p_nombre, 'telefono', p_telefono, 'direccion', p_direccion,
      'metodo', p_metodo_pago, 'paga_con', p_paga_con)));
end;
$$;

create or replace function public.registrar_factura(p_pedido_id bigint)
returns integer
language plpgsql security definer
set search_path = public
as $$
declare
  v_n integer;
begin
  if not public.puede_cobrar() then
    raise exception 'No autorizado';
  end if;
  update public.pedidos set facturas_impresas = facturas_impresas + 1 where id = p_pedido_id
  returning facturas_impresas into v_n;
  perform public._auditar(case when v_n > 1 then 'reimprimir_factura' else 'imprimir_factura' end, p_pedido_id,
    jsonb_build_object('vez', v_n));
  return v_n;
end;
$$;

-- El chat con el cliente también es de caja
drop policy if exists "ver mensajes" on public.mensajes;
drop policy if exists "personal escribe" on public.mensajes;
create policy "ver mensajes" on public.mensajes
  for select to authenticated
  using (
    public.puede_cobrar()
    or exists (select 1 from public.pedidos p where p.id = pedido_id and p.cliente_id = auth.uid())
  );
create policy "caja escribe" on public.mensajes
  for insert to authenticated
  with check (autor_id = auth.uid() and not de_cliente and public.puede_cobrar());

-- ---------------------------------------------------------------------
-- Restaurante en Envigado. Las coordenadas se toman con Google desde
-- Ajustes con el botón Ubicar con Google
-- ---------------------------------------------------------------------
update public.configuracion
set direccion = coalesce(nullif(direccion, ''), 'Transversal 31 Sur # 32D-70, Zona 2'),
    ciudad = case when coalesce(ciudad, '') in ('', 'Ciudad de ejemplo') then 'Envigado, Antioquia' else ciudad end
where id = 1;
