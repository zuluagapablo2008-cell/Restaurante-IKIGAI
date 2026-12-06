-- =====================================================================
-- IKIGAI · Transacciones de caja
-- Numeración de facturas con resolución, documentos de caja (ingresos y
-- egresos ligados a pedidos y terceros), traslados de efectivo, bonos y
-- vales, créditos de consumo, devoluciones con aprobación, cotizaciones
-- y pedidos comerciales, apertura y cierre ampliados
-- =====================================================================

-- ---------------------------------------------------------------------
-- Resoluciones de facturación de la DIAN
-- ---------------------------------------------------------------------
create table public.resoluciones (
  id bigint generated always as identity primary key,
  tipo text not null default 'pos_electronico'
    check (tipo in ('pos_electronico', 'factura_electronica', 'pos_papel', 'contingencia')),
  numero text not null,
  fecha date not null,
  prefijo text not null default '',
  desde bigint not null check (desde > 0),
  hasta bigint not null,
  siguiente bigint not null,
  vigente_desde date not null,
  vigente_hasta date not null,
  activa boolean not null default false,
  notas text,
  created_at timestamptz not null default now(),
  check (hasta >= desde),
  check (siguiente between desde and hasta + 1),
  check (vigente_hasta >= vigente_desde)
);
create unique index una_resolucion_activa on public.resoluciones ((true)) where activa;
alter table public.resoluciones enable row level security;
create policy "caja lee" on public.resoluciones for select to authenticated using (public.puede_cobrar());
create policy "admin gestiona" on public.resoluciones for all to authenticated using (public.es_admin()) with check (public.es_admin());
create trigger auditar_cambios after insert or update or delete on public.resoluciones for each row execute function public._auditar_catalogo();

alter table public.pedidos
  add column if not exists tercero_id bigint references public.terceros (id),
  add column if not exists resolucion_id bigint references public.resoluciones (id),
  add column if not exists factura_prefijo text,
  add column if not exists factura_numero bigint,
  add column if not exists devuelto integer not null default 0;
create unique index if not exists factura_unica on public.pedidos (factura_prefijo, factura_numero) where factura_numero is not null;
create index if not exists pedidos_tercero on public.pedidos (tercero_id);

alter table public.cajas
  add column if not exists conteo_apertura jsonb,
  add column if not exists conteo_cierre jsonb,
  add column if not exists declarado jsonb;

-- ---------------------------------------------------------------------
-- Documentos de caja: ingresos y egresos
-- ---------------------------------------------------------------------
create sequence public.consecutivo_ingresos;
create sequence public.consecutivo_egresos;

create table public.movimientos_caja (
  id bigint generated always as identity primary key,
  caja_id bigint not null references public.cajas (id),
  tipo text not null check (tipo in ('ingreso', 'egreso')),
  numero bigint not null,
  concepto_id bigint not null references public.conceptos_caja (id),
  tercero_id bigint references public.terceros (id),
  pedido_id bigint references public.pedidos (id),
  banco_id bigint references public.bancos (id),
  forma_pago text not null default 'efectivo' references public.formas_pago (codigo),
  valor integer not null check (valor > 0),
  descripcion text,
  anulado boolean not null default false,
  anulado_por uuid references public.perfiles (id),
  anulado_at timestamptz,
  motivo_anulacion text,
  creado_por uuid references public.perfiles (id),
  created_at timestamptz not null default now(),
  unique (tipo, numero)
);
create index on public.movimientos_caja (caja_id);
create index on public.movimientos_caja (created_at);
create index on public.movimientos_caja (pedido_id);
create index on public.movimientos_caja (tercero_id);
create trigger movimientos_sin_borrado before delete on public.movimientos_caja
for each row execute function public.bloquear_borrado();
alter table public.movimientos_caja enable row level security;
create policy "caja ve movimientos" on public.movimientos_caja for select to authenticated using (public.puede_cobrar());
revoke insert, update, delete on public.movimientos_caja from authenticated, anon;

-- Efectivo que debería haber en el cajón
create or replace function public._efectivo_caja(p_caja_id bigint)
returns integer
language sql stable security definer
set search_path = public
as $$
  select (select base_inicial from public.cajas where id = p_caja_id)
    + coalesce((select sum(monto) from public.pagos where caja_id = p_caja_id and metodo::text = 'efectivo'), 0)::integer
    + coalesce((select sum(case when tipo = 'ingreso' then valor else -valor end) from public.movimientos_caja
                where caja_id = p_caja_id and not anulado and forma_pago = 'efectivo'), 0)::integer
$$;

create or replace function public._caja_abierta()
returns bigint
language plpgsql stable security definer
set search_path = public
as $$
declare
  v_id bigint;
begin
  select id into v_id from public.cajas where estado = 'abierta';
  if v_id is null then
    raise exception 'Primero hay que hacer la apertura de caja';
  end if;
  return v_id;
end;
$$;

-- Inserta un documento de caja sin revisar permisos. Lo usan las
-- funciones de caja después de validar
create or replace function public._insertar_movimiento(
  p_sistema text,
  p_concepto_id bigint,
  p_valor integer,
  p_forma_pago text,
  p_tercero_id bigint,
  p_pedido_id bigint,
  p_descripcion text,
  p_banco_id bigint default null
)
returns public.movimientos_caja
language plpgsql security definer
set search_path = public
as $$
declare
  v_concepto public.conceptos_caja;
  v_mov public.movimientos_caja;
  v_caja bigint := public._caja_abierta();
