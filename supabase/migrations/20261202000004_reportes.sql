-- =====================================================================
-- IKIGAI · Reportes para el dueño y el POS
-- Un solo llamado devuelve todos los indicadores de un rango de fechas.
-- Las ventas cuentan por la fecha en que se cobró el pedido.
-- =====================================================================

create or replace function public.reporte(p_desde timestamptz, p_hasta timestamptz)
returns jsonb
language plpgsql stable security definer
set search_path = public
as $$
declare
  v_imp numeric;
  v_res jsonb;
begin
  if not public.puede_cobrar() then
    raise exception 'No autorizado';
  end if;

  select impuesto_consumo into v_imp from public.configuracion where id = 1;

  with base as (
    select p.*,
           (p.subtotal - p.descuento) as venta,
           p.cerrado_at at time zone 'America/Bogota' as local_at
    from public.pedidos p
    where p.estado = 'cerrado' and p.cerrado_at >= p_desde and p.cerrado_at < p_hasta
  ),
  items as (
    select i.*, pr.categoria_id
    from public.pedido_items i
    join base b on b.id = i.pedido_id
    left join public.productos pr on pr.id = i.producto_id
    where i.estado = 'activo'
  ),
  anulados as (
    select i.*, p.canal, m.nombre as mesa, p.mesero_id
    from public.pedido_items i
    join public.pedidos p on p.id = i.pedido_id
    left join public.mesas m on m.id = p.mesa_id
    where i.estado = 'anulado' and i.anulado_at >= p_desde and i.anulado_at < p_hasta
      and p.estado <> 'rechazado' and coalesce(i.motivo_anulacion, '') <> 'Cancelado por el cliente'
  )
  select jsonb_build_object(
    'desde', p_desde,
    'hasta', p_hasta,
    'resumen', (
      select jsonb_build_object(
        'pedidos', count(*),
        'ventas', coalesce(sum(venta), 0),
        'impuesto_consumo', coalesce(round(sum(venta) - sum(venta) / (1 + v_imp / 100.0)), 0),
        'ventas_sin_impuesto', coalesce(round(sum(venta) / (1 + v_imp / 100.0)), 0),
        'propinas', coalesce(sum(propina), 0),
        'domicilios', coalesce(sum(costo_domicilio), 0),
        'descuentos', coalesce(sum(descuento), 0),
        'total_recaudado', coalesce(sum(total), 0),
        'ticket_promedio', coalesce(round(avg(venta)), 0),
        'personas', coalesce(sum(personas), 0),
        'promedio_por_persona', case when coalesce(sum(personas), 0) > 0
          then round(sum(venta) filter (where personas > 0) / sum(personas)) else null end,
        'minutos_promedio_mesa', round(avg(extract(epoch from (cerrado_at - created_at)) / 60) filter (where canal = 'mesa')),
        'minutos_promedio_aceptar_app', round(avg(extract(epoch from (aceptado_at - created_at)) / 60) filter (where canal = 'app')),
        'minutos_promedio_entrega_app', round(avg(extract(epoch from (cerrado_at - created_at)) / 60) filter (where canal = 'app'))
      ) from base
    ),
    'por_dia', coalesce((
      select jsonb_agg(d order by d ->> 'fecha') from (
        select jsonb_build_object('fecha', local_at::date, 'pedidos', count(*), 'ventas', sum(venta), 'propinas', sum(propina)) d
        from base group by local_at::date
      ) x), '[]'),
    'por_hora', coalesce((
      select jsonb_agg(d order by (d ->> 'hora')::int) from (
        select jsonb_build_object('hora', extract(hour from local_at)::int, 'pedidos', count(*), 'ventas', sum(venta)) d
        from base group by extract(hour from local_at)::int
      ) x), '[]'),
    'por_dia_semana', coalesce((
      select jsonb_agg(d order by (d ->> 'dia')::int) from (
        select jsonb_build_object('dia', extract(isodow from local_at)::int, 'pedidos', count(*), 'ventas', sum(venta)) d
        from base group by extract(isodow from local_at)::int
      ) x), '[]'),
    'por_canal', coalesce((
      select jsonb_agg(d order by (d ->> 'ventas')::numeric desc) from (
        select jsonb_build_object('canal', canal, 'pedidos', count(*), 'ventas', sum(venta), 'ticket_promedio', round(avg(venta))) d
        from base group by canal
      ) x), '[]'),
    'por_metodo', coalesce((
      select jsonb_agg(d order by (d ->> 'monto')::numeric desc) from (
        select jsonb_build_object('metodo', pg.metodo, 'pagos', count(*), 'monto', sum(pg.monto)) d
        from public.pagos pg join base b on b.id = pg.pedido_id group by pg.metodo
      ) x), '[]'),
    'por_mesero', coalesce((
      select jsonb_agg(d order by (d ->> 'ventas')::numeric desc) from (
        select jsonb_build_object(
          'mesero', coalesce(pe.nombre, 'Sin asignar'),
          'pedidos', count(*),
          'ventas', sum(b.venta),
          'propinas', sum(b.propina),
          'ticket_promedio', round(avg(b.venta))
        ) d
        from base b left join public.perfiles pe on pe.id = b.mesero_id
        group by pe.nombre
      ) x), '[]'),
    'por_mesa', coalesce((
      select jsonb_agg(d order by (d ->> 'ventas')::numeric desc) from (
        select jsonb_build_object(
          'mesa', m.nombre, 'pedidos', count(*), 'ventas', sum(b.venta),
          'minutos_promedio', round(avg(extract(epoch from (b.cerrado_at - b.created_at)) / 60))
        ) d
        from base b join public.mesas m on m.id = b.mesa_id
        where b.canal = 'mesa'
        group by m.nombre
      ) x), '[]'),
    'productos', coalesce((
      select jsonb_agg(d order by (d ->> 'ventas')::numeric desc) from (
        select jsonb_build_object(
          'producto', i.nombre,
          'variante', i.variante,
          'categoria', c.nombre,
          'cantidad', sum(i.cantidad),
          'ventas', sum(i.precio_unitario * i.cantidad)
        ) d
        from items i left join public.categorias c on c.id = i.categoria_id
        group by i.nombre, i.variante, c.nombre
      ) x), '[]'),
    'por_categoria', coalesce((
      select jsonb_agg(d order by (d ->> 'ventas')::numeric desc) from (
        select jsonb_build_object('categoria', coalesce(c.nombre, 'Sin categoría'), 'cantidad', sum(i.cantidad), 'ventas', sum(i.precio_unitario * i.cantidad)) d
        from items i left join public.categorias c on c.id = i.categoria_id
        group by c.nombre
      ) x), '[]'),
    'anulaciones', coalesce((
      select jsonb_agg(d order by d ->> 'fecha' desc) from (
        select jsonb_build_object(
          'fecha', a.anulado_at,
          'pedido_id', a.pedido_id,
          'canal', a.canal,
          'mesa', a.mesa,
          'producto', a.nombre,
          'variante', a.variante,
          'cantidad', a.cantidad,
          'valor', a.precio_unitario * a.cantidad,
          'motivo', a.motivo_anulacion,
          'ya_en_cocina', a.comanda_id is not null,
          'mesero', pm.nombre,
          'aprobado_por', pa.nombre
        ) d
        from anulados a
        left join public.perfiles pm on pm.id = a.mesero_id
        left join public.perfiles pa on pa.id = a.anulado_por
      ) x), '[]'),
    'solicitudes_por_usuario', coalesce((
      select jsonb_agg(d order by (d ->> 'total')::int desc) from (
        select jsonb_build_object(
          'usuario', pe.nombre,
          'total', count(*),
          'aprobadas', count(*) filter (where s.estado = 'aprobada'),
          'rechazadas', count(*) filter (where s.estado = 'rechazada'),
          'pendientes', count(*) filter (where s.estado = 'pendiente'),
          'anulaciones', count(*) filter (where s.tipo in ('anular_item', 'anular_pedido')),
          'descuentos', count(*) filter (where s.tipo = 'descuento')
        ) d
        from public.solicitudes s join public.perfiles pe on pe.id = s.solicitado_por
        where s.created_at >= p_desde and s.created_at < p_hasta
        group by pe.nombre
      ) x), '[]'),
    'descuentos', coalesce((
      select jsonb_agg(jsonb_build_object('pedido_id', id, 'fecha', cerrado_at, 'monto', descuento, 'motivo', descuento_motivo) order by cerrado_at desc)
      from base where descuento > 0), '[]'),
    'cajas', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', c.id, 'abierta_at', c.abierta_at, 'cerrada_at', c.cerrada_at,
        'abierta_por', pa.nombre, 'cerrada_por', pc.nombre,
        'base', c.base_inicial, 'esperado', c.efectivo_esperado, 'contado', c.efectivo_contado,
        'diferencia', c.diferencia, 'resumen', c.resumen, 'notas', c.notas
      ) order by c.abierta_at desc)
      from public.cajas c
      left join public.perfiles pa on pa.id = c.abierta_por
      left join public.perfiles pc on pc.id = c.cerrada_por
      where c.abierta_at >= p_desde and c.abierta_at < p_hasta), '[]'),
    'clientes_app', coalesce((
      select jsonb_agg(d order by (d ->> 'ventas')::numeric desc) from (
        select jsonb_build_object('cliente', max(cliente_nombre), 'telefono', max(cliente_telefono), 'pedidos', count(*), 'ventas', sum(venta)) d
        from base where canal = 'app' and cliente_id is not null
        group by cliente_id
        order by sum(venta) desc
        limit 50
      ) x), '[]'),
    'pedidos_app_perdidos', (
      select jsonb_build_object(
        'rechazados', count(*) filter (where estado = 'rechazado'),
        'cancelados_cliente', count(*) filter (where estado = 'anulado' and canal = 'app'),
        'valor', coalesce(sum(subtotal) filter (where estado in ('rechazado', 'anulado')), 0)
      )
      from public.pedidos
      where canal = 'app' and created_at >= p_desde and created_at < p_hasta
    )
  ) into v_res;

  return v_res;
