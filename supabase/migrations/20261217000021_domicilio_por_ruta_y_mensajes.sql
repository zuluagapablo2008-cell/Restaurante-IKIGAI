-- =====================================================================
-- Ikigai Fusion Food · Domicilio por ruta, barrio escrito, mensajes
-- automáticos del pedido y cortesías apagadas
--
-- 1. El valor del domicilio sale siempre de los km de la ruta más corta
--    en carro que mide Google desde el restaurante. El barrio ya no es
--    una lista: el cliente lo escribe y solo sirve de información.
-- 2. Si la dirección queda en duda, porque Google no la ubicó bien, la
--    ubicó lejos del área metropolitana o no respondió, el pedido entra
--    marcado para que caja revise bien la dirección.
-- 3. Los domicilios de la app no se pagan con datáfono. En el punto de
--    venta el datáfono sigue igual.
-- 4. El chat del pedido recibe mensajes automáticos con cada estado.
-- 5. Las cortesías quedan apagadas para evitar fraudes. Un administrador
--    o el dueño las puede volver a prender en Parámetros, Órdenes.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1 y 2. Barrio escrito y aviso de revisar la dirección
-- ---------------------------------------------------------------------
alter table public.pedidos
  add column if not exists barrio text check (barrio is null or length(barrio) <= 80),
  add column if not exists revisar_direccion boolean not null default false,
  add column if not exists revisar_motivo text;

alter table public.cotizaciones_domicilio
  add column if not exists revisar boolean not null default false,
  add column if not exists motivo text;
alter table public.cotizaciones_domicilio drop constraint if exists cotizaciones_domicilio_metodo_check;
alter table public.cotizaciones_domicilio
  add constraint cotizaciones_domicilio_metodo_check check (metodo in ('distancia', 'barrio', 'sin_medir'));

-- Caja quita el aviso cuando ya confirmó la dirección con el cliente
create or replace function public.confirmar_direccion(p_pedido_id bigint)
returns void
language plpgsql security definer
set search_path = public
as $$
begin
  if not public.puede_cobrar() then
    raise exception 'Solo caja confirma la dirección';
  end if;
  update public.pedidos set revisar_direccion = false where id = p_pedido_id and revisar_direccion;
  if found then
    perform public._auditar('confirmar_direccion', p_pedido_id, '{}'::jsonb);
  end if;
end;
$$;

-- ---------------------------------------------------------------------
-- Pedido de la app: sin lista de barrios, sin datáfono y con el aviso
-- ---------------------------------------------------------------------
drop function if exists public.crear_pedido_app(jsonb, public.tipo_entrega, text, text, public.metodo_pago, bigint, text, text, integer, text, text, uuid, boolean);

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
  p_bono_lluvia boolean default false,
  p_barrio text default null
)
returns bigint
language plpgsql security definer
set search_path = public
as $$
declare
  v_cfg public.configuracion;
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
    if length(trim(coalesce(p_direccion, ''))) < 5 then
      raise exception 'Escribe la dirección de entrega';
    end if;
    -- El valor sale solo de la cotización que hizo el servidor con Google
    if p_cotizacion_id is null then
      raise exception 'Espera a que se calcule el costo del domicilio con tu dirección';
    end if;
    select * into v_cot from public.cotizaciones_domicilio
    where id = p_cotizacion_id and cliente_id = auth.uid()
      and created_at > now() - interval '3 hours'
      and lower(trim(direccion)) = lower(trim(p_direccion));
    if not found then
      raise exception 'La dirección cambió. Espera a que se calcule de nuevo el domicilio';
    end if;
    v_costo := v_cot.costo;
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

  -- El datáfono es solo del punto de venta
  if p_metodo_pago = 'wompi' then
    if not v_cfg.wompi_activo then
      raise exception 'El pago en línea todavía no está disponible';
    end if;
  elsif p_metodo_pago = 'tarjeta' then
    raise exception 'Los pedidos de la app no se pagan con datáfono. Elige efectivo o transferencia';
  elsif p_metodo_pago in ('efectivo', 'transferencia', 'nequi') then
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
     referencia_direccion, barrio, costo_domicilio, recargo_lluvia, distancia_km, ubicacion_lat, ubicacion_lng,
     revisar_direccion, revisar_motivo, metodo_pago_previsto, paga_con, notas, creado_por)
  values
    ('app', 'pendiente', p_tipo_entrega, auth.uid(), v_nombre, trim(p_telefono),
     case when p_tipo_entrega = 'domicilio' then left(trim(p_direccion), 200) end,
     case when p_tipo_entrega = 'domicilio' then nullif(left(trim(coalesce(p_detalle_direccion, '')), 200), '') end,
     case when p_tipo_entrega = 'domicilio' then nullif(left(trim(coalesce(p_referencia, '')), 300), '') end,
     case when p_tipo_entrega = 'domicilio' then nullif(left(trim(coalesce(p_barrio, '')), 80), '') end,
     v_costo + v_lluvia, v_lluvia, v_cot.distancia_km, v_cot.lat, v_cot.lng,
     coalesce(v_cot.revisar, false), v_cot.motivo,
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
    'tipo_entrega', p_tipo_entrega, 'subtotal', v_subtotal, 'domicilio', v_costo + v_lluvia, 'km', v_cot.distancia_km,
    'revisar_direccion', coalesce(v_cot.revisar, false)));
  return v_id;
