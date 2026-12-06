-- =====================================================================
-- IKIGAI · Propinas por presencia durante la orden, liquidación de
-- propinas, cortesías, tiempos del plato, unir y separar cuentas e
-- informes nuevos como los del POS anterior
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Parámetros de propinas
-- modo durante: la propina de una orden se reparte entre quienes
--   estuvieron en el restaurante en algún momento entre que se abrió la
--   orden y se cobró. Es la regla que pidió el restaurante
-- modo cobro: solo entre quienes estaban al momento de cobrar
-- modo proporcional: como durante, pero cada uno recibe según los
--   minutos que estuvo mientras la orden estaba abierta
-- ---------------------------------------------------------------------
alter table public.parametros drop constraint if exists parametros_seccion_check;
alter table public.parametros add constraint parametros_seccion_check check (seccion in (
  'facturacion', 'ordenes', 'domicilios', 'documentos_caja', 'facturacion_electronica', 'tienda_virtual', 'propinas'));
insert into public.parametros (seccion, valores) values
  ('propinas', jsonb_build_object('modo', 'durante', 'minutos_minimos', 0, 'liquida_caja', false))
on conflict (seccion) do nothing;

-- Datos del local para el encabezado de precuenta y factura, como los
-- imprime el POS anterior. Solo se llenan si están vacíos
update public.parametros
set valores = valores
  || jsonb_build_object(
    'direccion', coalesce(nullif(valores ->> 'direccion', ''), 'TV 31 SUR 32 D-70'),
    'telefono', coalesce(nullif(valores ->> 'telefono', ''), '3195816110'),
    'ciudad', coalesce(nullif(valores ->> 'ciudad', ''), 'Envigado'))
  || case when valores ->> 'texto_precuenta' = 'Este documento no equivale a factura. La propina es voluntaria.' then jsonb_build_object(
    'texto_precuenta', 'Este documento no equivale a factura, pre factura, cuenta de cobro o similares. Por favor no olvide reclamar su factura luego de realizar su pago.')
    else '{}'::jsonb end
where seccion = 'facturacion';

-- ---------------------------------------------------------------------
-- 2. Liquidaciones de propinas. Cada liquidación toma las órdenes con
-- propina de un rango, guarda cuánto le tocó a cada persona y puede
-- sacar el dinero de la caja con un egreso por persona
-- ---------------------------------------------------------------------
create table public.liquidaciones_propinas (
  id bigint generated always as identity primary key,
  desde timestamptz not null,
  hasta timestamptz not null,
  modo text not null,
  total integer not null,
  ordenes integer not null,
  forma_pago text,
  notas text,
  creado_por uuid references public.perfiles (id),
  created_at timestamptz not null default now(),
  anulada boolean not null default false,
  anulada_por uuid references public.perfiles (id),
  anulada_at timestamptz,
  motivo_anulacion text
);

create table public.liquidacion_propinas_detalle (
  id bigint generated always as identity primary key,
  liquidacion_id bigint not null references public.liquidaciones_propinas (id),
  trabajador_id bigint not null references public.trabajadores (id),
  valor integer not null check (valor >= 0),
  ordenes integer not null,
  minutos numeric(10, 1),
  movimiento_id bigint references public.movimientos_caja (id)
);
create index on public.liquidacion_propinas_detalle (liquidacion_id);

alter table public.pedidos add column if not exists propina_liquidacion_id bigint references public.liquidaciones_propinas (id);
create index if not exists pedidos_propina_liquidacion on public.pedidos (propina_liquidacion_id);

create trigger liquidaciones_sin_borrado before delete on public.liquidaciones_propinas
for each row execute function public.bloquear_borrado();
create trigger liquidacion_detalle_sin_borrado before delete on public.liquidacion_propinas_detalle
for each row execute function public.bloquear_borrado();

alter table public.liquidaciones_propinas enable row level security;
alter table public.liquidacion_propinas_detalle enable row level security;
create policy "caja lee" on public.liquidaciones_propinas for select to authenticated using (public.puede_cobrar());
create policy "caja lee" on public.liquidacion_propinas_detalle for select to authenticated using (public.puede_cobrar());
revoke insert, update, delete on public.liquidaciones_propinas, public.liquidacion_propinas_detalle from authenticated, anon;

-- Parte de cada persona en cada propina cobrada en el rango. El
-- redondeo reparte los pesos sobrantes para que la suma dé exacta
create or replace function public._partes_propinas(p_desde timestamptz, p_hasta timestamptz)
returns table (pedido_id bigint, trabajador_id bigint, minutos numeric, peso numeric, parte integer)
language plpgsql stable security definer
set search_path = public
as $$
#variable_conflict use_column
declare
  v_modo text := coalesce((select valores ->> 'modo' from public.parametros where seccion = 'propinas'), 'durante');
  v_min numeric := coalesce(nullif((select valores ->> 'minutos_minimos' from public.parametros where seccion = 'propinas'), '')::numeric, 0);
begin
  return query
  with prop as (
    select p.id as pid, p.propina as valor,
           case when v_modo = 'cobro' then p.cerrado_at else p.created_at end as ini, p.cerrado_at as fin
    from public.pedidos p
    where p.estado = 'cerrado' and p.propina > 0 and p.cerrado_at >= p_desde and p.cerrado_at < p_hasta
  ),
  cruce as (
    select pr.pid, a.trabajador_id as tid, max(t.peso) as tpeso, max(pr.valor) as valor,
           max(extract(epoch from (pr.fin - pr.ini)) / 60.0) as dur,
           sum(greatest(extract(epoch from (least(coalesce(a.salida_at, now()), pr.fin) - greatest(a.entrada_at, pr.ini))) / 60.0, 0)) as mins
    from prop pr
    join public.asistencias a on a.entrada_at <= pr.fin and coalesce(a.salida_at, now()) >= pr.ini
    join public.trabajadores t on t.id = a.trabajador_id and t.participa_propinas
    group by pr.pid, a.trabajador_id
  ),
  validos as (
    select c.*, c.tpeso * case when v_modo = 'proporcional' and c.dur > 0 then greatest(c.mins, 0.01) else 1 end as w
    from cruce c
    where v_modo = 'cobro' or c.mins >= least(v_min, c.dur)
  ),
  bruto as (
    select v.*, v.valor * v.w / sum(v.w) over (partition by v.pid) as b from validos v
  ),
  redondeo as (
    select x.*, floor(x.b) as base,
           x.valor - sum(floor(x.b)) over (partition by x.pid) as falta,
           row_number() over (partition by x.pid order by x.b - floor(x.b) desc, x.tid) as rn
    from bruto x
  )
  select r.pid, r.tid, round(r.mins::numeric, 1), r.tpeso, (r.base + case when r.rn <= r.falta then 1 else 0 end)::integer
  from redondeo r;
