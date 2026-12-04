-- =====================================================================
-- IKIGAI · Domicilio por distancia, factura del pedido y grupos de carta
-- =====================================================================

-- ---------------------------------------------------------------------
-- Ajustes del domicilio
-- ---------------------------------------------------------------------
alter table public.configuracion
  add column if not exists ciudad text not null default '',
  add column if not exists ubicacion_lat double precision,
  add column if not exists ubicacion_lng double precision,
  add column if not exists calculo_distancia boolean not null default false,
  add column if not exists domicilio_km_max numeric(4,1) not null default 10,
  add column if not exists lluvia_activa boolean not null default false,
  add column if not exists recargo_lluvia integer not null default 2000 check (recargo_lluvia >= 0);

-- Precio del domicilio según los kilómetros recorridos. Cada fila dice
-- cuánto cuesta un domicilio de hasta esa distancia.
create table if not exists public.tarifas_domicilio (
  hasta_km numeric(4,1) primary key check (hasta_km > 0),
  costo integer not null check (costo >= 0)
);
alter table public.tarifas_domicilio enable row level security;
create policy "todos leen tarifas" on public.tarifas_domicilio
  for select to anon, authenticated using (true);
create policy "dueno gestiona tarifas" on public.tarifas_domicilio
  for all to authenticated using (public.es_dueno()) with check (public.es_dueno());

-- Tabla del restaurante: hasta 1,5 km la mínima de 6.000 y luego cada 100 metros
insert into public.tarifas_domicilio (hasta_km, costo) values
  (1.5, 6000),
  (1.6, 6100),
  (1.7, 6300),
  (1.8, 6500),
  (1.9, 6700),
  (2.0, 6900),
  (2.1, 7100),
  (2.2, 7300),
  (2.3, 7500),
  (2.4, 7700),
  (2.5, 7900),
  (2.6, 8100),
  (2.7, 8300),
  (2.8, 8500),
  (2.9, 8700),
  (3.0, 8900),
  (3.1, 9000),
  (3.2, 9100),
  (3.3, 9200),
  (3.4, 9300),
  (3.5, 9400),
  (3.6, 9500),
  (3.7, 9600),
  (3.8, 9700),
  (3.9, 9800),
  (4.0, 9900),
  (4.1, 10000),
  (4.2, 10100),
  (4.3, 10200),
  (4.4, 10300),
  (4.5, 10400),
  (4.6, 10500),
  (4.7, 10600),
  (4.8, 10800),
  (4.9, 11000),
  (5.0, 11200),
  (5.1, 11400),
  (5.2, 11600),
  (5.3, 11800),
  (5.4, 12000),
  (5.5, 12200),
  (5.6, 12400),
  (5.7, 12600),
  (5.8, 12800),
  (5.9, 13000),
  (6.0, 13200),
  (6.1, 13400),
  (6.2, 13600),
  (6.3, 13800),
  (6.4, 14000),
  (6.5, 14200),
  (6.6, 14400),
  (6.7, 14600),
  (6.8, 14800),
  (6.9, 15000),
  (7.0, 15200),
  (7.1, 15400),
  (7.2, 15600),
  (7.3, 15800),
  (7.4, 16000),
  (7.5, 16200),
  (7.6, 16400),
  (7.7, 16600),
  (7.8, 16800),
  (7.9, 17000),
  (8.0, 17200),
  (8.1, 17300),
  (8.2, 17400),
  (8.3, 17500),
  (8.4, 17600),
  (8.5, 17700),
  (8.6, 17800),
  (8.7, 17900),
  (8.8, 18000),
  (8.9, 18100),
  (9.0, 18200),
  (9.1, 18300),
  (9.2, 18400),
  (9.3, 18500),
  (9.4, 18600),
  (9.5, 18700),
  (9.6, 18800),
  (9.7, 18900),
  (9.8, 19000),
  (9.9, 19100),
  (10.0, 19200)
on conflict (hasta_km) do nothing;

