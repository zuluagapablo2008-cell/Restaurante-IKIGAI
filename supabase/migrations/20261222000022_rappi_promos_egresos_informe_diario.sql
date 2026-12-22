-- =====================================================================
-- IKIGAI · Ronda 8
-- 1. Rappi y DiDi: cada producto lleva el precio que cobró la plataforma
-- 2. Promociones tipo 2x1 o 3x2 que se aplican solas en la cuenta y
--    cobran el más caro o el más barato según se configure
-- 3. Egresos con nombre libre de lo que se compra o a quién se le paga,
--    sin tener que crear un tercero
-- 4. Informe diario con todo el día y Equipo solo para administración
-- 5. Se apagan créditos de consumo e IVA. Los bonos quedan solo para el
--    anticipo de las cotizaciones de eventos
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Precio de la plataforma en Rappi y DiDi
-- ---------------------------------------------------------------------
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
  v_tiempo text;
  v_detalle jsonb := '[]';
  v_plataforma boolean;
begin
  select * into v_pedido from public.pedidos where id = p_pedido_id;
  v_plataforma := v_pedido.canal in ('rappi', 'didi');

  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'El pedido no tiene productos';
  end if;
  if jsonb_array_length(p_items) > 60 then
    raise exception 'Demasiados productos en un solo envío';
  end if;

  for v_it in
    select * from jsonb_to_recordset(p_items) as x (producto_id bigint, variante text, cantidad integer, notas text, tiempo text, precio integer)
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
    v_tiempo := case when v_it.tiempo in ('entrada', 'fuerte', 'postre', 'bebida') then v_it.tiempo end;

    if v_it.variante = 'medio' then
      if v_prod.precio_medio is null then
        raise exception '% no se vende en medio rollo', v_prod.nombre;
      end if;
      v_base := public.precio_en_canal(v_prod.id, v_pedido.canal, true);
      v_var := '1/2 Rollo';
    else
      v_base := public.precio_en_canal(v_prod.id, v_pedido.canal, false);
      v_var := case when v_prod.precio_medio is not null then 'Entero' end;
    end if;

    if v_plataforma then
      -- En Rappi y DiDi vale lo que cobró la plataforma, sin promociones
      if v_it.precio is null or v_it.precio < 100 or v_it.precio > 5000000 then
        raise exception 'Escribe el precio que cobró % por %', initcap(v_pedido.canal::text), v_prod.nombre;
      end if;
      v_precio := v_it.precio;
      v_base := v_it.precio;
    else
      v_pct := public._porcentaje_promo(v_prod.id, v_prod.categoria_id, v_pedido.canal);
      v_precio := round(v_base * (100 - v_pct) / 100.0);
    end if;

    insert into public.pedido_items
      (pedido_id, producto_id, comanda_id, nombre, variante, precio_unitario, precio_original, cantidad, notas, tiempo, creado_por)
    values
      (p_pedido_id, v_prod.id, p_comanda_id, v_prod.nombre, v_var, v_precio, v_base, v_it.cantidad,
       nullif(left(trim(coalesce(v_it.notas, '')), 200), ''), v_tiempo, auth.uid());

    v_detalle := v_detalle || jsonb_build_array(jsonb_build_object(
      'nombre', v_prod.nombre,
      'variante', v_var,
      'cantidad', v_it.cantidad,
      'tiempo', v_tiempo,
      'notas', nullif(trim(coalesce(v_it.notas, '')), '')
    ));
  end loop;

  return v_detalle;
end;
$$;
revoke execute on function public._insertar_items(bigint, jsonb, bigint) from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- 2. Promociones lleva N paga M
-- ---------------------------------------------------------------------
alter table public.promociones
  add column if not exists tipo text not null default 'porcentaje',
  add column if not exists lleva integer,
  add column if not exists paga integer,
  add column if not exists cobra text not null default 'mas_caro',
  add column if not exists solo_enteros boolean not null default true,
  add column if not exists canales public.canal_pedido[];

alter table public.promociones alter column porcentaje drop not null;
do $$
declare v_nombre text;
begin
  for v_nombre in
    select conname from pg_constraint
    where conrelid = 'public.promociones'::regclass and contype = 'c' and pg_get_constraintdef(oid) like '%porcentaje%'
  loop
    execute format('alter table public.promociones drop constraint %I', v_nombre);
  end loop;
