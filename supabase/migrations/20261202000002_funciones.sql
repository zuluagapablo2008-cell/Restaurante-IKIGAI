-- =====================================================================
-- IKIGAI · Funciones de negocio
-- Todas las operaciones que mueven dinero, comandas o anulaciones pasan
-- por aquí. Cada una valida el rol de quien la llama y deja registro en
-- la auditoría.
-- =====================================================================

-- ---------------------------------------------------------------------
-- Utilidades internas
-- ---------------------------------------------------------------------
create or replace function public._ahora_local()
returns timestamp
language sql stable
as $$ select now() at time zone 'America/Bogota' $$;

create or replace function public._auditar(p_accion text, p_pedido_id bigint, p_detalle jsonb default '{}')
returns void
language plpgsql security definer
set search_path = public
as $$
declare
  v_perfil public.perfiles;
begin
  select * into v_perfil from public.perfiles where id = auth.uid();
  insert into public.auditoria (actor_id, actor_nombre, actor_rol, accion, pedido_id, detalle)
  values (auth.uid(), v_perfil.nombre, v_perfil.rol::text, p_accion, p_pedido_id, coalesce(p_detalle, '{}'));
end;
$$;

create or replace function public._recalcular(p_pedido_id bigint)
returns void
language plpgsql security definer
set search_path = public
as $$
begin
  update public.pedidos p
  set subtotal = coalesce((
    select sum(i.precio_unitario * i.cantidad)
    from public.pedido_items i
    where i.pedido_id = p.id and i.estado <> 'anulado'
  ), 0)
  where p.id = p_pedido_id;

  update public.pedidos
  set total = greatest(subtotal - descuento, 0) + costo_domicilio + propina
  where id = p_pedido_id;
end;
$$;

-- Porcentaje de promoción vigente para un producto en un canal
create or replace function public._porcentaje_promo(p_producto_id bigint, p_categoria_id bigint, p_canal public.canal_pedido)
returns integer
language sql stable security definer
set search_path = public
as $$
  select coalesce(max(pr.porcentaje), 0)
  from public.promociones pr
  where pr.activo
    and (pr.producto_id = p_producto_id or (pr.producto_id is null and pr.categoria_id = p_categoria_id))
    and (not pr.solo_app or p_canal = 'app')
    and (pr.desde is null or pr.desde <= public._ahora_local()::date)
    and (pr.hasta is null or pr.hasta >= public._ahora_local()::date)
    and (pr.dias is null or extract(dow from public._ahora_local())::int = any (pr.dias))
    and (pr.hora_inicio is null or public._ahora_local()::time >= pr.hora_inicio)
    and (pr.hora_fin is null or public._ahora_local()::time <= pr.hora_fin)
$$;

-- Promociones vigentes ahora, para mostrar precios en la app y el POS
create or replace function public.promociones_vigentes(p_canal public.canal_pedido default 'app')
returns table (producto_id bigint, porcentaje integer)
language sql stable security definer
set search_path = public
as $$
  select p.id, public._porcentaje_promo(p.id, p.categoria_id, p_canal)
  from public.productos p
  where p.activo and public._porcentaje_promo(p.id, p.categoria_id, p_canal) > 0
$$;

-- Encabezado que se imprime en cada comanda
create or replace function public._encabezado_comanda(p_pedido_id bigint)
returns jsonb
language sql stable security definer
set search_path = public
as $$
  select jsonb_build_object(
    'pedido_id', p.id,
    'canal', p.canal,
    'tipo_entrega', p.tipo_entrega,
    'mesa', m.nombre,
    'mesero', coalesce(pe.nombre, ''),
    'cliente', p.cliente_nombre,
    'referencia_externa', p.referencia_externa,
    'notas_pedido', p.notas,
    'fecha', to_char(public._ahora_local(), 'YYYY-MM-DD HH24:MI')
  )
  from public.pedidos p
  left join public.mesas m on m.id = p.mesa_id
  left join public.perfiles pe on pe.id = coalesce(auth.uid(), p.mesero_id)
  where p.id = p_pedido_id
$$;

-- Inserta líneas calculando el precio en el servidor. Devuelve el detalle para la comanda.
create or replace function public._insertar_items(p_pedido_id bigint, p_items jsonb, p_comanda_id bigint)
returns jsonb
language plpgsql security definer
set search_path = public
as $$
declare
  v_pedido public.pedidos;
  v_it record;
  v_prod public.productos;
  v_base integer;
  v_var text;
  v_pct integer;
  v_precio integer;
  v_detalle jsonb := '[]';
