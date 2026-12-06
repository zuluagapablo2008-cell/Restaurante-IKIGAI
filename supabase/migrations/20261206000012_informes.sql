-- =====================================================================
-- IKIGAI · Informes de caja
-- Un solo punto de entrada: informe(tipo, desde, hasta, filtros)
-- devuelve las filas del informe. Los nombres de columnas y totales se
-- definen en src/lib/informes.ts. Las ventas cuentan por la fecha de
-- cobro. Los filtros posibles: categoria_id, metodo, canal, mesero_id,
-- tercero_id, tipo, top, orden
-- =====================================================================

create or replace function public._cobrados(p_desde timestamptz, p_hasta timestamptz)
returns setof public.pedidos
language sql stable security definer
set search_path = public
as $$
  select * from public.pedidos where estado = 'cerrado' and cerrado_at >= p_desde and cerrado_at < p_hasta
$$;

create or replace function public.informe(p_tipo text, p_desde timestamptz, p_hasta timestamptz, p_filtros jsonb default '{}')
returns jsonb
language plpgsql stable security definer
set search_path = public
as $$
declare
  f jsonb := coalesce(p_filtros, '{}');
  v_imp numeric;
  v_top integer := nullif(f ->> 'top', '')::integer;
  v_desc boolean := coalesce(f ->> 'orden', 'mayor') <> 'menor';
  v_cat bigint := nullif(f ->> 'categoria_id', '')::bigint;
  v_ter bigint := nullif(f ->> 'tercero_id', '')::bigint;
  v_mes uuid := nullif(f ->> 'mesero_id', '')::uuid;
  v_met text := nullif(f ->> 'metodo', '');
  v_can text := nullif(f ->> 'canal', '');
  v_tip text := nullif(f ->> 'tipo', '');
  v jsonb;
