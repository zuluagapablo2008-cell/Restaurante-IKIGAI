-- =====================================================================
-- Ikigai Fusion Food · Siigo y los tres documentos de cada pedido
-- Cada pedido tiene comanda para cocina, prefactura para el cliente y
-- factura electrónica. La factura electrónica la hace Siigo, el
-- proveedor tecnológico, porque el sistema no habla directo con la DIAN.
--  * Domicilio: se cobra primero. Al cobrar se manda a cocina y salen
--    juntas la comanda y la prefactura. Si el cliente paga al recibir,
--    las dos salen al aceptarlo y la factura electrónica al cobrar.
--  * Mesa: la comanda sale al enviar a cocina. Al pagar sale la
--    prefactura y se hace la factura electrónica.
-- =====================================================================

create or replace function public._ajustar_funcion(p_nombre text, p_viejo text, p_nuevo text)
returns void
language plpgsql
set search_path = public
as $$
declare
  v_oid oid;
  v_def text;
begin
  select p.oid into strict v_oid
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.proname = p_nombre;
  v_def := pg_get_functiondef(v_oid);
  if position(p_viejo in v_def) = 0 then
    raise exception 'No se encontró el texto a cambiar en %', p_nombre;
  end if;
  execute replace(v_def, p_viejo, p_nuevo);
end;
$$;

-- ---------------------------------------------------------------------
-- Domicilio pagado antes de cocinar
-- El pedido de la app se puede cobrar desde que llega. Si estaba
-- pendiente, el mismo cobro lo acepta y lo manda a cocina. Queda pagado
-- pero sigue en el tablero hasta que se entrega
-- ---------------------------------------------------------------------
select public._ajustar_funcion('cobrar_pedido',
  $q$if v_pedido.pagado or v_pedido.estado not in ('abierto', 'listo', 'en_camino') then$q$,
  $q$if v_pedido.pagado or v_pedido.estado not in ('abierto', 'listo', 'en_camino')
     and not (v_pedido.estado = 'pendiente' and v_pedido.canal = 'app') then$q$);

select public._ajustar_funcion('cobrar_pedido',
  $q$set pagado = true, estado = 'cerrado', cerrado_at = now(), cerrado_por = auth.uid(), caja_id = v_caja_id,$q$,
  $q$set pagado = true,
      estado = case when canal = 'app' and estado in ('pendiente', 'abierto', 'listo') then estado else 'cerrado' end,
      cerrado_at = case when canal = 'app' and estado in ('pendiente', 'abierto', 'listo') then null else now() end,
      cerrado_por = case when canal = 'app' and estado in ('pendiente', 'abierto', 'listo') then null else auth.uid() end,
      caja_id = v_caja_id,$q$);

select public._ajustar_funcion('cobrar_pedido',
  $q$select count(*) into v_presentes from public.asistencias$q$,
  $q$if v_pedido.estado = 'pendiente' then
    perform public.aceptar_pedido_app(p_pedido_id);
  end if;

  select count(*) into v_presentes from public.asistencias$q$);

-- Entregar un domicilio que ya se pagó
create or replace function public.entregar_pedido(p_pedido_id bigint)
returns void
language plpgsql security definer
set search_path = public
as $$
declare
  v_pedido public.pedidos;
begin
  if not public.puede_cobrar() then
    raise exception 'Los domicilios los atiende caja';
  end if;
  select * into v_pedido from public.pedidos where id = p_pedido_id for update;
  if not found or not v_pedido.pagado or v_pedido.estado not in ('abierto', 'listo', 'en_camino') then
    raise exception 'Este pedido no está pagado o ya se entregó';
  end if;
  update public.pedidos set estado = 'cerrado', cerrado_at = now(), cerrado_por = auth.uid() where id = p_pedido_id;
  perform public._auditar('entregar_pedido', p_pedido_id, jsonb_build_object('de', v_pedido.estado));
end;
$$;
revoke execute on function public.entregar_pedido(bigint) from public, anon;
grant execute on function public.entregar_pedido(bigint) to authenticated;

-- ---------------------------------------------------------------------
-- Códigos de Siigo
-- Cada forma de pago y el impuesto tienen su ID en Siigo. Se ven en
-- Siigo Nube o con la API en payment-types y taxes
-- ---------------------------------------------------------------------
alter table public.formas_pago add column if not exists siigo_id integer;
alter table public.impuestos add column if not exists siigo_id integer;