begin
  select * into v_pedido from public.pedidos where id = p_pedido_id;

  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'El pedido no tiene productos';
  end if;
  if jsonb_array_length(p_items) > 60 then
    raise exception 'Demasiados productos en un solo envío';
  end if;

  for v_it in
    select * from jsonb_to_recordset(p_items) as x (producto_id bigint, variante text, cantidad integer, notas text)
  loop
    select * into v_prod from public.productos where id = v_it.producto_id;
    if not found or not v_prod.activo then
      raise exception 'Un producto ya no está disponible';
    end if;
    if v_prod.agotado then
      raise exception '% está agotado', v_prod.nombre;
    end if;
    if v_pedido.canal = 'app' and not v_prod.en_app then
      raise exception '% no está disponible para domicilio', v_prod.nombre;
    end if;
    if v_it.cantidad is null or v_it.cantidad < 1 or v_it.cantidad > 99 then
      raise exception 'Cantidad inválida para %', v_prod.nombre;
    end if;

    if v_it.variante = 'medio' then
      if v_prod.precio_medio is null then
        raise exception '% no se vende en medio rollo', v_prod.nombre;
      end if;
      v_base := v_prod.precio_medio;
      v_var := '1/2 Rollo';
    else
      v_base := v_prod.precio;
      v_var := case when v_prod.precio_medio is not null then 'Entero' end;
    end if;

    v_pct := public._porcentaje_promo(v_prod.id, v_prod.categoria_id, v_pedido.canal);
    v_precio := round(v_base * (100 - v_pct) / 100.0);

    insert into public.pedido_items
      (pedido_id, producto_id, comanda_id, nombre, variante, precio_unitario, precio_original, cantidad, notas, creado_por)
    values
      (p_pedido_id, v_prod.id, p_comanda_id, v_prod.nombre, v_var, v_precio, v_base, v_it.cantidad,
       nullif(left(trim(coalesce(v_it.notas, '')), 200), ''), auth.uid());

    v_detalle := v_detalle || jsonb_build_array(jsonb_build_object(
      'nombre', v_prod.nombre,
      'variante', v_var,
      'cantidad', v_it.cantidad,
      'notas', nullif(trim(coalesce(v_it.notas, '')), '')
    ));
  end loop;

  return v_detalle;
end;
$$;

-- Comanda de anulación para que cocina sepa que no debe preparar algo
create or replace function public._comanda_anulacion(p_pedido_id bigint, p_items jsonb, p_motivo text)
returns void
language plpgsql security definer
set search_path = public
as $$
begin
  if p_items is null or jsonb_array_length(p_items) = 0 then
    return;
  end if;
  insert into public.comandas (pedido_id, tipo, detalle, creada_por)
  values (p_pedido_id, 'anulacion',
          public._encabezado_comanda(p_pedido_id) || jsonb_build_object('items', p_items, 'motivo', p_motivo),
          auth.uid());
end;
$$;

-- ---------------------------------------------------------------------
-- Mesas y pedidos del salón
-- ---------------------------------------------------------------------
create or replace function public.abrir_pedido(
  p_mesa_id bigint,
  p_personas integer default null,
  p_referencia text default null,
  p_cliente_nombre text default null
)
returns bigint
language plpgsql security definer
set search_path = public
as $$
declare
  v_mesa public.mesas;
  v_id bigint;
  v_canal public.canal_pedido;
begin
  if not public.es_staff() then
    raise exception 'No autorizado';
  end if;

  select * into v_mesa from public.mesas where id = p_mesa_id and activo;
  if not found then
    raise exception 'Mesa no encontrada';
  end if;

  v_canal := case v_mesa.tipo
    when 'mesa' then 'mesa'::public.canal_pedido
    when 'rappi' then 'rappi'::public.canal_pedido
    when 'didi' then 'didi'::public.canal_pedido
    else 'llevar'::public.canal_pedido
  end;

  if v_mesa.tipo = 'mesa' then
    select id into v_id from public.pedidos
    where mesa_id = p_mesa_id and canal = 'mesa' and estado in ('abierto', 'listo');
    if found then
      return v_id;
    end if;
  end if;

  insert into public.pedidos
    (canal, estado, tipo_entrega, mesa_id, mesero_id, personas, referencia_externa, cliente_nombre, creado_por)
  values
    (v_canal, 'abierto',
     case when v_mesa.tipo = 'mesa' then 'mesa'::public.tipo_entrega else 'recoger'::public.tipo_entrega end,
     p_mesa_id, auth.uid(), p_personas, nullif(trim(p_referencia), ''), nullif(trim(p_cliente_nombre), ''), auth.uid())
  returning id into v_id;

  perform public._auditar('abrir_pedido', v_id, jsonb_build_object('mesa', v_mesa.nombre, 'canal', v_canal));
  return v_id;
end;
$$;

create or replace function public.enviar_a_cocina(p_pedido_id bigint, p_items jsonb)
returns bigint
language plpgsql security definer
set search_path = public
as $$
declare
  v_pedido public.pedidos;
  v_comanda_id bigint;
  v_detalle jsonb;
begin
  if not public.es_staff() then
    raise exception 'No autorizado';
  end if;

  select * into v_pedido from public.pedidos where id = p_pedido_id for update;
  if not found then
    raise exception 'Pedido no encontrado';
  end if;
  if v_pedido.estado not in ('abierto', 'listo') then
    raise exception 'Este pedido no está abierto';
  end if;

  insert into public.comandas (pedido_id, tipo, detalle, creada_por)
  values (p_pedido_id, 'comanda', '{}', auth.uid())
  returning id into v_comanda_id;

  v_detalle := public._insertar_items(p_pedido_id, p_items, v_comanda_id);

  update public.comandas
  set detalle = public._encabezado_comanda(p_pedido_id) || jsonb_build_object('items', v_detalle)
  where id = v_comanda_id;

  if v_pedido.estado = 'listo' then
    update public.pedidos set estado = 'abierto' where id = p_pedido_id;
  end if;

  perform public._recalcular(p_pedido_id);
  perform public._auditar('enviar_cocina', p_pedido_id, jsonb_build_object('comanda_id', v_comanda_id, 'items', v_detalle));
  return v_comanda_id;
end;
$$;