end;
$$;

-- Reparto de las propinas cobradas en un rango, con todo el detalle
create or replace function public.reparto_propinas(p_desde timestamptz, p_hasta timestamptz)
returns jsonb
language plpgsql stable security definer
set search_path = public
as $$
declare
  v_res jsonb;
  v_modo text := coalesce((select valores ->> 'modo' from public.parametros where seccion = 'propinas'), 'durante');
begin
  if not public.puede_cobrar() then
    raise exception 'No autorizado';
  end if;

  with propinas as (
    select p.id as pedido_id, p.created_at, p.cerrado_at, p.propina, p.factura_prefijo, p.factura_numero, p.canal,
           p.propina_liquidacion_id, m.nombre as mesa, pm.nombre as mesero
    from public.pedidos p
    left join public.mesas m on m.id = p.mesa_id
    left join public.perfiles pm on pm.id = p.mesero_id
    where p.estado = 'cerrado' and p.propina > 0 and p.cerrado_at >= p_desde and p.cerrado_at < p_hasta
  ),
  partes as (
    select x.pedido_id, x.trabajador_id, x.minutos, x.peso, x.parte, t.nombre, t.cargo,
           pr.propina_liquidacion_id is not null as liquidado
    from public._partes_propinas(p_desde, p_hasta) x
    join public.trabajadores t on t.id = x.trabajador_id
    join propinas pr on pr.pedido_id = x.pedido_id
  ),
  personas as (
    select pedido_id, count(*) as n from partes group by pedido_id
  ),
  horas as (
    select a.trabajador_id,
           sum(extract(epoch from (least(coalesce(a.salida_at, now()), p_hasta) - greatest(a.entrada_at, p_desde))) / 3600.0) as horas,
           count(*) as turnos
    from public.asistencias a
    where a.entrada_at < p_hasta and coalesce(a.salida_at, now()) > p_desde
    group by a.trabajador_id
  )
  select jsonb_build_object(
    'modo', v_modo,
    'ordenes', (select count(*) from propinas),
    'total', (select coalesce(sum(propina), 0) from propinas),
    'repartido', (select coalesce(sum(parte), 0) from partes),
    'liquidado', (select coalesce(sum(propina), 0) from propinas where propina_liquidacion_id is not null),
    'pendiente', (select coalesce(sum(parte), 0) from partes where not liquidado),
    'sin_repartir', (select coalesce(sum(propina), 0) from propinas where pedido_id not in (select pedido_id from personas)),
    'trabajadores', coalesce((
      select jsonb_agg(x order by (x ->> 'propinas')::numeric desc, x ->> 'nombre') from (
        select jsonb_build_object(
          'trabajador_id', t.id, 'nombre', t.nombre, 'cargo', t.cargo, 'peso', t.peso,
          'participa', case when t.participa_propinas then 'Sí' else 'No' end,
          'propinas', coalesce((select sum(parte) from partes where trabajador_id = t.id), 0),
          'pagado', coalesce((select sum(parte) from partes where trabajador_id = t.id and liquidado), 0),
          'pendiente', coalesce((select sum(parte) from partes where trabajador_id = t.id and not liquidado), 0),
          'propinas_compartidas', (select count(*) from partes where trabajador_id = t.id),
          'promedio', (select round(avg(parte)) from partes where trabajador_id = t.id),
          'horas', round(coalesce(h.horas, 0)::numeric, 1), 'turnos', coalesce(h.turnos, 0),
          'por_hora', case when coalesce(h.horas, 0) > 0
            then round(coalesce((select sum(parte) from partes where trabajador_id = t.id), 0) / h.horas) end) x
        from public.trabajadores t left join horas h on h.trabajador_id = t.id
        where t.id in (select trabajador_id from horas) or t.id in (select trabajador_id from partes)
      ) y), '[]'),
    'detalle', coalesce((
      select jsonb_agg(jsonb_build_object(
        'pedido_id', p.pedido_id, 'orden', p.pedido_id, 'abierta', p.created_at, 'hora', p.cerrado_at, 'mesa', coalesce(p.mesa, p.canal::text),
        'mesero', p.mesero, 'propina', p.propina,
        'factura', coalesce(p.factura_prefijo, '') || coalesce(p.factura_numero::text, ''),
        'personas', coalesce(ps.n, 0),
        'liquidado', case when p.propina_liquidacion_id is not null then 'Liquidada #' || p.propina_liquidacion_id else 'Pendiente' end,
        'presentes', coalesce((select string_agg(nombre || ' ' || parte, ', ' order by nombre) from partes where pedido_id = p.pedido_id), 'Nadie marcado'),
        'por_persona', case when ps.n > 0 then round(p.propina / ps.n) end) order by p.cerrado_at)
      from propinas p left join personas ps on ps.pedido_id = p.pedido_id), '[]'),
    'partes', coalesce((
      select jsonb_agg(jsonb_build_object(
        'trabajador_id', x.trabajador_id, 'nombre', x.nombre, 'cargo', x.cargo, 'orden', x.pedido_id,
        'abierta', p.created_at, 'hora', p.cerrado_at, 'mesa', coalesce(p.mesa, p.canal::text), 'mesero', p.mesero,
        'factura', coalesce(p.factura_prefijo, '') || coalesce(p.factura_numero::text, ''),
        'propina', p.propina, 'personas', ps.n, 'minutos', x.minutos, 'peso', x.peso, 'parte', x.parte,
        'liquidado', case when x.liquidado then 'Sí' else 'No' end) order by x.nombre, p.cerrado_at)
      from partes x join propinas p on p.pedido_id = x.pedido_id join personas ps on ps.pedido_id = x.pedido_id), '[]')
  ) into v_res;
  return v_res;
end;
$$;

-- Liquida las propinas pendientes del rango. Con forma de pago crea un
-- egreso de caja por persona para que firme el recibido
create or replace function public.liquidar_propinas(
  p_desde timestamptz,
  p_hasta timestamptz,
  p_forma_pago text default 'efectivo',
  p_notas text default null
)
returns jsonb
language plpgsql security definer
set search_path = public
as $$
declare
  v_id bigint;
  v_modo text := coalesce((select valores ->> 'modo' from public.parametros where seccion = 'propinas'), 'durante');
  v_caja_puede boolean := coalesce((public.parametro('propinas', 'liquida_caja'))::boolean, false);
  v_total integer;
  v_ordenes integer;
  v_det record;
  v_mov public.movimientos_caja;
  v_forma text := nullif(p_forma_pago, 'ninguna');
  v_partes jsonb;