-- Costo para una distancia. Devuelve null si está fuera de cobertura.
create or replace function public.costo_domicilio_por_km(p_km numeric)
returns integer
language sql stable security definer
set search_path = public
as $$
  select t.costo
  from public.tarifas_domicilio t, public.configuracion c
  where c.id = 1
    and p_km >= 0
    and p_km <= c.domicilio_km_max
    and t.hasta_km >= ceil(p_km * 10) / 10.0
  order by t.hasta_km
  limit 1
$$;

-- ---------------------------------------------------------------------
-- Cotizaciones: las crea solo el servidor después de ubicar la dirección
-- en el mapa y medir la ruta. El cliente no puede inventarse un costo.
-- ---------------------------------------------------------------------
create table if not exists public.cotizaciones_domicilio (
  id uuid primary key default gen_random_uuid(),
  cliente_id uuid not null references public.perfiles (id) on delete cascade,
  zona_id bigint references public.zonas_domicilio (id),
  direccion text not null,
  direccion_encontrada text,
  lat double precision,
  lng double precision,
  distancia_km numeric(5,2) not null,
  costo integer not null,
  created_at timestamptz not null default now()
);
create index if not exists cotizaciones_cliente on public.cotizaciones_domicilio (cliente_id, created_at);
alter table public.cotizaciones_domicilio enable row level security;
create policy "cliente ve sus cotizaciones" on public.cotizaciones_domicilio
  for select to authenticated using (cliente_id = auth.uid() or public.es_staff());
revoke insert, update, delete on public.cotizaciones_domicilio from authenticated, anon;

-- ---------------------------------------------------------------------
-- Datos de entrega del pedido
-- ---------------------------------------------------------------------
alter table public.pedidos
  add column if not exists detalle_direccion text,
  add column if not exists distancia_km numeric(5,2),
  add column if not exists ubicacion_lat double precision,
  add column if not exists ubicacion_lng double precision,
  add column if not exists recargo_lluvia integer not null default 0,
  add column if not exists facturas_impresas integer not null default 0;

-- ---------------------------------------------------------------------
-- Grupos de la carta para la app: varias categorías bajo una tarjeta
-- ---------------------------------------------------------------------
alter table public.categorias add column if not exists grupo text;
update public.categorias set grupo = 'Rollos' where nombre in ('Rollos de festival', 'Rollos Ikigai', 'Rollos clásicos') and grupo is null;
update public.categorias set grupo = 'Especialidades' where nombre in ('Otras especialidades', 'Nigiris') and grupo is null;
update public.categorias set grupo = 'Ramen, bowls y wok' where nombre in ('Ramen y bowls', 'Arroz wok') and grupo is null;
update public.categorias set grupo = 'Bebidas' where nombre in ('Sodas saborizadas', 'Limonadas y jugos', 'Otras bebidas', 'Cervezas', 'Margaritas') and grupo is null;

-- Lo más pedido de los últimos 30 días, para la portada de la app
create or replace function public.productos_populares(p_limite integer default 8)
returns jsonb
language sql stable security definer
set search_path = public
as $$
  select coalesce(jsonb_agg(x.producto_id order by x.vendidos desc), '[]'::jsonb)
  from (
    select i.producto_id, sum(i.cantidad) as vendidos
    from public.pedido_items i
    join public.pedidos p on p.id = i.pedido_id
    join public.productos pr on pr.id = i.producto_id
    where p.estado = 'cerrado' and i.estado <> 'anulado'
      and p.created_at > now() - interval '30 days'
      and pr.activo and pr.en_app and not pr.agotado
    group by i.producto_id
    order by vendidos desc
    limit least(greatest(p_limite, 1), 24)
  ) x
$$;

-- ---------------------------------------------------------------------
-- Pedido de la app con barrio, dirección completa y costo por distancia
-- ---------------------------------------------------------------------
drop function if exists public.crear_pedido_app(jsonb, public.tipo_entrega, text, text, public.metodo_pago, bigint, text, text, integer, text);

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
  p_notas text default null,
  p_detalle_direccion text default null,
  p_cotizacion_id uuid default null,
  p_bono_lluvia boolean default false
)
returns bigint
language plpgsql security definer
set search_path = public
as $$
declare
  v_cfg public.configuracion;
  v_zona public.zonas_domicilio;
  v_cot public.cotizaciones_domicilio;
  v_perfil public.perfiles;
  v_nombre text;
  v_costo integer := 0;
  v_lluvia integer := 0;
  v_id bigint;
  v_subtotal integer;