begin
  if p_sistema is not null then
    select * into v_concepto from public.conceptos_caja where sistema = p_sistema;
  else
    select * into v_concepto from public.conceptos_caja where id = p_concepto_id;
  end if;
  if not found then
    raise exception 'Concepto de caja no encontrado';
  end if;
  if p_valor is null or p_valor <= 0 then
    raise exception 'Escribe un valor mayor que cero';
  end if;
  if not exists (select 1 from public.formas_pago where codigo = p_forma_pago and codigo not in ('credito', 'bono', 'retencion')) then
    raise exception 'Forma de pago no válida para un documento de caja';
  end if;
  if v_concepto.tipo = 'egreso' and p_forma_pago = 'efectivo' and public._efectivo_caja(v_caja) < p_valor then
    raise exception 'No hay suficiente efectivo en caja para este egreso';
  end if;

  insert into public.movimientos_caja
    (caja_id, tipo, numero, concepto_id, tercero_id, pedido_id, banco_id, forma_pago, valor, descripcion, creado_por)
  values
    (v_caja, v_concepto.tipo,
     case when v_concepto.tipo = 'ingreso' then nextval('public.consecutivo_ingresos') else nextval('public.consecutivo_egresos') end,
     v_concepto.id, p_tercero_id, p_pedido_id, p_banco_id, p_forma_pago, p_valor,
     nullif(left(trim(coalesce(p_descripcion, '')), 300), ''), auth.uid())
  returning * into v_mov;

  perform public._auditar(v_concepto.tipo, p_pedido_id, jsonb_build_object(
    'movimiento_id', v_mov.id, 'numero', v_mov.numero, 'concepto', v_concepto.nombre, 'valor', p_valor,
    'forma_pago', p_forma_pago, 'tercero_id', p_tercero_id));
  return v_mov;
end;
$$;

-- Saldo de crédito de consumo de un tercero
create or replace function public.saldo_credito(p_tercero_id bigint)
returns integer
language sql stable security definer
set search_path = public
as $$
  select case when not public.puede_cobrar() then null else (coalesce((
      select sum(pg.monto) from public.pagos pg join public.pedidos p on p.id = pg.pedido_id
      where p.tercero_id = p_tercero_id and pg.metodo::text = 'credito' and p.estado = 'cerrado'), 0)
    - coalesce((
      select sum(m.valor) from public.movimientos_caja m join public.conceptos_caja c on c.id = m.concepto_id
      where m.tercero_id = p_tercero_id and c.sistema = 'abono_credito' and not m.anulado), 0))::integer end
$$;

-- Ingreso o egreso que registra caja a mano
create or replace function public.registrar_movimiento(
  p_concepto_id bigint,
  p_valor integer,
  p_forma_pago text default 'efectivo',
  p_tercero_id bigint default null,
  p_pedido_id bigint default null,
  p_descripcion text default null,
  p_banco_id bigint default null
)
returns jsonb
language plpgsql security definer
set search_path = public
as $$
declare
  v_concepto public.conceptos_caja;
  v_tope integer;
  v_mov public.movimientos_caja;
begin
  if not public.puede_cobrar() then
    raise exception 'Solo caja registra ingresos y egresos';
  end if;
  select * into v_concepto from public.conceptos_caja where id = p_concepto_id and activo;
  if not found then
    raise exception 'Concepto de caja no encontrado';
  end if;
  if v_concepto.sistema in ('venta_bono', 'devolucion', 'traslado') then
    raise exception 'Este concepto se registra desde su propia opción en Transacciones';
  end if;
  if v_concepto.pide_pedido and p_pedido_id is null then
    raise exception 'Este concepto necesita el número de la orden';
  end if;
  if p_pedido_id is not null and not exists (select 1 from public.pedidos where id = p_pedido_id) then
    raise exception 'La orden % no existe', p_pedido_id;
  end if;
  if v_concepto.pide_tercero and p_tercero_id is null then
    raise exception 'Este concepto necesita el tercero';
  end if;
  if v_concepto.sistema = 'abono_credito' and p_valor > public.saldo_credito(p_tercero_id) then
    raise exception 'El abono supera el saldo del crédito, que es %', public.saldo_credito(p_tercero_id);
  end if;
  if v_concepto.tipo = 'egreso' and not public.es_admin() then
    v_tope := coalesce((public.parametro('documentos_caja', 'tope_egreso_cajero'))::integer, 0);
    if v_tope > 0 and p_valor > v_tope then
      raise exception 'El egreso supera el tope de caja de %. Debe registrarlo un administrador', v_tope;
    end if;
  end if;

  v_mov := public._insertar_movimiento(null, v_concepto.id, p_valor, coalesce(p_forma_pago, 'efectivo'),
    p_tercero_id, p_pedido_id, p_descripcion, p_banco_id);
  return to_jsonb(v_mov);
end;
$$;

create or replace function public.anular_movimiento(p_id bigint, p_motivo text)
returns void
language plpgsql security definer
set search_path = public
as $$
declare
  v_mov public.movimientos_caja;