begin
  if not (public.es_admin() or (v_caja_puede and public.puede_cobrar())) then
    raise exception 'Solo un administrador liquida las propinas';
  end if;
  if p_desde is null or p_hasta is null or p_hasta <= p_desde then
    raise exception 'Revisa el rango de fechas';
  end if;
  if p_hasta > now() + interval '1 minute' then
    p_hasta := now();
  end if;

  -- Bloquea las órdenes para que nadie liquide lo mismo al tiempo
  perform 1 from public.pedidos
  where estado = 'cerrado' and propina > 0 and cerrado_at >= p_desde and cerrado_at < p_hasta and propina_liquidacion_id is null
  for update;

  select coalesce(jsonb_agg(jsonb_build_object('pedido_id', x.pedido_id, 'trabajador_id', x.trabajador_id,
           'minutos', x.minutos, 'parte', x.parte)), '[]')
  into v_partes
  from public._partes_propinas(p_desde, p_hasta) x
  join public.pedidos p on p.id = x.pedido_id and p.propina_liquidacion_id is null;

  select coalesce(sum(parte), 0), count(distinct pedido_id) into v_total, v_ordenes
  from jsonb_to_recordset(v_partes) as l (pedido_id bigint, trabajador_id bigint, minutos numeric, parte integer);
  if v_ordenes = 0 then
    raise exception 'No hay propinas pendientes por liquidar en ese rango';
  end if;

  insert into public.liquidaciones_propinas (desde, hasta, modo, total, ordenes, forma_pago, notas, creado_por)
  values (p_desde, p_hasta, v_modo, v_total, v_ordenes, v_forma, nullif(trim(coalesce(p_notas, '')), ''), auth.uid())
  returning id into v_id;

  for v_det in
    select l.trabajador_id, t.nombre, sum(l.parte)::integer as valor, count(*)::integer as ordenes, sum(l.minutos) as minutos
    from jsonb_to_recordset(v_partes) as l (pedido_id bigint, trabajador_id bigint, minutos numeric, parte integer)
    join public.trabajadores t on t.id = l.trabajador_id
    group by l.trabajador_id, t.nombre
    order by t.nombre
  loop
    v_mov := null;
    if v_forma is not null and v_det.valor > 0 then
      v_mov := public._insertar_movimiento('pago_propinas', null, v_det.valor, v_forma, null, null,
        'Propinas de ' || v_det.nombre || ', liquidación ' || v_id || ', ' || v_det.ordenes || ' órdenes');
    end if;
    insert into public.liquidacion_propinas_detalle (liquidacion_id, trabajador_id, valor, ordenes, minutos, movimiento_id)
    values (v_id, v_det.trabajador_id, v_det.valor, v_det.ordenes, v_det.minutos, v_mov.id);
  end loop;

  update public.pedidos set propina_liquidacion_id = v_id where id in (select (e ->> 'pedido_id')::bigint from jsonb_array_elements(v_partes) e);

  perform public._auditar('liquidar_propinas', null, jsonb_build_object(
    'liquidacion_id', v_id, 'desde', p_desde, 'hasta', p_hasta, 'total', v_total, 'ordenes', v_ordenes, 'forma_pago', v_forma));

  return (select jsonb_build_object('id', v_id, 'total', v_total, 'ordenes', v_ordenes, 'detalle', coalesce(jsonb_agg(jsonb_build_object(
      'nombre', t.nombre, 'cargo', t.cargo, 'valor', d.valor, 'ordenes', d.ordenes, 'movimiento_id', d.movimiento_id,
      'egreso', m.numero) order by t.nombre), '[]'))
    from public.liquidacion_propinas_detalle d
    join public.trabajadores t on t.id = d.trabajador_id
    left join public.movimientos_caja m on m.id = d.movimiento_id
    where d.liquidacion_id = v_id);
end;
$$;

create or replace function public.anular_liquidacion_propinas(p_id bigint, p_motivo text)
returns void
language plpgsql security definer
set search_path = public
as $$
declare
  v_l public.liquidaciones_propinas;
begin
  if not public.es_admin() then
    raise exception 'Solo un administrador anula una liquidación';
  end if;
  if length(trim(coalesce(p_motivo, ''))) < 4 then
    raise exception 'Escribe el motivo de la anulación';
  end if;
  select * into v_l from public.liquidaciones_propinas where id = p_id for update;
  if not found or v_l.anulada then
    raise exception 'La liquidación no existe o ya está anulada';
  end if;
  if exists (
    select 1 from public.liquidacion_propinas_detalle d
    join public.movimientos_caja m on m.id = d.movimiento_id
    join public.cajas c on c.id = m.caja_id
    where d.liquidacion_id = p_id and not m.anulado and c.estado <> 'abierta'
  ) then
    raise exception 'Los egresos de esta liquidación quedaron en una caja ya cerrada. Si devolvieron el dinero, registra un ingreso';
  end if;
  update public.movimientos_caja
  set anulado = true, anulado_por = auth.uid(), anulado_at = now(), motivo_anulacion = 'Liquidación de propinas anulada. ' || trim(p_motivo)
  where id in (select movimiento_id from public.liquidacion_propinas_detalle where liquidacion_id = p_id) and not anulado;
  update public.liquidaciones_propinas
  set anulada = true, anulada_por = auth.uid(), anulada_at = now(), motivo_anulacion = trim(p_motivo)
  where id = p_id;
  update public.pedidos set propina_liquidacion_id = null where propina_liquidacion_id = p_id;
  perform public._auditar('anular_liquidacion_propinas', null, jsonb_build_object('liquidacion_id', p_id, 'total', v_l.total, 'motivo', p_motivo));
end;
$$;

-- Cada mesero o cajero ve sus propias propinas desde su sesión
create or replace function public.mis_propinas(p_desde timestamptz, p_hasta timestamptz)
returns jsonb
language plpgsql stable security definer
set search_path = public
as $$
declare
  v_t public.trabajadores;