begin
  if auth.uid() is null then
    raise exception 'Inicia sesión para hacer tu pedido';
  end if;
  select * into v_perfil from public.perfiles where id = auth.uid();
  v_nombre := trim(coalesce(v_perfil.nombre, '') || ' ' || coalesce(v_perfil.apellido, ''));
  if v_nombre = '' then
    v_nombre := trim(coalesce(p_nombre, ''));
  end if;

  select * into v_cfg from public.configuracion where id = 1;
  if not v_cfg.app_abierta then
    raise exception '%', coalesce(v_cfg.mensaje_cerrado, 'No estamos recibiendo pedidos en este momento');
  end if;
  if length(v_nombre) < 2 or length(regexp_replace(coalesce(p_telefono, ''), '\D', '', 'g')) < 7 then
    raise exception 'Escribe tu nombre y un teléfono válido';
  end if;

  if p_tipo_entrega = 'domicilio' then
    if not v_cfg.domicilio_activo then
      raise exception 'Los domicilios no están disponibles en este momento';
    end if;
    select * into v_zona from public.zonas_domicilio where id = p_zona_id and activo;
    if not found then
      raise exception 'Elige tu barrio';
    end if;
    if length(trim(coalesce(p_direccion, ''))) < 5 then
      raise exception 'Escribe la dirección de entrega';
    end if;
    if p_cotizacion_id is not null then
      select * into v_cot from public.cotizaciones_domicilio
      where id = p_cotizacion_id and cliente_id = auth.uid()
        and created_at > now() - interval '3 hours'
        and lower(trim(direccion)) = lower(trim(p_direccion));
      if not found then
        raise exception 'La dirección cambió. Espera a que se calcule de nuevo el domicilio';
      end if;
      v_costo := v_cot.costo;
    elsif v_cfg.calculo_distancia then
      raise exception 'Espera a que se calcule el costo del domicilio con tu dirección';
    else
      v_costo := v_zona.costo;
    end if;
    if v_cfg.lluvia_activa and coalesce(p_bono_lluvia, false) then
      v_lluvia := v_cfg.recargo_lluvia;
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
    (canal, estado, tipo_entrega, cliente_id, cliente_nombre, cliente_telefono, direccion, detalle_direccion,
     referencia_direccion, zona_id, costo_domicilio, recargo_lluvia, distancia_km, ubicacion_lat, ubicacion_lng,
     metodo_pago_previsto, paga_con, notas, creado_por)
  values
    ('app', 'pendiente', p_tipo_entrega, auth.uid(), v_nombre, trim(p_telefono),
     case when p_tipo_entrega = 'domicilio' then left(trim(p_direccion), 200) end,
     case when p_tipo_entrega = 'domicilio' then nullif(left(trim(coalesce(p_detalle_direccion, '')), 200), '') end,
     case when p_tipo_entrega = 'domicilio' then nullif(left(trim(coalesce(p_referencia, '')), 300), '') end,
     case when p_tipo_entrega = 'domicilio' then v_zona.id end,
     v_costo + v_lluvia, v_lluvia, v_cot.distancia_km, v_cot.lat, v_cot.lng,
     p_metodo_pago, p_paga_con, nullif(left(trim(coalesce(p_notas, '')), 500), ''), auth.uid())
  returning id into v_id;

  perform public._insertar_items(v_id, p_items, null);
  perform public._recalcular(v_id);

  select subtotal into v_subtotal from public.pedidos where id = v_id;
  if v_subtotal < v_cfg.pedido_minimo then
    raise exception 'El pedido mínimo es de $%', v_cfg.pedido_minimo;
  end if;

  update public.perfiles
  set telefono = coalesce(telefono, trim(p_telefono))
  where id = auth.uid();

  perform public._auditar('pedido_app', v_id, jsonb_build_object(
    'tipo_entrega', p_tipo_entrega, 'subtotal', v_subtotal, 'domicilio', v_costo + v_lluvia, 'km', v_cot.distancia_km));
  return v_id;