begin
  if not public.es_admin() then
    raise exception 'Solo un administrador anula documentos de caja';
  end if;
  if length(trim(coalesce(p_motivo, ''))) < 4 then
    raise exception 'Escribe el motivo de la anulación';
  end if;
  select * into v_mov from public.movimientos_caja where id = p_id for update;
  if not found or v_mov.anulado then
    raise exception 'Este documento no existe o ya está anulado';
  end if;
  if not exists (select 1 from public.cajas where id = v_mov.caja_id and estado = 'abierta') then
    raise exception 'La caja de este documento ya se cerró';
  end if;
  update public.movimientos_caja
  set anulado = true, anulado_por = auth.uid(), anulado_at = now(), motivo_anulacion = trim(p_motivo)
  where id = p_id;
  perform public._auditar('anular_movimiento', v_mov.pedido_id, jsonb_build_object(
    'movimiento_id', p_id, 'tipo', v_mov.tipo, 'numero', v_mov.numero, 'valor', v_mov.valor, 'motivo', p_motivo));
end;
$$;

-- Traslado de efectivo a caja fuerte, banco u otra caja
create or replace function public.trasladar_efectivo(p_valor integer, p_destino text, p_banco_id bigint default null, p_notas text default null)
returns jsonb
language plpgsql security definer
set search_path = public
as $$
declare
  v_mov public.movimientos_caja;
begin
  if not public.puede_cobrar() then
    raise exception 'No autorizado';
  end if;
  if length(trim(coalesce(p_destino, ''))) < 3 then
    raise exception 'Escribe a dónde va el efectivo';
  end if;
  v_mov := public._insertar_movimiento('traslado', null, p_valor, 'efectivo', null, null,
    'Traslado a ' || trim(p_destino) || coalesce('. ' || nullif(trim(p_notas), ''), ''), p_banco_id);
  return to_jsonb(v_mov);
end;
$$;

-- ---------------------------------------------------------------------
-- Bonos de regalo y vales de consumo
-- ---------------------------------------------------------------------
create table public.bonos (
  id bigint generated always as identity primary key,
  codigo text not null unique,
  tipo text not null check (tipo in ('bono', 'vale')),
  tercero_id bigint references public.terceros (id),
  beneficiario text,
  valor_inicial integer not null check (valor_inicial > 0),
  saldo integer not null check (saldo >= 0),
  vence date,
  estado text not null default 'activo' check (estado in ('activo', 'agotado', 'anulado')),
  movimiento_id bigint references public.movimientos_caja (id),
  notas text,
  creado_por uuid references public.perfiles (id),
  created_at timestamptz not null default now()
);
alter table public.bonos enable row level security;
create policy "caja ve bonos" on public.bonos for select to authenticated using (public.puede_cobrar());
revoke insert, update, delete on public.bonos from authenticated, anon;

create or replace function public._crear_bono(p_tipo text, p_valor integer, p_tercero_id bigint, p_beneficiario text, p_vence date, p_notas text, p_movimiento_id bigint)
returns public.bonos
language plpgsql security definer
set search_path = public
as $$
declare
  v_codigo text;
  v_bono public.bonos;
begin
  if p_tipo not in ('bono', 'vale') then
    raise exception 'Tipo inválido';
  end if;
  loop
    v_codigo := upper(case when p_tipo = 'bono' then 'B' else 'V' end || substr(md5(random()::text || clock_timestamp()::text), 1, 6));
    exit when not exists (select 1 from public.bonos where codigo = v_codigo);
  end loop;
  insert into public.bonos (codigo, tipo, tercero_id, beneficiario, valor_inicial, saldo, vence, movimiento_id, notas, creado_por)
  values (v_codigo, p_tipo, p_tercero_id, nullif(trim(coalesce(p_beneficiario, '')), ''), p_valor, p_valor, p_vence,
          p_movimiento_id, nullif(trim(coalesce(p_notas, '')), ''), auth.uid())
  returning * into v_bono;
  return v_bono;
end;
$$;

create or replace function public.emitir_bono(
  p_tipo text,
  p_valor integer,
  p_forma_pago text default 'efectivo',
  p_beneficiario text default null,
  p_tercero_id bigint default null,
  p_vence date default null,
  p_notas text default null
)
returns jsonb
language plpgsql security definer
set search_path = public
as $$
declare
  v_mov public.movimientos_caja;
  v_bono public.bonos;
begin
  if not public.puede_cobrar() then
    raise exception 'No autorizado';
  end if;
  if p_beneficiario is null and p_tercero_id is null then
    raise exception 'Escribe a nombre de quién queda';
  end if;
  v_mov := public._insertar_movimiento('venta_bono', null, p_valor, coalesce(p_forma_pago, 'efectivo'), p_tercero_id, null,
    case when p_tipo = 'bono' then 'Bono de regalo' else 'Vale de consumo' end || coalesce(' para ' || nullif(trim(p_beneficiario), ''), ''));
  v_bono := public._crear_bono(p_tipo, p_valor, p_tercero_id, p_beneficiario, p_vence, p_notas, v_mov.id);
  return to_jsonb(v_bono);
end;
$$;