create or replace function public.mover_pedido(p_pedido_id bigint, p_mesa_id bigint)
returns void
language plpgsql security definer
set search_path = public
as $$
declare
  v_pedido public.pedidos;
  v_mesa public.mesas;
  v_origen text;
begin
  if not public.es_staff() then
    raise exception 'No autorizado';
  end if;
  select * into v_pedido from public.pedidos where id = p_pedido_id for update;
  if v_pedido.canal <> 'mesa' or v_pedido.estado not in ('abierto', 'listo') then
    raise exception 'Solo se pueden mover cuentas abiertas de mesa';
  end if;
  select * into v_mesa from public.mesas where id = p_mesa_id and activo and tipo = 'mesa';
  if not found then
    raise exception 'Mesa destino no válida';
  end if;
  if exists (select 1 from public.pedidos where mesa_id = p_mesa_id and canal = 'mesa' and estado in ('abierto', 'listo')) then
    raise exception 'La mesa destino ya tiene una cuenta abierta';
  end if;
  select nombre into v_origen from public.mesas where id = v_pedido.mesa_id;
  update public.pedidos set mesa_id = p_mesa_id where id = p_pedido_id;
  perform public._auditar('mover_mesa', p_pedido_id, jsonb_build_object('desde', v_origen, 'hacia', v_mesa.nombre));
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

create or replace function public.marcar_comanda_impresa(p_comanda_id bigint)
returns void
language plpgsql security definer
set search_path = public
as $$
begin
  if not public.es_staff() then
    raise exception 'No autorizado';
  end if;
  update public.comandas set impresa_at = now(), impresa_por = auth.uid()
  where id = p_comanda_id and impresa_at is null;
end;
$$;

create or replace function public.registrar_reimpresion(p_comanda_id bigint)
returns void
language plpgsql security definer
set search_path = public
as $$
declare
  v_pedido_id bigint;
begin
  if not public.es_staff() then
    raise exception 'No autorizado';
  end if;
  select pedido_id into v_pedido_id from public.comandas where id = p_comanda_id;
  perform public._auditar('reimprimir_comanda', v_pedido_id, jsonb_build_object('comanda_id', p_comanda_id));
end;
$$;

-- ---------------------------------------------------------------------
-- Anulaciones y descuentos con aprobación
-- Meseros y cajeros solicitan. Un admin o el dueño aprueba.
-- Lo que pide un admin o el dueño se aplica de una vez, pero queda en
-- la auditoría igual.
-- ---------------------------------------------------------------------
create or replace function public._aplicar_solicitud(p_id bigint, p_aprobar boolean, p_nota text)
returns void
language plpgsql security definer
set search_path = public
as $$
declare
  v_s public.solicitudes;
  v_item public.pedido_items;
  v_items_cocina jsonb;
begin
  select * into v_s from public.solicitudes where id = p_id for update;
  if not found then
    raise exception 'Solicitud no encontrada';
  end if;
  if v_s.estado <> 'pendiente' then
    raise exception 'Esta solicitud ya fue resuelta';
  end if;

  update public.solicitudes
  set estado = case when p_aprobar then 'aprobada'::public.estado_solicitud else 'rechazada'::public.estado_solicitud end,
      resuelto_por = auth.uid(),
      resuelto_at = now(),
      nota_resolucion = nullif(trim(coalesce(p_nota, '')), '')
  where id = p_id;

  if v_s.tipo = 'anular_item' then
    select * into v_item from public.pedido_items where id = v_s.item_id for update;
    if p_aprobar then
      if v_s.cantidad < v_item.cantidad then
        update public.pedido_items
        set cantidad = cantidad - v_s.cantidad, estado = 'activo'
        where id = v_item.id;
        insert into public.pedido_items
          (pedido_id, producto_id, comanda_id, nombre, variante, precio_unitario, precio_original, cantidad, notas,
           estado, creado_por, created_at, anulado_por, anulado_at, motivo_anulacion)
        values
          (v_item.pedido_id, v_item.producto_id, v_item.comanda_id, v_item.nombre, v_item.variante, v_item.precio_unitario,
           v_item.precio_original, v_s.cantidad, v_item.notas, 'anulado', v_item.creado_por, v_item.created_at,
           auth.uid(), now(), v_s.motivo);
      else
        update public.pedido_items
        set estado = 'anulado', anulado_por = auth.uid(), anulado_at = now(), motivo_anulacion = v_s.motivo
        where id = v_item.id;
      end if;
      if v_item.comanda_id is not null then
        perform public._comanda_anulacion(v_s.pedido_id, jsonb_build_array(jsonb_build_object(
          'nombre', v_item.nombre, 'variante', v_item.variante, 'cantidad', v_s.cantidad, 'notas', v_item.notas)), v_s.motivo);
      end if;
    else
      update public.pedido_items set estado = 'activo' where id = v_item.id and estado = 'anulacion_pendiente';
    end if;

  elsif v_s.tipo = 'anular_pedido' then
    if p_aprobar then
      select coalesce(jsonb_agg(jsonb_build_object('nombre', nombre, 'variante', variante, 'cantidad', cantidad, 'notas', notas)), '[]')
      into v_items_cocina
      from public.pedido_items
      where pedido_id = v_s.pedido_id and estado <> 'anulado' and comanda_id is not null;

      update public.pedido_items
      set estado = 'anulado', anulado_por = auth.uid(), anulado_at = now(), motivo_anulacion = v_s.motivo
      where pedido_id = v_s.pedido_id and estado <> 'anulado';

      update public.pedidos
      set estado = 'anulado', anulado_at = now(), motivo_anulacion = v_s.motivo
      where id = v_s.pedido_id;

      update public.solicitudes
      set estado = 'rechazada', resuelto_por = auth.uid(), resuelto_at = now(), nota_resolucion = 'El pedido completo fue anulado'
      where pedido_id = v_s.pedido_id and estado = 'pendiente' and id <> p_id;

      perform public._comanda_anulacion(v_s.pedido_id, v_items_cocina, v_s.motivo);
    end if;

  elsif v_s.tipo = 'descuento' then
    if p_aprobar then
      update public.pedidos set descuento = v_s.monto, descuento_motivo = v_s.motivo where id = v_s.pedido_id;
    end if;
  end if;

  perform public._recalcular(v_s.pedido_id);
  perform public._auditar(
    case when p_aprobar then 'aprobar_solicitud' else 'rechazar_solicitud' end,
    v_s.pedido_id,
    jsonb_build_object('solicitud_id', p_id, 'tipo', v_s.tipo, 'motivo', v_s.motivo, 'cantidad', v_s.cantidad,
                       'monto', v_s.monto, 'nota', p_nota)
  );