update public.parametros
set valores = jsonb_build_object(
    'siigo_documento_id', null,
    'siigo_nota_credito_id', null,
    'siigo_vendedor_id', null,
    'siigo_centro_costo_id', null,
    'siigo_codigo_producto', 'IKIGAI-VENTA',
    'siigo_codigo_propina', '',
    'siigo_numeracion', 'siigo',
    'siigo_enviar_correo', true) || valores
where seccion = 'facturacion_electronica';

-- Lo que Siigo necesita de cada documento. Se agregan los ID de Siigo de
-- las formas de pago y el ID de la factura original para la nota crédito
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
      select jsonb_agg(jsonb_build_object('metodo', pg.metodo, 'monto', pg.monto, 'codigo_dian', coalesce(f.codigo_dian, 'ZZZ'),
        'siigo_id', f.siigo_id) order by pg.id)
      from public.pagos pg left join public.formas_pago f on f.codigo = pg.metodo::text
      where pg.pedido_id = v_doc.pedido_id), '[]'::jsonb),
    'adquirente', coalesce(
      (select to_jsonb(t) from public.terceros t where t.id = v_ped.tercero_id),
      (select to_jsonb(t) from public.terceros t where t.documento = '222222222222' limit 1)),
    'resolucion', (select to_jsonb(r) from public.resoluciones r where r.id = v_ped.resolucion_id),
    'impuesto', (select to_jsonb(im) from public.impuestos im where im.id = nullif(v_fact ->> 'impuesto_id', '')::bigint),
    'devolucion', v_devolucion,
    'referencia', case when v_doc.tipo = 'nota_credito' then (
      select jsonb_build_object('prefijo', d.prefijo, 'numero', d.numero, 'cufe', d.cufe, 'fecha', d.created_at,
        'siigo_id', d.respuesta ->> 'id')
      from public.documentos_electronicos d
      where d.pedido_id = v_doc.pedido_id and d.tipo <> 'nota_credito' order by d.id desc limit 1) end,
    'emisor', v_fact,
    'configuracion', v_fe
  );
end;
$$;

-- Guarda la respuesta. Siigo pone su propio número a la factura, así que
-- el documento queda con ese número. Enviado quiere decir que Siigo la
-- recibió y falta la DIAN: se vuelve a consultar sola a los 10 minutos
drop function if exists public._registrar_envio_dian(bigint, text, text, text, text, jsonb);
create or replace function public._registrar_envio_dian(
  p_id bigint,
  p_estado text,
  p_cufe text,
  p_qr text,
  p_mensaje text,
  p_respuesta jsonb,
  p_prefijo text default null,
  p_numero bigint default null
)
returns void
language plpgsql security definer
set search_path = public
as $$
begin
  if p_estado not in ('aceptado', 'rechazado', 'error', 'enviado') then
    raise exception 'Estado no válido';
  end if;
  update public.documentos_electronicos
  set estado = p_estado, cufe = coalesce(p_cufe, cufe), qr = coalesce(p_qr, qr), mensaje = p_mensaje,
      respuesta = coalesce(p_respuesta, respuesta),
      prefijo = case when p_numero is not null then coalesce(p_prefijo, prefijo) else prefijo end,
      numero = coalesce(p_numero, numero),
      updated_at = now()
  where id = p_id;
  insert into public.auditoria (actor_nombre, actor_rol, accion, pedido_id, detalle)
  select 'Envío automático', 'sistema', 'envio_dian', pedido_id, jsonb_build_object('documento_id', id, 'estado', p_estado, 'mensaje', p_mensaje)
  from public.documentos_electronicos where id = p_id;
end;
$$;
revoke execute on function public._registrar_envio_dian(bigint, text, text, text, text, jsonb, text, bigint) from public, anon, authenticated;
grant execute on function public._registrar_envio_dian(bigint, text, text, text, text, jsonb, text, bigint) to service_role;

-- ---------------------------------------------------------------------
-- Al pagar en mesa la prefactura sale sola
-- ---------------------------------------------------------------------
update public.parametros
set valores = valores || jsonb_build_object('imprimir_al_cobrar', true)
where seccion = 'facturacion';

drop function public._ajustar_funcion(text, text, text);