create or replace function public.anular_bono(p_id bigint, p_motivo text)
returns void
language plpgsql security definer
set search_path = public
as $$
declare
  v_bono public.bonos;
begin
  if not public.es_admin() then
    raise exception 'Solo un administrador anula bonos';
  end if;
  select * into v_bono from public.bonos where id = p_id for update;
  if not found or v_bono.estado = 'anulado' then
    raise exception 'El bono no existe o ya está anulado';
  end if;
  if v_bono.saldo <> v_bono.valor_inicial then
    raise exception 'El bono ya se usó. Solo se anulan bonos sin usar';
  end if;
  if v_bono.movimiento_id is not null then
    perform public.anular_movimiento(v_bono.movimiento_id, 'Anulación del bono ' || v_bono.codigo || ': ' || coalesce(p_motivo, ''));
  end if;
  update public.bonos set estado = 'anulado', saldo = 0 where id = p_id;
  perform public._auditar('anular_bono', null, jsonb_build_object('bono', v_bono.codigo, 'valor', v_bono.valor_inicial, 'motivo', p_motivo));
end;
$$;

-- ---------------------------------------------------------------------
-- Numeración de facturas
-- ---------------------------------------------------------------------
create or replace function public._siguiente_factura()
returns public.resoluciones
language plpgsql security definer
set search_path = public
as $$
declare
  v_res public.resoluciones;
begin
  select * into v_res from public.resoluciones where activa for update;
  if not found then
    return null;
  end if;
  if v_res.siguiente > v_res.hasta then
    raise exception 'Se acabó el rango de la resolución de facturación. Un administrador debe registrar la nueva en Parámetros';
  end if;
  if (now() at time zone 'America/Bogota')::date > v_res.vigente_hasta then
    raise exception 'La resolución de facturación está vencida. Un administrador debe registrar la nueva en Parámetros';
  end if;
  update public.resoluciones set siguiente = siguiente + 1 where id = v_res.id;
  return v_res;
end;
$$;

-- ---------------------------------------------------------------------
-- Cobro: formas de pago configurables, bonos, crédito y numeración
-- ---------------------------------------------------------------------
drop function if exists public.cobrar_pedido(bigint, integer, jsonb);
create or replace function public.cobrar_pedido(p_pedido_id bigint, p_propina integer, p_pagos jsonb, p_tercero_id bigint default null)
returns jsonb
language plpgsql security definer
set search_path = public
as $$
declare
  v_pedido public.pedidos;
  v_caja_id bigint;
  v_suma integer;
  v_pago record;
  v_forma public.formas_pago;
  v_tercero public.terceros;
  v_bono public.bonos;
  v_credito integer := 0;
  v_res public.resoluciones;
  v_presentes integer;
begin
  if not public.puede_cobrar() then
    raise exception 'Solo caja puede cobrar';
  end if;
  v_caja_id := public._caja_abierta();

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
  if p_tercero_id is not null then
    select * into v_tercero from public.terceros where id = p_tercero_id and activo;
    if not found then
      raise exception 'El tercero no existe o está inactivo';
    end if;
  end if;

  update public.pedidos set propina = p_propina, tercero_id = coalesce(p_tercero_id, tercero_id) where id = p_pedido_id;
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
    select * from jsonb_to_recordset(p_pagos) as x (metodo text, monto integer, referencia text)
  loop
    if v_pago.monto is null or v_pago.monto <= 0 then
      raise exception 'Monto de pago inválido';
    end if;
    select * into v_forma from public.formas_pago where codigo = v_pago.metodo;
    if not found or not v_forma.activo then
      raise exception 'La forma de pago % no está activa', coalesce(v_pago.metodo, '');
    end if;
    if v_forma.pide_referencia and v_pago.metodo in ('bono', 'retencion') and length(trim(coalesce(v_pago.referencia, ''))) = 0 then
      raise exception 'Escribe la referencia de %', v_forma.nombre;
    end if;

    if v_pago.metodo = 'bono' then
      select * into v_bono from public.bonos where codigo = upper(trim(v_pago.referencia)) for update;
      if not found or v_bono.estado <> 'activo' then
        raise exception 'El bono % no existe o no está activo', upper(trim(v_pago.referencia));
      end if;
      if v_bono.vence is not null and v_bono.vence < (now() at time zone 'America/Bogota')::date then
        raise exception 'El bono % está vencido', v_bono.codigo;
      end if;
      if v_bono.saldo < v_pago.monto then
        raise exception 'El bono % solo tiene saldo de %', v_bono.codigo, v_bono.saldo;
      end if;
      update public.bonos
      set saldo = saldo - v_pago.monto, estado = case when saldo - v_pago.monto = 0 then 'agotado' else 'activo' end
      where id = v_bono.id;
    elsif v_pago.metodo = 'credito' then
      v_credito := v_credito + v_pago.monto;
    end if;

    insert into public.pagos (pedido_id, caja_id, metodo, monto, referencia, recibido_por)
    values (p_pedido_id, v_caja_id, v_pago.metodo::public.metodo_pago, v_pago.monto,
            nullif(upper(trim(coalesce(v_pago.referencia, ''))), ''), auth.uid());
  end loop;

  if v_credito > 0 then
    if v_pedido.tercero_id is null then
      raise exception 'Para cobrar a crédito elige el tercero';
    end if;
    select * into v_tercero from public.terceros where id = v_pedido.tercero_id;
    if v_tercero.cupo_credito = 0 then
      raise exception '% no tiene cupo de crédito. Asígnalo en Tablas principales, Terceros', v_tercero.nombre;
    end if;
    if public.saldo_credito(v_tercero.id) + v_credito > v_tercero.cupo_credito then
      raise exception 'El crédito supera el cupo de %. Saldo actual %', v_tercero.nombre, public.saldo_credito(v_tercero.id);
    end if;
  end if;

  v_res := public._siguiente_factura();

  update public.pedidos
  set pagado = true, estado = 'cerrado', cerrado_at = now(), cerrado_por = auth.uid(), caja_id = v_caja_id,
      resolucion_id = v_res.id, factura_prefijo = v_res.prefijo, factura_numero = v_res.siguiente
  where id = p_pedido_id;

  select count(*) into v_presentes from public.asistencias a join public.trabajadores t on t.id = a.trabajador_id
  where a.salida_at is null and t.participa_propinas and t.activo;

  perform public._auditar('cobrar', p_pedido_id, jsonb_build_object(
    'total', v_pedido.total, 'propina', p_propina, 'pagos', p_pagos, 'caja_id', v_caja_id,
    'factura', coalesce(v_res.prefijo, '') || coalesce(v_res.siguiente::text, ''), 'presentes', v_presentes));

  return jsonb_build_object(
    'factura_prefijo', v_res.prefijo, 'factura_numero', v_res.siguiente, 'tipo_documento', v_res.tipo,
    'resolucion', v_res.numero, 'total', v_pedido.total, 'propina', p_propina, 'presentes_propina', v_presentes);
