-- =====================================================================
-- IKIGAI · Cuenta del cliente con nombre y apellido fijos
-- El nombre queda ligado a la cuenta porque más adelante habrá
-- beneficios por número de pedidos. El cliente no lo puede cambiar.
-- =====================================================================

alter table public.perfiles add column if not exists apellido text not null default '';

-- Al registrarse se guardan nombre y apellido
create or replace function public.crear_perfil_usuario()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.perfiles (id, nombre, apellido, rol, usuario, telefono)
  values (
    new.id,
    left(trim(coalesce(new.raw_user_meta_data ->> 'nombre', '')), 60),
    left(trim(coalesce(new.raw_user_meta_data ->> 'apellido', '')), 60),
    coalesce((new.raw_app_meta_data ->> 'rol')::public.rol_usuario, 'cliente'),
    new.raw_app_meta_data ->> 'usuario',
    new.raw_user_meta_data ->> 'telefono'
  );
  return new;
end;
$$;

-- Nadie cambia el nombre de un cliente una vez guardado, salvo el
-- dueño o un administrador para corregir un error
create or replace function public.proteger_nombre_cliente()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if old.rol = 'cliente'
     and auth.uid() is not null
     and not coalesce(public.es_admin(), false)
     and ((old.nombre <> '' and new.nombre is distinct from old.nombre)
       or (old.apellido <> '' and new.apellido is distinct from old.apellido)) then
    raise exception 'Tu nombre ya quedó registrado en tu cuenta y no se puede cambiar';
  end if;
  return new;
end;
$$;

drop trigger if exists nombre_cliente_fijo on public.perfiles;
create trigger nombre_cliente_fijo
before update on public.perfiles
for each row execute function public.proteger_nombre_cliente();

-- El cliente solo puede cambiar su celular desde la app
revoke update on public.perfiles from authenticated, anon;
grant update (telefono) on public.perfiles to authenticated;

-- Para cuentas que se crearon sin nombre o sin apellido: se completan una sola vez
create or replace function public.completar_mi_perfil(p_nombre text, p_apellido text, p_telefono text default null)
returns void
language plpgsql security definer
set search_path = public
as $$
declare
  v_perfil public.perfiles;
begin
  select * into v_perfil from public.perfiles where id = auth.uid();
  if not found then
    raise exception 'Inicia sesión';
  end if;
  if length(trim(coalesce(p_nombre, ''))) < 2 or length(trim(coalesce(p_apellido, ''))) < 2 then
    raise exception 'Escribe tu nombre y tu apellido';
  end if;
  update public.perfiles
  set nombre = case when nombre = '' then left(trim(p_nombre), 60) else nombre end,
      apellido = case when apellido = '' then left(trim(p_apellido), 60) else apellido end,
      telefono = coalesce(nullif(trim(coalesce(p_telefono, '')), ''), telefono)
  where id = auth.uid();
end;
$$;

revoke execute on function public.completar_mi_perfil(text, text, text) from public, anon;
grant execute on function public.completar_mi_perfil(text, text, text) to authenticated;

-- El pedido de la app siempre sale con el nombre registrado en la cuenta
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
  v_perfil public.perfiles;
  v_nombre text;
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
    ('app', 'pendiente', p_tipo_entrega, auth.uid(), v_nombre, trim(p_telefono),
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
  set telefono = coalesce(telefono, trim(p_telefono))
  where id = auth.uid();

  perform public._auditar('pedido_app', v_id, jsonb_build_object('tipo_entrega', p_tipo_entrega, 'subtotal', v_subtotal));
  return v_id;
end;
$$;