end;
$$;
alter table public.promociones
  add constraint promocion_tipo check (tipo in ('porcentaje', 'nxm')),
  add constraint promocion_cobra check (cobra in ('mas_caro', 'mas_barato')),
  add constraint promocion_valores check (
    (tipo = 'porcentaje' and porcentaje between 1 and 100)
    or (tipo = 'nxm' and lleva between 2 and 10 and paga between 1 and lleva - 1)
  ),
  add constraint promocion_canales check (canales is null or not (canales && array['rappi', 'didi']::public.canal_pedido[]));

-- Las promociones en porcentaje ahora respetan los canales. Rappi y DiDi
-- nunca llevan promoción porque su precio lo pone la plataforma
create or replace function public._porcentaje_promo(p_producto_id bigint, p_categoria_id bigint, p_canal public.canal_pedido)
returns integer
language sql stable security definer
set search_path = public
as $$
  select coalesce(max(pr.porcentaje), 0)
  from public.promociones pr
  where pr.activo and pr.tipo = 'porcentaje'
    and (pr.producto_id = p_producto_id or (pr.producto_id is null and pr.categoria_id = p_categoria_id))
    and p_canal not in ('rappi', 'didi')
    and (pr.canales is null or p_canal = any (pr.canales))
    and (not pr.solo_app or p_canal = 'app')
    and (pr.desde is null or pr.desde <= public._ahora_local()::date)
    and (pr.hasta is null or pr.hasta >= public._ahora_local()::date)
    and (pr.dias is null or cardinality(pr.dias) = 0 or extract(dow from public._ahora_local())::int = any (pr.dias))
    and (pr.hora_inicio is null or public._ahora_local()::time >= pr.hora_inicio)
    and (pr.hora_fin is null or public._ahora_local()::time <= pr.hora_fin)
$$;
revoke execute on function public._porcentaje_promo(bigint, bigint, public.canal_pedido) from public, anon, authenticated;

-- Promociones lleva N paga M vigentes para un canal, para mostrarlas en la carta
create or replace function public.promociones_nxm_vigentes(p_canal public.canal_pedido default 'mesa')
returns table (id bigint, nombre text, lleva integer, paga integer, cobra text, producto_id bigint, categoria_id bigint, solo_enteros boolean)
language sql stable security definer
set search_path = public
as $$
  select pr.id, pr.nombre, pr.lleva, pr.paga, pr.cobra, pr.producto_id, pr.categoria_id, pr.solo_enteros
  from public.promociones pr
  where pr.activo and pr.tipo = 'nxm'
    and p_canal not in ('rappi', 'didi')
    and (pr.canales is null or p_canal = any (pr.canales))
    and (not pr.solo_app or p_canal = 'app')
    and (pr.desde is null or pr.desde <= public._ahora_local()::date)
    and (pr.hasta is null or pr.hasta >= public._ahora_local()::date)
    and (pr.dias is null or cardinality(pr.dias) = 0 or extract(dow from public._ahora_local())::int = any (pr.dias))
    and (pr.hora_inicio is null or public._ahora_local()::time >= pr.hora_inicio)
    and (pr.hora_fin is null or public._ahora_local()::time <= pr.hora_fin)
$$;
grant execute on function public.promociones_nxm_vigentes(public.canal_pedido) to anon, authenticated;

alter table public.pedidos
  add column if not exists descuento_promo integer not null default 0 check (descuento_promo >= 0),
  add column if not exists promo_detalle text;

-- Cuánto descuentan las promociones lleva N paga M en una orden. Se usa la
-- hora en que se abrió la orden, así un 2x1 del martes no se pierde si se
-- cobra pasada la medianoche. Cada unidad cuenta para una sola promoción
create or replace function public._promos_pedido(p_pedido_id bigint)
returns jsonb
language plpgsql stable security definer
set search_path = public
as $$
declare
  v_p public.pedidos;
  v_local timestamp;
  pr public.promociones;
  v_usadas text[] := '{}';
  v_tomadas text[];
  v_desc integer;
  v_monto integer := 0;
  v_nombres text[] := '{}';