end;
$$;

-- ---------------------------------------------------------------------
-- Precios por lista en los pedidos de Rappi y DiDi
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
      v_base := public.precio_en_canal(v_prod.id, v_pedido.canal, true);
      v_var := '1/2 Rollo';
    else
      v_base := public.precio_en_canal(v_prod.id, v_pedido.canal, false);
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

-- ---------------------------------------------------------------------
-- Abrir mesa con los parámetros de órdenes de servicio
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

-- ---------------------------------------------------------------------
-- Devoluciones. Caja las solicita y un administrador las aprueba
-- ---------------------------------------------------------------------
create table public.devoluciones (
  id bigint generated always as identity primary key,
  pedido_id bigint not null references public.pedidos (id),
  items jsonb not null,
  valor integer not null check (valor > 0),
  motivo text not null,
  forma_reembolso text not null check (forma_reembolso in ('efectivo', 'tarjeta', 'transferencia', 'nequi', 'qr', 'vale')),
  estado text not null default 'pendiente' check (estado in ('pendiente', 'aprobada', 'rechazada')),
  solicitado_por uuid not null references public.perfiles (id),
  created_at timestamptz not null default now(),
  resuelto_por uuid references public.perfiles (id),
  resuelto_at timestamptz,
  nota text,
  movimiento_id bigint references public.movimientos_caja (id),
  bono_id bigint references public.bonos (id)
);
create index on public.devoluciones (pedido_id);
alter table public.devoluciones enable row level security;
create policy "caja ve devoluciones" on public.devoluciones for select to authenticated using (public.puede_cobrar());
revoke insert, update, delete on public.devoluciones from authenticated, anon;

create or replace function public.resolver_devolucion(p_id bigint, p_aprobar boolean, p_nota text default null)
returns void
language plpgsql security definer
set search_path = public
as $$
declare
  v_dev public.devoluciones;
  v_pedido public.pedidos;
  v_mov public.movimientos_caja;
  v_bono public.bonos;
begin
  if not public.es_admin() then
    raise exception 'Solo un administrador aprueba devoluciones';
  end if;
  select * into v_dev from public.devoluciones where id = p_id for update;
  if not found or v_dev.estado <> 'pendiente' then
    raise exception 'Esta devolución ya fue resuelta';
  end if;
  select * into v_pedido from public.pedidos where id = v_dev.pedido_id for update;

  if p_aprobar then
    if v_pedido.devuelto + v_dev.valor > v_pedido.subtotal - v_pedido.descuento + v_pedido.costo_domicilio then
      raise exception 'La devolución supera lo que se cobró';
    end if;
    if v_dev.forma_reembolso = 'vale' then
      v_bono := public._crear_bono('vale', v_dev.valor, v_pedido.tercero_id, coalesce(v_pedido.cliente_nombre, 'Cliente'),
        null, 'Saldo a favor por devolución de la orden ' || v_pedido.id, null);
    else
      v_mov := public._insertar_movimiento('devolucion', null, v_dev.valor, v_dev.forma_reembolso, v_pedido.tercero_id,
        v_pedido.id, 'Devolución ' || v_dev.id || ': ' || v_dev.motivo);
    end if;
    update public.pedidos set devuelto = devuelto + v_dev.valor where id = v_pedido.id;
  end if;

  update public.devoluciones
  set estado = case when p_aprobar then 'aprobada' else 'rechazada' end,
      resuelto_por = auth.uid(), resuelto_at = now(), nota = nullif(trim(coalesce(p_nota, '')), ''),
      movimiento_id = v_mov.id, bono_id = v_bono.id
  where id = p_id;
  perform public._auditar(case when p_aprobar then 'aprobar_devolucion' else 'rechazar_devolucion' end, v_pedido.id,
    jsonb_build_object('devolucion_id', p_id, 'valor', v_dev.valor, 'forma', v_dev.forma_reembolso, 'vale', v_bono.codigo));