begin
  if not public.es_staff() then
    raise exception 'No autorizado';
  end if;
  select * into v_t from public.trabajadores where perfil_id = auth.uid();
  if not found then
    return jsonb_build_object('total', 0, 'ordenes', 0, 'partes', '[]'::jsonb);
  end if;
  return (
    select jsonb_build_object('nombre', v_t.nombre, 'total', coalesce(sum(x.parte), 0), 'ordenes', count(*),
      'pagado', coalesce(sum(x.parte) filter (where p.propina_liquidacion_id is not null), 0),
      'partes', coalesce(jsonb_agg(jsonb_build_object('orden', p.id, 'hora', p.cerrado_at, 'mesa', coalesce(m.nombre, p.canal::text),
        'propina', p.propina, 'parte', x.parte, 'minutos', x.minutos) order by p.cerrado_at), '[]'))
    from public._partes_propinas(p_desde, p_hasta) x
    join public.pedidos p on p.id = x.pedido_id
    left join public.mesas m on m.id = p.mesa_id
    where x.trabajador_id = v_t.id
  );
end;
$$;

-- ---------------------------------------------------------------------
-- 3. Cortesías, tiempos del plato y cuentas separadas
-- ---------------------------------------------------------------------
alter type public.tipo_solicitud add value if not exists 'cortesia';

alter table public.pedido_items
  add column if not exists cortesia boolean not null default false,
  add column if not exists tiempo text check (tiempo in ('entrada', 'fuerte', 'postre', 'bebida'));

-- Una mesa puede tener cuentas separadas. La principal tiene
-- cuenta_padre vacía y las demás apuntan a ella
alter table public.pedidos
  add column if not exists cuenta_padre bigint references public.pedidos (id),
  add column if not exists unido_a bigint references public.pedidos (id);
drop index if exists public.una_cuenta_por_mesa;
create unique index una_cuenta_por_mesa on public.pedidos (mesa_id)
  where canal = 'mesa' and estado in ('abierto', 'listo') and cuenta_padre is null;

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
    'personas', p.personas,
    'fecha', to_char(public._ahora_local(), 'YYYY-MM-DD HH24:MI')
  )
  from public.pedidos p
  left join public.mesas m on m.id = p.mesa_id
  left join public.perfiles pe on pe.id = coalesce(auth.uid(), p.mesero_id)
  where p.id = p_pedido_id
$$;

-- Igual que antes, ahora con el tiempo del plato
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
begin
  select * into v_pedido from public.pedidos where id = p_pedido_id;

  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'El pedido no tiene productos';
  end if;
  if jsonb_array_length(p_items) > 60 then
    raise exception 'Demasiados productos en un solo envío';
  end if;

  for v_it in
    select * from jsonb_to_recordset(p_items) as x (producto_id bigint, variante text, cantidad integer, notas text, tiempo text)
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

    v_pct := public._porcentaje_promo(v_prod.id, v_prod.categoria_id, v_pedido.canal);
    v_precio := round(v_base * (100 - v_pct) / 100.0);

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

-- abrir_pedido devuelve la cuenta principal de la mesa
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
    where mesa_id = p_mesa_id and canal = 'mesa' and estado in ('abierto', 'listo') and cuenta_padre is null;
    if found then
      return v_id;
    end if;
  end if;

  if coalesce((public.parametro('ordenes', 'bloquear_sin_caja'))::boolean, false)
     and not exists (select 1 from public.cajas where estado = 'abierta') then
    raise exception 'La caja no está abierta. Pide a caja que haga la apertura';
  end if;
  if v_mesa.tipo = 'mesa' and coalesce((public.parametro('ordenes', 'exigir_personas'))::boolean, false)
     and coalesce(p_personas, 0) < 1 then
    raise exception 'Escribe cuántas personas hay en la mesa';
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

-- Personas en la mesa, se puede cambiar mientras la cuenta está abierta
create or replace function public.cambiar_personas(p_pedido_id bigint, p_personas integer)
returns void
language plpgsql security definer
set search_path = public
as $$
begin
  if not public.es_staff() then
    raise exception 'No autorizado';
  end if;
  if p_personas is null or p_personas < 1 or p_personas > 99 then
    raise exception 'Escribe un número de personas válido';
  end if;
  update public.pedidos set personas = p_personas where id = p_pedido_id and estado in ('abierto', 'listo') and not pagado;
  if not found then
    raise exception 'La cuenta ya está cerrada';
  end if;
end;
$$;

-- Cambiar el tiempo de un plato. No toca precios
create or replace function public.cambiar_tiempo_item(p_item_id bigint, p_tiempo text)
returns void
language plpgsql security definer
set search_path = public
as $$
begin
  if not public.es_staff() then
    raise exception 'No autorizado';
  end if;
  if p_tiempo is not null and p_tiempo not in ('entrada', 'fuerte', 'postre', 'bebida') then
    raise exception 'Tiempo no válido';
  end if;
  update public.pedido_items i set tiempo = p_tiempo
  from public.pedidos p
  where i.id = p_item_id and p.id = i.pedido_id and p.estado in ('abierto', 'listo') and not p.pagado;
  if not found then
    raise exception 'No se puede cambiar este producto';
  end if;
end;
$$;

-- Cortesía: el producto queda en cero. Si la pide un mesero o cajero
-- necesita aprobación de administración, como los descuentos
create or replace function public.solicitar_cortesia(p_item_id bigint, p_motivo text, p_cantidad integer default null)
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
    raise exception 'Escribe el motivo de la cortesía';
  end if;
  select * into v_item from public.pedido_items where id = p_item_id for update;
  if not found or v_item.estado <> 'activo' or v_item.cortesia then
    raise exception 'Este producto no se puede dar como cortesía';
  end if;
  select * into v_pedido from public.pedidos where id = v_item.pedido_id;
  if v_pedido.pagado or v_pedido.estado not in ('abierto', 'listo', 'en_camino') then
    raise exception 'La cuenta ya está cerrada';
  end if;
  v_cant := coalesce(p_cantidad, v_item.cantidad);
  if v_cant < 1 or v_cant > v_item.cantidad then
    raise exception 'Cantidad no válida';
  end if;
  if exists (select 1 from public.solicitudes where item_id = p_item_id and estado = 'pendiente') then
    raise exception 'Este producto ya tiene una solicitud pendiente';
  end if;

  insert into public.solicitudes (tipo, pedido_id, item_id, cantidad, monto, motivo, solicitado_por)
  values ('cortesia', v_item.pedido_id, p_item_id, v_cant, v_item.precio_unitario * v_cant, trim(p_motivo), auth.uid())
  returning id into v_id;
  perform public._auditar('solicitar_cortesia', v_item.pedido_id, jsonb_build_object(
    'solicitud_id', v_id, 'producto', v_item.nombre, 'cantidad', v_cant, 'valor', v_item.precio_unitario * v_cant, 'motivo', trim(p_motivo)));

  if public.es_admin() then
    perform public._aplicar_solicitud(v_id, true, 'Aplicada directamente por administrador');
  end if;
  return v_id;
