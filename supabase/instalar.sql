-- IKIGAI · Instalación completa para pegar en el SQL Editor de Supabase
-- Generado a partir de supabase/migrations y supabase/seed.sql

-- ===== supabase/migrations/20261202000001_esquema.sql =====
-- =====================================================================
-- IKIGAI · Esquema principal
-- Sistema de restaurante: app del cliente, web del restaurante (POS y
-- meseros) y app del dueño. Toda la lógica sensible vive en funciones
-- de base de datos para que nadie pueda saltarse las reglas desde el
-- navegador.
-- =====================================================================

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------
-- Tipos
-- ---------------------------------------------------------------------
create type public.rol_usuario as enum ('cliente', 'mesero', 'cajero', 'admin', 'dueno');
create type public.canal_pedido as enum ('mesa', 'app', 'rappi', 'didi', 'llevar');
create type public.estado_pedido as enum ('pendiente', 'abierto', 'listo', 'en_camino', 'cerrado', 'anulado', 'rechazado');
create type public.estado_item as enum ('activo', 'anulacion_pendiente', 'anulado');
create type public.metodo_pago as enum ('efectivo', 'tarjeta', 'transferencia', 'nequi', 'wompi', 'rappi', 'didi');
create type public.tipo_solicitud as enum ('anular_item', 'anular_pedido', 'descuento');
create type public.estado_solicitud as enum ('pendiente', 'aprobada', 'rechazada');
create type public.tipo_mesa as enum ('mesa', 'rappi', 'didi', 'llevar');
create type public.tipo_entrega as enum ('mesa', 'domicilio', 'recoger');

-- ---------------------------------------------------------------------
-- Perfiles de usuario
-- ---------------------------------------------------------------------
create table public.perfiles (
  id uuid primary key references auth.users (id) on delete cascade,
  nombre text not null default '',
  rol public.rol_usuario not null default 'cliente',
  usuario text unique,
  telefono text,
  activo boolean not null default true,
  created_at timestamptz not null default now()
);

-- El rol se toma de app_metadata, que solo puede escribir el servidor.
-- Nunca de user_metadata, que el usuario controla.
create or replace function public.crear_perfil_usuario()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.perfiles (id, nombre, rol, usuario, telefono)
  values (
    new.id,
    coalesce(new.raw_user_meta_data ->> 'nombre', ''),
    coalesce((new.raw_app_meta_data ->> 'rol')::public.rol_usuario, 'cliente'),
    new.raw_app_meta_data ->> 'usuario',
    new.raw_user_meta_data ->> 'telefono'
  );
  return new;
end;
$$;

create trigger al_crear_usuario
after insert on auth.users
for each row execute function public.crear_perfil_usuario();

-- Supabase guarda app_metadata justo después de crear el usuario, por eso
-- el rol también se sincroniza cuando cambia en app_metadata.
create or replace function public.sincronizar_rol_usuario()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if (new.raw_app_meta_data ->> 'rol') is distinct from (old.raw_app_meta_data ->> 'rol')
     and (new.raw_app_meta_data ->> 'rol') is not null then
    update public.perfiles
    set rol = (new.raw_app_meta_data ->> 'rol')::public.rol_usuario
    where id = new.id;
  end if;
  if (new.raw_app_meta_data ->> 'usuario') is distinct from (old.raw_app_meta_data ->> 'usuario') then
    update public.perfiles set usuario = new.raw_app_meta_data ->> 'usuario' where id = new.id;
  end if;
  return new;
end;
$$;

create trigger al_actualizar_usuario
after update of raw_app_meta_data on auth.users
for each row execute function public.sincronizar_rol_usuario();

-- Funciones de rol usadas por las políticas de seguridad
create or replace function public.mi_rol()
returns public.rol_usuario
language sql stable security definer
set search_path = public
as $$
  select rol from public.perfiles where id = auth.uid() and activo
$$;

create or replace function public.es_staff()
returns boolean
language sql stable security definer
set search_path = public
as $$
  select coalesce(public.mi_rol() in ('mesero', 'cajero', 'admin', 'dueno'), false)
$$;

create or replace function public.puede_cobrar()
returns boolean
language sql stable security definer
set search_path = public
as $$
  select coalesce(public.mi_rol() in ('cajero', 'admin', 'dueno'), false)
$$;

create or replace function public.es_admin()
returns boolean
language sql stable security definer
set search_path = public
as $$
  select coalesce(public.mi_rol() in ('admin', 'dueno'), false)
$$;

create or replace function public.es_dueno()
returns boolean
language sql stable security definer
set search_path = public
as $$
  select coalesce(public.mi_rol() = 'dueno', false)
$$;