end;
$$;

-- Indicadores en vivo para el tablero del dueño
create or replace function public.en_vivo()
returns jsonb
language sql stable security definer
set search_path = public
as $$
  select case when not public.es_admin() then null else jsonb_build_object(
    'mesas_ocupadas', (select count(*) from public.pedidos where canal = 'mesa' and estado in ('abierto', 'listo')),
    'mesas_total', (select count(*) from public.mesas where tipo = 'mesa' and activo),
    'pedidos_abiertos', (select count(*) from public.pedidos where estado in ('abierto', 'listo', 'en_camino')),
    'pedidos_app_pendientes', (select count(*) from public.pedidos where estado = 'pendiente'),
    'valor_en_mesas', (select coalesce(sum(subtotal - descuento), 0) from public.pedidos where estado in ('abierto', 'listo', 'en_camino')),
    'solicitudes_pendientes', (select count(*) from public.solicitudes where estado = 'pendiente'),
    'caja', (
      select jsonb_build_object('id', c.id, 'abierta_at', c.abierta_at, 'base', c.base_inicial, 'abierta_por', pe.nombre,
        'efectivo', c.base_inicial + coalesce((select sum(monto) from public.pagos where caja_id = c.id and metodo = 'efectivo'), 0),
        'recaudado', coalesce((select sum(monto) from public.pagos where caja_id = c.id), 0))
      from public.cajas c left join public.perfiles pe on pe.id = c.abierta_por
      where c.estado = 'abierta'
    )
  ) end
$$;

revoke execute on function public.reporte(timestamptz, timestamptz), public.en_vivo() from public, anon;
grant execute on function public.reporte(timestamptz, timestamptz), public.en_vivo() to authenticated;