end;
$$;

create or replace function public.solicitar_devolucion(p_pedido_id bigint, p_items jsonb, p_motivo text, p_forma_reembolso text)
returns jsonb
language plpgsql security definer
set search_path = public
as $$
declare
  v_pedido public.pedidos;
  v_it record;
  v_item public.pedido_items;
  v_ya integer;
  v_valor integer := 0;
  v_detalle jsonb := '[]';
  v_id bigint;
begin
  if not public.puede_cobrar() then
    raise exception 'Solo caja registra devoluciones';
  end if;
  if length(trim(coalesce(p_motivo, ''))) < 4 then
    raise exception 'Escribe el motivo de la devolución';
  end if;
  select * into v_pedido from public.pedidos where id = p_pedido_id;
  if not found or v_pedido.estado <> 'cerrado' then
    raise exception 'Solo se devuelven órdenes ya cobradas';
  end if;
  if p_items is null or jsonb_array_length(p_items) = 0 then
    raise exception 'Elige qué se devuelve';
  end if;

  for v_it in select * from jsonb_to_recordset(p_items) as x (item_id bigint, cantidad integer) loop
    select * into v_item from public.pedido_items where id = v_it.item_id and pedido_id = p_pedido_id and estado = 'activo';
    if not found then
      raise exception 'Un producto no pertenece a la orden';
    end if;
    select coalesce(sum((x ->> 'cantidad')::integer), 0) into v_ya
    from public.devoluciones d, jsonb_array_elements(d.items) x
    where d.pedido_id = p_pedido_id and d.estado <> 'rechazada' and (x ->> 'item_id')::bigint = v_item.id;
    if v_it.cantidad is null or v_it.cantidad < 1 or v_it.cantidad > v_item.cantidad - v_ya then
      raise exception 'Cantidad inválida para %', v_item.nombre;
    end if;
    v_valor := v_valor + v_item.precio_unitario * v_it.cantidad;
    v_detalle := v_detalle || jsonb_build_array(jsonb_build_object(
      'item_id', v_item.id, 'nombre', v_item.nombre, 'variante', v_item.variante, 'cantidad', v_it.cantidad,
      'valor', v_item.precio_unitario * v_it.cantidad));
  end loop;

  insert into public.devoluciones (pedido_id, items, valor, motivo, forma_reembolso, solicitado_por)
  values (p_pedido_id, v_detalle, v_valor, trim(p_motivo), p_forma_reembolso, auth.uid())
  returning id into v_id;
  perform public._auditar('solicitar_devolucion', p_pedido_id, jsonb_build_object('devolucion_id', v_id, 'valor', v_valor, 'items', v_detalle));

  if public.es_admin() then
    perform public.resolver_devolucion(v_id, true, 'Registrada por administración');
  end if;
  return (select to_jsonb(d) from public.devoluciones d where id = v_id);
end;
$$;

-- ---------------------------------------------------------------------
-- Cotizaciones y pedidos comerciales (encargos con fecha de entrega)
-- ---------------------------------------------------------------------
create table public.cotizaciones_venta (
  id bigint generated always as identity primary key,
  tercero_id bigint references public.terceros (id),
  cliente_nombre text not null,
  cliente_telefono text,
  items jsonb not null,
  subtotal integer not null,
  validez_dias integer not null default 8 check (validez_dias between 1 and 90),
  notas text,
  estado text not null default 'cotizacion' check (estado in ('cotizacion', 'pedido', 'entregado', 'anulado')),
  fecha_entrega timestamptz,
  anticipo integer not null default 0,
  bono_id bigint references public.bonos (id),
  pedido_id bigint references public.pedidos (id),
  creado_por uuid references public.perfiles (id),
  created_at timestamptz not null default now()
);
alter table public.cotizaciones_venta enable row level security;
create policy "caja ve cotizaciones" on public.cotizaciones_venta for select to authenticated using (public.puede_cobrar());
revoke insert, update, delete on public.cotizaciones_venta from authenticated, anon;

create or replace function public.guardar_cotizacion(
  p_id bigint,
  p_cliente_nombre text,
  p_cliente_telefono text,
  p_tercero_id bigint,
  p_items jsonb,
  p_validez_dias integer default 8,
  p_notas text default null
)
returns bigint
language plpgsql security definer
set search_path = public
as $$
declare
  v_it record;
  v_prod public.productos;
  v_precio integer;
  v_items jsonb := '[]';
  v_sub integer := 0;
  v_id bigint;