-- ---------------------------------------------------------------------
-- Configuración general (una sola fila)
-- ---------------------------------------------------------------------
create table public.configuracion (
  id integer primary key default 1 check (id = 1),
  nombre_negocio text not null default 'Ikigai Fusion Food',
  telefono text,
  direccion text,
  propina_sugerida integer not null default 10 check (propina_sugerida between 0 and 100),
  impuesto_consumo integer not null default 8 check (impuesto_consumo between 0 and 100),
  app_abierta boolean not null default true,
  mensaje_cerrado text default 'En este momento no estamos recibiendo pedidos por la app.',
  domicilio_activo boolean not null default true,
  recoger_activo boolean not null default true,
  contraentrega_activo boolean not null default true,
  wompi_activo boolean not null default false,
  wompi_llave_publica text,
  pedido_minimo integer not null default 0,
  updated_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- Carta
-- ---------------------------------------------------------------------
create table public.categorias (
  id bigint generated always as identity primary key,
  nombre text not null,
  descripcion text,
  imagen_url text,
  orden integer not null default 0,
  activo boolean not null default true
);

create table public.productos (
  id bigint generated always as identity primary key,
  categoria_id bigint not null references public.categorias (id),
  nombre text not null,
  descripcion text,
  precio integer not null check (precio >= 0),
  precio_medio integer check (precio_medio >= 0),
  imagen_url text,
  etiquetas text[] not null default '{}',
  activo boolean not null default true,
  agotado boolean not null default false,
  en_app boolean not null default true,
  orden integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index on public.productos (categoria_id);

create table public.promociones (
  id bigint generated always as identity primary key,
  nombre text not null,
  descripcion text,
  porcentaje integer not null check (porcentaje between 1 and 100),
  producto_id bigint references public.productos (id) on delete cascade,
  categoria_id bigint references public.categorias (id) on delete cascade,
  dias integer[],
  hora_inicio time,
  hora_fin time,
  desde date,
  hasta date,
  solo_app boolean not null default false,
  activo boolean not null default true,
  created_at timestamptz not null default now(),
  check (producto_id is not null or categoria_id is not null)
);

-- ---------------------------------------------------------------------
-- Salón y domicilios
-- ---------------------------------------------------------------------
create table public.mesas (
  id bigint generated always as identity primary key,
  nombre text not null,
  tipo public.tipo_mesa not null default 'mesa',
  zona text not null default 'Adentro',
  orden integer not null default 0,
  activo boolean not null default true
);

create table public.zonas_domicilio (
  id bigint generated always as identity primary key,
  nombre text not null,
  costo integer not null default 0 check (costo >= 0),
  activo boolean not null default true,
  orden integer not null default 0
);

-- ---------------------------------------------------------------------
-- Caja
-- ---------------------------------------------------------------------
create table public.cajas (
  id bigint generated always as identity primary key,
  estado text not null default 'abierta' check (estado in ('abierta', 'cerrada')),
  abierta_por uuid not null references public.perfiles (id),
  abierta_at timestamptz not null default now(),
  base_inicial integer not null default 0 check (base_inicial >= 0),
  cerrada_por uuid references public.perfiles (id),
  cerrada_at timestamptz,
  efectivo_esperado integer,
  efectivo_contado integer,
  diferencia integer,
  resumen jsonb,
  notas text
);
create unique index una_caja_abierta on public.cajas ((true)) where estado = 'abierta';

-- ---------------------------------------------------------------------
-- Pedidos
-- ---------------------------------------------------------------------
create table public.pedidos (
  id bigint generated always as identity primary key,
  canal public.canal_pedido not null,
  estado public.estado_pedido not null default 'abierto',
  tipo_entrega public.tipo_entrega not null default 'mesa',
  mesa_id bigint references public.mesas (id),
  mesero_id uuid references public.perfiles (id),
  cliente_id uuid references public.perfiles (id),
  cliente_nombre text,
  cliente_telefono text,
  direccion text,
  referencia_direccion text,
  zona_id bigint references public.zonas_domicilio (id),
  costo_domicilio integer not null default 0,
  metodo_pago_previsto public.metodo_pago,
  paga_con integer,
  referencia_externa text,
  personas integer,
  notas text,
  subtotal integer not null default 0,
  descuento integer not null default 0,
  descuento_motivo text,
  propina integer not null default 0,
  total integer not null default 0,
  pagado boolean not null default false,
  caja_id bigint references public.cajas (id),
  creado_por uuid references public.perfiles (id),
  cerrado_por uuid references public.perfiles (id),
  motivo_anulacion text,
  created_at timestamptz not null default now(),
  aceptado_at timestamptz,
  listo_at timestamptz,
  despachado_at timestamptz,
  cerrado_at timestamptz,
  anulado_at timestamptz
);
create index on public.pedidos (estado);
create index on public.pedidos (cerrado_at);
create index on public.pedidos (cliente_id);
create index on public.pedidos (mesa_id);
-- Una mesa física solo puede tener una cuenta abierta
create unique index una_cuenta_por_mesa on public.pedidos (mesa_id)
  where canal = 'mesa' and estado in ('abierto', 'listo');

create table public.comandas (
  id bigint generated always as identity primary key,
  pedido_id bigint not null references public.pedidos (id),
  tipo text not null default 'comanda' check (tipo in ('comanda', 'anulacion')),
  detalle jsonb not null,
  creada_por uuid references public.perfiles (id),
  created_at timestamptz not null default now(),
  impresa_at timestamptz,
  impresa_por uuid references public.perfiles (id)
);
create index on public.comandas (pedido_id);
create index comandas_por_imprimir on public.comandas (created_at) where impresa_at is null;

create table public.pedido_items (
  id bigint generated always as identity primary key,
  pedido_id bigint not null references public.pedidos (id),
  producto_id bigint references public.productos (id),
  comanda_id bigint references public.comandas (id),
  nombre text not null,
  variante text,
  precio_unitario integer not null,
  precio_original integer not null,
  cantidad integer not null check (cantidad > 0),
  notas text,
  estado public.estado_item not null default 'activo',
  creado_por uuid references public.perfiles (id),
  created_at timestamptz not null default now(),
  anulado_por uuid references public.perfiles (id),
  anulado_at timestamptz,
  motivo_anulacion text
);
create index on public.pedido_items (pedido_id);
create index on public.pedido_items (producto_id);

create table public.pagos (
  id bigint generated always as identity primary key,
  pedido_id bigint not null references public.pedidos (id),
  caja_id bigint references public.cajas (id),
  metodo public.metodo_pago not null,
  monto integer not null check (monto > 0),
  referencia text,
  recibido_por uuid references public.perfiles (id),
  created_at timestamptz not null default now()
);
create index on public.pagos (pedido_id);
create index on public.pagos (caja_id);

-- ---------------------------------------------------------------------
-- Control: solicitudes que requieren aprobación y auditoría
-- ---------------------------------------------------------------------
create table public.solicitudes (
  id bigint generated always as identity primary key,
  tipo public.tipo_solicitud not null,
  estado public.estado_solicitud not null default 'pendiente',
  pedido_id bigint not null references public.pedidos (id),
  item_id bigint references public.pedido_items (id),
  cantidad integer,
  monto integer,
  motivo text not null,
  solicitado_por uuid not null references public.perfiles (id),
  created_at timestamptz not null default now(),
  resuelto_por uuid references public.perfiles (id),
  resuelto_at timestamptz,
  nota_resolucion text
);
create index on public.solicitudes (estado);
create index on public.solicitudes (pedido_id);

create table public.auditoria (
  id bigint generated always as identity primary key,
  actor_id uuid references public.perfiles (id),
  actor_nombre text,
  actor_rol text,
  accion text not null,
  pedido_id bigint,
  detalle jsonb not null default '{}',
  created_at timestamptz not null default now()
);
create index on public.auditoria (created_at desc);
create index on public.auditoria (accion);

-- La auditoría no se puede modificar ni borrar
create or replace function public.bloquear_cambios_auditoria()
returns trigger language plpgsql as $$
begin
  raise exception 'La auditoría no se puede modificar ni borrar';
end;
$$;
create trigger auditoria_inmutable
before update or delete on public.auditoria
for each row execute function public.bloquear_cambios_auditoria();

-- Los pedidos y sus líneas nunca se borran, solo se anulan
create or replace function public.bloquear_borrado()
returns trigger language plpgsql as $$
begin
  raise exception 'Este registro no se puede borrar, solo anular';
end;
$$;
create trigger pedidos_sin_borrado before delete on public.pedidos
for each row execute function public.bloquear_borrado();
create trigger items_sin_borrado before delete on public.pedido_items
for each row execute function public.bloquear_borrado();
create trigger pagos_sin_borrado before delete on public.pagos
for each row execute function public.bloquear_borrado();

-- ---------------------------------------------------------------------
-- Chat cliente y restaurante
-- ---------------------------------------------------------------------
create table public.mensajes (
  id bigint generated always as identity primary key,
  pedido_id bigint not null references public.pedidos (id),
  autor_id uuid not null references public.perfiles (id) default auth.uid(),
  de_cliente boolean not null,
  texto text not null check (length(texto) between 1 and 1000),
  created_at timestamptz not null default now(),
  leido_at timestamptz
);
create index on public.mensajes (pedido_id, created_at);

-- ===== supabase/migrations/20261202000002_funciones.sql =====
-- =====================================================================
-- IKIGAI · Funciones de negocio
-- Todas las operaciones que mueven dinero, comandas o anulaciones pasan
-- por aquí. Cada una valida el rol de quien la llama y deja registro en
-- la auditoría.
-- =====================================================================

-- ---------------------------------------------------------------------
-- Utilidades internas
-- ---------------------------------------------------------------------
create or replace function public._ahora_local()
returns timestamp
language sql stable
as $$ select now() at time zone 'America/Bogota' $$;

create or replace function public._auditar(p_accion text, p_pedido_id bigint, p_detalle jsonb default '{}')
returns void
language plpgsql security definer
set search_path = public
as $$
declare
  v_perfil public.perfiles;
begin
  select * into v_perfil from public.perfiles where id = auth.uid();
  insert into public.auditoria (actor_id, actor_nombre, actor_rol, accion, pedido_id, detalle)
  values (auth.uid(), v_perfil.nombre, v_perfil.rol::text, p_accion, p_pedido_id, coalesce(p_detalle, '{}'));
end;
$$;

create or replace function public._recalcular(p_pedido_id bigint)
returns void
language plpgsql security definer
set search_path = public
as $$
begin
  update public.pedidos p
  set subtotal = coalesce((
    select sum(i.precio_unitario * i.cantidad)
    from public.pedido_items i
    where i.pedido_id = p.id and i.estado <> 'anulado'
  ), 0)
  where p.id = p_pedido_id;

  update public.pedidos
  set total = greatest(subtotal - descuento, 0) + costo_domicilio + propina
  where id = p_pedido_id;
end;
$$;

-- Porcentaje de promoción vigente para un producto en un canal
create or replace function public._porcentaje_promo(p_producto_id bigint, p_categoria_id bigint, p_canal public.canal_pedido)
returns integer
language sql stable security definer
set search_path = public
as $$
  select coalesce(max(pr.porcentaje), 0)
  from public.promociones pr
  where pr.activo
    and (pr.producto_id = p_producto_id or (pr.producto_id is null and pr.categoria_id = p_categoria_id))
    and (not pr.solo_app or p_canal = 'app')
    and (pr.desde is null or pr.desde <= public._ahora_local()::date)
    and (pr.hasta is null or pr.hasta >= public._ahora_local()::date)
    and (pr.dias is null or extract(dow from public._ahora_local())::int = any (pr.dias))
    and (pr.hora_inicio is null or public._ahora_local()::time >= pr.hora_inicio)
    and (pr.hora_fin is null or public._ahora_local()::time <= pr.hora_fin)
$$;

-- Promociones vigentes ahora, para mostrar precios en la app y el POS
create or replace function public.promociones_vigentes(p_canal public.canal_pedido default 'app')
returns table (producto_id bigint, porcentaje integer)
language sql stable security definer
set search_path = public
as $$
  select p.id, public._porcentaje_promo(p.id, p.categoria_id, p_canal)
  from public.productos p
  where p.activo and public._porcentaje_promo(p.id, p.categoria_id, p_canal) > 0
$$;

-- Encabezado que se imprime en cada comanda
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
    'fecha', to_char(public._ahora_local(), 'YYYY-MM-DD HH24:MI')
  )
  from public.pedidos p
  left join public.mesas m on m.id = p.mesa_id
  left join public.perfiles pe on pe.id = coalesce(auth.uid(), p.mesero_id)
  where p.id = p_pedido_id
$$;

-- Inserta líneas calculando el precio en el servidor. Devuelve el detalle para la comanda.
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
      v_base := v_prod.precio_medio;
      v_var := '1/2 Rollo';
    else
      v_base := v_prod.precio;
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

-- Comanda de anulación para que cocina sepa que no debe preparar algo
create or replace function public._comanda_anulacion(p_pedido_id bigint, p_items jsonb, p_motivo text)
returns void
language plpgsql security definer
set search_path = public
as $$
begin
  if p_items is null or jsonb_array_length(p_items) = 0 then
    return;
  end if;
  insert into public.comandas (pedido_id, tipo, detalle, creada_por)
  values (p_pedido_id, 'anulacion',
          public._encabezado_comanda(p_pedido_id) || jsonb_build_object('items', p_items, 'motivo', p_motivo),
          auth.uid());
end;
$$;

-- ---------------------------------------------------------------------
-- Mesas y pedidos del salón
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

create or replace function public.enviar_a_cocina(p_pedido_id bigint, p_items jsonb)
returns bigint
language plpgsql security definer
set search_path = public
as $$
declare
  v_pedido public.pedidos;
  v_comanda_id bigint;
  v_detalle jsonb;
begin
  if not public.es_staff() then
    raise exception 'No autorizado';
  end if;

  select * into v_pedido from public.pedidos where id = p_pedido_id for update;
  if not found then
    raise exception 'Pedido no encontrado';
  end if;
  if v_pedido.estado not in ('abierto', 'listo') then
    raise exception 'Este pedido no está abierto';
  end if;

  insert into public.comandas (pedido_id, tipo, detalle, creada_por)
  values (p_pedido_id, 'comanda', '{}', auth.uid())
  returning id into v_comanda_id;

  v_detalle := public._insertar_items(p_pedido_id, p_items, v_comanda_id);

  update public.comandas
  set detalle = public._encabezado_comanda(p_pedido_id) || jsonb_build_object('items', v_detalle)
  where id = v_comanda_id;

  if v_pedido.estado = 'listo' then
    update public.pedidos set estado = 'abierto' where id = p_pedido_id;
  end if;

  perform public._recalcular(p_pedido_id);
  perform public._auditar('enviar_cocina', p_pedido_id, jsonb_build_object('comanda_id', v_comanda_id, 'items', v_detalle));
  return v_comanda_id;
end;
$$;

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
  if exists (select 1 from public.pedidos where mesa_id = p_mesa_id and canal = 'mesa' and estado in ('abierto', 'listo')) then
    raise exception 'La mesa destino ya tiene una cuenta abierta';
  end if;
  select nombre into v_origen from public.mesas where id = v_pedido.mesa_id;
  update public.pedidos set mesa_id = p_mesa_id where id = p_pedido_id;
  perform public._auditar('mover_mesa', p_pedido_id, jsonb_build_object('desde', v_origen, 'hacia', v_mesa.nombre));
end;
$$;

create or replace function public.actualizar_estado_pedido(p_pedido_id bigint, p_estado public.estado_pedido)
returns void
language plpgsql security definer
set search_path = public
as $$
declare
  v_pedido public.pedidos;
begin
  if not public.es_staff() then
    raise exception 'No autorizado';
  end if;
  select * into v_pedido from public.pedidos where id = p_pedido_id for update;
  if not found then
    raise exception 'Pedido no encontrado';
  end if;

  if p_estado = 'listo' and v_pedido.estado = 'abierto' then
    update public.pedidos set estado = 'listo', listo_at = now() where id = p_pedido_id;
  elsif p_estado = 'en_camino' and v_pedido.estado in ('abierto', 'listo') and v_pedido.tipo_entrega = 'domicilio' then
    update public.pedidos set estado = 'en_camino', despachado_at = now() where id = p_pedido_id;
  elsif p_estado = 'abierto' and v_pedido.estado = 'listo' then
    update public.pedidos set estado = 'abierto' where id = p_pedido_id;
  else
    raise exception 'Cambio de estado no permitido';
  end if;

  perform public._auditar('cambiar_estado', p_pedido_id, jsonb_build_object('de', v_pedido.estado, 'a', p_estado));
end;
$$;

create or replace function public.marcar_comanda_impresa(p_comanda_id bigint)
returns void
language plpgsql security definer
set search_path = public
as $$
begin
  if not public.es_staff() then
    raise exception 'No autorizado';
  end if;
  update public.comandas set impresa_at = now(), impresa_por = auth.uid()
  where id = p_comanda_id and impresa_at is null;
end;
$$;

create or replace function public.registrar_reimpresion(p_comanda_id bigint)
returns void
language plpgsql security definer
set search_path = public
as $$
declare
  v_pedido_id bigint;
begin
  if not public.es_staff() then
    raise exception 'No autorizado';
  end if;
  select pedido_id into v_pedido_id from public.comandas where id = p_comanda_id;
  perform public._auditar('reimprimir_comanda', v_pedido_id, jsonb_build_object('comanda_id', p_comanda_id));
end;
$$;

-- ---------------------------------------------------------------------
-- Anulaciones y descuentos con aprobación
-- Meseros y cajeros solicitan. Un admin o el dueño aprueba.
-- Lo que pide un admin o el dueño se aplica de una vez, pero queda en
-- la auditoría igual.
-- ---------------------------------------------------------------------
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
          (pedido_id, producto_id, comanda_id, nombre, variante, precio_unitario, precio_original, cantidad, notas,
           estado, creado_por, created_at, anulado_por, anulado_at, motivo_anulacion)
        values
          (v_item.pedido_id, v_item.producto_id, v_item.comanda_id, v_item.nombre, v_item.variante, v_item.precio_unitario,
           v_item.precio_original, v_s.cantidad, v_item.notas, 'anulado', v_item.creado_por, v_item.created_at,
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

create or replace function public.solicitar_anulacion_item(p_item_id bigint, p_motivo text, p_cantidad integer default null)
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
    raise exception 'Escribe el motivo de la anulación';
  end if;

  select * into v_item from public.pedido_items where id = p_item_id for update;
  if not found then
    raise exception 'Producto no encontrado';
  end if;
  if v_item.estado <> 'activo' then
    raise exception 'Este producto ya tiene una anulación en curso o está anulado';
  end if;
  select * into v_pedido from public.pedidos where id = v_item.pedido_id;
  if v_pedido.pagado or v_pedido.estado in ('cerrado', 'anulado', 'rechazado') then
    raise exception 'El pedido ya está cerrado';
  end if;

  v_cant := coalesce(p_cantidad, v_item.cantidad);
  if v_cant < 1 or v_cant > v_item.cantidad then
    raise exception 'Cantidad a anular inválida';
  end if;

  insert into public.solicitudes (tipo, pedido_id, item_id, cantidad, motivo, solicitado_por)
  values ('anular_item', v_item.pedido_id, p_item_id, v_cant, trim(p_motivo), auth.uid())
  returning id into v_id;

  update public.pedido_items set estado = 'anulacion_pendiente' where id = p_item_id;

  perform public._auditar('solicitar_anulacion_item', v_item.pedido_id, jsonb_build_object(
    'solicitud_id', v_id, 'producto', v_item.nombre, 'variante', v_item.variante, 'cantidad', v_cant,
    'valor', v_item.precio_unitario * v_cant, 'motivo', trim(p_motivo), 'ya_en_cocina', v_item.comanda_id is not null));

  if public.es_admin() then
    perform public._aplicar_solicitud(v_id, true, 'Aplicada directamente por administrador');
  end if;
  return v_id;
end;
$$;

create or replace function public.solicitar_anulacion_pedido(p_pedido_id bigint, p_motivo text)
returns bigint
language plpgsql security definer
set search_path = public
as $$
declare
  v_pedido public.pedidos;
  v_id bigint;
begin
  if not public.es_staff() then
    raise exception 'No autorizado';
  end if;
  if length(trim(coalesce(p_motivo, ''))) < 3 then
    raise exception 'Escribe el motivo de la anulación';
  end if;

  select * into v_pedido from public.pedidos where id = p_pedido_id for update;
  if not found then
    raise exception 'Pedido no encontrado';
  end if;
  if v_pedido.pagado or v_pedido.estado in ('cerrado', 'anulado', 'rechazado') then
    raise exception 'El pedido ya está cerrado';
  end if;

  -- Una cuenta vacía se puede cerrar sin aprobación, no hay nada que robar
  if not exists (select 1 from public.pedido_items where pedido_id = p_pedido_id and estado <> 'anulado') then
    update public.pedidos set estado = 'anulado', anulado_at = now(), motivo_anulacion = trim(p_motivo)
    where id = p_pedido_id;
    perform public._auditar('anular_pedido_vacio', p_pedido_id, jsonb_build_object('motivo', trim(p_motivo)));
    return null;
  end if;

  if exists (select 1 from public.solicitudes where pedido_id = p_pedido_id and tipo = 'anular_pedido' and estado = 'pendiente') then
    raise exception 'Ya hay una solicitud de anulación pendiente para este pedido';
  end if;

  insert into public.solicitudes (tipo, pedido_id, motivo, monto, solicitado_por)
  values ('anular_pedido', p_pedido_id, trim(p_motivo), v_pedido.subtotal, auth.uid())
  returning id into v_id;

  perform public._auditar('solicitar_anulacion_pedido', p_pedido_id, jsonb_build_object(
    'solicitud_id', v_id, 'valor', v_pedido.subtotal, 'motivo', trim(p_motivo)));

  if public.es_admin() then
    perform public._aplicar_solicitud(v_id, true, 'Aplicada directamente por administrador');
  end if;
  return v_id;
end;
$$;

create or replace function public.solicitar_descuento(p_pedido_id bigint, p_monto integer, p_motivo text)
returns bigint
language plpgsql security definer
set search_path = public
as $$
declare
  v_pedido public.pedidos;
  v_id bigint;
begin
  if not public.es_staff() then
    raise exception 'No autorizado';
  end if;
  if length(trim(coalesce(p_motivo, ''))) < 3 then
    raise exception 'Escribe el motivo del descuento';
  end if;
  select * into v_pedido from public.pedidos where id = p_pedido_id for update;
  if v_pedido.pagado or v_pedido.estado in ('cerrado', 'anulado', 'rechazado') then
    raise exception 'El pedido ya está cerrado';
  end if;
  if p_monto is null or p_monto < 0 or p_monto > v_pedido.subtotal then
    raise exception 'El descuento debe estar entre 0 y el subtotal';
  end if;
  if exists (select 1 from public.solicitudes where pedido_id = p_pedido_id and tipo = 'descuento' and estado = 'pendiente') then
    raise exception 'Ya hay un descuento pendiente de aprobación';
  end if;

  insert into public.solicitudes (tipo, pedido_id, monto, motivo, solicitado_por)
  values ('descuento', p_pedido_id, p_monto, trim(p_motivo), auth.uid())
  returning id into v_id;

  perform public._auditar('solicitar_descuento', p_pedido_id, jsonb_build_object(
    'solicitud_id', v_id, 'monto', p_monto, 'motivo', trim(p_motivo)));

  if public.es_admin() then
    perform public._aplicar_solicitud(v_id, true, 'Aplicado directamente por administrador');
  end if;
  return v_id;
end;
$$;

create or replace function public.resolver_solicitud(p_id bigint, p_aprobar boolean, p_nota text default null)
returns void
language plpgsql security definer
set search_path = public
as $$
declare
  v_s public.solicitudes;
begin
  if not public.es_admin() then
    raise exception 'Solo un administrador o el dueño puede aprobar';
  end if;
  select * into v_s from public.solicitudes where id = p_id;
  if not found then
    raise exception 'Solicitud no encontrada';
  end if;
  if v_s.solicitado_por = auth.uid() and not public.es_dueno() then
    raise exception 'No puedes aprobar tu propia solicitud';
  end if;
  perform public._aplicar_solicitud(p_id, p_aprobar, p_nota);
end;
$$;

-- ---------------------------------------------------------------------
-- Caja y cobro
-- ---------------------------------------------------------------------
create or replace function public.abrir_caja(p_base integer)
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
  insert into public.cajas (abierta_por, base_inicial) values (auth.uid(), p_base) returning id into v_id;
  perform public._auditar('abrir_caja', null, jsonb_build_object('caja_id', v_id, 'base', p_base));
  return v_id;
end;
$$;

create or replace function public.cobrar_pedido(p_pedido_id bigint, p_propina integer, p_pagos jsonb)
returns void
language plpgsql security definer
set search_path = public
as $$
declare
  v_pedido public.pedidos;
  v_caja_id bigint;
  v_suma integer;
  v_pago record;
begin
  if not public.puede_cobrar() then
    raise exception 'Solo caja puede cobrar';
  end if;

  select id into v_caja_id from public.cajas where estado = 'abierta';
  if v_caja_id is null then
    raise exception 'Primero hay que abrir la caja';
  end if;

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

  update public.pedidos set propina = p_propina where id = p_pedido_id;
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
    select * from jsonb_to_recordset(p_pagos) as x (metodo public.metodo_pago, monto integer, referencia text)
  loop
    if v_pago.monto is null or v_pago.monto <= 0 then
      raise exception 'Monto de pago inválido';
    end if;
    insert into public.pagos (pedido_id, caja_id, metodo, monto, referencia, recibido_por)
    values (p_pedido_id, v_caja_id, v_pago.metodo, v_pago.monto, nullif(trim(coalesce(v_pago.referencia, '')), ''), auth.uid());
  end loop;

  update public.pedidos
  set pagado = true, estado = 'cerrado', cerrado_at = now(), cerrado_por = auth.uid(), caja_id = v_caja_id
  where id = p_pedido_id;

  perform public._auditar('cobrar', p_pedido_id, jsonb_build_object(
    'total', v_pedido.total, 'propina', p_propina, 'pagos', p_pagos, 'caja_id', v_caja_id));
end;
$$;

create or replace function public.cerrar_caja(p_efectivo_contado integer, p_notas text default null)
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

  select v_caja.base_inicial + coalesce(sum(monto), 0) into v_esperado
  from public.pagos where caja_id = v_caja.id and metodo = 'efectivo';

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
      select count(*) from public.pedidos where estado in ('pendiente', 'abierto', 'listo', 'en_camino'))
  ) into v_resumen;

  update public.cajas
  set estado = 'cerrada',
      cerrada_por = auth.uid(),
      cerrada_at = now(),
      efectivo_esperado = v_esperado,
      efectivo_contado = p_efectivo_contado,
      diferencia = p_efectivo_contado - v_esperado,
      resumen = v_resumen,
      notas = nullif(trim(coalesce(p_notas, '')), '')
  where id = v_caja.id;

  perform public._auditar('cerrar_caja', null, jsonb_build_object(
    'caja_id', v_caja.id, 'esperado', v_esperado, 'contado', p_efectivo_contado,
    'diferencia', p_efectivo_contado - v_esperado));

  return (select to_jsonb(c) from public.cajas c where id = v_caja.id);