end;
$$;

create or replace function public.solicitar_anulacion_item(p_item_id bigint, p_motivo text, p_cantidad integer default null)
returns bigint
language plpgsql security definer
set search_path = public
as $$
declare
  v_item public.pedido_items;
  v_pedido public.pedidos;
  v_cant integer;
  v_id bigint;
begin
  if not public.es_staff() then
    raise exception 'No autorizado';
  end if;
  if length(trim(coalesce(p_motivo, ''))) < 3 then
    raise exception 'Escribe el motivo de la anulación';
  end if;

  select * into v_item from public.pedido_items where id = p_item_id for update;
  if not found then
    raise exception 'Producto no encontrado';
  end if;
  if v_item.estado <> 'activo' then
    raise exception 'Este producto ya tiene una anulación en curso o está anulado';
  end if;
  select * into v_pedido from public.pedidos where id = v_item.pedido_id;
  if v_pedido.pagado or v_pedido.estado in ('cerrado', 'anulado', 'rechazado') then
    raise exception 'El pedido ya está cerrado';
  end if;

  v_cant := coalesce(p_cantidad, v_item.cantidad);
  if v_cant < 1 or v_cant > v_item.cantidad then
    raise exception 'Cantidad a anular inválida';
  end if;

  insert into public.solicitudes (tipo, pedido_id, item_id, cantidad, motivo, solicitado_por)
  values ('anular_item', v_item.pedido_id, p_item_id, v_cant, trim(p_motivo), auth.uid())
  returning id into v_id;

  update public.pedido_items set estado = 'anulacion_pendiente' where id = p_item_id;

  perform public._auditar('solicitar_anulacion_item', v_item.pedido_id, jsonb_build_object(
    'solicitud_id', v_id, 'producto', v_item.nombre, 'variante', v_item.variante, 'cantidad', v_cant,
    'valor', v_item.precio_unitario * v_cant, 'motivo', trim(p_motivo), 'ya_en_cocina', v_item.comanda_id is not null));

  if public.es_admin() then
    perform public._aplicar_solicitud(v_id, true, 'Aplicada directamente por administrador');
  end if;
  return v_id;
end;
$$;

create or replace function public.solicitar_anulacion_pedido(p_pedido_id bigint, p_motivo text)
returns bigint
language plpgsql security definer
set search_path = public
as $$
declare
  v_pedido public.pedidos;
  v_id bigint;
begin
  if not public.es_staff() then
    raise exception 'No autorizado';
  end if;
  if length(trim(coalesce(p_motivo, ''))) < 3 then
    raise exception 'Escribe el motivo de la anulación';
  end if;

  select * into v_pedido from public.pedidos where id = p_pedido_id for update;
  if not found then
    raise exception 'Pedido no encontrado';
  end if;
  if v_pedido.pagado or v_pedido.estado in ('cerrado', 'anulado', 'rechazado') then
    raise exception 'El pedido ya está cerrado';
  end if;

  -- Una cuenta vacía se puede cerrar sin aprobación, no hay nada que robar
  if not exists (select 1 from public.pedido_items where pedido_id = p_pedido_id and estado <> 'anulado') then
    update public.pedidos set estado = 'anulado', anulado_at = now(), motivo_anulacion = trim(p_motivo)
    where id = p_pedido_id;
    perform public._auditar('anular_pedido_vacio', p_pedido_id, jsonb_build_object('motivo', trim(p_motivo)));
    return null;
  end if;

  if exists (select 1 from public.solicitudes where pedido_id = p_pedido_id and tipo = 'anular_pedido' and estado = 'pendiente') then
    raise exception 'Ya hay una solicitud de anulación pendiente para este pedido';
  end if;

  insert into public.solicitudes (tipo, pedido_id, motivo, monto, solicitado_por)
  values ('anular_pedido', p_pedido_id, trim(p_motivo), v_pedido.subtotal, auth.uid())
  returning id into v_id;

  perform public._auditar('solicitar_anulacion_pedido', p_pedido_id, jsonb_build_object(
    'solicitud_id', v_id, 'valor', v_pedido.subtotal, 'motivo', trim(p_motivo)));

  if public.es_admin() then
    perform public._aplicar_solicitud(v_id, true, 'Aplicada directamente por administrador');
  end if;
  return v_id;