end;
$$;

-- ---------------------------------------------------------------------
-- Lluvia: caja la activa o la quita según el clima
-- ---------------------------------------------------------------------
create or replace function public.cambiar_lluvia(p_activa boolean)
returns void
language plpgsql security definer
set search_path = public
as $$
begin
  if not public.puede_cobrar() then
    raise exception 'Solo caja o administración pueden cambiar esto';
  end if;
  update public.configuracion set lluvia_activa = p_activa, updated_at = now() where id = 1;
  perform public._auditar('lluvia', null, jsonb_build_object('activa', p_activa));
end;
$$;

-- ---------------------------------------------------------------------
-- Factura: corregir datos antes de imprimirla, sin cerrar el pedido
-- ---------------------------------------------------------------------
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
  if not public.es_staff() then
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

-- Cambiar el valor del domicilio mueve plata: solo administración y queda registrado
create or replace function public.cambiar_costo_domicilio(p_pedido_id bigint, p_costo integer, p_motivo text)
returns void
language plpgsql security definer
set search_path = public
as $$
declare
  v_antes public.pedidos;
begin
  if not public.es_admin() then
    raise exception 'Solo un administrador o el dueño puede cambiar el valor del domicilio';
  end if;
  if p_costo is null or p_costo < 0 or p_costo > 200000 then
    raise exception 'Valor inválido';
  end if;
  if length(trim(coalesce(p_motivo, ''))) < 3 then
    raise exception 'Escribe el motivo del cambio';
  end if;
  select * into v_antes from public.pedidos where id = p_pedido_id for update;
  if v_antes.estado in ('cerrado', 'anulado', 'rechazado') or v_antes.tipo_entrega <> 'domicilio' then
    raise exception 'No se puede cambiar el domicilio de este pedido';
  end if;
  update public.pedidos set costo_domicilio = p_costo, recargo_lluvia = least(recargo_lluvia, p_costo) where id = p_pedido_id;
  perform public._recalcular(p_pedido_id);
  perform public._auditar('cambiar_domicilio', p_pedido_id, jsonb_build_object(
    'antes', v_antes.costo_domicilio, 'despues', p_costo, 'motivo', trim(p_motivo)));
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
  if not public.es_staff() then
    raise exception 'No autorizado';
  end if;
  update public.pedidos set facturas_impresas = facturas_impresas + 1 where id = p_pedido_id
  returning facturas_impresas into v_n;
  perform public._auditar(case when v_n > 1 then 'reimprimir_factura' else 'imprimir_factura' end, p_pedido_id,
    jsonb_build_object('vez', v_n));
  return v_n;
end;
$$;

-- ---------------------------------------------------------------------
-- Permisos
-- ---------------------------------------------------------------------
revoke execute on function
  public.crear_pedido_app(jsonb, public.tipo_entrega, text, text, public.metodo_pago, bigint, text, text, integer, text, text, uuid, boolean),
  public.cambiar_lluvia(boolean),
  public.editar_datos_factura(bigint, text, text, text, text, text, public.metodo_pago, integer, text),
  public.cambiar_costo_domicilio(bigint, integer, text),
  public.registrar_factura(bigint)
from public, anon;
grant execute on function
  public.crear_pedido_app(jsonb, public.tipo_entrega, text, text, public.metodo_pago, bigint, text, text, integer, text, text, uuid, boolean),
  public.cambiar_lluvia(boolean),
  public.editar_datos_factura(bigint, text, text, text, text, text, public.metodo_pago, integer, text),
  public.cambiar_costo_domicilio(bigint, integer, text),
  public.registrar_factura(bigint)
to authenticated;
grant execute on function public.costo_domicilio_por_km(numeric), public.productos_populares(integer) to anon, authenticated;