begin
  if not public.puede_cobrar() then
    raise exception 'No autorizado';
  end if;
  if p_tipo in ('perdidas_ganancias', 'utilidad_producto') and not public.es_admin() then
    raise exception 'Este informe es solo para administración';
  end if;
  select impuesto_consumo into v_imp from public.configuracion where id = 1;

  -- Estado de cuenta de cartera
  if p_tipo = 'cartera' then
    if v_ter is not null then
      with mov as (
        select p.cerrado_at as fecha, 'Factura ' || coalesce(p.factura_prefijo, '') || coalesce(p.factura_numero::text, p.id::text) as documento,
               'Consumo a crédito, orden ' || p.id as descripcion, pg.monto as cargo, 0 as abono
        from public.pagos pg join public.pedidos p on p.id = pg.pedido_id
        where p.tercero_id = v_ter and pg.metodo::text = 'credito' and p.estado = 'cerrado' and p.cerrado_at < p_hasta
        union all
        select m.created_at, 'Ingreso I-' || m.numero, coalesce(m.descripcion, 'Abono'), 0, m.valor
        from public.movimientos_caja m join public.conceptos_caja c on c.id = m.concepto_id
        where m.tercero_id = v_ter and c.sistema = 'abono_credito' and not m.anulado and m.created_at < p_hasta
      )
      select coalesce(jsonb_agg(jsonb_build_object('fecha', fecha, 'documento', documento, 'descripcion', descripcion,
        'cargo', cargo, 'abono', abono, 'saldo', saldo) order by fecha), '[]') into v
      from (select *, sum(cargo - abono) over (order by fecha rows unbounded preceding) as saldo from mov) x;
      return v;
    end if;
    select coalesce(jsonb_agg(x order by (x ->> 'saldo')::numeric desc), '[]') into v from (
      select jsonb_build_object('tercero', t.nombre, 'documento', t.documento, 'cupo', t.cupo_credito,
        'cargos', coalesce(c.cargos, 0), 'abonos', coalesce(a.abonos, 0),
        'saldo', coalesce(c.cargos, 0) - coalesce(a.abonos, 0), 'tercero_id', t.id) x
      from public.terceros t
      left join (select p.tercero_id, sum(pg.monto) as cargos from public.pagos pg join public.pedidos p on p.id = pg.pedido_id
                 where pg.metodo::text = 'credito' and p.estado = 'cerrado' and p.cerrado_at < p_hasta group by p.tercero_id) c on c.tercero_id = t.id
      left join (select m.tercero_id, sum(m.valor) as abonos from public.movimientos_caja m join public.conceptos_caja cc on cc.id = m.concepto_id
                 where cc.sistema = 'abono_credito' and not m.anulado and m.created_at < p_hasta group by m.tercero_id) a on a.tercero_id = t.id
      where c.cargos is not null or a.abonos is not null or t.cupo_credito > 0
    ) y;
    return v;
  end if;

  -- Cortes de crédito: saldo anterior, movimiento del periodo y saldo al corte
  if p_tipo = 'cortes_credito' then
    with cargos as (
      select p.tercero_id, pg.monto, p.cerrado_at as fecha from public.pagos pg join public.pedidos p on p.id = pg.pedido_id
      where pg.metodo::text = 'credito' and p.estado = 'cerrado' and p.cerrado_at < p_hasta
    ), abonos as (
      select m.tercero_id, m.valor as monto, m.created_at as fecha from public.movimientos_caja m join public.conceptos_caja c on c.id = m.concepto_id
      where c.sistema = 'abono_credito' and not m.anulado and m.created_at < p_hasta
    )
    select coalesce(jsonb_agg(x order by x ->> 'tercero'), '[]') into v from (
      select jsonb_build_object('tercero', t.nombre, 'documento', t.documento,
        'saldo_anterior', coalesce((select sum(monto) from cargos where tercero_id = t.id and fecha < p_desde), 0)
                        - coalesce((select sum(monto) from abonos where tercero_id = t.id and fecha < p_desde), 0),
        'cargos', coalesce((select sum(monto) from cargos where tercero_id = t.id and fecha >= p_desde), 0),
        'abonos', coalesce((select sum(monto) from abonos where tercero_id = t.id and fecha >= p_desde), 0),
        'saldo_corte', coalesce((select sum(monto) from cargos where tercero_id = t.id), 0)
                     - coalesce((select sum(monto) from abonos where tercero_id = t.id), 0)) x
      from public.terceros t
      where t.id in (select tercero_id from cargos union select tercero_id from abonos)
        and (v_ter is null or t.id = v_ter)
    ) y;
    return v;
  end if;

  -- Documentos de caja
  if p_tipo = 'documentos_caja' then
    select coalesce(jsonb_agg(jsonb_build_object(
      'numero', case when m.tipo = 'ingreso' then 'I-' else 'E-' end || m.numero,
      'fecha', m.created_at, 'tipo', initcap(m.tipo), 'concepto', c.nombre, 'tercero', t.nombre, 'orden', m.pedido_id,
      'forma_pago', fp.nombre, 'valor', m.valor, 'descripcion', m.descripcion, 'usuario', pe.nombre,
      'caja', m.caja_id, 'estado', case when m.anulado then 'Anulado: ' || coalesce(m.motivo_anulacion, '') else 'Vigente' end,
      'id', m.id) order by m.created_at), '[]') into v
    from public.movimientos_caja m
    join public.conceptos_caja c on c.id = m.concepto_id
    join public.formas_pago fp on fp.codigo = m.forma_pago
    left join public.terceros t on t.id = m.tercero_id
    left join public.perfiles pe on pe.id = m.creado_por
    where m.created_at >= p_desde and m.created_at < p_hasta
      and (v_tip is null or m.tipo = v_tip) and (v_ter is null or m.tercero_id = v_ter);
    return v;
  end if;

  -- Ingresos y egresos por concepto
  if p_tipo = 'ingresos_egresos' then
    select coalesce(jsonb_agg(x order by x ->> 'tipo' desc, (x ->> 'valor')::numeric desc), '[]') into v from (
      select jsonb_build_object('tipo', initcap(m.tipo), 'concepto', c.nombre, 'documentos', count(*), 'valor', sum(m.valor),
        'efectivo', sum(m.valor) filter (where m.forma_pago = 'efectivo'),
        'otros_medios', coalesce(sum(m.valor) filter (where m.forma_pago <> 'efectivo'), 0),
        'es_gasto', case when c.es_gasto then 'Sí' else 'No' end) x
      from public.movimientos_caja m join public.conceptos_caja c on c.id = m.concepto_id
      where not m.anulado and m.created_at >= p_desde and m.created_at < p_hasta
      group by m.tipo, c.nombre, c.es_gasto
    ) y;
    return v;
  end if;

  -- Productos de la carta
  if p_tipo = 'productos' then
    select coalesce(jsonb_agg(jsonb_build_object(
      'codigo', coalesce(p.codigo, p.id::text), 'categoria', c.nombre, 'grupo', coalesce(c.grupo, c.nombre), 'producto', p.nombre,
      'precio', p.precio, 'precio_medio', p.precio_medio, 'costo', p.costo,
      'margen', case when p.costo is not null and p.precio > 0 then round((p.precio - p.costo) * 100.0 / p.precio, 1) end,
      'estado', case when not p.activo then 'Inactivo' when p.agotado then 'Agotado' else 'Disponible' end,
      'en_app', case when p.en_app then 'Sí' else 'No' end) order by c.orden, p.orden, p.nombre), '[]') into v
    from public.productos p join public.categorias c on c.id = p.categoria_id
    where v_cat is null or p.categoria_id = v_cat;
    return v;
  end if;

  -- Lista de precios por canal
  if p_tipo = 'lista_precios' then
    select coalesce(jsonb_agg(jsonb_build_object(
      'producto', p.nombre, 'categoria', c.nombre, 'general', p.precio, 'medio', p.precio_medio,
      'rappi', public.precio_en_canal(p.id, 'rappi', false), 'didi', public.precio_en_canal(p.id, 'didi', false),
      'app', p.precio) order by c.orden, p.orden, p.nombre), '[]') into v
    from public.productos p join public.categorias c on c.id = p.categoria_id
    where p.activo and (v_cat is null or p.categoria_id = v_cat);
    return v;
  end if;

  -- Ventas por producto, utilidad, categoría y menú
  if p_tipo in ('ventas_producto', 'utilidad_producto', 'ventas_categoria', 'menus') then
    with items as (
      select i.*, pr.categoria_id, c.nombre as categoria, coalesce(c.grupo, c.nombre) as grupo,
             (pr.costo * case when i.variante like '1/2%' then 0.5 else 1 end) as costo_u
      from public._cobrados(p_desde, p_hasta) b
      join public.pedido_items i on i.pedido_id = b.id and i.estado = 'activo'
      left join public.productos pr on pr.id = i.producto_id
      left join public.categorias c on c.id = pr.categoria_id
      where (v_cat is null or pr.categoria_id = v_cat)
        and (v_can is null or b.canal::text = v_can)
        and (v_mes is null or b.mesero_id = v_mes)
    ), total as (select nullif(sum(precio_unitario * cantidad), 0) as t from items),
    agrupado as (
      select case p_tipo when 'ventas_categoria' then coalesce(categoria, 'Sin categoría')
                         when 'menus' then coalesce(grupo, 'Sin grupo')
                         else nombre end as clave,
             case when p_tipo in ('ventas_producto', 'utilidad_producto') then coalesce(variante, '') else '' end as variante,
             max(categoria) as categoria,
             sum(cantidad) as cantidad,
             sum(precio_unitario * cantidad) as ventas,
             sum(costo_u * cantidad) as costo,
             bool_or(costo_u is null) as sin_costo
      from items group by 1, 2
    ), ordenado as (
      select a.*, row_number() over (order by case when v_desc then -a.ventas else a.ventas end) as puesto from agrupado a
    )
    select coalesce(jsonb_agg(jsonb_build_object(
      'puesto', puesto,
      'producto', clave, 'categoria', case when p_tipo in ('ventas_categoria', 'menus') then clave else categoria end,
      'grupo', clave, 'variante', nullif(variante, ''), 'cantidad', cantidad, 'ventas', ventas,
      'participacion', round(ventas * 100.0 / (select t from total), 1),
      'costo_unitario', case when not sin_costo and cantidad > 0 then round(costo / cantidad) end,
      'costo', case when not sin_costo then round(costo) end,
      'utilidad', case when not sin_costo then round(ventas - costo) end,
      'margen', case when not sin_costo and ventas > 0 then round((ventas - costo) * 100.0 / ventas, 1) end
    ) order by puesto), '[]') into v
    from ordenado where v_top is null or puesto <= v_top;
    return v;
  end if;

  -- Impuestos en ventas por día. Los precios incluyen el impuesto
  if p_tipo = 'impuestos' then
    select coalesce(jsonb_agg(x order by x ->> 'fecha'), '[]') into v from (
      select jsonb_build_object('fecha', (cerrado_at at time zone 'America/Bogota')::date, 'documentos', count(*),
        'venta_bruta', sum(subtotal), 'descuentos', sum(descuento), 'venta_neta', sum(subtotal - descuento),
        'base', round(sum(subtotal - descuento) / (1 + v_imp / 100.0)),
        'impuesto', sum(subtotal - descuento) - round(sum(subtotal - descuento) / (1 + v_imp / 100.0)),
        'tarifa', v_imp, 'domicilios', sum(costo_domicilio), 'propinas', sum(propina)) x
      from public._cobrados(p_desde, p_hasta) group by (cerrado_at at time zone 'America/Bogota')::date
    ) y;
    return v;
  end if;

  if p_tipo = 'conceptos_impuesto' then
    select coalesce(jsonb_agg(jsonb_build_object('impuesto', i.nombre, 'tipo', i.tipo, 'codigo_dian', i.codigo_dian,
      'porcentaje', i.porcentaje, 'activo', case when i.activo then 'Sí' else 'No' end,
      'aplicado', case when ap then 'Sí' else 'No' end,
      'base', case when ap then b.base end, 'impuesto_generado', case when ap then b.neta - b.base end) order by i.tipo, i.porcentaje), '[]') into v
    from (select *, (tipo = 'INC' and porcentaje = v_imp and v_imp > 0) or (v_imp = 0 and codigo_dian = 'ZZ') as ap from public.impuestos) i
    cross join (select coalesce(sum(subtotal - descuento), 0) as neta,
                       coalesce(round(sum(subtotal - descuento) / (1 + v_imp / 100.0)), 0) as base
                from public._cobrados(p_desde, p_hasta)) b;
    return v;
  end if;

  if p_tipo = 'retenciones' then
    select coalesce(jsonb_agg(jsonb_build_object('fecha', p.cerrado_at,
      'factura', coalesce(p.factura_prefijo, '') || coalesce(p.factura_numero::text, ''), 'orden', p.id,
      'cliente', coalesce(t.nombre, p.cliente_nombre, 'Ocasional'), 'documento', t.documento,
      'certificado', pg.referencia, 'valor', pg.monto) order by p.cerrado_at), '[]') into v
    from public.pagos pg join public._cobrados(p_desde, p_hasta) p on p.id = pg.pedido_id
    left join public.terceros t on t.id = p.tercero_id
    where pg.metodo::text = 'retencion';
    return v;
  end if;

  -- Informe fiscal diario por arqueo de caja
  if p_tipo = 'fiscal_dian' then
    select coalesce(jsonb_agg(x order by (x ->> 'arqueo')::bigint), '[]') into v from (
      select jsonb_build_object('arqueo', c.id, 'apertura', c.abierta_at, 'cierre', c.cerrada_at, 'cajero', pe.nombre,
        'factura_desde', (select coalesce(factura_prefijo, '') || factura_numero from public.pedidos where caja_id = c.id and factura_numero is not null order by factura_numero limit 1),
        'factura_hasta', (select coalesce(factura_prefijo, '') || factura_numero from public.pedidos where caja_id = c.id and factura_numero is not null order by factura_numero desc limit 1),
        'facturas', s.documentos, 'venta_bruta', s.bruta, 'descuentos', s.descuentos, 'venta_neta', s.neta,
        'base', round(s.neta / (1 + v_imp / 100.0)), 'impuesto', s.neta - round(s.neta / (1 + v_imp / 100.0)),
        'propinas', s.propinas, 'domicilios', s.domicilios, 'total', s.total,
        'devoluciones', coalesce((select sum(d.valor) from public.devoluciones d join public.movimientos_caja m on m.id = d.movimiento_id where m.caja_id = c.id), 0),
        'estado', initcap(c.estado)) x
      from public.cajas c
      left join public.perfiles pe on pe.id = c.abierta_por
      cross join lateral (
        select count(*) as documentos, coalesce(sum(subtotal), 0) as bruta, coalesce(sum(descuento), 0) as descuentos,
               coalesce(sum(subtotal - descuento), 0) as neta, coalesce(sum(propina), 0) as propinas,
               coalesce(sum(costo_domicilio), 0) as domicilios, coalesce(sum(total), 0) as total
        from public.pedidos where caja_id = c.id and estado = 'cerrado') s
      where c.abierta_at < p_hasta and coalesce(c.cerrada_at, now()) >= p_desde
    ) y;
    return v;
  end if;

  -- Ventas por documento y exportación de facturas
  if p_tipo = 'ventas_documento' then
    select coalesce(jsonb_agg(jsonb_build_object(
      'factura', coalesce(p.factura_prefijo, '') || coalesce(p.factura_numero::text, ''), 'orden', p.id, 'fecha', p.cerrado_at,
      'canal', p.canal, 'mesa', m.nombre, 'cliente', coalesce(t.nombre, p.cliente_nombre, 'Ocasional'), 'documento_cliente', t.documento,
      'mesero', pm.nombre, 'cajero', pc.nombre, 'subtotal', p.subtotal, 'descuento', p.descuento,
      'impuesto', (p.subtotal - p.descuento) - round((p.subtotal - p.descuento) / (1 + v_imp / 100.0)),
      'domicilio', p.costo_domicilio, 'propina', p.propina, 'total', p.total, 'devuelto', p.devuelto,
      'formas_pago', (select string_agg(fp.nombre || ' ' || pg.monto, ' + ' order by pg.id) from public.pagos pg
                      join public.formas_pago fp on fp.codigo = pg.metodo::text where pg.pedido_id = p.id)) order by p.cerrado_at), '[]') into v
    from public._cobrados(p_desde, p_hasta) p
    left join public.mesas m on m.id = p.mesa_id
    left join public.terceros t on t.id = p.tercero_id
    left join public.perfiles pm on pm.id = p.mesero_id
    left join public.perfiles pc on pc.id = p.cerrado_por
    where (v_can is null or p.canal::text = v_can) and (v_mes is null or p.mesero_id = v_mes)
      and (v_ter is null or p.tercero_id = v_ter)
      and (v_met is null or exists (select 1 from public.pagos x where x.pedido_id = p.id and x.metodo::text = v_met));
    return v;
  end if;

  if p_tipo = 'exportar_facturas' then
    select coalesce(jsonb_agg(jsonb_build_object(
      'factura', coalesce(p.factura_prefijo, '') || coalesce(p.factura_numero::text, ''), 'orden', p.id, 'fecha', p.cerrado_at,
      'cliente', coalesce(t.nombre, p.cliente_nombre, 'Consumidor final'), 'documento_cliente', coalesce(t.documento, '222222222222'),
      'producto', i.nombre, 'variante', i.variante, 'cantidad', i.cantidad, 'precio_unitario', i.precio_unitario,
      'total_linea', i.precio_unitario * i.cantidad,
      'base_linea', round(i.precio_unitario * i.cantidad / (1 + v_imp / 100.0)),
      'impuesto_linea', i.precio_unitario * i.cantidad - round(i.precio_unitario * i.cantidad / (1 + v_imp / 100.0))
    ) order by p.cerrado_at, i.id), '[]') into v
    from public._cobrados(p_desde, p_hasta) p
    join public.pedido_items i on i.pedido_id = p.id and i.estado = 'activo'
    left join public.terceros t on t.id = p.tercero_id;
    return v;
  end if;

  -- Ventas por cliente, vendedor, usuario, canal, mesa y hora
  if p_tipo = 'ventas_cliente' then
    select coalesce(jsonb_agg(x order by (x ->> 'ventas')::numeric desc), '[]') into v from (
      select jsonb_build_object('cliente', coalesce(max(t.nombre), max(p.cliente_nombre), 'Ocasional'), 'documento', max(t.documento),
        'telefono', coalesce(max(t.telefono), max(p.cliente_telefono)), 'compras', count(*), 'ventas', sum(p.subtotal - p.descuento),
        'ticket_promedio', round(avg(p.subtotal - p.descuento)), 'ultima_compra', max(p.cerrado_at)) x
      from public._cobrados(p_desde, p_hasta) p left join public.terceros t on t.id = p.tercero_id
      group by coalesce(p.tercero_id::text, p.cliente_id::text, lower(trim(p.cliente_nombre)), 'ocasional')
    ) y;
    return v;
  end if;

  if p_tipo = 'ventas_vendedor' then
    select coalesce(jsonb_agg(x order by (x ->> 'ventas')::numeric desc), '[]') into v from (
      select jsonb_build_object('vendedor', coalesce(pe.nombre, 'Sin asignar'), 'ordenes', count(*), 'personas', coalesce(sum(p.personas), 0),
        'ventas', sum(p.subtotal - p.descuento), 'propinas', sum(p.propina), 'ticket_promedio', round(avg(p.subtotal - p.descuento))) x
      from public._cobrados(p_desde, p_hasta) p left join public.perfiles pe on pe.id = p.mesero_id
      group by pe.nombre
    ) y;
    return v;
  end if;

  if p_tipo = 'facturacion_usuario' then
    select coalesce(jsonb_agg(x order by (x ->> 'total')::numeric desc), '[]') into v from (
      select jsonb_build_object('usuario', coalesce(pe.nombre, 'Sin usuario'), 'documentos', count(*),
        'ventas', sum(p.subtotal - p.descuento), 'propinas', sum(p.propina), 'total', sum(p.total),
        'efectivo', coalesce((select sum(pg.monto) from public.pagos pg join public._cobrados(p_desde, p_hasta) q on q.id = pg.pedido_id
                              where q.cerrado_por is not distinct from p.cerrado_por and pg.metodo::text = 'efectivo'), 0)) x
      from public._cobrados(p_desde, p_hasta) p left join public.perfiles pe on pe.id = p.cerrado_por
      group by p.cerrado_por, pe.nombre
    ) y;
    return v;
  end if;

  if p_tipo = 'ventas_canal' then
    select coalesce(jsonb_agg(x order by (x ->> 'ventas')::numeric desc), '[]') into v from (
      select jsonb_build_object('canal', canal, 'ordenes', count(*), 'ventas', sum(subtotal - descuento),
        'ticket_promedio', round(avg(subtotal - descuento))) x
      from public._cobrados(p_desde, p_hasta) group by canal
    ) y;
    return v;
  end if;

  if p_tipo = 'ventas_mesa' then
    select coalesce(jsonb_agg(x order by (x ->> 'ventas')::numeric desc), '[]') into v from (
      select jsonb_build_object('mesa', m.nombre, 'ordenes', count(*), 'ventas', sum(p.subtotal - p.descuento),
        'minutos_promedio', round(avg(extract(epoch from (p.cerrado_at - p.created_at)) / 60))) x
      from public._cobrados(p_desde, p_hasta) p join public.mesas m on m.id = p.mesa_id group by m.nombre
    ) y;
    return v;
  end if;

  if p_tipo = 'ventas_hora' then
    select coalesce(jsonb_agg(jsonb_build_object('hora', hora, 'ordenes', ordenes, 'ventas', ventas) order by hora), '[]') into v from (
      select extract(hour from cerrado_at at time zone 'America/Bogota')::int as hora, count(*) as ordenes, sum(subtotal - descuento) as ventas
      from public._cobrados(p_desde, p_hasta) group by 1
    ) y;
    return v;
  end if;

  -- Venta acumulada día a día
  if p_tipo = 'ventas_acumulado' then
    select coalesce(jsonb_agg(jsonb_build_object('fecha', fecha, 'ordenes', ordenes, 'ventas', ventas,
      'acumulado', acumulado, 'propinas', propinas, 'domicilios', domicilios, 'recaudado', recaudado) order by fecha), '[]') into v
    from (
      select d.*, sum(ventas) over (order by fecha) as acumulado from (
        select (cerrado_at at time zone 'America/Bogota')::date as fecha, count(*) as ordenes, sum(subtotal - descuento) as ventas,
               sum(propina) as propinas, sum(costo_domicilio) as domicilios, sum(total) as recaudado
        from public._cobrados(p_desde, p_hasta) group by 1
      ) d
    ) a;
    return v;
  end if;

  -- Ventas por forma de pago
  if p_tipo = 'formas_pago' then
    select coalesce(jsonb_agg(x order by (x ->> 'monto')::numeric desc), '[]') into v from (
      select jsonb_build_object('forma_pago', coalesce(fp.nombre, pg.metodo::text), 'codigo_dian', fp.codigo_dian,
        'pagos', count(*), 'monto', sum(pg.monto),
        'participacion', round(sum(pg.monto) * 100.0 / nullif(sum(sum(pg.monto)) over (), 0), 1)) x
      from public.pagos pg join public._cobrados(p_desde, p_hasta) p on p.id = pg.pedido_id
      left join public.formas_pago fp on fp.codigo = pg.metodo::text
      where v_can is null or p.canal::text = v_can
      group by fp.nombre, pg.metodo, fp.codigo_dian
    ) y;
    return v;
  end if;

  -- Pérdidas y ganancias
  if p_tipo = 'perdidas_ganancias' then
    declare
      v_ventas numeric; v_dom numeric; v_dev numeric; v_costo numeric; v_sin integer; v_prop numeric;
      v_gastos jsonb; v_total_gastos numeric; v_ing numeric;
    begin
      select coalesce(sum(subtotal - descuento), 0), coalesce(sum(costo_domicilio), 0), coalesce(sum(propina), 0)
      into v_ventas, v_dom, v_prop from public._cobrados(p_desde, p_hasta);
      select coalesce(sum(valor), 0) into v_dev from public.devoluciones where estado = 'aprobada' and resuelto_at >= p_desde and resuelto_at < p_hasta;
      select coalesce(sum(i.cantidad * pr.costo * case when i.variante like '1/2%' then 0.5 else 1 end), 0),
             count(*) filter (where pr.costo is null)
      into v_costo, v_sin
      from public._cobrados(p_desde, p_hasta) b join public.pedido_items i on i.pedido_id = b.id and i.estado = 'activo'
      left join public.productos pr on pr.id = i.producto_id;
      select coalesce(jsonb_agg(jsonb_build_object('concepto', '   ' || c.nombre, 'valor', -s.valor) order by s.valor desc), '[]'), coalesce(sum(s.valor), 0)
      into v_gastos, v_total_gastos
      from (select concepto_id, sum(valor) as valor from public.movimientos_caja
            where tipo = 'egreso' and not anulado and created_at >= p_desde and created_at < p_hasta group by concepto_id) s
      join public.conceptos_caja c on c.id = s.concepto_id and c.es_gasto;
      v_ing := v_ventas + v_dom - v_dev;
      v := jsonb_build_array(
        jsonb_build_object('concepto', 'Ventas netas de la carta', 'valor', v_ventas),
        jsonb_build_object('concepto', 'Domicilios cobrados', 'valor', v_dom),
        jsonb_build_object('concepto', 'Devoluciones', 'valor', -v_dev),
        jsonb_build_object('concepto', 'INGRESOS OPERACIONALES', 'valor', v_ing, 'resaltar', true),
        jsonb_build_object('concepto', 'Costo de los platos vendidos', 'valor', -round(v_costo)),
        jsonb_build_object('concepto', 'UTILIDAD BRUTA', 'valor', round(v_ing - v_costo), 'resaltar', true),
        jsonb_build_object('concepto', 'Gastos pagados desde caja', 'valor', -v_total_gastos)
      ) || v_gastos || jsonb_build_array(
        jsonb_build_object('concepto', 'UTILIDAD OPERATIVA DE CAJA', 'valor', round(v_ing - v_costo - v_total_gastos), 'resaltar', true),
        jsonb_build_object('concepto', 'Propinas recibidas para el equipo, no son ingreso', 'valor', v_prop),
        jsonb_build_object('concepto', 'Líneas vendidas sin costo registrado', 'valor', v_sin, 'nota', 'Asigna el costo en Carta para que la utilidad sea exacta')
      );
      select jsonb_agg(e || jsonb_build_object('porcentaje',
        case when v_ing > 0 and (e ->> 'concepto') not like 'Líneas%' then round((e ->> 'valor')::numeric * 100.0 / v_ing, 1) end) order by n)
      into v from jsonb_array_elements(v) with ordinality as a (e, n);
      return v;
    end;
  end if;

  -- Devoluciones
  if p_tipo = 'devoluciones' then
    select coalesce(jsonb_agg(jsonb_build_object('devolucion', d.id, 'fecha', d.created_at, 'orden', d.pedido_id,
      'factura', coalesce(p.factura_prefijo, '') || coalesce(p.factura_numero::text, ''),
      'productos', (select string_agg((x ->> 'cantidad') || ' ' || (x ->> 'nombre'), ', ') from jsonb_array_elements(d.items) x),
      'valor', d.valor, 'motivo', d.motivo, 'reembolso', initcap(d.forma_reembolso), 'estado', initcap(d.estado),
      'solicito', ps.nombre, 'resolvio', pr.nombre) order by d.created_at), '[]') into v
    from public.devoluciones d join public.pedidos p on p.id = d.pedido_id
    left join public.perfiles ps on ps.id = d.solicitado_por left join public.perfiles pr on pr.id = d.resuelto_por
    where d.created_at >= p_desde and d.created_at < p_hasta;
    return v;
  end if;

  -- Facturas y órdenes anuladas, y cancelaciones de productos
  if p_tipo = 'facturas_anuladas' then
    select coalesce(jsonb_agg(jsonb_build_object('orden', p.id, 'fecha', coalesce(p.anulado_at, p.created_at), 'estado', initcap(p.estado::text),
      'canal', p.canal, 'mesa', m.nombre, 'cliente', p.cliente_nombre, 'valor', p.subtotal, 'motivo', p.motivo_anulacion,
      'mesero', pm.nombre,
      'aprobo', (select pe.nombre from public.solicitudes s join public.perfiles pe on pe.id = s.resuelto_por
                 where s.pedido_id = p.id and s.tipo = 'anular_pedido' and s.estado = 'aprobada' limit 1)) order by coalesce(p.anulado_at, p.created_at)), '[]') into v
    from public.pedidos p left join public.mesas m on m.id = p.mesa_id left join public.perfiles pm on pm.id = p.mesero_id
    where p.estado in ('anulado', 'rechazado') and coalesce(p.anulado_at, p.created_at) >= p_desde and coalesce(p.anulado_at, p.created_at) < p_hasta;
    return v;
  end if;

  if p_tipo = 'cancelaciones' then
    select coalesce(jsonb_agg(x order by x ->> 'fecha'), '[]') into v from (
      select jsonb_build_object('fecha', i.anulado_at, 'tipo', 'Producto', 'orden', i.pedido_id, 'mesa', m.nombre,
        'producto', i.nombre || coalesce(' ' || i.variante, ''), 'cantidad', i.cantidad, 'valor', i.precio_unitario * i.cantidad,
        'motivo', i.motivo_anulacion, 'ya_en_cocina', case when i.comanda_id is not null then 'Sí' else 'No' end,
        'mesero', pm.nombre, 'aprobo', pa.nombre) x
      from public.pedido_items i join public.pedidos p on p.id = i.pedido_id
      left join public.mesas m on m.id = p.mesa_id left join public.perfiles pm on pm.id = p.mesero_id
      left join public.perfiles pa on pa.id = i.anulado_por
      where i.estado = 'anulado' and i.anulado_at >= p_desde and i.anulado_at < p_hasta
        and p.estado <> 'rechazado' and coalesce(i.motivo_anulacion, '') <> 'Cancelado por el cliente'
      union all
      select jsonb_build_object('fecha', p.anulado_at, 'tipo', 'Orden completa', 'orden', p.id, 'mesa', m.nombre,
        'producto', 'Toda la orden', 'cantidad', null, 'valor', p.subtotal, 'motivo', p.motivo_anulacion, 'ya_en_cocina', null,
        'mesero', pm.nombre, 'aprobo', null)
      from public.pedidos p left join public.mesas m on m.id = p.mesa_id left join public.perfiles pm on pm.id = p.mesero_id
      where p.estado = 'anulado' and p.canal <> 'app' and p.anulado_at >= p_desde and p.anulado_at < p_hasta
    ) y;
    return v;
  end if;

  -- Terceros
  if p_tipo = 'terceros' then
    select coalesce(jsonb_agg(jsonb_build_object('documento', t.documento || coalesce('-' || t.dv, ''), 'tipo_documento', t.tipo_documento,
      'nombre', t.nombre, 'persona', initcap(t.tipo_persona), 'clases', array_to_string(t.clases, ', '),
      'telefono', t.telefono, 'correo', t.correo, 'ciudad', t.ciudad, 'cupo', t.cupo_credito,
      'saldo_credito', public.saldo_credito(t.id), 'estado', case when t.activo then 'Activo' else 'Inactivo' end) order by t.nombre), '[]') into v
    from public.terceros t where v_tip is null or v_tip = any (t.clases);
    return v;
  end if;

  -- Bonos y vales
  if p_tipo = 'bonos' then
    select coalesce(jsonb_agg(x order by x ->> 'tipo'), '[]') into v from (
      select jsonb_build_object('tipo', case tipo when 'bono' then 'Bonos de regalo' else 'Vales de consumo' end,
        'emitidos', count(*) filter (where estado <> 'anulado'), 'valor_emitido', coalesce(sum(valor_inicial) filter (where estado <> 'anulado'), 0),
        'redimido', coalesce(sum(valor_inicial - saldo) filter (where estado <> 'anulado'), 0),
        'saldo_pendiente', coalesce(sum(saldo) filter (where estado = 'activo'), 0),
        'agotados', count(*) filter (where estado = 'agotado'), 'anulados', count(*) filter (where estado = 'anulado')) x
      from public.bonos where created_at >= p_desde and created_at < p_hasta group by tipo
    ) y;
    return v;
  end if;

  if p_tipo = 'vales_bonos' then
    select coalesce(jsonb_agg(jsonb_build_object('codigo', b.codigo, 'tipo', case b.tipo when 'bono' then 'Bono de regalo' else 'Vale de consumo' end,
      'beneficiario', coalesce(b.beneficiario, t.nombre), 'emitido', b.created_at, 'valor', b.valor_inicial,
      'usado', b.valor_inicial - b.saldo, 'saldo', b.saldo, 'vence', b.vence, 'estado', initcap(b.estado), 'notas', b.notas) order by b.created_at), '[]') into v
    from public.bonos b left join public.terceros t on t.id = b.tercero_id
    where b.created_at >= p_desde and b.created_at < p_hasta and (v_tip is null or b.tipo = v_tip);
    return v;
  end if;

  -- Puntos de clientes de la app
  if p_tipo = 'puntos' then
    select coalesce(jsonb_agg(x order by (x ->> 'puntos')::numeric desc), '[]') into v from (
      select jsonb_build_object('cliente', max(p.cliente_nombre), 'telefono', max(p.cliente_telefono), 'pedidos', count(*),
        'compras', sum(p.subtotal - p.descuento),
        'puntos', floor(sum(p.subtotal - p.descuento) / 1000.0 * coalesce((public.parametro('tienda_virtual', 'puntos_por_mil'))::numeric, 1)),
        'ultimo_pedido', max(p.cerrado_at)) x
      from public._cobrados(p_desde, p_hasta) p where p.cliente_id is not null group by p.cliente_id
    ) y;
    return v;
  end if;

  -- Pedidos de la app, órdenes de servicio y domicilios
  if p_tipo = 'pedidos' then
    select coalesce(jsonb_agg(jsonb_build_object('orden', p.id, 'fecha', p.created_at, 'cliente', p.cliente_nombre, 'telefono', p.cliente_telefono,
      'entrega', initcap(p.tipo_entrega::text), 'estado', initcap(replace(p.estado::text, '_', ' ')), 'pago_previsto', fp.nombre,
      'total', p.total, 'min_aceptar', round(extract(epoch from (p.aceptado_at - p.created_at)) / 60),
      'min_entrega', round(extract(epoch from (p.cerrado_at - p.created_at)) / 60), 'motivo', p.motivo_anulacion) order by p.created_at), '[]') into v
    from public.pedidos p left join public.formas_pago fp on fp.codigo = p.metodo_pago_previsto::text
    where p.canal = 'app' and p.created_at >= p_desde and p.created_at < p_hasta;
    return v;
  end if;

  if p_tipo = 'ordenes' then
    select coalesce(jsonb_agg(jsonb_build_object('orden', p.id, 'fecha', p.created_at, 'canal', p.canal, 'mesa', m.nombre,
      'mesero', pm.nombre, 'personas', p.personas, 'estado', initcap(replace(p.estado::text, '_', ' ')),
      'factura', coalesce(p.factura_prefijo, '') || coalesce(p.factura_numero::text, ''),
      'subtotal', p.subtotal, 'total', p.total,
      'minutos', round(extract(epoch from (coalesce(p.cerrado_at, p.anulado_at, now()) - p.created_at)) / 60)) order by p.created_at), '[]') into v
    from public.pedidos p left join public.mesas m on m.id = p.mesa_id left join public.perfiles pm on pm.id = p.mesero_id
    where p.canal <> 'app' and p.created_at >= p_desde and p.created_at < p_hasta
      and (v_can is null or p.canal::text = v_can) and (v_mes is null or p.mesero_id = v_mes);
    return v;
  end if;

  if p_tipo = 'domicilios' then
    select coalesce(jsonb_agg(jsonb_build_object('orden', p.id, 'fecha', p.created_at, 'cliente', p.cliente_nombre, 'barrio', z.nombre,
      'direccion', p.direccion, 'km', p.distancia_km, 'cobrado_domicilio', p.costo_domicilio, 'lluvia', p.recargo_lluvia,
      'pagado_domiciliario', coalesce((select sum(mv.valor) from public.movimientos_caja mv join public.conceptos_caja c on c.id = mv.concepto_id
                                       where mv.pedido_id = p.id and c.sistema = 'pago_domicilio' and not mv.anulado), 0),
      'estado', initcap(replace(p.estado::text, '_', ' ')), 'total', p.total) order by p.created_at), '[]') into v
    from public.pedidos p left join public.zonas_domicilio z on z.id = p.zona_id
    where p.tipo_entrega = 'domicilio' and p.created_at >= p_desde and p.created_at < p_hasta;
    return v;
  end if;

  -- Presencia y propinas
  if p_tipo = 'reparto_propinas' then
    return coalesce(public.reparto_propinas(p_desde, p_hasta) -> 'trabajadores', '[]');
  end if;

  if p_tipo = 'detalle_propinas' then
    return coalesce(public.reparto_propinas(p_desde, p_hasta) -> 'detalle', '[]');
  end if;

  if p_tipo = 'asistencia' then
    select coalesce(jsonb_agg(jsonb_build_object('trabajador', t.nombre, 'cargo', t.cargo, 'entrada', a.entrada_at, 'salida', a.salida_at,
      'horas', round((extract(epoch from (coalesce(a.salida_at, now()) - a.entrada_at)) / 3600.0)::numeric, 2),
      'cierre_automatico', case when a.salida_automatica then 'Sí' else 'No' end,
      'corregida', case when a.corregida then 'Sí' else 'No' end, 'notas', a.notas) order by a.entrada_at), '[]') into v
    from public.asistencias a join public.trabajadores t on t.id = a.trabajador_id
    where a.entrada_at >= p_desde and a.entrada_at < p_hasta;
    return v;
  end if;

  -- Descuentos y solicitudes por usuario
  if p_tipo = 'descuentos' then
    select coalesce(jsonb_agg(jsonb_build_object('orden', id, 'fecha', cerrado_at,
      'factura', coalesce(factura_prefijo, '') || coalesce(factura_numero::text, ''), 'subtotal', subtotal, 'descuento', descuento,
      'motivo', descuento_motivo) order by cerrado_at), '[]') into v
    from public._cobrados(p_desde, p_hasta) where descuento > 0;
    return v;
  end if;

  if p_tipo = 'solicitudes_usuario' then
    select coalesce(jsonb_agg(x order by (x ->> 'total')::int desc), '[]') into v from (
      select jsonb_build_object('usuario', pe.nombre, 'total', count(*),
        'aprobadas', count(*) filter (where s.estado = 'aprobada'), 'rechazadas', count(*) filter (where s.estado = 'rechazada'),
        'pendientes', count(*) filter (where s.estado = 'pendiente'),
        'anulaciones', count(*) filter (where s.tipo in ('anular_item', 'anular_pedido')),
        'descuentos', count(*) filter (where s.tipo = 'descuento')) x
      from public.solicitudes s join public.perfiles pe on pe.id = s.solicitado_por
      where s.created_at >= p_desde and s.created_at < p_hasta group by pe.nombre
    ) y;
    return v;
  end if;

  raise exception 'Informe desconocido: %', p_tipo;
end;
$$;