begin
  if not public.puede_cobrar() then
    raise exception 'No autorizado';
  end if;
  if length(trim(coalesce(p_cliente_nombre, ''))) < 2 then
    raise exception 'Escribe el nombre del cliente';
  end if;
  if p_items is null or jsonb_array_length(p_items) = 0 then
    raise exception 'Agrega al menos un producto';
  end if;
  for v_it in select * from jsonb_to_recordset(p_items) as x (producto_id bigint, variante text, cantidad integer) loop
    select * into v_prod from public.productos where id = v_it.producto_id and activo;
    if not found then
      raise exception 'Un producto ya no está disponible';
    end if;
    if v_it.cantidad is null or v_it.cantidad < 1 or v_it.cantidad > 999 then
      raise exception 'Cantidad inválida para %', v_prod.nombre;
    end if;
    v_precio := case when v_it.variante = 'medio' then coalesce(v_prod.precio_medio, v_prod.precio) else v_prod.precio end;
    v_sub := v_sub + v_precio * v_it.cantidad;
    v_items := v_items || jsonb_build_array(jsonb_build_object(
      'producto_id', v_prod.id, 'nombre', v_prod.nombre,
      'variante', case when v_it.variante = 'medio' and v_prod.precio_medio is not null then 'medio' else 'entero' end,
      'precio', v_precio, 'cantidad', v_it.cantidad));
  end loop;

  if p_id is null then
    insert into public.cotizaciones_venta (tercero_id, cliente_nombre, cliente_telefono, items, subtotal, validez_dias, notas, creado_por)
    values (p_tercero_id, trim(p_cliente_nombre), nullif(trim(coalesce(p_cliente_telefono, '')), ''), v_items, v_sub,
            coalesce(p_validez_dias, 8), nullif(trim(coalesce(p_notas, '')), ''), auth.uid())
    returning id into v_id;
  else
    update public.cotizaciones_venta
    set tercero_id = p_tercero_id, cliente_nombre = trim(p_cliente_nombre),
        cliente_telefono = nullif(trim(coalesce(p_cliente_telefono, '')), ''), items = v_items, subtotal = v_sub,
        validez_dias = coalesce(p_validez_dias, 8), notas = nullif(trim(coalesce(p_notas, '')), '')
    where id = p_id and estado = 'cotizacion'
    returning id into v_id;
    if v_id is null then
      raise exception 'Solo se editan cotizaciones que no se han convertido en pedido';
    end if;
  end if;
  perform public._auditar('guardar_cotizacion', null, jsonb_build_object('cotizacion_id', v_id, 'subtotal', v_sub));
  return v_id;
end;
$$;

create or replace function public.convertir_en_pedido_comercial(p_id bigint, p_fecha_entrega timestamptz, p_anticipo integer default 0, p_forma_pago text default 'efectivo')
returns jsonb
language plpgsql security definer
set search_path = public
as $$
declare
  v_cot public.cotizaciones_venta;
  v_bono jsonb;
begin
  if not public.puede_cobrar() then
    raise exception 'No autorizado';
  end if;
  select * into v_cot from public.cotizaciones_venta where id = p_id for update;
  if not found or v_cot.estado <> 'cotizacion' then
    raise exception 'Esta cotización ya no se puede convertir';
  end if;
  if p_fecha_entrega is null or p_fecha_entrega < now() - interval '1 hour' then
    raise exception 'Escribe una fecha de entrega futura';
  end if;
  if coalesce(p_anticipo, 0) < 0 or coalesce(p_anticipo, 0) > v_cot.subtotal then
    raise exception 'El anticipo no puede superar el valor del pedido';
  end if;
  if coalesce(p_anticipo, 0) > 0 then
    v_bono := public.emitir_bono('vale', p_anticipo, p_forma_pago, v_cot.cliente_nombre, v_cot.tercero_id, null,
      'Anticipo del pedido comercial ' || v_cot.id);
  end if;
  update public.cotizaciones_venta
  set estado = 'pedido', fecha_entrega = p_fecha_entrega, anticipo = coalesce(p_anticipo, 0), bono_id = (v_bono ->> 'id')::bigint
  where id = p_id;
  perform public._auditar('pedido_comercial', null, jsonb_build_object('cotizacion_id', p_id, 'entrega', p_fecha_entrega, 'anticipo', p_anticipo));
  return jsonb_build_object('id', p_id, 'vale', v_bono ->> 'codigo');
end;
$$;

-- Al llegar la fecha, la cotización se vuelve una orden normal para
-- cocina y se cobra con el vale del anticipo
create or replace function public.abrir_orden_de_cotizacion(p_id bigint)
returns bigint
language plpgsql security definer
set search_path = public
as $$
declare
  v_cot public.cotizaciones_venta;
  v_mesa bigint;
  v_pedido bigint;
begin
  if not public.puede_cobrar() then
    raise exception 'No autorizado';
  end if;
  select * into v_cot from public.cotizaciones_venta where id = p_id for update;
  if not found or v_cot.estado not in ('cotizacion', 'pedido') then
    raise exception 'Esta cotización ya se entregó o está anulada';
  end if;
  select id into v_mesa from public.mesas where tipo = 'llevar' and activo order by orden limit 1;
  if v_mesa is null then
    raise exception 'Falta la mesa Para llevar en el salón';
  end if;
  v_pedido := public.abrir_pedido(v_mesa, null, 'COT-' || v_cot.id, v_cot.cliente_nombre);
  perform public.enviar_a_cocina(v_pedido, (
    select jsonb_agg(jsonb_build_object('producto_id', x ->> 'producto_id', 'variante', x ->> 'variante', 'cantidad', x ->> 'cantidad'))
    from jsonb_array_elements(v_cot.items) x));
  update public.pedidos set tercero_id = v_cot.tercero_id, cliente_telefono = v_cot.cliente_telefono where id = v_pedido;
  update public.cotizaciones_venta set estado = 'entregado', pedido_id = v_pedido where id = p_id;
  return v_pedido;