end;
$$;

revoke execute on function
  public.crear_pedido_app(jsonb, public.tipo_entrega, text, text, public.metodo_pago, bigint, text, text, integer, text, text, uuid, boolean, text),
  public.confirmar_direccion(bigint)
from public, anon;
grant execute on function
  public.crear_pedido_app(jsonb, public.tipo_entrega, text, text, public.metodo_pago, bigint, text, text, integer, text, text, uuid, boolean, text),
  public.confirmar_direccion(bigint)
to authenticated;

-- ---------------------------------------------------------------------
-- 4. Mensajes automáticos en el chat del pedido
-- ---------------------------------------------------------------------
alter table public.mensajes alter column autor_id drop not null;
alter table public.mensajes add column if not exists automatico boolean not null default false;

create or replace function public._mensaje_estado_pedido()
returns trigger
language plpgsql security definer
set search_path = public
as $$
declare
  v_texto text;
begin
  if new.canal <> 'app' then
    return new;
  end if;
  if tg_op = 'INSERT' then
    v_texto := 'Gracias por pedir en Ikigai. Estamos revisando tu pedido.';
  elsif new.estado is distinct from old.estado then
    v_texto := case new.estado
      when 'abierto' then case when old.estado = 'pendiente' then
        '¡Pedido aceptado! Ya lo estamos preparando en la cocina.' end
      when 'listo' then case when new.tipo_entrega = 'recoger' then
        'Tu pedido está listo. Ya puedes pasar a recogerlo.' end
      when 'en_camino' then
        'Ya despachamos tu pedido. Va en camino, estate pendiente para recibirlo.'
      when 'rechazado' then
        'Lo sentimos, no pudimos aceptar tu pedido. ' || coalesce(new.motivo_anulacion, '')
      when 'anulado' then
        'Tu pedido fue cancelado. Si tienes dudas, escríbenos por aquí.'
    end;
  end if;
  if v_texto is not null then
    insert into public.mensajes (pedido_id, autor_id, de_cliente, texto, automatico)
    values (new.id, null, false, left(trim(v_texto), 1000), true);
  end if;
  return new;
end;
$$;
revoke execute on function public._mensaje_estado_pedido() from public, anon, authenticated;

drop trigger if exists mensaje_estado_pedido on public.pedidos;
create trigger mensaje_estado_pedido after insert or update of estado on public.pedidos
for each row execute function public._mensaje_estado_pedido();

-- ---------------------------------------------------------------------
-- 5. Cortesías apagadas. Solo administración las prende
-- ---------------------------------------------------------------------
update public.parametros
set valores = valores || jsonb_build_object('cortesias_activas', false)
where seccion = 'ordenes' and not (valores ? 'cortesias_activas');

create or replace function public._proteger_controles_caja()
returns trigger
language plpgsql security definer
set search_path = public
as $$
begin
  if auth.uid() is not null and not public.es_admin() then
    if new.seccion = 'documentos_caja'
       and (new.valores -> 'tope_egreso_cajero' is distinct from old.valores -> 'tope_egreso_cajero'
            or new.valores -> 'cierre_ciego' is distinct from old.valores -> 'cierre_ciego') then
      raise exception 'El tope de egresos y el cierre ciego solo los cambia un administrador o el dueño';
    end if;
    if new.seccion = 'ordenes'
       and new.valores -> 'cortesias_activas' is distinct from old.valores -> 'cortesias_activas' then
      raise exception 'Las cortesías solo las prende o apaga un administrador o el dueño';
    end if;
  end if;
  return new;
end;
$$;

create or replace function public._bloquear_cortesias()
returns trigger
language plpgsql security definer
set search_path = public
as $$
begin
  if new.tipo = 'cortesia' and new.estado <> 'rechazada'
     and not coalesce((public.parametro('ordenes', 'cortesias_activas'))::boolean, false) then
    raise exception 'Las cortesías están desactivadas';
  end if;
  return new;
end;
$$;
revoke execute on function public._bloquear_cortesias() from public, anon, authenticated;

drop trigger if exists bloquear_cortesias on public.solicitudes;
create trigger bloquear_cortesias before insert or update of estado on public.solicitudes
for each row execute function public._bloquear_cortesias();