end;
$$;

-- ---------------------------------------------------------------------
-- Pedidos de la app del cliente
-- ---------------------------------------------------------------------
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
  v_id bigint;
  v_subtotal integer;
begin
  if auth.uid() is null then
    raise exception 'Inicia sesión para hacer tu pedido';
  end if;
  select * into v_cfg from public.configuracion where id = 1;
  if not v_cfg.app_abierta then
    raise exception '%', coalesce(v_cfg.mensaje_cerrado, 'No estamos recibiendo pedidos en este momento');
  end if;
  if length(trim(coalesce(p_nombre, ''))) < 2 or length(regexp_replace(coalesce(p_telefono, ''), '\D', '', 'g')) < 7 then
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
    ('app', 'pendiente', p_tipo_entrega, auth.uid(), trim(p_nombre), trim(p_telefono),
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
  set telefono = coalesce(telefono, trim(p_telefono)),
      nombre = case when nombre = '' then trim(p_nombre) else nombre end
  where id = auth.uid();

  perform public._auditar('pedido_app', v_id, jsonb_build_object('tipo_entrega', p_tipo_entrega, 'subtotal', v_subtotal));
  return v_id;
end;
$$;

create or replace function public.aceptar_pedido_app(p_pedido_id bigint)
returns bigint
language plpgsql security definer
set search_path = public
as $$
declare
  v_pedido public.pedidos;
  v_comanda_id bigint;
  v_items jsonb;
begin
  if not public.es_staff() then
    raise exception 'No autorizado';
  end if;
  select * into v_pedido from public.pedidos where id = p_pedido_id for update;
  if v_pedido.estado <> 'pendiente' then
    raise exception 'Este pedido ya fue atendido';
  end if;

  update public.pedidos set estado = 'abierto', aceptado_at = now(), mesero_id = auth.uid() where id = p_pedido_id;

  select coalesce(jsonb_agg(jsonb_build_object('nombre', nombre, 'variante', variante, 'cantidad', cantidad, 'notas', notas) order by id), '[]')
  into v_items
  from public.pedido_items where pedido_id = p_pedido_id and estado = 'activo';

  insert into public.comandas (pedido_id, tipo, detalle, creada_por)
  values (p_pedido_id, 'comanda', public._encabezado_comanda(p_pedido_id) || jsonb_build_object('items', v_items), auth.uid())
  returning id into v_comanda_id;

  update public.pedido_items set comanda_id = v_comanda_id where pedido_id = p_pedido_id and comanda_id is null;

  perform public._auditar('aceptar_pedido_app', p_pedido_id, jsonb_build_object('comanda_id', v_comanda_id));
  return v_comanda_id;
end;
$$;

create or replace function public.rechazar_pedido_app(p_pedido_id bigint, p_motivo text)
returns void
language plpgsql security definer
set search_path = public
as $$
declare
  v_pedido public.pedidos;
begin
  if not public.puede_cobrar() then
    raise exception 'Solo caja o administración puede rechazar pedidos';
  end if;
  if length(trim(coalesce(p_motivo, ''))) < 3 then
    raise exception 'Escribe el motivo para el cliente';
  end if;
  select * into v_pedido from public.pedidos where id = p_pedido_id for update;
  if v_pedido.estado <> 'pendiente' then
    raise exception 'Este pedido ya fue atendido';
  end if;
  update public.pedido_items set estado = 'anulado', anulado_at = now(), anulado_por = auth.uid(), motivo_anulacion = trim(p_motivo)
  where pedido_id = p_pedido_id;
  update public.pedidos set estado = 'rechazado', anulado_at = now(), motivo_anulacion = trim(p_motivo) where id = p_pedido_id;
  perform public._recalcular(p_pedido_id);
  perform public._auditar('rechazar_pedido_app', p_pedido_id, jsonb_build_object('motivo', trim(p_motivo)));
end;
$$;

create or replace function public.cancelar_mi_pedido(p_pedido_id bigint)
returns void
language plpgsql security definer
set search_path = public
as $$
declare
  v_pedido public.pedidos;
begin
  select * into v_pedido from public.pedidos where id = p_pedido_id and cliente_id = auth.uid() for update;
  if not found then
    raise exception 'Pedido no encontrado';
  end if;
  if v_pedido.estado <> 'pendiente' then
    raise exception 'El restaurante ya está preparando tu pedido. Escríbenos por el chat.';
  end if;
  update public.pedido_items set estado = 'anulado', anulado_at = now(), motivo_anulacion = 'Cancelado por el cliente'
  where pedido_id = p_pedido_id;
  update public.pedidos set estado = 'anulado', anulado_at = now(), motivo_anulacion = 'Cancelado por el cliente'
  where id = p_pedido_id;
  perform public._recalcular(p_pedido_id);
  perform public._auditar('cliente_cancela', p_pedido_id, '{}');
end;
$$;

create or replace function public.marcar_mensajes_leidos(p_pedido_id bigint)
returns void
language plpgsql security definer
set search_path = public
as $$
begin
  if public.es_staff() then
    update public.mensajes set leido_at = now()
    where pedido_id = p_pedido_id and de_cliente and leido_at is null;
  elsif exists (select 1 from public.pedidos where id = p_pedido_id and cliente_id = auth.uid()) then
    update public.mensajes set leido_at = now()
    where pedido_id = p_pedido_id and not de_cliente and leido_at is null;
  end if;
end;
$$;

-- ---------------------------------------------------------------------
-- Personal (solo el dueño)
-- ---------------------------------------------------------------------
create or replace function public.actualizar_personal(p_id uuid, p_nombre text, p_rol public.rol_usuario, p_activo boolean)
returns void
language plpgsql security definer
set search_path = public
as $$
declare
  v_antes public.perfiles;
begin
  if not public.es_dueno() then
    raise exception 'Solo el dueño puede cambiar al personal';
  end if;
  if p_id = auth.uid() and (p_rol <> 'dueno' or not p_activo) then
    raise exception 'No puedes quitarte el rol de dueño a ti mismo';
  end if;
  if p_rol = 'cliente' then
    raise exception 'Rol inválido para personal';
  end if;
  select * into v_antes from public.perfiles where id = p_id;
  update public.perfiles set nombre = trim(p_nombre), rol = p_rol, activo = p_activo where id = p_id;
  perform public._auditar('actualizar_personal', null, jsonb_build_object(
    'usuario', v_antes.usuario, 'antes', jsonb_build_object('rol', v_antes.rol, 'activo', v_antes.activo, 'nombre', v_antes.nombre),
    'despues', jsonb_build_object('rol', p_rol, 'activo', p_activo, 'nombre', trim(p_nombre))));
end;
$$;

-- Cambios de precio y disponibilidad quedan en la auditoría
create or replace function public._auditar_producto_after()
returns trigger
language plpgsql security definer
set search_path = public
as $$
begin
  if auth.uid() is not null then
    if tg_op = 'INSERT' then
      perform public._auditar('crear_producto', null, jsonb_build_object('producto', new.nombre, 'precio', new.precio));
    elsif new.precio is distinct from old.precio or new.precio_medio is distinct from old.precio_medio then
      perform public._auditar('cambiar_precio', null, jsonb_build_object(
        'producto', new.nombre, 'antes', old.precio, 'despues', new.precio,
        'medio_antes', old.precio_medio, 'medio_despues', new.precio_medio));
    elsif new.activo is distinct from old.activo or new.agotado is distinct from old.agotado then
      perform public._auditar('disponibilidad_producto', null, jsonb_build_object(
        'producto', new.nombre, 'activo', new.activo, 'agotado', new.agotado));
    end if;
  end if;
  return null;
end;
$$;
create or replace function public._tocar_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

create trigger productos_updated_at before update on public.productos
for each row execute function public._tocar_updated_at();
create trigger productos_auditoria after insert or update on public.productos
for each row execute function public._auditar_producto_after();

-- ---------------------------------------------------------------------
-- Permisos de ejecución
-- ---------------------------------------------------------------------
revoke execute on all functions in schema public from public, anon;
grant execute on function public.promociones_vigentes(public.canal_pedido) to anon, authenticated;
grant execute on function public.mi_rol(), public.es_staff(), public.puede_cobrar(), public.es_admin(), public.es_dueno() to anon;
grant execute on function
  public.mi_rol(), public.es_staff(), public.puede_cobrar(), public.es_admin(), public.es_dueno(),
  public.abrir_pedido(bigint, integer, text, text),
  public.enviar_a_cocina(bigint, jsonb),
  public.mover_pedido(bigint, bigint),
  public.actualizar_estado_pedido(bigint, public.estado_pedido),
  public.marcar_comanda_impresa(bigint),
  public.registrar_reimpresion(bigint),
  public.solicitar_anulacion_item(bigint, text, integer),
  public.solicitar_anulacion_pedido(bigint, text),
  public.solicitar_descuento(bigint, integer, text),
  public.resolver_solicitud(bigint, boolean, text),
  public.abrir_caja(integer),
  public.cobrar_pedido(bigint, integer, jsonb),
  public.cerrar_caja(integer, text),
  public.crear_pedido_app(jsonb, public.tipo_entrega, text, text, public.metodo_pago, bigint, text, text, integer, text),
  public.aceptar_pedido_app(bigint),
  public.rechazar_pedido_app(bigint, text),
  public.cancelar_mi_pedido(bigint),
  public.marcar_mensajes_leidos(bigint),
  public.actualizar_personal(uuid, text, public.rol_usuario, boolean)
to authenticated;
-- Las funciones internas que empiezan con guion bajo no se pueden llamar desde la API
revoke execute on function
  public._auditar(text, bigint, jsonb),
  public._recalcular(bigint),
  public._insertar_items(bigint, jsonb, bigint),
  public._comanda_anulacion(bigint, jsonb, text),
  public._aplicar_solicitud(bigint, boolean, text),
  public._encabezado_comanda(bigint),
  public._porcentaje_promo(bigint, bigint, public.canal_pedido)
from authenticated;

-- ===== supabase/migrations/20261202000003_seguridad.sql =====
-- =====================================================================
-- IKIGAI · Reglas de acceso (Row Level Security)
-- Por defecto nadie puede escribir en las tablas de operación. Todo se
-- hace a través de las funciones de negocio.
-- =====================================================================

alter table public.perfiles enable row level security;
alter table public.configuracion enable row level security;
alter table public.categorias enable row level security;
alter table public.productos enable row level security;
alter table public.promociones enable row level security;
alter table public.mesas enable row level security;
alter table public.zonas_domicilio enable row level security;
alter table public.cajas enable row level security;
alter table public.pedidos enable row level security;
alter table public.comandas enable row level security;
alter table public.pedido_items enable row level security;
alter table public.pagos enable row level security;
alter table public.solicitudes enable row level security;
alter table public.auditoria enable row level security;
alter table public.mensajes enable row level security;

-- Perfiles: cada quien ve el suyo, el personal ve a todos.
-- El rol solo lo cambia el dueño con actualizar_personal.
create policy "ver mi perfil o personal ve todos" on public.perfiles
  for select to authenticated
  using (id = auth.uid() or public.es_staff());
create policy "editar mi perfil" on public.perfiles
  for update to authenticated
  using (id = auth.uid()) with check (id = auth.uid());
revoke update on public.perfiles from authenticated, anon;
grant update (nombre, telefono) on public.perfiles to authenticated;
revoke insert, delete on public.perfiles from authenticated, anon;

-- Configuración: todos leen, solo el dueño cambia
create policy "todos leen configuracion" on public.configuracion
  for select to anon, authenticated using (true);
create policy "dueno cambia configuracion" on public.configuracion
  for update to authenticated using (public.es_dueno()) with check (public.es_dueno());

-- Carta: todos leen, admin y dueño gestionan
create policy "todos leen categorias" on public.categorias
  for select to anon, authenticated using (activo or public.es_staff());
create policy "admin gestiona categorias" on public.categorias
  for all to authenticated using (public.es_admin()) with check (public.es_admin());

create policy "todos leen productos" on public.productos
  for select to anon, authenticated using (activo or public.es_staff());
create policy "admin gestiona productos" on public.productos
  for all to authenticated using (public.es_admin()) with check (public.es_admin());

create policy "todos leen promociones" on public.promociones
  for select to anon, authenticated using (activo or public.es_staff());
create policy "admin gestiona promociones" on public.promociones
  for all to authenticated using (public.es_admin()) with check (public.es_admin());

create policy "todos leen zonas" on public.zonas_domicilio
  for select to anon, authenticated using (activo or public.es_staff());
create policy "admin gestiona zonas" on public.zonas_domicilio
  for all to authenticated using (public.es_admin()) with check (public.es_admin());

create policy "personal lee mesas" on public.mesas
  for select to authenticated using (public.es_staff());
create policy "admin gestiona mesas" on public.mesas
  for all to authenticated using (public.es_admin()) with check (public.es_admin());

-- Los productos no se borran porque los pedidos los referencian; se desactivan
revoke delete on public.productos, public.categorias from authenticated, anon;

-- Caja
create policy "caja y admin ven cajas" on public.cajas
  for select to authenticated using (public.puede_cobrar());

-- Pedidos: el personal ve todo, el cliente ve los suyos
create policy "ver pedidos" on public.pedidos
  for select to authenticated
  using (public.es_staff() or cliente_id = auth.uid());

create policy "ver items" on public.pedido_items
  for select to authenticated
  using (
    public.es_staff()
    or exists (select 1 from public.pedidos p where p.id = pedido_id and p.cliente_id = auth.uid())
  );

create policy "personal ve comandas" on public.comandas
  for select to authenticated using (public.es_staff());

create policy "ver pagos" on public.pagos
  for select to authenticated
  using (
    public.es_staff()
    or exists (select 1 from public.pedidos p where p.id = pedido_id and p.cliente_id = auth.uid())
  );

create policy "personal ve solicitudes" on public.solicitudes
  for select to authenticated using (public.es_staff());

create policy "admin ve auditoria" on public.auditoria
  for select to authenticated using (public.es_admin());

-- Chat
create policy "ver mensajes" on public.mensajes
  for select to authenticated
  using (
    public.es_staff()
    or exists (select 1 from public.pedidos p where p.id = pedido_id and p.cliente_id = auth.uid())
  );
create policy "cliente escribe en su pedido" on public.mensajes
  for insert to authenticated
  with check (
    autor_id = auth.uid() and de_cliente
    and exists (select 1 from public.pedidos p where p.id = pedido_id and p.cliente_id = auth.uid())
  );
create policy "personal escribe" on public.mensajes
  for insert to authenticated
  with check (autor_id = auth.uid() and not de_cliente and public.es_staff());

-- Quitar cualquier escritura directa en tablas de operación
revoke insert, update, delete on
  public.pedidos, public.pedido_items, public.comandas, public.pagos,
  public.cajas, public.solicitudes, public.auditoria
from authenticated, anon;
revoke update, delete on public.mensajes from authenticated, anon;

-- ---------------------------------------------------------------------
-- Tiempo real
-- ---------------------------------------------------------------------
alter publication supabase_realtime add table
  public.pedidos, public.pedido_items, public.comandas, public.solicitudes,
  public.mensajes, public.cajas, public.productos, public.configuracion;

-- ---------------------------------------------------------------------
-- Fotos de productos
-- ---------------------------------------------------------------------
insert into storage.buckets (id, name, public)
values ('productos', 'productos', true)
on conflict (id) do nothing;

create policy "fotos de productos publicas" on storage.objects
  for select to anon, authenticated using (bucket_id = 'productos');
create policy "admin sube fotos" on storage.objects
  for insert to authenticated with check (bucket_id = 'productos' and public.es_admin());
create policy "admin cambia fotos" on storage.objects
  for update to authenticated using (bucket_id = 'productos' and public.es_admin());
create policy "admin borra fotos" on storage.objects
  for delete to authenticated using (bucket_id = 'productos' and public.es_admin());

-- ===== supabase/migrations/20261202000004_reportes.sql =====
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

-- ===== supabase/migrations/20261204000005_cuenta_cliente.sql =====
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

-- ===== supabase/migrations/20261204000006_domicilio_factura.sql =====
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

-- ===== supabase/migrations/20261204000007_caja_y_acceso.sql =====
-- =====================================================================
-- IKIGAI · Ajustes de la tercera ronda
-- 1. El cliente entra solo con nombre y apellido con una cuenta anónima
--    de Supabase guardada en su celular. No necesita cambios aquí: el
--    perfil se crea igual y el nombre sigue fijo
-- 2. La carta, los agotados y las promociones se manejan desde caja
-- 3. El mesero solo atiende mesas. Los domicilios de la app son de caja
-- 4. Cotización por barrio cuando Google no está disponible
-- 5. Dirección del restaurante en Envigado
-- =====================================================================

-- ---------------------------------------------------------------------
-- Cotización sin distancia: el servidor cobra el valor del barrio
-- cuando no hay llave de Google o Google no responde
-- ---------------------------------------------------------------------
alter table public.cotizaciones_domicilio
  alter column distancia_km drop not null,
  add column if not exists metodo text not null default 'distancia' check (metodo in ('distancia', 'barrio'));

-- ---------------------------------------------------------------------
-- Carta desde caja: cajero, administrador y dueño
-- ---------------------------------------------------------------------
drop policy if exists "admin gestiona categorias" on public.categorias;
drop policy if exists "admin gestiona productos" on public.productos;
drop policy if exists "admin gestiona promociones" on public.promociones;
create policy "caja gestiona categorias" on public.categorias
  for all to authenticated using (public.puede_cobrar()) with check (public.puede_cobrar());
create policy "caja gestiona productos" on public.productos
  for all to authenticated using (public.puede_cobrar()) with check (public.puede_cobrar());
create policy "caja gestiona promociones" on public.promociones
  for all to authenticated using (public.puede_cobrar()) with check (public.puede_cobrar());

drop policy if exists "admin sube fotos" on storage.objects;
drop policy if exists "admin cambia fotos" on storage.objects;
drop policy if exists "admin borra fotos" on storage.objects;
create policy "caja sube fotos" on storage.objects
  for insert to authenticated with check (bucket_id = 'productos' and public.puede_cobrar());
create policy "caja cambia fotos" on storage.objects
  for update to authenticated using (bucket_id = 'productos' and public.puede_cobrar());
create policy "caja borra fotos" on storage.objects
  for delete to authenticated using (bucket_id = 'productos' and public.puede_cobrar());

-- ---------------------------------------------------------------------
-- Domicilios de la app solo para caja y administración
-- ---------------------------------------------------------------------
create or replace function public.aceptar_pedido_app(p_pedido_id bigint)
returns bigint
language plpgsql security definer
set search_path = public
as $$
declare
  v_pedido public.pedidos;
  v_comanda_id bigint;
  v_items jsonb;
begin
  if not public.puede_cobrar() then
    raise exception 'Los domicilios los atiende caja';
  end if;
  select * into v_pedido from public.pedidos where id = p_pedido_id for update;
  if not found or v_pedido.estado <> 'pendiente' then
    raise exception 'Este pedido ya fue atendido';
  end if;

  update public.pedidos set estado = 'abierto', aceptado_at = now(), mesero_id = auth.uid() where id = p_pedido_id;

  select coalesce(jsonb_agg(jsonb_build_object('nombre', nombre, 'variante', variante, 'cantidad', cantidad, 'notas', notas) order by id), '[]')
  into v_items
  from public.pedido_items where pedido_id = p_pedido_id and estado = 'activo';

  insert into public.comandas (pedido_id, tipo, detalle, creada_por)
  values (p_pedido_id, 'comanda', public._encabezado_comanda(p_pedido_id) || jsonb_build_object('items', v_items), auth.uid())
  returning id into v_comanda_id;

  update public.pedido_items set comanda_id = v_comanda_id where pedido_id = p_pedido_id and comanda_id is null;

  perform public._auditar('aceptar_pedido_app', p_pedido_id, jsonb_build_object('comanda_id', v_comanda_id));
  return v_comanda_id;
end;
$$;

create or replace function public.actualizar_estado_pedido(p_pedido_id bigint, p_estado public.estado_pedido)
returns void
language plpgsql security definer
set search_path = public
as $$
declare
  v_pedido public.pedidos;
begin
  if not public.es_staff() then
    raise exception 'No autorizado';
  end if;
  select * into v_pedido from public.pedidos where id = p_pedido_id for update;
  if not found then
    raise exception 'Pedido no encontrado';
  end if;
  if v_pedido.canal = 'app' and not public.puede_cobrar() then
    raise exception 'Los domicilios los atiende caja';
  end if;

  if p_estado = 'listo' and v_pedido.estado = 'abierto' then
    update public.pedidos set estado = 'listo', listo_at = now() where id = p_pedido_id;
  elsif p_estado = 'en_camino' and v_pedido.estado in ('abierto', 'listo') and v_pedido.tipo_entrega = 'domicilio' then
    update public.pedidos set estado = 'en_camino', despachado_at = now() where id = p_pedido_id;
  elsif p_estado = 'abierto' and v_pedido.estado = 'listo' then
    update public.pedidos set estado = 'abierto' where id = p_pedido_id;
  else
    raise exception 'Cambio de estado no permitido';
  end if;

  perform public._auditar('cambiar_estado', p_pedido_id, jsonb_build_object('de', v_pedido.estado, 'a', p_estado));
end;
$$;

-- Corregir e imprimir la factura del domicilio también es de caja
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
  if not public.puede_cobrar() then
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

create or replace function public.registrar_factura(p_pedido_id bigint)
returns integer
language plpgsql security definer
set search_path = public
as $$
declare
  v_n integer;
begin
  if not public.puede_cobrar() then
    raise exception 'No autorizado';
  end if;
  update public.pedidos set facturas_impresas = facturas_impresas + 1 where id = p_pedido_id
  returning facturas_impresas into v_n;
  perform public._auditar(case when v_n > 1 then 'reimprimir_factura' else 'imprimir_factura' end, p_pedido_id,
    jsonb_build_object('vez', v_n));
  return v_n;
end;
$$;

-- El chat con el cliente también es de caja
drop policy if exists "ver mensajes" on public.mensajes;
drop policy if exists "personal escribe" on public.mensajes;
create policy "ver mensajes" on public.mensajes
  for select to authenticated
  using (
    public.puede_cobrar()
    or exists (select 1 from public.pedidos p where p.id = pedido_id and p.cliente_id = auth.uid())
  );
create policy "caja escribe" on public.mensajes
  for insert to authenticated
  with check (autor_id = auth.uid() and not de_cliente and public.puede_cobrar());

-- ---------------------------------------------------------------------
-- Restaurante en Envigado. Las coordenadas se toman con Google desde
-- Ajustes con el botón Ubicar con Google
-- ---------------------------------------------------------------------
update public.configuracion
set direccion = coalesce(nullif(direccion, ''), 'Transversal 31 Sur # 32D-70, Zona 2'),
    ciudad = case when coalesce(ciudad, '') in ('', 'Ciudad de ejemplo') then 'Envigado, Antioquia' else ciudad end
where id = 1;

-- ===== supabase/seed.sql =====
-- Datos iniciales de Ikigai. Carta 2025 tomada del PDF del restaurante.
-- Precios en pesos colombianos con impuesto al consumo del 8% incluido.

insert into public.configuracion (id, nombre_negocio, propina_sugerida, impuesto_consumo, direccion, ciudad)
values (1, 'Ikigai Fusion Food', 10, 8, 'Transversal 31 Sur # 32D-70, Zona 2', 'Envigado, Antioquia') on conflict (id) do nothing;

-- Mesas: 10 adentro, 2 afuera y los canales que funcionan como mesas
insert into public.mesas (nombre, tipo, zona, orden) values
  ('Mesa 1', 'mesa', 'Adentro', 1),
  ('Mesa 2', 'mesa', 'Adentro', 2),
  ('Mesa 3', 'mesa', 'Adentro', 3),
  ('Mesa 4', 'mesa', 'Adentro', 4),
  ('Mesa 5', 'mesa', 'Adentro', 5),
  ('Mesa 6', 'mesa', 'Adentro', 6),
  ('Mesa 7', 'mesa', 'Adentro', 7),
  ('Mesa 8', 'mesa', 'Adentro', 8),
  ('Mesa 9', 'mesa', 'Adentro', 9),
  ('Mesa 10', 'mesa', 'Adentro', 10),
  ('Mesa 11', 'mesa', 'Afuera', 11),
  ('Mesa 12', 'mesa', 'Afuera', 12),
  ('Rappi', 'rappi', 'Plataformas', 20),
  ('DiDi', 'didi', 'Plataformas', 21),
  ('Para llevar', 'llevar', 'Plataformas', 22);

-- Barrios de ejemplo. El restaurante pone los reales en la app del dueño.
-- El costo solo se usa cuando el cálculo por distancia no está activo.
insert into public.zonas_domicilio (nombre, costo, orden) values
  ('Centro', 6000, 1),
  ('El Prado', 7100, 2),
  ('La Floresta', 8100, 3),
  ('San Fernando', 9000, 4),
  ('Los Alpes', 10800, 5),
  ('Otro barrio', 8000, 99);

insert into public.categorias (nombre, descripcion, orden) values ('Entradas', null, 1);
insert into public.productos (categoria_id, nombre, descripcion, precio, precio_medio, etiquetas, orden) values
  ((select id from public.categorias where nombre = 'Entradas'), 'Baos de pollo a la naranja', 'Pan bao relleno de pollo a la naranja, baby rúgula, queso crema y puerro caramelizado.', 25000, null, '{}', 1),
  ((select id from public.categorias where nombre = 'Entradas'), 'Gyozas de queso y albahaca', 'Empanaditas japonesas rellenas de crema 4 quesos y albahaca fresca, acompañado con reducción de balsámico.', 27000, null, '{}', 2),
  ((select id from public.categorias where nombre = 'Entradas'), 'Baos de camarones crispy', 'Pan bao relleno de camarón crispy, baby rúgula, queso crema y sweet chilli.', 28000, null, '{}', 3),
  ((select id from public.categorias where nombre = 'Entradas'), 'Ikigai cheese kani', 'Palmitos de cangrejo apanados y rellenos de queso crema, bañados en salsa anguila.', 21000, null, '{}', 4),
  ((select id from public.categorias where nombre = 'Entradas'), 'Baos dinamita', 'Pan bao relleno con crema dinamita de kanikama, masago y aguacate.', 21000, null, '{}', 5),
  ((select id from public.categorias where nombre = 'Entradas'), 'Mini Ikigai crab burger', '3 hamburguesas mini de kanicrab, pan artesanal, lechuga, tomate, queso colby jack, puerro caramelizado y salsa anguila.', 38000, null, '{}', 6),
  ((select id from public.categorias where nombre = 'Entradas'), 'Camarones crispy', 'Camarones apanados y sazonados en finas hierbas, bañados en salsa sweet chilli.', 28000, null, '{}', 7),
  ((select id from public.categorias where nombre = 'Entradas'), 'Edamames', 'Granos de soya en su vaina salteados en aceite de oliva y sal gruesa.', 20000, null, '{}', 8),
  ((select id from public.categorias where nombre = 'Entradas'), 'Gyozas de camarón', 'Empanaditas japonesas rellenas de vegetales y camarón, acompañadas de salsa anguila.', 26000, null, '{}', 9),
  ((select id from public.categorias where nombre = 'Entradas'), 'Calamares crispy', 'Deliciosos anillos de calamar apanados y bañados en salsa de anguila y limón.', 28000, null, '{}', 10);

insert into public.categorias (nombre, descripcion, orden) values ('Rollos de festival', 'Rollos premiados en festivales de sushi', 2);
insert into public.productos (categoria_id, nombre, descripcion, precio, precio_medio, etiquetas, orden) values
  ((select id from public.categorias where nombre = 'Rollos de festival'), 'Sao Paulo', 'Rollo apanado relleno de kanikama, queso crema y camarón, con topping de crema de salmón y queso crema al mejor estilo paulista.', 49000, null, '{festival}', 1),
  ((select id from public.categorias where nombre = 'Rollos de festival'), 'Tamashi roll', 'Rollo participante del Sushi Master 2023, relleno de salmón, aguacate, vegetales tempura, kanikama crispy y topping de salsa dulce de queso crema y kani crispy desmechado.', 48900, null, '{festival}', 2),
  ((select id from public.categorias where nombre = 'Rollos de festival'), 'Kibou roll', 'Rollo participante del Sushi Master 2024, relleno de mix de kani, camarón tempura, queso crema, aguacate y platanito, con topping de salsa dulce de maracuyá y queso crema, hilos de vermicelli, caviar de maracuyá y brotes de tempura. Rollo apanado.', 49900, null, '{festival}', 3),
  ((select id from public.categorias where nombre = 'Rollos de festival'), 'Koraru roll', 'Rollo relleno de langostino crispy, mix de cangrejo y aguacate, topping de wakame salad, salmón fresco y falso coral, decorado con flores comestibles.', 51000, null, '{festival}', 4),
  ((select id from public.categorias where nombre = 'Rollos de festival'), 'Niwa roll', 'Rollo relleno de mix de cangrejo, anillo de calamar apanado, aguacate, topping de caviar masago, ajonjolí mix y sweet chilli con una decoración de flores comestibles y centro de salmón a la naranja.', 49900, null, '{festival}', 5);

insert into public.categorias (nombre, descripcion, orden) values ('Rollos Ikigai', 'Rollos de autor', 3);
insert into public.productos (categoria_id, nombre, descripcion, precio, precio_medio, etiquetas, orden) values
  ((select id from public.categorias where nombre = 'Rollos Ikigai'), 'Togarashi roll', 'Rollo relleno de camarón tempura, aguacate y tentáculos de calamar, con topping de mix de cangrejo, togarashi jalapeño y totopos de wonton.', 47900, 25000, '{picante3}', 1),
  ((select id from public.categorias where nombre = 'Rollos Ikigai'), 'Unagui roll', 'Rollo relleno con langostino tempura, kanikama y queso crema, con topping de anguila y aguacate, bañado en salsa de anguila y mix de ajonjolí.', 51000, 27000, '{}', 2),
  ((select id from public.categorias where nombre = 'Rollos Ikigai'), 'Ikigai sushi roll', 'Rollo apanado relleno de salmón, kanikama, aguacate, queso crema, camarón tempura y masago.', 45000, 25000, '{}', 3),
  ((select id from public.categorias where nombre = 'Rollos Ikigai'), 'Wakame roll', 'Rollo relleno de mix de cangrejo, wakame salad, camarones tempura, con topping de chispas de tempura y sweet chilli.', 47000, 25000, '{}', 4),
  ((select id from public.categorias where nombre = 'Rollos Ikigai'), 'Tuna shitake roll', 'Rollo relleno de camarones tempura, mix de kani crab y topping de atún fresco y salsa de hongos con toque de togarashi y katsubushi.', 48000, 25000, '{picante1}', 5),
  ((select id from public.categorias where nombre = 'Rollos Ikigai'), 'Mokuteki roll', 'Rollo relleno de camarones escalfados, queso crema y aguacate, con topping de salmón fresco y mix de ajonjolí.', 48500, 25000, '{recomendado}', 6),
  ((select id from public.categorias where nombre = 'Rollos Ikigai'), 'Rainbow tartar', 'Rollo relleno de mix de cangrejo, aguacate y topping de tartar de salmón, tartar de atún y tartar de aguacate.', 43000, 25000, '{}', 7),
  ((select id from public.categorias where nombre = 'Rollos Ikigai'), 'Oishi roll', 'Rollo relleno de camarones tempura, kanikama, queso crema y aguacate, con un topping de madurito y queso crema flameado.', 43500, 25000, '{recomendado}', 8),
  ((select id from public.categorias where nombre = 'Rollos Ikigai'), 'Tokyo roll', 'Rollo relleno de anguila, kanikama, aguacate y queso crema, con topping de salmón fresco.', 51000, 27000, '{}', 9),
  ((select id from public.categorias where nombre = 'Rollos Ikigai'), 'Limeño roll', 'Rollo relleno de tilapia apanada y sazonada en finas hierbas, aguacate y topping de ceviche de pescado blanco.', 44500, 25000, '{}', 10),
  ((select id from public.categorias where nombre = 'Rollos Ikigai'), 'Ocean drive', 'Alga nori por fuera. Rollo relleno de salmón fresco, atún fresco, kanikama, langostinos escalfados y aguacate.', 51000, 27000, '{}', 11),
  ((select id from public.categorias where nombre = 'Rollos Ikigai'), 'Black fire roll', 'Rollo relleno de mix de cangrejo, queso crema, aguacate, con topping de kanikama y chispas de tempura, bañado en 3 salsas: sriracha, mayo spicy y anguila.', 44000, 25000, '{picante3}', 12),
  ((select id from public.categorias where nombre = 'Rollos Ikigai'), 'Hissu roll', 'Rollo relleno de kanikama, chispas de tempura, queso crema, aguacate, con topping de salmón fresco y salmón flameado.', 47000, 25000, '{}', 13);

insert into public.categorias (nombre, descripcion, orden) values ('Rollos clásicos', null, 4);
insert into public.productos (categoria_id, nombre, descripcion, precio, precio_medio, etiquetas, orden) values
  ((select id from public.categorias where nombre = 'Rollos clásicos'), 'California', 'Rollo relleno con aguacate, kanikama, queso crema y pepino, con topping de masago y ajonjolí.', 36000, 20000, '{}', 1),
  ((select id from public.categorias where nombre = 'Rollos clásicos'), 'Osaki roll', 'Rollo relleno de salmón, palmito crispy, vegetales tempura y aguacate, bañado con una salsa de queso crema dulce y decorado con flores comestibles.', 38000, 21000, '{}', 2),
  ((select id from public.categorias where nombre = 'Rollos clásicos'), 'Philadelphia', 'Rollo relleno de salmón, aguacate y queso crema, con topping de masago y ajonjolí.', 39000, 20000, '{}', 3),
  ((select id from public.categorias where nombre = 'Rollos clásicos'), 'Spicy tuna roll', 'Rollo relleno con tartar de atún picante, aderezado en aceite de ajonjolí y cebollín fresco.', 42000, 25000, '{picante2}', 4),
  ((select id from public.categorias where nombre = 'Rollos clásicos'), 'Rainbow roll', 'Rollo relleno de aguacate, mix de cangrejo con topping de atún, salmón, kanikama y aguacate.', 44000, 25000, '{}', 5),
  ((select id from public.categorias where nombre = 'Rollos clásicos'), 'Dragon roll', 'Rollo relleno de camarones tempura, kanikama, queso crema, con topping de aguacate y salsa spicy mayo flambeada.', 42000, 25000, '{}', 6),
  ((select id from public.categorias where nombre = 'Rollos clásicos'), 'Tuna lover', 'Rollo relleno de atún fresco, kanikama, queso y aguacate.', 43000, 25000, '{}', 7),
  ((select id from public.categorias where nombre = 'Rollos clásicos'), 'Ikiru roll', 'Rollo relleno de calamar crispy, queso crema, vegetales tempura, madurito, con topping de spicy mayo.', 35000, 20000, '{picante1}', 8),
  ((select id from public.categorias where nombre = 'Rollos clásicos'), 'Camarón tempura fry roll', 'Rollo apanado relleno de camarones tempura, kanikama y queso crema.', 43000, 25000, '{recomendado}', 9),
  ((select id from public.categorias where nombre = 'Rollos clásicos'), 'Langostino crispy roll', 'Rollo relleno de langostino crispy, aguacate y queso crema, con topping de puerro caramelizado.', 45000, 25000, '{}', 10),
  ((select id from public.categorias where nombre = 'Rollos clásicos'), 'Salmón tempura fry roll', 'Rollo apanado relleno de salmón fresco, kanikama y queso crema.', 43000, 25000, '{}', 11);

insert into public.categorias (nombre, descripcion, orden) values ('Otras especialidades', null, 5);
insert into public.productos (categoria_id, nombre, descripcion, precio, precio_medio, etiquetas, orden) values
  ((select id from public.categorias where nombre = 'Otras especialidades'), 'Crispy chicken burger', 'Pechuga de pollo crispy, pan artesanal, lechuga, tomate, puerro caramelizado y queso colby jack, acompañada de papas fritas.', 35000, null, '{}', 1),
  ((select id from public.categorias where nombre = 'Otras especialidades'), 'Ikigai crab burger', 'Hamburguesa de kani crab, pan artesanal, lechuga, tomate, puerro caramelizado y queso colby jack, acompañada de papas fritas.', 39000, null, '{}', 2),
  ((select id from public.categorias where nombre = 'Otras especialidades'), 'Costillas BBQ', '300 gr de costillas ahumadas bañadas en salsa BBQ o BBQ sriracha, acompañadas de papas fritas.', 38500, null, '{}', 3),
  ((select id from public.categorias where nombre = 'Otras especialidades'), 'Ceviche mixto', 'Pescado blanco, camarón, anillos de calamar, cebolla roja y cilantro, bañado en leche de tigre, acompañado de maíz tostado y aguacate.', 42500, null, '{}', 4),
  ((select id from public.categorias where nombre = 'Otras especialidades'), 'Korean chicken burger', 'Pan artesanal, pollo crispy bañado en sweet chilli sobre una cama de coleslaw salad, acompañada de papas fritas.', 35000, null, '{}', 5),
  ((select id from public.categorias where nombre = 'Otras especialidades'), 'Salmón parrilla', 'Salmón en salsa de camarón acompañado de ensalada Ikigai.', 43000, null, '{}', 6);

insert into public.categorias (nombre, descripcion, orden) values ('Ensaladas', null, 6);
insert into public.productos (categoria_id, nombre, descripcion, precio, precio_medio, etiquetas, orden) values
  ((select id from public.categorias where nombre = 'Ensaladas'), 'Ensalada tataki', 'Mix de lechuga y rúgula, tomate cherry, puerro caramelizado, champiñones frescos, parmesano, crotones y lonjas de atún al estilo tataki.', 40000, null, '{}', 1),
  ((select id from public.categorias where nombre = 'Ensaladas'), 'Salmón salad', 'Mix de lechuga y rúgula, crotones, tomate cherry, champiñones frescos, puerro caramelizado y filete de salmón a la plancha.', 42000, null, '{}', 2),
  ((select id from public.categorias where nombre = 'Ensaladas'), 'Ensalada de alga', 'Wakame salad y kanikama, coronada con masago y mix de ajonjolí.', 30000, null, '{}', 3),
  ((select id from public.categorias where nombre = 'Ensaladas'), 'Ensalada Ikigai', 'Mix de lechuga y rúgula, champiñones frescos, tomate cherry, puerro caramelizado y parmesano.', 10000, null, '{}', 4);

insert into public.categorias (nombre, descripcion, orden) values ('Nigiris', null, 7);
insert into public.productos (categoria_id, nombre, descripcion, precio, precio_medio, etiquetas, orden) values
  ((select id from public.categorias where nombre = 'Nigiris'), 'Mix de nigiris x6', '2 de anguila, 2 de salmón y 2 de atún.', 49000, null, '{}', 1),
  ((select id from public.categorias where nombre = 'Nigiris'), 'Nigiris de salmón x3', null, 29900, null, '{}', 2),
  ((select id from public.categorias where nombre = 'Nigiris'), 'Nigiris de atún x3', null, 29900, null, '{}', 3),
  ((select id from public.categorias where nombre = 'Nigiris'), 'Nigiris de anguila x3', null, 31000, null, '{}', 4);

insert into public.categorias (nombre, descripcion, orden) values ('Ramen y bowls', null, 8);
insert into public.productos (categoria_id, nombre, descripcion, precio, precio_medio, etiquetas, orden) values
  ((select id from public.categorias where nombre = 'Ramen y bowls'), 'Ramen de pollo crispy', 'Caldo ramen, pasta noodles, huevo cocido, vegetales de temporada, maíz dulce y pollo crispy en salsa sweet chilli.', 42000, null, '{}', 1),
  ((select id from public.categorias where nombre = 'Ramen y bowls'), 'Ramen sea food', 'Caldo ramen, pasta noodles, huevo cocido, vegetales de temporada, camarones, mejillones negros y langostino.', 48000, null, '{}', 2),
  ((select id from public.categorias where nombre = 'Ramen y bowls'), 'Ramen de cerdo', 'Caldo ramen, pasta noodles, vegetales de temporada, huevo cocido y cerdo en salsa hoisin.', 42000, null, '{}', 3),
  ((select id from public.categorias where nombre = 'Ramen y bowls'), 'Bowl de camarones picantes', 'Base de arroz de sushi, camarones salteados en salsa sriracha, aguacate, edamame, zanahoria fresca, repollo morado y maíz tierno.', 39000, null, '{picante1}', 4),
  ((select id from public.categorias where nombre = 'Ramen y bowls'), 'Bowl de salmón poke', 'Cubos de salmón fresco, base de arroz de sushi, aguacate, repollo morado, madurito y zanahoria con topping de puerro caramelizado.', 39000, null, '{}', 5),
  ((select id from public.categorias where nombre = 'Ramen y bowls'), 'Bowl pollo picante', 'Cubos de pechuga de pollo salteados en sriracha, base de arroz de sushi, edamames, aguacate, maíz tierno, zanahoria y puerro caramelizado.', 39000, null, '{picante1}', 6),
  ((select id from public.categorias where nombre = 'Ramen y bowls'), 'Bowl salmón', 'Base de arroz de sushi, cubos de salmón salteados, aguacate, edamames, repollo morado y zanahoria con topping de puerro caramelizado.', 39000, null, '{}', 7);

insert into public.categorias (nombre, descripcion, orden) values ('Arroz wok', null, 9);
insert into public.productos (categoria_id, nombre, descripcion, precio, precio_medio, etiquetas, orden) values
  ((select id from public.categorias where nombre = 'Arroz wok'), 'Wok de pollo', 'Arroz salteado al wok con pollo y vegetales frescos: calabacín, zanahoria, pimentón, zuquini verde y zuquini amarillo.', 35000, null, '{}', 1),
  ((select id from public.categorias where nombre = 'Arroz wok'), 'Wok mixto', 'Arroz salteado al wok con camarones, pollo y solomito, vegetales frescos: calabacín, zanahoria, pimentón, zuquini verde y zuquini amarillo.', 44000, null, '{}', 2),
  ((select id from public.categorias where nombre = 'Arroz wok'), 'Wok vegano', 'Arroz salteado al wok con vegetales frescos: calabacín, zanahoria, pimentón, zuquini verde y zuquini amarillo.', 30000, null, '{}', 3),
  ((select id from public.categorias where nombre = 'Arroz wok'), 'Wok de mariscos', 'Arroz salteado al wok con langostinos, camarón, anillos de calamar, mejillones y vegetales frescos.', 49000, null, '{}', 4);

insert into public.categorias (nombre, descripcion, orden) values ('Combos', 'Escribe en la nota qué rollos y bebidas elige el cliente', 10);
insert into public.productos (categoria_id, nombre, descripcion, precio, precio_medio, etiquetas, orden) values
  ((select id from public.categorias where nombre = 'Combos'), 'Combo Isso', 'Ideal para 2 personas. 1 cheese kani de entrada, 4 medios rollos clásicos y 2 sodas Hatsu o 2 Pepsi.', 105000, null, '{}', 1),
  ((select id from public.categorias where nombre = 'Combos'), 'Combo Ikigai', 'Ideal para 2 o 3 personas. Entradas: 1 cheese kani, 1 camarones crispy y 1 mini burger x3. Rollos: 1 rollo clásico y 1 rollo Ikigai o festival. Bebidas: 2 té Hatsu o 2 sodas Hatsu.', 175000, null, '{}', 2),
  ((select id from public.categorias where nombre = 'Combos'), 'Combo Tomodashi', 'Ideal para 6 personas. Entradas: 1 camarones crispy, 1 cheese kani, 2 mini crab de 6 unidades y 1 mix de nigiris x6. Rollos: 3 medios rollos clásicos y 3 medios rollos Ikigai o festival. Bebidas: 3 té Hatsu y 3 sodas Hatsu.', 302500, null, '{}', 3);

insert into public.categorias (nombre, descripcion, orden) values ('Menú infantil', null, 11);
insert into public.productos (categoria_id, nombre, descripcion, precio, precio_medio, etiquetas, orden) values
  ((select id from public.categorias where nombre = 'Menú infantil'), 'Madurito roll 5 piezas', 'Rollo relleno de kanikama, queso crema y aguacate con un topping de madurito.', 20900, null, '{}', 1),
  ((select id from public.categorias where nombre = 'Menú infantil'), 'Fish strips', 'Palitos de pesca blanca apanados acompañados de papitas a la francesa.', 21900, null, '{}', 2),
  ((select id from public.categorias where nombre = 'Menú infantil'), 'Chicken tenders', 'Tiras de pollo apanadas acompañadas de papitas a la francesa.', 21900, null, '{}', 3),
  ((select id from public.categorias where nombre = 'Menú infantil'), 'Penne Alfredo', 'Pasta corta bañada en salsa Alfredo y queso parmesano.', 19000, null, '{}', 4),
  ((select id from public.categorias where nombre = 'Menú infantil'), 'Mini chicken burger', '2 mini burger de pechuga de pollo apanada, tomate, lechuga, queso holandés y puerro caramelizado.', 21900, null, '{}', 5),
  ((select id from public.categorias where nombre = 'Menú infantil'), 'Adición papitas a la francesa', null, 9900, null, '{}', 6);

insert into public.categorias (nombre, descripcion, orden) values ('Postres', null, 12);
insert into public.productos (categoria_id, nombre, descripcion, precio, precio_medio, etiquetas, orden) values
  ((select id from public.categorias where nombre = 'Postres'), 'Choki cake', 'Porción de torta cremosa de chocolate con helado.', 23000, null, '{}', 1),
  ((select id from public.categorias where nombre = 'Postres'), 'Ikigai cheese cake', 'Fry cheese cake sobre una cama de galletas acompañado de helado y salsa de chocolate.', 23000, null, '{}', 2),
  ((select id from public.categorias where nombre = 'Postres'), 'Cheese cake frutos rojos', 'Porción de cheese cake bañado en salsa de frutos rojos en una cama de galleta.', 20000, null, '{}', 3);

insert into public.categorias (nombre, descripcion, orden) values ('Sodas saborizadas', 'Bretaña', 13);
insert into public.productos (categoria_id, nombre, descripcion, precio, precio_medio, etiquetas, orden) values
  ((select id from public.categorias where nombre = 'Sodas saborizadas'), 'Soda michelada', null, 9000, null, '{}', 1),
  ((select id from public.categorias where nombre = 'Sodas saborizadas'), 'Soda de maracuyá', null, 11500, null, '{}', 2),
  ((select id from public.categorias where nombre = 'Sodas saborizadas'), 'Soda de tamarindo', null, 12500, null, '{}', 3),
  ((select id from public.categorias where nombre = 'Sodas saborizadas'), 'Soda de sandía', null, 11500, null, '{}', 4),
  ((select id from public.categorias where nombre = 'Sodas saborizadas'), 'Soda de lychee', null, 12500, null, '{}', 5);

insert into public.categorias (nombre, descripcion, orden) values ('Limonadas y jugos', null, 14);
insert into public.productos (categoria_id, nombre, descripcion, precio, precio_medio, etiquetas, orden) values
  ((select id from public.categorias where nombre = 'Limonadas y jugos'), 'Limonada de hierbabuena', null, 9500, null, '{}', 1),
  ((select id from public.categorias where nombre = 'Limonadas y jugos'), 'Limonada de coco', null, 9500, null, '{}', 2),
  ((select id from public.categorias where nombre = 'Limonadas y jugos'), 'Limonada natural', null, 8000, null, '{}', 3),
  ((select id from public.categorias where nombre = 'Limonadas y jugos'), 'Limonada de cereza', null, 9500, null, '{}', 4),
  ((select id from public.categorias where nombre = 'Limonadas y jugos'), 'Jugo de mango', null, 9500, null, '{}', 5),
  ((select id from public.categorias where nombre = 'Limonadas y jugos'), 'Jugo de mandarina', null, 9500, null, '{}', 6),
  ((select id from public.categorias where nombre = 'Limonadas y jugos'), 'Jugo de fresa', null, 9500, null, '{}', 7),
  ((select id from public.categorias where nombre = 'Limonadas y jugos'), 'Jugo de maracuyá', null, 8000, null, '{}', 8),
  ((select id from public.categorias where nombre = 'Limonadas y jugos'), 'Jugo de mango maracuyá', null, 10500, null, '{}', 9),
  ((select id from public.categorias where nombre = 'Limonadas y jugos'), 'Jugo de fresa mandarina', null, 10500, null, '{}', 10);

insert into public.categorias (nombre, descripcion, orden) values ('Otras bebidas', null, 15);
insert into public.productos (categoria_id, nombre, descripcion, precio, precio_medio, etiquetas, orden) values
  ((select id from public.categorias where nombre = 'Otras bebidas'), 'Té Hatsu 400 ml', null, 11500, null, '{}', 1),
  ((select id from public.categorias where nombre = 'Otras bebidas'), 'Pepsi regular 400 ml', null, 7500, null, '{}', 2),
  ((select id from public.categorias where nombre = 'Otras bebidas'), 'Pepsi zero 400 ml', null, 7500, null, '{}', 3),
  ((select id from public.categorias where nombre = 'Otras bebidas'), 'Manzana Postobón', null, 7500, null, '{}', 4),
  ((select id from public.categorias where nombre = 'Otras bebidas'), 'Botella de agua Hatsu 300 ml', null, 6000, null, '{}', 5),
  ((select id from public.categorias where nombre = 'Otras bebidas'), 'Soda Hatsu', null, 7500, null, '{}', 6),
  ((select id from public.categorias where nombre = 'Otras bebidas'), 'Colombiana', null, 7500, null, '{}', 7),
  ((select id from public.categorias where nombre = 'Otras bebidas'), 'Copa de sangría', null, 24900, null, '{}', 8),
  ((select id from public.categorias where nombre = 'Otras bebidas'), 'Jarra de sangría', null, 99000, null, '{}', 9);

insert into public.categorias (nombre, descripcion, orden) values ('Cervezas', null, 16);
insert into public.productos (categoria_id, nombre, descripcion, precio, precio_medio, etiquetas, orden) values
  ((select id from public.categorias where nombre = 'Cervezas'), 'Cerveza Heineken', null, 11000, null, '{}', 1),
  ((select id from public.categorias where nombre = 'Cervezas'), 'Cerveza 3 Cordilleras', null, 11000, null, '{}', 2),
  ((select id from public.categorias where nombre = 'Cervezas'), 'Cerveza Sol', null, 11000, null, '{}', 3),
  ((select id from public.categorias where nombre = 'Cervezas'), 'Cerveza Asahi', null, 16000, null, '{}', 4),
  ((select id from public.categorias where nombre = 'Cervezas'), 'Stella Artois', null, 12000, null, '{}', 5),
  ((select id from public.categorias where nombre = 'Cervezas'), 'Cerveza Corona', null, 12000, null, '{}', 6);

insert into public.categorias (nombre, descripcion, orden) values ('Margaritas', '2x1 todos los días', 17);
insert into public.productos (categoria_id, nombre, descripcion, precio, precio_medio, etiquetas, orden) values
  ((select id from public.categorias where nombre = 'Margaritas'), 'Margaritas 2x1', 'Dos margaritas por $39.500. Sabores: coco, maracuyá, kiwi, tamarindo o tradicional. Escribe en la nota los sabores.', 39500, null, '{recomendado}', 1);

-- Fotos de la carta
-- Grupos de la portada de la app
update public.categorias set grupo = 'Rollos' where nombre in ('Rollos de festival', 'Rollos Ikigai', 'Rollos clásicos');
update public.categorias set grupo = 'Especialidades' where nombre in ('Otras especialidades', 'Nigiris');
update public.categorias set grupo = 'Ramen, bowls y wok' where nombre in ('Ramen y bowls', 'Arroz wok');
update public.categorias set grupo = 'Bebidas' where nombre in ('Sodas saborizadas', 'Limonadas y jugos', 'Otras bebidas', 'Cervezas', 'Margaritas');

update public.categorias set imagen_url = '/fotos/entradas.webp' where nombre = 'Entradas';
update public.categorias set imagen_url = '/fotos/festival.webp' where nombre = 'Rollos de festival';
update public.categorias set imagen_url = '/fotos/autor.webp' where nombre = 'Rollos Ikigai';
update public.categorias set imagen_url = '/fotos/clasicos.webp' where nombre = 'Rollos clásicos';
update public.categorias set imagen_url = '/fotos/especialidades.webp' where nombre = 'Otras especialidades';
update public.categorias set imagen_url = '/fotos/ensaladas.webp' where nombre = 'Ensaladas';
update public.categorias set imagen_url = '/fotos/nigiris.webp' where nombre = 'Nigiris';
update public.categorias set imagen_url = '/fotos/ramen.webp' where nombre = 'Ramen y bowls';
update public.categorias set imagen_url = '/fotos/wok.webp' where nombre = 'Arroz wok';
update public.categorias set imagen_url = '/fotos/combos.webp' where nombre = 'Combos';
update public.categorias set imagen_url = '/fotos/infantil.webp' where nombre = 'Menú infantil';
update public.categorias set imagen_url = '/fotos/postres.webp' where nombre = 'Postres';
update public.categorias set imagen_url = '/fotos/bebidas.webp' where nombre = 'Sodas saborizadas';
update public.categorias set imagen_url = '/fotos/bebidas.webp' where nombre = 'Limonadas y jugos';
update public.categorias set imagen_url = '/fotos/bebidas.webp' where nombre = 'Otras bebidas';
update public.categorias set imagen_url = '/fotos/cervezas.webp' where nombre = 'Cervezas';
update public.categorias set imagen_url = '/fotos/margaritas.webp' where nombre = 'Margaritas';
update public.productos set imagen_url = '/fotos/cheese-kani.webp' where nombre = 'Ikigai cheese kani';
update public.productos set imagen_url = '/fotos/entradas.webp' where nombre = 'Camarones crispy';
update public.productos set imagen_url = '/fotos/festival.webp' where nombre = 'Kibou roll';
update public.productos set imagen_url = '/fotos/clasicos.webp' where nombre = 'California';
update public.productos set imagen_url = '/fotos/ensaladas.webp' where nombre = 'Ensalada tataki';
update public.productos set imagen_url = '/fotos/nigiris.webp' where nombre = 'Mix de nigiris x6';
update public.productos set imagen_url = '/fotos/ramen.webp' where nombre = 'Ramen de pollo crispy';
update public.productos set imagen_url = '/fotos/wok.webp' where nombre = 'Wok de mariscos';
update public.productos set imagen_url = '/fotos/postres.webp' where nombre = 'Choki cake';
update public.productos set imagen_url = '/fotos/cheesecake.webp' where nombre = 'Ikigai cheese cake';
update public.productos set imagen_url = '/fotos/margaritas.webp' where nombre = 'Margaritas 2x1';
update public.productos set imagen_url = '/fotos/cervezas.webp' where nombre = 'Cerveza Heineken';
update public.productos set imagen_url = '/fotos/salmon.webp' where nombre = 'Salmón parrilla';
update public.productos set imagen_url = '/fotos/combos.webp' where nombre = 'Combo Tomodashi';

-- ===== Primer usuario dueño =====
-- 1. En Supabase ve a Authentication, Users, Add user, Create new user
--    Correo: daniel@staff.ikigai.app  Clave: la que quieras  Marca Auto Confirm User
-- 2. Luego corre esta línea para darle el rol de dueño:
-- update auth.users set raw_app_meta_data = raw_app_meta_data || '{"rol":"dueno","usuario":"daniel"}' where email = 'daniel@staff.ikigai.app';