end;
$$;

create or replace function public.anular_cotizacion(p_id bigint)
returns void
language plpgsql security definer
set search_path = public
as $$
begin
  if not public.puede_cobrar() then
    raise exception 'No autorizado';
  end if;
  update public.cotizaciones_venta set estado = 'anulado' where id = p_id and estado = 'cotizacion';
  if not found then
    raise exception 'Solo se anulan cotizaciones que no se han convertido. Si tiene anticipo, anula el vale';
  end if;
  perform public._auditar('anular_cotizacion', null, jsonb_build_object('cotizacion_id', p_id));
end;
$$;

-- ---------------------------------------------------------------------
-- Apertura y cierre de caja con conteo por denominación y declaración
-- por forma de pago
-- ---------------------------------------------------------------------
drop function if exists public.abrir_caja(integer);
create or replace function public.abrir_caja(p_base integer, p_conteo jsonb default null)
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
  insert into public.cajas (abierta_por, base_inicial, conteo_apertura) values (auth.uid(), p_base, p_conteo) returning id into v_id;
  perform public._auditar('abrir_caja', null, jsonb_build_object('caja_id', v_id, 'base', p_base));
  return v_id;
end;
$$;

drop function if exists public.cerrar_caja(integer, text);
create or replace function public.cerrar_caja(
  p_efectivo_contado integer,
  p_notas text default null,
  p_conteo jsonb default null,
  p_declarado jsonb default null
)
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

  v_esperado := public._efectivo_caja(v_caja.id);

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
    'factura_desde', (select coalesce(factura_prefijo, '') || factura_numero from public.pedidos
                      where caja_id = v_caja.id and factura_numero is not null order by factura_numero limit 1),
    'factura_hasta', (select coalesce(factura_prefijo, '') || factura_numero from public.pedidos
                      where caja_id = v_caja.id and factura_numero is not null order by factura_numero desc limit 1),
    'facturas', (select count(*) from public.pedidos where caja_id = v_caja.id and factura_numero is not null),
    'ingresos', (select coalesce(sum(valor), 0) from public.movimientos_caja where caja_id = v_caja.id and tipo = 'ingreso' and not anulado),
    'egresos', (select coalesce(sum(valor), 0) from public.movimientos_caja where caja_id = v_caja.id and tipo = 'egreso' and not anulado),
    'ingresos_efectivo', (select coalesce(sum(valor), 0) from public.movimientos_caja where caja_id = v_caja.id and tipo = 'ingreso' and not anulado and forma_pago = 'efectivo'),
    'egresos_efectivo', (select coalesce(sum(valor), 0) from public.movimientos_caja where caja_id = v_caja.id and tipo = 'egreso' and not anulado and forma_pago = 'efectivo'),
    'movimientos', coalesce((
      select jsonb_agg(jsonb_build_object('tipo', m.tipo, 'numero', m.numero, 'concepto', c.nombre, 'tercero', t.nombre,
        'pedido_id', m.pedido_id, 'valor', m.valor, 'forma_pago', m.forma_pago, 'descripcion', m.descripcion) order by m.id)
      from public.movimientos_caja m join public.conceptos_caja c on c.id = m.concepto_id
      left join public.terceros t on t.id = m.tercero_id
      where m.caja_id = v_caja.id and not m.anulado), '[]'),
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
      select count(*) from public.pedidos where estado in ('pendiente', 'abierto', 'listo', 'en_camino')),
    'valor_abierto', (
      select coalesce(sum(subtotal - descuento), 0) from public.pedidos where estado in ('pendiente', 'abierto', 'listo', 'en_camino')),
    'devoluciones', (
      select coalesce(sum(valor), 0) from public.devoluciones where estado = 'aprobada' and resuelto_at between v_caja.abierta_at and now())
  ) into v_resumen;

  update public.cajas
  set estado = 'cerrada',
      cerrada_por = auth.uid(),
      cerrada_at = now(),
      efectivo_esperado = v_esperado,
      efectivo_contado = p_efectivo_contado,
      diferencia = p_efectivo_contado - v_esperado,
      resumen = v_resumen,
      conteo_cierre = p_conteo,
      declarado = p_declarado,
      notas = nullif(trim(coalesce(p_notas, '')), '')
  where id = v_caja.id;

  -- Nadie queda marcado en el restaurante después del cierre
  update public.asistencias set salida_at = now(), salida_automatica = true, cerrado_por = auth.uid()
  where salida_at is null;

  perform public._auditar('cerrar_caja', null, jsonb_build_object(
    'caja_id', v_caja.id, 'esperado', v_esperado, 'contado', p_efectivo_contado,
    'diferencia', p_efectivo_contado - v_esperado));

  return (select to_jsonb(c) from public.cajas c where id = v_caja.id);
end;
$$;

-- Tablero del dueño con el efectivo real del cajón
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