end;
$$;

create or replace function public.solicitar_descuento(p_pedido_id bigint, p_monto integer, p_motivo text)
returns bigint
language plpgsql security definer
set search_path = public
as $$
declare
  v_pedido public.pedidos;
  v_id bigint;
begin
  if not public.es_staff() then
    raise exception 'No autorizado';
  end if;
  if length(trim(coalesce(p_motivo, ''))) < 3 then
    raise exception 'Escribe el motivo del descuento';
  end if;
  select * into v_pedido from public.pedidos where id = p_pedido_id for update;
  if v_pedido.pagado or v_pedido.estado in ('cerrado', 'anulado', 'rechazado') then
    raise exception 'El pedido ya está cerrado';
  end if;
  if p_monto is null or p_monto < 0 or p_monto > v_pedido.subtotal then
    raise exception 'El descuento debe estar entre 0 y el subtotal';
  end if;
  if exists (select 1 from public.solicitudes where pedido_id = p_pedido_id and tipo = 'descuento' and estado = 'pendiente') then
    raise exception 'Ya hay un descuento pendiente de aprobación';
  end if;

  insert into public.solicitudes (tipo, pedido_id, monto, motivo, solicitado_por)
  values ('descuento', p_pedido_id, p_monto, trim(p_motivo), auth.uid())
  returning id into v_id;

  perform public._auditar('solicitar_descuento', p_pedido_id, jsonb_build_object(
    'solicitud_id', v_id, 'monto', p_monto, 'motivo', trim(p_motivo)));

  if public.es_admin() then
    perform public._aplicar_solicitud(v_id, true, 'Aplicado directamente por administrador');
  end if;
  return v_id;
end;
$$;

create or replace function public.resolver_solicitud(p_id bigint, p_aprobar boolean, p_nota text default null)
returns void
language plpgsql security definer
set search_path = public
as $$
declare
  v_s public.solicitudes;
begin
  if not public.es_admin() then
    raise exception 'Solo un administrador o el dueño puede aprobar';
  end if;
  select * into v_s from public.solicitudes where id = p_id;
  if not found then
    raise exception 'Solicitud no encontrada';
  end if;
  if v_s.solicitado_por = auth.uid() and not public.es_dueno() then
    raise exception 'No puedes aprobar tu propia solicitud';
  end if;
  perform public._aplicar_solicitud(p_id, p_aprobar, p_nota);
end;
$$;

-- ---------------------------------------------------------------------
-- Caja y cobro
-- ---------------------------------------------------------------------
create or replace function public.abrir_caja(p_base integer)
returns bigint
language plpgsql security definer
set search_path = public
as $$
declare
  v_id bigint;
begin
  if not public.puede_cobrar() then
    raise exception 'No autorizado';
  end if;
  if exists (select 1 from public.cajas where estado = 'abierta') then
    raise exception 'Ya hay una caja abierta';
  end if;
  if p_base is null or p_base < 0 then
    raise exception 'Base inválida';
  end if;
  insert into public.cajas (abierta_por, base_inicial) values (auth.uid(), p_base) returning id into v_id;
  perform public._auditar('abrir_caja', null, jsonb_build_object('caja_id', v_id, 'base', p_base));
  return v_id;
end;
$$;

create or replace function public.cobrar_pedido(p_pedido_id bigint, p_propina integer, p_pagos jsonb)
returns void
language plpgsql security definer
set search_path = public
as $$
declare
  v_pedido public.pedidos;
  v_caja_id bigint;
  v_suma integer;
  v_pago record;
begin
  if not public.puede_cobrar() then
    raise exception 'Solo caja puede cobrar';
  end if;

  select id into v_caja_id from public.cajas where estado = 'abierta';
  if v_caja_id is null then
    raise exception 'Primero hay que abrir la caja';
  end if;

  select * into v_pedido from public.pedidos where id = p_pedido_id for update;
  if not found then
    raise exception 'Pedido no encontrado';
  end if;
  if v_pedido.pagado or v_pedido.estado not in ('abierto', 'listo', 'en_camino') then
    raise exception 'Este pedido no se puede cobrar';
  end if;
  if exists (select 1 from public.solicitudes where pedido_id = p_pedido_id and estado = 'pendiente') then
    raise exception 'Hay solicitudes pendientes de aprobación en este pedido';
  end if;
  if not exists (select 1 from public.pedido_items where pedido_id = p_pedido_id and estado = 'activo') then
    raise exception 'El pedido no tiene productos';
  end if;
  if p_propina is null or p_propina < 0 or p_propina > v_pedido.subtotal then
    raise exception 'Propina inválida';
  end if;

  update public.pedidos set propina = p_propina where id = p_pedido_id;
  perform public._recalcular(p_pedido_id);
  select * into v_pedido from public.pedidos where id = p_pedido_id;

  if p_pagos is null or jsonb_typeof(p_pagos) <> 'array' or jsonb_array_length(p_pagos) = 0 then
    raise exception 'Registra al menos un pago';
  end if;

  select coalesce(sum((x ->> 'monto')::integer), 0) into v_suma from jsonb_array_elements(p_pagos) x;
  if v_suma <> v_pedido.total then
    raise exception 'Los pagos suman % y el total es %', v_suma, v_pedido.total;
  end if;

  for v_pago in
    select * from jsonb_to_recordset(p_pagos) as x (metodo public.metodo_pago, monto integer, referencia text)
  loop
    if v_pago.monto is null or v_pago.monto <= 0 then
      raise exception 'Monto de pago inválido';
    end if;
    insert into public.pagos (pedido_id, caja_id, metodo, monto, referencia, recibido_por)
    values (p_pedido_id, v_caja_id, v_pago.metodo, v_pago.monto, nullif(trim(coalesce(v_pago.referencia, '')), ''), auth.uid());
  end loop;

  update public.pedidos
  set pagado = true, estado = 'cerrado', cerrado_at = now(), cerrado_por = auth.uid(), caja_id = v_caja_id
  where id = p_pedido_id;

  perform public._auditar('cobrar', p_pedido_id, jsonb_build_object(
    'total', v_pedido.total, 'propina', p_propina, 'pagos', p_pagos, 'caja_id', v_caja_id));