begin
  select * into v_p from public.pedidos where id = p_pedido_id;
  if not found or v_p.canal in ('rappi', 'didi') then
    return jsonb_build_object('monto', 0, 'detalle', null);
  end if;
  v_local := v_p.created_at at time zone 'America/Bogota';

  for pr in
    select * from public.promociones x
    where x.activo and x.tipo = 'nxm'
      and (x.canales is null or v_p.canal = any (x.canales))
      and (not x.solo_app or v_p.canal = 'app')
      and (x.desde is null or x.desde <= v_local::date)
      and (x.hasta is null or x.hasta >= v_local::date)
      and (x.dias is null or cardinality(x.dias) = 0 or extract(dow from v_local)::int = any (x.dias))
      and (x.hora_inicio is null or v_local::time >= x.hora_inicio)
      and (x.hora_fin is null or v_local::time <= x.hora_fin)
    order by x.id
  loop
    -- Las unidades que califican se ordenan por precio. Con el más caro se
    -- ordenan de mayor a menor y en cada grupo salen gratis las últimas,
    -- que son las más baratas. Con el más barato es al revés
    with u as (
      select i.id::text || ':' || g as clave, i.precio_unitario as precio
      from public.pedido_items i
      join public.productos p on p.id = i.producto_id
      cross join generate_series(1, i.cantidad) g
      where i.pedido_id = p_pedido_id and i.estado <> 'anulado' and not i.cortesia and i.precio_unitario > 0
        and (pr.producto_id = i.producto_id or (pr.producto_id is null and p.categoria_id = pr.categoria_id))
        and (not pr.solo_enteros or i.variante is null or i.variante <> '1/2 Rollo')
        and not ((i.id::text || ':' || g) = any (v_usadas))
    ), o as (
      select clave, precio,
             row_number() over (order by case when pr.cobra = 'mas_caro' then -precio else precio end, clave) as rn,
             count(*) over () as n
      from u
    )
    select coalesce(sum(precio) filter (where rn <= (n / pr.lleva) * pr.lleva and ((rn - 1) % pr.lleva) >= pr.paga), 0),
           coalesce(array_agg(clave) filter (where rn <= (n / pr.lleva) * pr.lleva), '{}')
    into v_desc, v_tomadas
    from o;

    if v_desc > 0 then
      v_monto := v_monto + v_desc;
      v_nombres := v_nombres || pr.nombre;
      v_usadas := v_usadas || v_tomadas;
    end if;
  end loop;

  return jsonb_build_object('monto', v_monto, 'detalle', nullif(array_to_string(v_nombres, ', '), ''));
end;
$$;
revoke execute on function public._promos_pedido(bigint) from public, anon, authenticated;

-- El descuento de la orden es el manual más el de las promociones. Una
-- orden cobrada o anulada conserva la promoción con la que se cobró
create or replace function public._recalcular(p_pedido_id bigint)
returns void
language plpgsql security definer
set search_path = public
as $$
declare
  v_p public.pedidos;
  v_manual integer;
  v_sub integer;
  v_promo jsonb;
  v_monto integer;
begin
  select * into v_p from public.pedidos where id = p_pedido_id;
  if not found then
    return;
  end if;
  v_manual := greatest(v_p.descuento - v_p.descuento_promo, 0);
  select coalesce(sum(precio_unitario * cantidad), 0) into v_sub
  from public.pedido_items where pedido_id = p_pedido_id and estado <> 'anulado';

  if v_p.pagado or v_p.estado in ('cerrado', 'anulado', 'rechazado') then
    v_monto := v_p.descuento_promo;
    v_promo := jsonb_build_object('detalle', v_p.promo_detalle);
  else
    v_promo := public._promos_pedido(p_pedido_id);
    v_monto := coalesce((v_promo ->> 'monto')::integer, 0);
  end if;
  v_monto := least(v_monto, v_sub);

  perform set_config('ikigai.recalculando', '1', true);
  update public.pedidos
  set subtotal = v_sub,
      descuento_promo = v_monto,
      promo_detalle = case when v_monto > 0 then v_promo ->> 'detalle' end,
      descuento = least(v_manual + v_monto, v_sub)
  where id = p_pedido_id;
  update public.pedidos
  set total = greatest(subtotal - descuento, 0) + costo_domicilio + propina
  where id = p_pedido_id;
  perform set_config('ikigai.recalculando', '0', true);
