-- =====================================================================
-- IKIGAI · Envío de documentos electrónicos
-- Solo el servidor con la llave de servicio usa estas funciones. Toman
-- los pendientes sin que dos envíos choquen, arman los datos de cada
-- documento y guardan la respuesta del proveedor tecnológico
-- =====================================================================

-- Marca hasta p_limite pendientes como enviados y devuelve sus id.
-- skip locked evita que dos procesos manden el mismo documento
create or replace function public._tomar_pendientes_dian(p_limite integer default 20)
returns setof bigint
language plpgsql security definer
set search_path = public
as $$
begin
  return query
  update public.documentos_electronicos d
  set estado = 'enviado', intentos = d.intentos + 1, updated_at = now()
  where d.id in (
    select id from public.documentos_electronicos
    where estado = 'pendiente'
       -- Un envío que se quedó a medias se vuelve a tomar después de 10 minutos
       or (estado = 'enviado' and updated_at < now() - interval '10 minutes' and intentos < 5)
    order by id
    limit greatest(1, least(coalesce(p_limite, 20), 100))
    for update skip locked
  )
  returning d.id;
end;
$$;

-- Todo lo que el proveedor necesita para armar el documento
create or replace function public._documento_dian(p_id bigint)
returns jsonb
language plpgsql stable security definer
set search_path = public
as $$
declare
  v_doc public.documentos_electronicos;
  v_ped public.pedidos;
  v_fact jsonb;
  v_fe jsonb;
  v_devolucion jsonb;
begin
  select * into v_doc from public.documentos_electronicos where id = p_id;
  if not found then
    raise exception 'Documento no encontrado';
  end if;
  select * into v_ped from public.pedidos where id = v_doc.pedido_id;
  select valores into v_fact from public.parametros where seccion = 'facturacion';
  select valores into v_fe from public.parametros where seccion = 'facturacion_electronica';
  select to_jsonb(d) into v_devolucion from public.devoluciones d where d.id = v_doc.devolucion_id;

  return jsonb_build_object(
    'documento', to_jsonb(v_doc),
    'pedido', to_jsonb(v_ped),
    'items', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', i.id, 'producto_id', i.producto_id, 'codigo', p.codigo, 'nombre', i.nombre, 'variante', i.variante,
        'cantidad', i.cantidad, 'precio_unitario', i.precio_unitario) order by i.id)
      from public.pedido_items i left join public.productos p on p.id = i.producto_id
      where i.pedido_id = v_doc.pedido_id and i.estado <> 'anulado'), '[]'::jsonb),
    'pagos', coalesce((
      select jsonb_agg(jsonb_build_object('metodo', pg.metodo, 'monto', pg.monto, 'codigo_dian', coalesce(f.codigo_dian, 'ZZZ')) order by pg.id)
      from public.pagos pg left join public.formas_pago f on f.codigo = pg.metodo::text
      where pg.pedido_id = v_doc.pedido_id), '[]'::jsonb),
    'adquirente', coalesce(
      (select to_jsonb(t) from public.terceros t where t.id = v_ped.tercero_id),
      (select to_jsonb(t) from public.terceros t where t.documento = '222222222222' limit 1)),
    'resolucion', (select to_jsonb(r) from public.resoluciones r where r.id = v_ped.resolucion_id),
    'impuesto', (select to_jsonb(im) from public.impuestos im where im.id = nullif(v_fact ->> 'impuesto_id', '')::bigint),
    'devolucion', v_devolucion,
    'referencia', case when v_doc.tipo = 'nota_credito' then (
      select jsonb_build_object('prefijo', d.prefijo, 'numero', d.numero, 'cufe', d.cufe, 'fecha', d.created_at)
      from public.documentos_electronicos d
      where d.pedido_id = v_doc.pedido_id and d.tipo <> 'nota_credito' order by d.id desc limit 1) end,
    'emisor', v_fact,
    'configuracion', v_fe
  );
end;
$$;

-- Guarda la respuesta del proveedor
create or replace function public._registrar_envio_dian(
  p_id bigint,
  p_estado text,
  p_cufe text,
  p_qr text,
  p_mensaje text,
  p_respuesta jsonb
)
returns void
language plpgsql security definer
set search_path = public
as $$
begin
  if p_estado not in ('aceptado', 'rechazado', 'error') then
    raise exception 'Estado no válido';
  end if;
  update public.documentos_electronicos
  set estado = p_estado, cufe = coalesce(p_cufe, cufe), qr = coalesce(p_qr, qr), mensaje = p_mensaje,
      respuesta = p_respuesta, updated_at = now()
  where id = p_id;
  insert into public.auditoria (actor_nombre, actor_rol, accion, pedido_id, detalle)
  select 'Envío automático', 'sistema', 'envio_dian', pedido_id, jsonb_build_object('documento_id', id, 'estado', p_estado, 'mensaje', p_mensaje)
  from public.documentos_electronicos where id = p_id;
end;
$$;

-- Reintentar también los que quedaron enviados sin respuesta
create or replace function public.reintentar_documento(p_id bigint)
returns void
language plpgsql security definer
set search_path = public
as $$
begin
  if not public.puede_cobrar() then
    raise exception 'No autorizado';
  end if;
  update public.documentos_electronicos set estado = 'pendiente', updated_at = now()
  where id = p_id and (estado in ('error', 'rechazado') or (estado = 'enviado' and updated_at < now() - interval '2 minutes'));
  if not found then
    raise exception 'Solo se reintentan documentos con error, rechazados o sin respuesta';
  end if;
  perform public._auditar('reintentar_documento', null, jsonb_build_object('documento_id', p_id));
end;
$$;

revoke execute on function public._tomar_pendientes_dian(integer), public._documento_dian(bigint),
  public._registrar_envio_dian(bigint, text, text, text, text, jsonb) from public, anon, authenticated;
grant execute on function public._tomar_pendientes_dian(integer), public._documento_dian(bigint),
  public._registrar_envio_dian(bigint, text, text, text, text, jsonb) to service_role;