end;
$$;

create or replace function public.cerrar_caja(p_efectivo_contado integer, p_notas text default null)
returns jsonb
language plpgsql security definer
set search_path = public
as $$
declare
  v_caja public.cajas;
  v_resumen jsonb;
  v_esperado integer;
begin
  if not public.puede_cobrar() then
    raise exception 'No autorizado';
  end if;
  if p_efectivo_contado is null or p_efectivo_contado < 0 then
    raise exception 'Escribe el efectivo contado';
  end if;

  select * into v_caja from public.cajas where estado = 'abierta' for update;
  if not found then
    raise exception 'No hay una caja abierta';
  end if;

  select v_caja.base_inicial + coalesce(sum(monto), 0) into v_esperado
  from public.pagos where caja_id = v_caja.id and metodo = 'efectivo';

  select jsonb_build_object(
    'por_metodo', coalesce((
      select jsonb_object_agg(metodo, total) from (
        select metodo, sum(monto) as total from public.pagos where caja_id = v_caja.id group by metodo
      ) m), '{}'),
    'pedidos', (select count(*) from public.pedidos where caja_id = v_caja.id),
    'ventas', (select coalesce(sum(subtotal - descuento), 0) from public.pedidos where caja_id = v_caja.id),
    'domicilios', (select coalesce(sum(costo_domicilio), 0) from public.pedidos where caja_id = v_caja.id),
    'propinas', (select coalesce(sum(propina), 0) from public.pedidos where caja_id = v_caja.id),
    'descuentos', (select coalesce(sum(descuento), 0) from public.pedidos where caja_id = v_caja.id),
    'total_recaudado', (select coalesce(sum(monto), 0) from public.pagos where caja_id = v_caja.id),
    'propinas_por_mesero', coalesce((
      select jsonb_agg(jsonb_build_object('mesero', coalesce(pe.nombre, 'Sin mesero'), 'propina', t.propina, 'pedidos', t.pedidos))
      from (
        select mesero_id, sum(propina) as propina, count(*) as pedidos
        from public.pedidos where caja_id = v_caja.id group by mesero_id
      ) t left join public.perfiles pe on pe.id = t.mesero_id), '[]'),
    'items_anulados', (
      select count(*) from public.pedido_items where anulado_at between v_caja.abierta_at and now()),
    'valor_anulado', (
      select coalesce(sum(precio_unitario * cantidad), 0) from public.pedido_items where anulado_at between v_caja.abierta_at and now()),
    'pedidos_abiertos', (
      select count(*) from public.pedidos where estado in ('pendiente', 'abierto', 'listo', 'en_camino'))
  ) into v_resumen;

  update public.cajas
  set estado = 'cerrada',
      cerrada_por = auth.uid(),
      cerrada_at = now(),
      efectivo_esperado = v_esperado,
      efectivo_contado = p_efectivo_contado,
      diferencia = p_efectivo_contado - v_esperado,
      resumen = v_resumen,
      notas = nullif(trim(coalesce(p_notas, '')), '')
  where id = v_caja.id;

  perform public._auditar('cerrar_caja', null, jsonb_build_object(
    'caja_id', v_caja.id, 'esperado', v_esperado, 'contado', p_efectivo_contado,
    'diferencia', p_efectivo_contado - v_esperado));

  return (select to_jsonb(c) from public.cajas c where id = v_caja.id);
end;
$$;

-- ---------------------------------------------------------------------
-- Pedidos de la app del cliente
-- ---------------------------------------------------------------------
create or replace function public.crear_pedido_app(
  p_items jsonb,
  p_tipo_entrega public.tipo_entrega,
  p_nombre text,
  p_telefono text,
  p_metodo_pago public.metodo_pago,
  p_zona_id bigint default null,
  p_direccion text default null,
  p_referencia text default null,
  p_paga_con integer default null,
  p_notas text default null
)
returns bigint
language plpgsql security definer
set search_path = public
as $$
declare
  v_cfg public.configuracion;
  v_zona public.zonas_domicilio;
  v_id bigint;
  v_subtotal integer;