end;
$$;
revoke execute on function public._recalcular(bigint) from public, anon, authenticated;

-- Cuando caja aprueba o quita un descuento manual, la parte de la
-- promoción se conserva
create or replace function public._descuento_con_promo()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if coalesce(current_setting('ikigai.recalculando', true), '0') <> '1'
     and new.descuento is distinct from old.descuento
     and coalesce(old.descuento_promo, 0) > 0 then
    new.descuento := least(new.descuento + old.descuento_promo, new.subtotal);
  end if;
  return new;
end;
$$;
drop trigger if exists descuento_con_promo on public.pedidos;
create trigger descuento_con_promo before update of descuento on public.pedidos
for each row execute function public._descuento_con_promo();

-- ---------------------------------------------------------------------
-- 3. Egresos con nombre libre
-- ---------------------------------------------------------------------
alter table public.movimientos_caja
  add column if not exists beneficiario text check (beneficiario is null or length(beneficiario) <= 120);

drop function if exists public.registrar_movimiento(bigint, integer, text, bigint, bigint, text, bigint);
create or replace function public.registrar_movimiento(
  p_concepto_id bigint,
  p_valor integer,
  p_forma_pago text default 'efectivo',
  p_tercero_id bigint default null,
  p_pedido_id bigint default null,
  p_descripcion text default null,
  p_banco_id bigint default null,
  p_beneficiario text default null
)
returns jsonb
language plpgsql security definer
set search_path = public
as $$
declare
  v_concepto public.conceptos_caja;
  v_tope integer;
  v_mov public.movimientos_caja;
  v_benef text := nullif(left(trim(coalesce(p_beneficiario, '')), 120), '');
begin
  if not public.puede_cobrar() then
    raise exception 'Solo caja registra ingresos y egresos';
  end if;
  select * into v_concepto from public.conceptos_caja where id = p_concepto_id and activo;
  if not found then
    raise exception 'Concepto de caja no encontrado';
  end if;
  if v_concepto.sistema in ('venta_bono', 'devolucion', 'traslado', 'abono_credito') then
    raise exception 'Este concepto ya no se registra desde caja';
  end if;
  if v_concepto.pide_pedido and p_pedido_id is null then
    raise exception 'Este concepto necesita el número de la orden';
  end if;
  if p_pedido_id is not null and not exists (select 1 from public.pedidos where id = p_pedido_id) then
    raise exception 'La orden % no existe', p_pedido_id;
  end if;
  -- Basta con escribir a quién se le paga o qué se compra
  if v_concepto.pide_tercero and p_tercero_id is null and v_benef is null then
    raise exception 'Escribe qué se compra o a quién se le paga';
  end if;
  if v_concepto.tipo = 'egreso' and not public.es_admin() then
    v_tope := coalesce((public.parametro('documentos_caja', 'tope_egreso_cajero'))::integer, 0);
    if v_tope > 0 and p_valor > v_tope then
      raise exception 'El egreso supera el tope de caja de %. Debe registrarlo un administrador', v_tope;
    end if;
  end if;

  v_mov := public._insertar_movimiento(null, v_concepto.id, p_valor, coalesce(p_forma_pago, 'efectivo'),
    p_tercero_id, p_pedido_id, p_descripcion, p_banco_id);
  if v_benef is not null then
    update public.movimientos_caja set beneficiario = v_benef where id = v_mov.id returning * into v_mov;
  end if;
  return to_jsonb(v_mov);
end;
$$;
revoke execute on function public.registrar_movimiento(bigint, integer, text, bigint, bigint, text, bigint, text) from public, anon;
grant execute on function public.registrar_movimiento(bigint, integer, text, bigint, bigint, text, bigint, text) to authenticated;

-- ---------------------------------------------------------------------
-- 5. Lo que se quitó de caja
-- ---------------------------------------------------------------------
-- El bono queda solo para el anticipo de una cotización de evento
update public.formas_pago set activo = false where codigo = 'credito';
update public.formas_pago set nombre = 'Anticipo de cotización' where codigo = 'bono';
update public.conceptos_caja set activo = false where sistema in ('abono_credito', 'venta_bono');
update public.impuestos set activo = false where tipo = 'IVA';