end;
$$;

-- Igual que antes, ahora con cortesías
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
          (pedido_id, producto_id, comanda_id, nombre, variante, precio_unitario, precio_original, cantidad, notas, tiempo, cortesia,
           estado, creado_por, created_at, anulado_por, anulado_at, motivo_anulacion)
        values
          (v_item.pedido_id, v_item.producto_id, v_item.comanda_id, v_item.nombre, v_item.variante, v_item.precio_unitario,
           v_item.precio_original, v_s.cantidad, v_item.notas, v_item.tiempo, v_item.cortesia, 'anulado', v_item.creado_por, v_item.created_at,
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

  elsif v_s.tipo = 'cortesia' then
    if p_aprobar then
      select * into v_item from public.pedido_items where id = v_s.item_id for update;
      if v_item.estado <> 'activo' or v_item.cortesia then
        raise exception 'El producto ya no está disponible para cortesía';
      end if;
      if v_s.cantidad < v_item.cantidad then
        update public.pedido_items set cantidad = cantidad - v_s.cantidad where id = v_item.id;
        insert into public.pedido_items
          (pedido_id, producto_id, comanda_id, nombre, variante, precio_unitario, precio_original, cantidad, notas, tiempo, cortesia, creado_por, created_at)
        values
          (v_item.pedido_id, v_item.producto_id, v_item.comanda_id, v_item.nombre, v_item.variante, 0,
           v_item.precio_original, v_s.cantidad, v_item.notas, v_item.tiempo, true, v_item.creado_por, v_item.created_at);
      else
        update public.pedido_items set precio_unitario = 0, cortesia = true where id = v_item.id;
      end if;
      -- Si el descuento ya supera lo que queda, se ajusta
      perform public._recalcular(v_s.pedido_id);
      update public.pedidos set descuento = least(descuento, subtotal) where id = v_s.pedido_id;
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

-- Unir cuentas: pasa todos los productos de una cuenta a otra. Sirve
-- para unir mesas o juntar una cuenta separada con la principal
create or replace function public.unir_cuentas(p_origen bigint, p_destino bigint)
returns void
language plpgsql security definer
set search_path = public
as $$
declare
  v_o public.pedidos;
  v_d public.pedidos;
begin
  if not public.es_staff() then
    raise exception 'No autorizado';
  end if;
  if p_origen = p_destino then
    raise exception 'Elige otra cuenta';
  end if;
  select * into v_o from public.pedidos where id = p_origen for update;
  select * into v_d from public.pedidos where id = p_destino for update;
  if v_o.id is null or v_d.id is null
     or v_o.estado not in ('abierto', 'listo') or v_d.estado not in ('abierto', 'listo')
     or v_o.pagado or v_d.pagado or v_o.canal <> 'mesa' or v_d.canal <> 'mesa' then
    raise exception 'Solo se unen cuentas de mesa abiertas';
  end if;
  if v_o.descuento > 0 then
    raise exception 'La cuenta % tiene descuento. Quítalo antes de unirla', p_origen;
  end if;
  if exists (select 1 from public.solicitudes where pedido_id = p_origen and estado = 'pendiente') then
    raise exception 'La cuenta % tiene solicitudes pendientes', p_origen;
  end if;

  update public.pedido_items set pedido_id = p_destino where pedido_id = p_origen;
  update public.pedidos set personas = coalesce(v_d.personas, 0) + coalesce(v_o.personas, 0) where id = p_destino
    and (v_d.personas is not null or v_o.personas is not null);
  -- Las cuentas separadas de la que se une pasan a la de destino
  update public.pedidos set cuenta_padre = coalesce(v_d.cuenta_padre, p_destino) where cuenta_padre = p_origen and id <> p_destino;
  update public.pedidos
  set estado = 'anulado', anulado_at = now(), unido_a = p_destino, subtotal = 0, total = 0,
      motivo_anulacion = 'Unida a la cuenta ' || p_destino
  where id = p_origen;
  perform public._recalcular(p_destino);
  perform public._auditar('unir_cuentas', p_destino, jsonb_build_object(
    'origen', p_origen, 'destino', p_destino, 'valor', v_o.subtotal,
    'mesa_origen', (select nombre from public.mesas where id = v_o.mesa_id),
    'mesa_destino', (select nombre from public.mesas where id = v_d.mesa_id)));
end;
$$;

-- Separar cuenta: pasa los productos elegidos a una cuenta nueva de la
-- misma mesa para cobrarlos aparte. p_items: [{id, cantidad}]
create or replace function public.separar_cuenta(p_pedido_id bigint, p_items jsonb)
returns bigint
language plpgsql security definer
set search_path = public
as $$
declare
  v_p public.pedidos;
  v_nuevo bigint;
  v_it record;
  v_item public.pedido_items;
  v_movidos integer := 0;
begin
  if not public.es_staff() then
    raise exception 'No autorizado';
  end if;
  select * into v_p from public.pedidos where id = p_pedido_id for update;
  if not found or v_p.estado not in ('abierto', 'listo') or v_p.pagado or v_p.canal <> 'mesa' then
    raise exception 'Solo se separan cuentas de mesa abiertas';
  end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'Elige los productos de la cuenta nueva';
  end if;

  insert into public.pedidos (canal, estado, tipo_entrega, mesa_id, mesero_id, personas, cliente_nombre, creado_por, cuenta_padre, created_at)
  values ('mesa', 'abierto', 'mesa', v_p.mesa_id, v_p.mesero_id, null, null, auth.uid(), coalesce(v_p.cuenta_padre, v_p.id), v_p.created_at)
  returning id into v_nuevo;

  for v_it in select * from jsonb_to_recordset(p_items) as x (id bigint, cantidad integer) loop
    select * into v_item from public.pedido_items where id = v_it.id and pedido_id = p_pedido_id and estado = 'activo' for update;
    if not found then
      raise exception 'Un producto no se puede separar. Revisa que no tenga anulación pendiente';
    end if;
    if exists (select 1 from public.solicitudes where item_id = v_item.id and estado = 'pendiente') then
      raise exception '% tiene una solicitud pendiente', v_item.nombre;
    end if;
    if coalesce(v_it.cantidad, v_item.cantidad) < 1 or coalesce(v_it.cantidad, v_item.cantidad) > v_item.cantidad then
      raise exception 'Cantidad no válida para %', v_item.nombre;
    end if;
    if coalesce(v_it.cantidad, v_item.cantidad) < v_item.cantidad then
      update public.pedido_items set cantidad = cantidad - v_it.cantidad where id = v_item.id;
      insert into public.pedido_items
        (pedido_id, producto_id, comanda_id, nombre, variante, precio_unitario, precio_original, cantidad, notas, tiempo, cortesia, creado_por, created_at)
      values
        (v_nuevo, v_item.producto_id, v_item.comanda_id, v_item.nombre, v_item.variante, v_item.precio_unitario,
         v_item.precio_original, v_it.cantidad, v_item.notas, v_item.tiempo, v_item.cortesia, v_item.creado_por, v_item.created_at);
    else
      update public.pedido_items set pedido_id = v_nuevo where id = v_item.id;
    end if;
    v_movidos := v_movidos + 1;
  end loop;

  if not exists (select 1 from public.pedido_items where pedido_id = p_pedido_id and estado <> 'anulado') then
    raise exception 'La cuenta original no puede quedar vacía. Cóbrala completa';
  end if;
  perform public._recalcular(p_pedido_id);
  perform public._recalcular(v_nuevo);
  update public.pedidos set descuento = least(descuento, subtotal) where id = p_pedido_id;
  perform public._recalcular(p_pedido_id);
  perform public._auditar('separar_cuenta', p_pedido_id, jsonb_build_object('cuenta_nueva', v_nuevo, 'productos', v_movidos,
    'mesa', (select nombre from public.mesas where id = v_p.mesa_id)));
  return v_nuevo;
end;
$$;

-- La cuenta principal no se cierra mientras su cuenta separada siga
-- abierta: no hace falta bloquearlo, cada una se cobra sola. Al mover de
-- mesa la principal, sus cuentas separadas se van con ella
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
  if exists (select 1 from public.pedidos where mesa_id = p_mesa_id and canal = 'mesa' and estado in ('abierto', 'listo') and id <> p_pedido_id) then
    raise exception 'La mesa destino ya tiene una cuenta abierta. Usa Unir cuentas';
  end if;
  select nombre into v_origen from public.mesas where id = v_pedido.mesa_id;
  if v_pedido.cuenta_padre is null then
    update public.pedidos set mesa_id = p_mesa_id
    where (id = p_pedido_id or cuenta_padre = p_pedido_id) and estado in ('abierto', 'listo');
  else
    update public.pedidos set mesa_id = p_mesa_id, cuenta_padre = null where id = p_pedido_id;
  end if;
  perform public._auditar('mover_mesa', p_pedido_id, jsonb_build_object('desde', v_origen, 'hacia', v_mesa.nombre));
end;
$$;

-- ---------------------------------------------------------------------
-- 4. Informes nuevos. informe() ahora acepta el filtro arqueo, que toma
-- las fechas de esa caja, igual que en el POS anterior
-- ---------------------------------------------------------------------
alter function public.informe(text, timestamptz, timestamptz, jsonb) rename to _informe_base;
revoke execute on function public._informe_base(text, timestamptz, timestamptz, jsonb) from public, anon, authenticated;

create or replace function public.informe(p_tipo text, p_desde timestamptz, p_hasta timestamptz, p_filtros jsonb default '{}')
returns jsonb
language plpgsql stable security definer
set search_path = public
as $$
declare
  f jsonb := coalesce(p_filtros, '{}');
  v_arqueo bigint := nullif(f ->> 'arqueo', '')::bigint;
  v_cat bigint := nullif(f ->> 'categoria_id', '')::bigint;
  v_mes uuid := nullif(f ->> 'mesero_id', '')::uuid;
  v_can text := nullif(f ->> 'canal', '');
  v_tra bigint := nullif(f ->> 'trabajador_id', '')::bigint;
  v_top integer := nullif(f ->> 'top', '')::integer;
  v_desc boolean := coalesce(f ->> 'orden', 'mayor') <> 'menor';
  v_cantidad boolean := coalesce(f ->> 'medida', 'ingresos') = 'rotacion';
  v_ini integer := nullif(f ->> 'numero_desde', '')::integer;
  v_fin integer := nullif(f ->> 'numero_hasta', '')::integer;
  v jsonb;
begin
  if not public.puede_cobrar() then
    raise exception 'No autorizado';
  end if;
  if v_arqueo is not null then
    select abierta_at, coalesce(cerrada_at, now()) + interval '1 second' into p_desde, p_hasta from public.cajas where id = v_arqueo;
    if not found then
      raise exception 'No existe el arqueo %', v_arqueo;
    end if;
  end if;

  -- Por rango de números de factura: las fechas salen de esas facturas
  if v_ini is not null or v_fin is not null then
    select min(cerrado_at), max(cerrado_at) + interval '1 second' into p_desde, p_hasta from public.pedidos
    where factura_numero between coalesce(v_ini, 0) and coalesce(v_fin, 2147483647) and estado = 'cerrado';
    if p_desde is null then
      return '[]';
    end if;
  end if;

  -- Ventas por producto ordenadas por cantidad: rotación
  if p_tipo = 'ventas_producto' and v_cantidad then
    v := public._informe_base(p_tipo, p_desde, p_hasta, f - 'top' - 'orden');
    select coalesce(jsonb_agg(x || jsonb_build_object('puesto', rn) order by rn), '[]') into v from (
      select x, row_number() over (order by case when v_desc then -(x ->> 'cantidad')::numeric else (x ->> 'cantidad')::numeric end, x ->> 'producto') as rn
      from jsonb_array_elements(v) x
    ) y where v_top is null or rn <= v_top;
    return v;
  end if;

  -- Cada línea vendida con su documento, cliente y mesero
  if p_tipo = 'ventas_producto_detalle' then
    select coalesce(jsonb_agg(jsonb_build_object(
      'fecha', b.cerrado_at, 'factura', coalesce(b.factura_prefijo, '') || coalesce(b.factura_numero::text, ''), 'orden', b.id,
      'mesa', coalesce(m.nombre, b.canal::text), 'cliente', coalesce(t.nombre, b.cliente_nombre, 'Ocasional'), 'mesero', pm.nombre,
      'producto', i.nombre, 'variante', i.variante, 'categoria', c.nombre, 'tiempo', i.tiempo, 'cantidad', i.cantidad,
      'precio', i.precio_unitario, 'total', i.precio_unitario * i.cantidad,
      'cortesia', case when i.cortesia then 'Sí' else '' end) order by b.cerrado_at, i.id), '[]') into v
    from public._cobrados(p_desde, p_hasta) b
    join public.pedido_items i on i.pedido_id = b.id and i.estado = 'activo'
    left join public.productos pr on pr.id = i.producto_id
    left join public.categorias c on c.id = pr.categoria_id
    left join public.mesas m on m.id = b.mesa_id
    left join public.terceros t on t.id = b.tercero_id
    left join public.perfiles pm on pm.id = b.mesero_id
    where (v_cat is null or pr.categoria_id = v_cat) and (v_can is null or b.canal::text = v_can) and (v_mes is null or b.mesero_id = v_mes);
    return v;
  end if;

  -- Cada producto por hora del día
  if p_tipo = 'ventas_producto_hora' then
    select coalesce(jsonb_agg(jsonb_build_object('hora', hora, 'producto', producto, 'categoria', categoria, 'cantidad', cantidad, 'ventas', ventas)
      order by hora, ventas desc), '[]') into v from (
      select extract(hour from b.cerrado_at at time zone 'America/Bogota')::int as hora, i.nombre as producto, max(c.nombre) as categoria,
             sum(i.cantidad) as cantidad, sum(i.precio_unitario * i.cantidad) as ventas
      from public._cobrados(p_desde, p_hasta) b
      join public.pedido_items i on i.pedido_id = b.id and i.estado = 'activo'
      left join public.productos pr on pr.id = i.producto_id
      left join public.categorias c on c.id = pr.categoria_id
      where (v_cat is null or pr.categoria_id = v_cat) and (v_can is null or b.canal::text = v_can)
      group by 1, 2
    ) y;
    return v;
  end if;

  -- Productos activos que no se vendieron en el rango
  if p_tipo = 'productos_sin_venta' then
    select coalesce(jsonb_agg(jsonb_build_object('codigo', coalesce(p.codigo, p.id::text), 'producto', p.nombre, 'categoria', c.nombre,
      'precio', p.precio, 'estado', case when p.agotado then 'Agotado' else 'Disponible' end,
      'ultima_venta', (select max(b.cerrado_at) from public.pedido_items i join public.pedidos b on b.id = i.pedido_id
                       where i.producto_id = p.id and i.estado = 'activo' and b.estado = 'cerrado')) order by c.orden, p.orden, p.nombre), '[]') into v
    from public.productos p join public.categorias c on c.id = p.categoria_id
    where p.activo and (v_cat is null or p.categoria_id = v_cat)
      and not exists (select 1 from public._cobrados(p_desde, p_hasta) b join public.pedido_items i on i.pedido_id = b.id
                      where i.producto_id = p.id and i.estado = 'activo');
    return v;
  end if;

  -- Cortesías: productos que salieron en cero
  if p_tipo = 'cortesias' then
    select coalesce(jsonb_agg(jsonb_build_object(
      'fecha', b.cerrado_at, 'orden', b.id, 'factura', coalesce(b.factura_prefijo, '') || coalesce(b.factura_numero::text, ''),
      'mesa', coalesce(m.nombre, b.canal::text), 'mesero', pm.nombre, 'producto', i.nombre, 'cantidad', i.cantidad,
      'valor', i.precio_original * i.cantidad, 'motivo', s.motivo, 'pidio', ps.nombre, 'aprobo', pa.nombre) order by b.cerrado_at), '[]') into v
    from public._cobrados(p_desde, p_hasta) b
    join public.pedido_items i on i.pedido_id = b.id and i.estado = 'activo' and (i.cortesia or i.precio_unitario = 0)
    left join public.mesas m on m.id = b.mesa_id
    left join public.perfiles pm on pm.id = b.mesero_id
    left join lateral (select * from public.solicitudes x where x.pedido_id = b.id and x.tipo::text = 'cortesia' and x.estado = 'aprobada'
                       and (x.item_id = i.id or exists (select 1 from public.pedido_items o where o.id = x.item_id and o.producto_id = i.producto_id))
                       order by x.id desc limit 1) s on true
    left join public.perfiles ps on ps.id = s.solicitado_por
    left join public.perfiles pa on pa.id = s.resuelto_por
    where (v_mes is null or b.mesero_id = v_mes);
    return v;
  end if;

  -- Propinas: parte de cada persona en cada orden
  if p_tipo = 'propinas_persona' then
    select coalesce(jsonb_agg(x), '[]') into v from jsonb_array_elements(public.reparto_propinas(p_desde, p_hasta) -> 'partes') x
    where v_tra is null or (x ->> 'trabajador_id')::bigint = v_tra;
    return v;
  end if;

  -- Propinas por día y persona
  if p_tipo = 'propinas_dia' then
    select coalesce(jsonb_agg(jsonb_build_object('fecha', fecha, 'nombre', nombre, 'cargo', cargo, 'ordenes', ordenes, 'parte', parte)
      order by fecha, nombre), '[]') into v from (
      select ((x ->> 'hora')::timestamptz at time zone 'America/Bogota')::date as fecha, x ->> 'nombre' as nombre, max(x ->> 'cargo') as cargo,
             count(*) as ordenes, sum((x ->> 'parte')::integer) as parte
      from jsonb_array_elements(public.reparto_propinas(p_desde, p_hasta) -> 'partes') x
      where v_tra is null or (x ->> 'trabajador_id')::bigint = v_tra
      group by 1, 2
    ) y;
    return v;
  end if;

  -- Liquidaciones de propinas hechas en el rango
  if p_tipo = 'liquidaciones_propinas' then
    select coalesce(jsonb_agg(jsonb_build_object(
      'liquidacion', l.id, 'fecha', l.created_at, 'desde', l.desde, 'hasta', l.hasta, 'nombre', t.nombre, 'cargo', t.cargo,
      'ordenes', d.ordenes, 'valor', d.valor, 'forma_pago', coalesce(fp.nombre, 'Por fuera de caja'),
      'egreso', case when m.numero is not null then 'E-' || m.numero end, 'liquido', pe.nombre,
      'estado', case when l.anulada then 'Anulada' else 'Vigente' end) order by l.id, t.nombre), '[]') into v
    from public.liquidaciones_propinas l
    join public.liquidacion_propinas_detalle d on d.liquidacion_id = l.id
    join public.trabajadores t on t.id = d.trabajador_id
    left join public.movimientos_caja m on m.id = d.movimiento_id
    left join public.formas_pago fp on fp.codigo = l.forma_pago
    left join public.perfiles pe on pe.id = l.creado_por
    where l.created_at >= p_desde and l.created_at < p_hasta and (v_tra is null or d.trabajador_id = v_tra);
    return v;
  end if;

  -- Uniones y separaciones de cuentas
  if p_tipo = 'cambios_cuenta' then
    select coalesce(jsonb_agg(jsonb_build_object('fecha', a.created_at, 'accion', case a.accion
        when 'unir_cuentas' then 'Unir cuentas' when 'separar_cuenta' then 'Separar cuenta' else 'Cambio de mesa' end,
      'orden', a.pedido_id, 'usuario', a.actor_nombre,
      'detalle', case a.accion
        when 'unir_cuentas' then 'Cuenta ' || (a.detalle ->> 'origen') || ' de ' || coalesce(a.detalle ->> 'mesa_origen', '') || ' pasó a ' || coalesce(a.detalle ->> 'mesa_destino', '')
        when 'separar_cuenta' then (a.detalle ->> 'productos') || ' productos a la cuenta ' || (a.detalle ->> 'cuenta_nueva')
        else coalesce(a.detalle ->> 'desde', '') || ' a ' || coalesce(a.detalle ->> 'hacia', '') end) order by a.created_at), '[]') into v
    from public.auditoria a
    where a.accion in ('unir_cuentas', 'separar_cuenta', 'mover_mesa') and a.created_at >= p_desde and a.created_at < p_hasta;
    return v;
  end if;

  -- Resumen por arqueo, como el comprobante de informe diario
  if p_tipo = 'arqueos' then
    select coalesce(jsonb_agg(jsonb_build_object(
      'arqueo', c.id, 'apertura', c.abierta_at, 'cierre', c.cerrada_at, 'cajero', pe.nombre,
      'factura_desde', c.resumen ->> 'factura_desde', 'factura_hasta', c.resumen ->> 'factura_hasta',
      'facturas', coalesce((c.resumen ->> 'facturas')::int, (c.resumen ->> 'pedidos')::int),
      'personas', (select sum(personas) from public.pedidos where caja_id = c.id and estado = 'cerrado'),
      'ventas', (c.resumen ->> 'ventas')::numeric, 'propinas', (c.resumen ->> 'propinas')::numeric,
      'recaudado', (c.resumen ->> 'total_recaudado')::numeric, 'base', c.base_inicial,
      'esperado', c.efectivo_esperado, 'contado', c.efectivo_contado, 'diferencia', c.diferencia) order by c.id), '[]') into v
    from public.cajas c left join public.perfiles pe on pe.id = c.cerrada_por
    where c.abierta_at >= p_desde and c.abierta_at < p_hasta;
    return v;
  end if;

  v := public._informe_base(p_tipo, p_desde, p_hasta, f);
  -- Con rango de números se quitan las filas de órdenes fuera del rango
  if (v_ini is not null or v_fin is not null) and jsonb_typeof(v) = 'array' then
    select coalesce(jsonb_agg(x), '[]') into v from jsonb_array_elements(v) x
    where not (x ? 'orden') or exists (select 1 from public.pedidos p where p.id = (x ->> 'orden')::bigint
      and p.factura_numero between coalesce(v_ini, 0) and coalesce(v_fin, 2147483647));
  end if;
  return v;
end;
$$;

-- Tablero del dueño: una mesa con cuentas separadas cuenta una sola vez
create or replace function public.en_vivo()
returns jsonb
language sql stable security definer
set search_path = public
as $$
  select case when not public.es_admin() then null else jsonb_build_object(
    'mesas_ocupadas', (select count(distinct mesa_id) from public.pedidos where canal = 'mesa' and estado in ('abierto', 'listo')),
    'mesas_total', (select count(*) from public.mesas where tipo = 'mesa' and activo),
    'pedidos_abiertos', (select count(*) from public.pedidos where estado in ('abierto', 'listo', 'en_camino')),
    'pedidos_app_pendientes', (select count(*) from public.pedidos where estado = 'pendiente'),
    'valor_en_mesas', (select coalesce(sum(subtotal - descuento), 0) from public.pedidos where estado in ('abierto', 'listo', 'en_camino')),
    'solicitudes_pendientes', (select count(*) from public.solicitudes where estado = 'pendiente')
      + (select count(*) from public.devoluciones where estado = 'pendiente'),
    'caja', (
      select jsonb_build_object('id', c.id, 'abierta_at', c.abierta_at, 'base', c.base_inicial, 'abierta_por', pe.nombre,
        'efectivo', public._efectivo_caja(c.id),
        'recaudado', coalesce((select sum(monto) from public.pagos where caja_id = c.id), 0))
      from public.cajas c left join public.perfiles pe on pe.id = c.abierta_por
      where c.estado = 'abierta'
    )
  ) end
$$;

-- ---------------------------------------------------------------------
-- 5. Permisos
-- ---------------------------------------------------------------------
revoke execute on function public._partes_propinas(timestamptz, timestamptz) from public, anon, authenticated;
grant execute on function public.informe(text, timestamptz, timestamptz, jsonb), public.reparto_propinas(timestamptz, timestamptz),
  public.liquidar_propinas(timestamptz, timestamptz, text, text), public.anular_liquidacion_propinas(bigint, text),
  public.mis_propinas(timestamptz, timestamptz), public.cambiar_personas(bigint, integer), public.cambiar_tiempo_item(bigint, text), public.solicitar_cortesia(bigint, text, integer),
  public.unir_cuentas(bigint, bigint), public.separar_cuenta(bigint, jsonb), public.abrir_pedido(bigint, integer, text, text)
  to authenticated;

-- Las funciones nuevas no quedan abiertas al público ni a anónimos
revoke execute on function public.informe(text, timestamptz, timestamptz, jsonb),
  public.liquidar_propinas(timestamptz, timestamptz, text, text), public.anular_liquidacion_propinas(bigint, text),
  public.mis_propinas(timestamptz, timestamptz), public.cambiar_personas(bigint, integer), public.cambiar_tiempo_item(bigint, text), public.solicitar_cortesia(bigint, text, integer),
  public.unir_cuentas(bigint, bigint), public.separar_cuenta(bigint, jsonb), public._partes_propinas(timestamptz, timestamptz),
  public._informe_base(text, timestamptz, timestamptz, jsonb)
from public, anon;

alter publication supabase_realtime add table public.liquidaciones_propinas;