begin
  if auth.uid() is null then
    raise exception 'Inicia sesión para hacer tu pedido';
  end if;
  select * into v_cfg from public.configuracion where id = 1;
  if not v_cfg.app_abierta then
    raise exception '%', coalesce(v_cfg.mensaje_cerrado, 'No estamos recibiendo pedidos en este momento');
  end if;
  if length(trim(coalesce(p_nombre, ''))) < 2 or length(regexp_replace(coalesce(p_telefono, ''), '\D', '', 'g')) < 7 then
    raise exception 'Escribe tu nombre y un teléfono válido';
  end if;

  if p_tipo_entrega = 'domicilio' then
    if not v_cfg.domicilio_activo then
      raise exception 'Los domicilios no están disponibles en este momento';
    end if;
    select * into v_zona from public.zonas_domicilio where id = p_zona_id and activo;
    if not found then
      raise exception 'Elige una zona de entrega';
    end if;
    if length(trim(coalesce(p_direccion, ''))) < 5 then
      raise exception 'Escribe la dirección de entrega';
    end if;
  elsif p_tipo_entrega = 'recoger' then
    if not v_cfg.recoger_activo then
      raise exception 'Recoger en el restaurante no está disponible en este momento';
    end if;
  else
    raise exception 'Tipo de entrega inválido';
  end if;

  if p_metodo_pago = 'wompi' then
    if not v_cfg.wompi_activo then
      raise exception 'El pago en línea todavía no está disponible';
    end if;
  elsif p_metodo_pago in ('efectivo', 'tarjeta', 'transferencia', 'nequi') then
    if not v_cfg.contraentrega_activo then
      raise exception 'El pago contraentrega no está disponible';
    end if;
  else
    raise exception 'Método de pago inválido';
  end if;

  if (select count(*) from public.pedidos where cliente_id = auth.uid() and estado = 'pendiente') >= 3 then
    raise exception 'Ya tienes pedidos esperando confirmación';
  end if;

  insert into public.pedidos
    (canal, estado, tipo_entrega, cliente_id, cliente_nombre, cliente_telefono, direccion, referencia_direccion,
     zona_id, costo_domicilio, metodo_pago_previsto, paga_con, notas, creado_por)
  values
    ('app', 'pendiente', p_tipo_entrega, auth.uid(), trim(p_nombre), trim(p_telefono),
     case when p_tipo_entrega = 'domicilio' then trim(p_direccion) end,
     case when p_tipo_entrega = 'domicilio' then nullif(trim(coalesce(p_referencia, '')), '') end,
     case when p_tipo_entrega = 'domicilio' then v_zona.id end,
     case when p_tipo_entrega = 'domicilio' then v_zona.costo else 0 end,
     p_metodo_pago, p_paga_con, nullif(left(trim(coalesce(p_notas, '')), 500), ''), auth.uid())
  returning id into v_id;

  perform public._insertar_items(v_id, p_items, null);
  perform public._recalcular(v_id);

  select subtotal into v_subtotal from public.pedidos where id = v_id;
  if v_subtotal < v_cfg.pedido_minimo then
    raise exception 'El pedido mínimo es de $%', v_cfg.pedido_minimo;
  end if;

  update public.perfiles
  set telefono = coalesce(telefono, trim(p_telefono)),
      nombre = case when nombre = '' then trim(p_nombre) else nombre end
  where id = auth.uid();

  perform public._auditar('pedido_app', v_id, jsonb_build_object('tipo_entrega', p_tipo_entrega, 'subtotal', v_subtotal));
  return v_id;
end;
$$;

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
  if not public.es_staff() then
    raise exception 'No autorizado';
  end if;
  select * into v_pedido from public.pedidos where id = p_pedido_id for update;
  if v_pedido.estado <> 'pendiente' then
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

create or replace function public.rechazar_pedido_app(p_pedido_id bigint, p_motivo text)
returns void
language plpgsql security definer
set search_path = public
as $$
declare
  v_pedido public.pedidos;
begin
  if not public.puede_cobrar() then
    raise exception 'Solo caja o administración puede rechazar pedidos';
  end if;
  if length(trim(coalesce(p_motivo, ''))) < 3 then
    raise exception 'Escribe el motivo para el cliente';
  end if;
  select * into v_pedido from public.pedidos where id = p_pedido_id for update;
  if v_pedido.estado <> 'pendiente' then
    raise exception 'Este pedido ya fue atendido';
  end if;
  update public.pedido_items set estado = 'anulado', anulado_at = now(), anulado_por = auth.uid(), motivo_anulacion = trim(p_motivo)
  where pedido_id = p_pedido_id;
  update public.pedidos set estado = 'rechazado', anulado_at = now(), motivo_anulacion = trim(p_motivo) where id = p_pedido_id;
  perform public._recalcular(p_pedido_id);
  perform public._auditar('rechazar_pedido_app', p_pedido_id, jsonb_build_object('motivo', trim(p_motivo)));
end;
$$;

create or replace function public.cancelar_mi_pedido(p_pedido_id bigint)
returns void
language plpgsql security definer
set search_path = public
as $$
declare
  v_pedido public.pedidos;
begin
  select * into v_pedido from public.pedidos where id = p_pedido_id and cliente_id = auth.uid() for update;
  if not found then
    raise exception 'Pedido no encontrado';
  end if;
  if v_pedido.estado <> 'pendiente' then
    raise exception 'El restaurante ya está preparando tu pedido. Escríbenos por el chat.';
  end if;
  update public.pedido_items set estado = 'anulado', anulado_at = now(), motivo_anulacion = 'Cancelado por el cliente'
  where pedido_id = p_pedido_id;
  update public.pedidos set estado = 'anulado', anulado_at = now(), motivo_anulacion = 'Cancelado por el cliente'
  where id = p_pedido_id;
  perform public._recalcular(p_pedido_id);
  perform public._auditar('cliente_cancela', p_pedido_id, '{}');