-- ---------------------------------------------------------------------
-- 4. Informes: informe diario, egresos con nombre y Equipo solo admin
-- ---------------------------------------------------------------------
alter function public.informe(text, timestamptz, timestamptz, jsonb) rename to _informe_eventos;
revoke execute on function public._informe_eventos(text, timestamptz, timestamptz, jsonb) from public, anon, authenticated;

create or replace function public.informe(p_tipo text, p_desde timestamptz, p_hasta timestamptz, p_filtros jsonb default '{}')
returns jsonb
language plpgsql stable security definer
set search_path = public
as $$
declare
  v jsonb;
  v_imp numeric;
begin
  if not public.puede_cobrar() then
    raise exception 'No autorizado';
  end if;
  -- Todo lo del equipo lo ve solo administración
  if p_tipo in ('ventas_vendedor', 'facturacion_usuario', 'reparto_propinas', 'detalle_propinas', 'propinas_persona',
                'propinas_dia', 'liquidaciones_propinas', 'asistencia') and not public.es_admin() then
    raise exception 'Los informes del equipo son solo para administración';
  end if;

  if p_tipo = 'cierre_dia' then
    select coalesce(impuesto_consumo, 0) into v_imp from public.configuracion where id = 1;
    with ped as (
      select * from public.pedidos where estado = 'cerrado' and cerrado_at >= p_desde and cerrado_at < p_hasta
    ), t as (
      select count(*) as n, coalesce(sum(subtotal), 0) as bruta, coalesce(sum(descuento), 0) as descuentos,
             coalesce(sum(descuento_promo), 0) as promos, coalesce(sum(subtotal - descuento), 0) as neta,
             coalesce(sum(costo_domicilio), 0) as domicilios, coalesce(sum(propina), 0) as propinas,
             coalesce(sum(total), 0) as total, coalesce(sum(personas), 0) as personas,
             count(*) filter (where propina > 0) as con_propina,
             count(*) filter (where factura_numero is not null) as facturas,
             (select coalesce(factura_prefijo, '') || factura_numero from ped where factura_numero is not null order by factura_numero limit 1) as desde,
             (select coalesce(factura_prefijo, '') || factura_numero from ped where factura_numero is not null order by factura_numero desc limit 1) as hasta
      from ped
    ), movs as (
      select m.tipo, c.nombre as concepto, coalesce(m.beneficiario, te.nombre) as quien, m.valor
      from public.movimientos_caja m
      join public.conceptos_caja c on c.id = m.concepto_id
      left join public.terceros te on te.id = m.tercero_id
      where not m.anulado and m.created_at >= p_desde and m.created_at < p_hasta
    ), cajas as (
      select * from public.cajas c
      where (c.abierta_at >= p_desde and c.abierta_at < p_hasta) or (c.cerrada_at >= p_desde and c.cerrada_at < p_hasta)
    ), filas as (
      select 1 as o, 'Facturas' as seccion, 'Facturas emitidas' as concepto, t.facturas::numeric as cantidad, t.total::numeric as valor from t
      union all select 2, 'Facturas', 'Primera factura ' || coalesce(t.desde, 'ninguna'), null, null from t
      union all select 3, 'Facturas', 'Última factura ' || coalesce(t.hasta, 'ninguna'), null, null from t
      union all select 4, 'Facturas', 'Personas atendidas', t.personas, null from t
      union all select 5, 'Facturas', 'Ticket promedio por factura', null, case when t.n > 0 then round(t.neta / t.n) end from t
      union all select 10, 'Ventas', 'Venta bruta', null, t.bruta from t
      union all select 11, 'Ventas', 'Descuentos', null, -t.descuentos from t
      union all select 12, 'Ventas', 'De ellos por promociones', null, -t.promos from t where t.promos > 0
      union all select 13, 'Ventas', 'Venta neta', null, t.neta from t
      union all select 14, 'Ventas', 'Impuesto al consumo incluido', null, t.neta - round(t.neta / (1 + v_imp / 100.0)) from t where v_imp > 0
      union all select 15, 'Ventas', 'Domicilios cobrados', null, t.domicilios from t
      union all select 16, 'Ventas', 'Propinas', t.con_propina, t.propinas from t
      union all select 17, 'Ventas', 'Total recaudado', null, t.total from t
      union all select 20, 'Formas de pago', fp.nombre, count(distinct pg.pedido_id), sum(pg.monto)
        from public.pagos pg join ped on ped.id = pg.pedido_id
        left join public.formas_pago fp on fp.codigo = pg.metodo::text
        group by fp.nombre
      union all select 30, 'Canales',
          case ped.canal when 'mesa' then 'Salón' when 'llevar' then 'Para llevar' when 'app' then 'App'
                         when 'rappi' then 'Rappi' when 'didi' then 'DiDi' else ped.canal::text end,
          count(*), sum(ped.subtotal - ped.descuento)
        from ped group by ped.canal
      union all select 40, 'Caja', 'Arqueo ' || c.id || case when c.estado = 'abierta' then ' sigue abierto' else '' end, null, null from cajas c
      union all select 41, 'Caja', 'Base inicial', null, sum(c.base_inicial) from cajas c having count(*) > 0
      union all select 42, 'Caja', 'Ingresos de caja', count(*), sum(valor) from movs where tipo = 'ingreso' having count(*) > 0
      union all select 43, 'Caja', 'Egresos de caja', count(*), -sum(valor) from movs where tipo = 'egreso' having count(*) > 0
      union all select 44, 'Caja', 'Efectivo esperado', null, sum(c.efectivo_esperado) from cajas c where c.estado = 'cerrada' having count(*) > 0
      union all select 45, 'Caja', 'Efectivo contado', null, sum(c.efectivo_contado) from cajas c where c.estado = 'cerrada' having count(*) > 0
      union all select 46, 'Caja', 'Diferencia', null, sum(c.diferencia) from cajas c where c.estado = 'cerrada' having count(*) > 0
      union all select 50, 'Egresos', concepto || coalesce(' · ' || quien, ''), count(*), -sum(valor) from movs where tipo = 'egreso' group by concepto, quien
      union all select 60, 'Anulaciones y cortesías', 'Productos anulados', sum(i.cantidad), -sum(i.precio_unitario * i.cantidad)
        from public.pedido_items i where i.estado = 'anulado' and i.anulado_at >= p_desde and i.anulado_at < p_hasta having count(*) > 0
      union all select 61, 'Anulaciones y cortesías', 'Órdenes anuladas', count(*), -sum(p.subtotal)
        from public.pedidos p where p.estado = 'anulado' and p.anulado_at >= p_desde and p.anulado_at < p_hasta having count(*) > 0
      union all select 62, 'Anulaciones y cortesías', 'Cortesías', sum(i.cantidad), -sum(i.precio_original * i.cantidad)
        from public.pedido_items i join ped on ped.id = i.pedido_id where i.cortesia having count(*) > 0
      union all select 63, 'Anulaciones y cortesías', 'Descuentos manuales', count(*), -sum(descuento - descuento_promo)
        from ped where descuento - descuento_promo > 0 having count(*) > 0
    )
    select coalesce(jsonb_agg(jsonb_build_object('seccion', seccion, 'concepto', concepto, 'cantidad', cantidad, 'valor', valor,
             'resaltar', concepto in ('Facturas emitidas', 'Venta neta', 'Total recaudado', 'Diferencia')) order by o, concepto), '[]')
    into v from filas;
    return v;
  end if;

  v := public._informe_eventos(p_tipo, p_desde, p_hasta, p_filtros);

  -- En documentos de caja, el egreso sin tercero muestra lo que se escribió
  if p_tipo = 'documentos_caja' and jsonb_typeof(v) = 'array' then
    select coalesce(jsonb_agg(case when (x ->> 'tercero') is null and m.beneficiario is not null
                                   then x || jsonb_build_object('tercero', m.beneficiario) else x end
                              order by ord), '[]')
    into v
    from jsonb_array_elements(v) with ordinality as e(x, ord)
    left join public.movimientos_caja m on m.id = (x ->> 'id')::bigint;
  end if;
  return v;
end;
$$;
grant execute on function public.informe(text, timestamptz, timestamptz, jsonb) to authenticated;

-- Sin IVA: el restaurante solo maneja impuesto al consumo
update public.retenciones set activo = false where tipo = 'ReteIVA';