end;
$$;

create or replace function public.marcar_mensajes_leidos(p_pedido_id bigint)
returns void
language plpgsql security definer
set search_path = public
as $$
begin
  if public.es_staff() then
    update public.mensajes set leido_at = now()
    where pedido_id = p_pedido_id and de_cliente and leido_at is null;
  elsif exists (select 1 from public.pedidos where id = p_pedido_id and cliente_id = auth.uid()) then
    update public.mensajes set leido_at = now()
    where pedido_id = p_pedido_id and not de_cliente and leido_at is null;
  end if;
end;
$$;

-- ---------------------------------------------------------------------
-- Personal (solo el dueño)
-- ---------------------------------------------------------------------
create or replace function public.actualizar_personal(p_id uuid, p_nombre text, p_rol public.rol_usuario, p_activo boolean)
returns void
language plpgsql security definer
set search_path = public
as $$
declare
  v_antes public.perfiles;
begin
  if not public.es_dueno() then
    raise exception 'Solo el dueño puede cambiar al personal';
  end if;
  if p_id = auth.uid() and (p_rol <> 'dueno' or not p_activo) then
    raise exception 'No puedes quitarte el rol de dueño a ti mismo';
  end if;
  if p_rol = 'cliente' then
    raise exception 'Rol inválido para personal';
  end if;
  select * into v_antes from public.perfiles where id = p_id;
  update public.perfiles set nombre = trim(p_nombre), rol = p_rol, activo = p_activo where id = p_id;
  perform public._auditar('actualizar_personal', null, jsonb_build_object(
    'usuario', v_antes.usuario, 'antes', jsonb_build_object('rol', v_antes.rol, 'activo', v_antes.activo, 'nombre', v_antes.nombre),
    'despues', jsonb_build_object('rol', p_rol, 'activo', p_activo, 'nombre', trim(p_nombre))));
end;
$$;

-- Cambios de precio y disponibilidad quedan en la auditoría
create or replace function public._auditar_producto_after()
returns trigger
language plpgsql security definer
set search_path = public
as $$
begin
  if auth.uid() is not null then
    if tg_op = 'INSERT' then
      perform public._auditar('crear_producto', null, jsonb_build_object('producto', new.nombre, 'precio', new.precio));
    elsif new.precio is distinct from old.precio or new.precio_medio is distinct from old.precio_medio then
      perform public._auditar('cambiar_precio', null, jsonb_build_object(
        'producto', new.nombre, 'antes', old.precio, 'despues', new.precio,
        'medio_antes', old.precio_medio, 'medio_despues', new.precio_medio));
    elsif new.activo is distinct from old.activo or new.agotado is distinct from old.agotado then
      perform public._auditar('disponibilidad_producto', null, jsonb_build_object(
        'producto', new.nombre, 'activo', new.activo, 'agotado', new.agotado));
    end if;
  end if;
  return null;
end;
$$;
create or replace function public._tocar_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

create trigger productos_updated_at before update on public.productos
for each row execute function public._tocar_updated_at();
create trigger productos_auditoria after insert or update on public.productos
for each row execute function public._auditar_producto_after();

-- ---------------------------------------------------------------------
-- Permisos de ejecución
-- ---------------------------------------------------------------------
revoke execute on all functions in schema public from public, anon;
grant execute on function public.promociones_vigentes(public.canal_pedido) to anon, authenticated;
grant execute on function public.mi_rol(), public.es_staff(), public.puede_cobrar(), public.es_admin(), public.es_dueno() to anon;
grant execute on function
  public.mi_rol(), public.es_staff(), public.puede_cobrar(), public.es_admin(), public.es_dueno(),
  public.abrir_pedido(bigint, integer, text, text),
  public.enviar_a_cocina(bigint, jsonb),
  public.mover_pedido(bigint, bigint),
  public.actualizar_estado_pedido(bigint, public.estado_pedido),
  public.marcar_comanda_impresa(bigint),
  public.registrar_reimpresion(bigint),
  public.solicitar_anulacion_item(bigint, text, integer),
  public.solicitar_anulacion_pedido(bigint, text),
  public.solicitar_descuento(bigint, integer, text),
  public.resolver_solicitud(bigint, boolean, text),
  public.abrir_caja(integer),
  public.cobrar_pedido(bigint, integer, jsonb),
  public.cerrar_caja(integer, text),
  public.crear_pedido_app(jsonb, public.tipo_entrega, text, text, public.metodo_pago, bigint, text, text, integer, text),
  public.aceptar_pedido_app(bigint),
  public.rechazar_pedido_app(bigint, text),
  public.cancelar_mi_pedido(bigint),
  public.marcar_mensajes_leidos(bigint),
  public.actualizar_personal(uuid, text, public.rol_usuario, boolean)
to authenticated;
-- Las funciones internas que empiezan con guion bajo no se pueden llamar desde la API
revoke execute on function
  public._auditar(text, bigint, jsonb),
  public._recalcular(bigint),
  public._insertar_items(bigint, jsonb, bigint),
  public._comanda_anulacion(bigint, jsonb, text),
  public._aplicar_solicitud(bigint, boolean, text),
  public._encabezado_comanda(bigint),
  public._porcentaje_promo(bigint, bigint, public.canal_pedido)
from authenticated;
