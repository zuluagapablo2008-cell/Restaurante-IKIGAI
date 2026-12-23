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

-- ===== supabase/migrations/20261206000008_formas_pago_nuevas.sql =====
-- =====================================================================
-- IKIGAI · Formas de pago nuevas
-- Van en su propio archivo porque Postgres no deja usar un valor nuevo
-- de un tipo en la misma transacción en que se crea
-- =====================================================================
alter type public.metodo_pago add value if not exists 'qr';
alter type public.metodo_pago add value if not exists 'credito';
alter type public.metodo_pago add value if not exists 'bono';
alter type public.metodo_pago add value if not exists 'retencion';

-- Los valores nuevos del tipo metodo_pago deben quedar guardados antes de usarlos
commit;

-- ===== supabase/migrations/20261206000009_tablas_principales.sql =====
-- =====================================================================
-- IKIGAI · Tablas principales de caja
-- Catálogos que usa la caja: formas de pago, terceros, almacenes,
-- unidades, denominaciones, bancos, tarjetas, listas de precios,
-- impuestos, retenciones, áreas de servicio, tipos de preparación,
-- conceptos de caja y parámetros. Todo cambio queda en la auditoría.
-- =====================================================================

-- ---------------------------------------------------------------------
-- Formas de pago. El código es fijo porque lo usan los pagos. Se puede
-- cambiar el nombre, el orden, si está activa y su código DIAN
-- ---------------------------------------------------------------------
create table public.formas_pago (
  codigo text primary key,
  nombre text not null,
  activo boolean not null default true,
  orden integer not null default 0,
  afecta_efectivo boolean not null default false,
  pide_referencia boolean not null default false,
  codigo_dian text not null default 'ZZZ',
  canales text[]
);
insert into public.formas_pago (codigo, nombre, activo, orden, afecta_efectivo, pide_referencia, codigo_dian, canales) values
  ('efectivo', 'Efectivo', true, 1, true, false, '10', null),
  ('tarjeta', 'Datáfono', true, 2, false, true, '48', null),
  ('qr', 'Código QR', true, 3, false, false, '47', null),
  ('transferencia', 'Transferencia', true, 4, false, true, '47', null),
  ('nequi', 'Nequi', true, 5, false, false, '47', null),
  ('rappi', 'Rappi', true, 6, false, false, 'ZZZ', '{rappi}'),
  ('didi', 'DiDi', true, 7, false, false, 'ZZZ', '{didi}'),
  ('wompi', 'Web Wompi', true, 8, false, false, 'ZZZ', '{app}'),
  ('bono', 'Bono o vale', true, 9, false, true, '71', null),
  ('credito', 'Crédito de consumo', true, 10, false, false, 'ZZZ', null),
  ('retencion', 'Retención del cliente', false, 11, false, true, 'ZZZ', null);

-- ---------------------------------------------------------------------
-- Terceros: clientes, proveedores, empleados, socios, domiciliarios
-- Los códigos de documento son los de la DIAN: 13 cédula, 31 NIT,
-- 22 cédula de extranjería, 41 pasaporte, 12 tarjeta de identidad
-- ---------------------------------------------------------------------
create table public.clases_tercero (
  id bigint generated always as identity primary key,
  nombre text not null unique,
  activo boolean not null default true
);
insert into public.clases_tercero (nombre) values
  ('Cliente'), ('Proveedor'), ('Empleado'), ('Socio'), ('Domiciliario'), ('Plataforma');

create table public.terceros (
  id bigint generated always as identity primary key,
  tipo_persona text not null default 'natural' check (tipo_persona in ('natural', 'juridica')),
  tipo_documento text not null default '13',
  documento text not null check (length(trim(documento)) between 3 and 20),
  dv text,
  nombre text not null check (length(trim(nombre)) >= 2),
  nombre_comercial text,
  direccion text,
  ciudad text default 'Envigado',
  telefono text,
  correo text,
  responsabilidad_fiscal text not null default 'R-99-PN',
  responsable_iva boolean not null default false,
  clases text[] not null default '{Cliente}',
  cupo_credito integer not null default 0 check (cupo_credito >= 0),
  activo boolean not null default true,
  notas text,
  created_at timestamptz not null default now(),
  unique (tipo_documento, documento)
);
create index on public.terceros (nombre);
insert into public.terceros (tipo_documento, documento, nombre, clases) values
  ('13', '222222222222', 'Consumidor final', '{Cliente}'),
  ('31', '999', 'Proveedores varios', '{Proveedor}'),
  ('13', '888', 'Socios Ikigai', '{Socio}');

-- ---------------------------------------------------------------------
-- Almacenes, unidades de medida, denominaciones, bancos y tarjetas
-- ---------------------------------------------------------------------
create table public.almacenes (
  id bigint generated always as identity primary key,
  nombre text not null,
  direccion text,
  principal boolean not null default false,
  activo boolean not null default true
);
insert into public.almacenes (nombre, direccion, principal) values ('Ikigai Envigado', 'Transversal 31 Sur # 32D-70, Zona 2', true);

create table public.unidades_medida (
  id bigint generated always as identity primary key,
  nombre text not null,
  abreviatura text not null,
  codigo_dian text not null default '94',
  activo boolean not null default true
);
insert into public.unidades_medida (nombre, abreviatura, codigo_dian) values
  ('Unidad', 'und', '94'), ('Porción', 'por', '94'), ('Kilogramo', 'kg', 'KGM'), ('Gramo', 'g', 'GRM'),
  ('Litro', 'l', 'LTR'), ('Mililitro', 'ml', 'MLT');

create table public.denominaciones (
  valor integer primary key check (valor > 0),
  tipo text not null default 'billete' check (tipo in ('billete', 'moneda')),
  activo boolean not null default true
);
insert into public.denominaciones (valor, tipo) values
  (100000, 'billete'), (50000, 'billete'), (20000, 'billete'), (10000, 'billete'), (5000, 'billete'), (2000, 'billete'),
  (1000, 'moneda'), (500, 'moneda'), (200, 'moneda'), (100, 'moneda'), (50, 'moneda');

create table public.bancos (
  id bigint generated always as identity primary key,
  nombre text not null,
  tipo_cuenta text not null default 'Ahorros',
  numero_cuenta text,
  activo boolean not null default true
);
insert into public.bancos (nombre) values ('Bancolombia');

create table public.tarjetas (
  id bigint generated always as identity primary key,
  nombre text not null,
  tipo text not null default 'credito' check (tipo in ('credito', 'debito')),
  comision_porcentaje numeric(5, 2) not null default 0 check (comision_porcentaje between 0 and 100),
  activo boolean not null default true
);
insert into public.tarjetas (nombre, tipo) values
  ('Visa', 'credito'), ('Mastercard', 'credito'), ('American Express', 'credito'), ('Diners', 'credito'),
  ('Débito Maestro', 'debito'), ('Débito Visa Electron', 'debito');

-- ---------------------------------------------------------------------
-- Listas de precios. Rappi y DiDi pueden tener precio distinto al del
-- salón: un ajuste en porcentaje para toda la lista y precios propios
-- por plato que mandan sobre el ajuste
-- ---------------------------------------------------------------------
create table public.listas_precios (
  id bigint generated always as identity primary key,
  nombre text not null,
  canal public.canal_pedido unique,
  ajuste_porcentaje numeric(5, 2) not null default 0 check (ajuste_porcentaje between -90 and 300),
  redondeo integer not null default 100 check (redondeo in (1, 50, 100, 500, 1000)),
  activo boolean not null default true
);
insert into public.listas_precios (nombre, canal) values ('Rappi', 'rappi'), ('DiDi', 'didi');

create table public.precios_lista (
  lista_id bigint not null references public.listas_precios (id) on delete cascade,
  producto_id bigint not null references public.productos (id) on delete cascade,
  precio integer not null check (precio >= 0),
  precio_medio integer check (precio_medio >= 0),
  primary key (lista_id, producto_id)
);

-- Precio de un plato en el canal del pedido
create or replace function public.precio_en_canal(p_producto_id bigint, p_canal public.canal_pedido, p_medio boolean)
returns integer
language plpgsql stable security definer
set search_path = public
as $$
declare
  v_prod public.productos;
  v_lista public.listas_precios;
  v_propio public.precios_lista;
  v_base integer;
begin
  select * into v_prod from public.productos where id = p_producto_id;
  v_base := case when p_medio then v_prod.precio_medio else v_prod.precio end;
  if v_base is null then
    return null;
  end if;
  select * into v_lista from public.listas_precios where canal = p_canal and activo;
  if not found then
    return v_base;
  end if;
  select * into v_propio from public.precios_lista where lista_id = v_lista.id and producto_id = p_producto_id;
  if found then
    return coalesce(case when p_medio then v_propio.precio_medio else v_propio.precio end, v_base);
  end if;
  if v_lista.ajuste_porcentaje = 0 then
    return v_base;
  end if;
  return (round(v_base * (1 + v_lista.ajuste_porcentaje / 100.0) / v_lista.redondeo) * v_lista.redondeo)::integer;
end;
$$;

-- ---------------------------------------------------------------------
-- Impuestos: tabla de IVA y otros conceptos como el impuesto al consumo
-- Códigos DIAN: 01 IVA, 04 INC, ZZ no aplica
-- ---------------------------------------------------------------------
create table public.impuestos (
  id bigint generated always as identity primary key,
  nombre text not null,
  tipo text not null check (tipo in ('IVA', 'INC', 'ICUI', 'IBUA', 'OTRO')),
  codigo_dian text not null,
  porcentaje numeric(5, 2) not null default 0 check (porcentaje between 0 and 100),
  activo boolean not null default true
);
insert into public.impuestos (nombre, tipo, codigo_dian, porcentaje) values
  ('IVA excluido', 'IVA', '01', 0),
  ('IVA 5%', 'IVA', '01', 5),
  ('IVA 19%', 'IVA', '01', 19),
  ('Impuesto al consumo 8%', 'INC', '04', 8),
  ('No responsable de impuesto al consumo', 'OTRO', 'ZZ', 0),
  ('Ultraprocesados comestibles', 'ICUI', '35', 20),
  ('Bebidas ultraprocesadas azucaradas', 'IBUA', '34', 0);

-- Retenciones. Bases en pesos para 2026 con UVT de 52.374. El
-- contador debe confirmar tarifas y la del ICA de Envigado
create table public.retenciones (
  id bigint generated always as identity primary key,
  nombre text not null,
  tipo text not null check (tipo in ('ReteFuente', 'ReteIVA', 'ReteICA')),
  porcentaje numeric(6, 3) not null default 0 check (porcentaje between 0 and 100),
  base_minima integer not null default 0 check (base_minima >= 0),
  activo boolean not null default true
);
insert into public.retenciones (nombre, tipo, porcentaje, base_minima) values
  ('Compras generales', 'ReteFuente', 2.5, 1414098),
  ('Servicios generales', 'ReteFuente', 4, 209496),
  ('Servicio de restaurante', 'ReteFuente', 3.5, 209496),
  ('Retención de IVA', 'ReteIVA', 15, 0),
  ('ICA Envigado por definir', 'ReteICA', 0, 0);

-- ---------------------------------------------------------------------
-- Áreas de servicio, tipos de preparación y conceptos de caja
-- ---------------------------------------------------------------------
create table public.areas_servicio (
  id bigint generated always as identity primary key,
  nombre text not null,
  impresora text,
  activo boolean not null default true
);
insert into public.areas_servicio (nombre, impresora) values ('Cocina', 'Impresora de caja'), ('Barra', 'Impresora de caja');
alter table public.categorias add column if not exists area_id bigint references public.areas_servicio (id);
update public.categorias set area_id = (select id from public.areas_servicio where nombre = 'Cocina') where area_id is null;

create table public.tipos_preparacion (
  id bigint generated always as identity primary key,
  nombre text not null,
  orden integer not null default 0,
  activo boolean not null default true
);
insert into public.tipos_preparacion (nombre, orden) values
  ('Sin queso crema', 1), ('Sin cebolla', 2), ('Salsa aparte', 3), ('Picante', 4), ('Sin picante', 5),
  ('Sin ajonjolí', 6), ('Bien cocido', 7), ('Para llevar', 8);

create table public.conceptos_caja (
  id bigint generated always as identity primary key,
  nombre text not null,
  tipo text not null check (tipo in ('ingreso', 'egreso')),
  pide_pedido boolean not null default false,
  pide_tercero boolean not null default false,
  es_gasto boolean not null default true,
  sistema text unique,
  orden integer not null default 0,
  activo boolean not null default true
);
insert into public.conceptos_caja (nombre, tipo, pide_pedido, pide_tercero, es_gasto, sistema, orden) values
  ('Pago a domiciliario', 'egreso', true, false, true, 'pago_domicilio', 1),
  ('Compra de insumos', 'egreso', false, true, true, null, 2),
  ('Pago a proveedor', 'egreso', false, true, true, null, 3),
  ('Adelanto o pago a empleado', 'egreso', false, true, true, null, 4),
  ('Entrega de propinas', 'egreso', false, false, false, 'pago_propinas', 5),
  ('Gastos varios', 'egreso', false, false, true, null, 6),
  ('Traslado de efectivo', 'egreso', false, false, false, 'traslado', 7),
  ('Devolución a cliente', 'egreso', true, false, false, 'devolucion', 8),
  ('Abono a crédito', 'ingreso', false, true, false, 'abono_credito', 1),
  ('Venta de bono o vale', 'ingreso', false, false, false, 'venta_bono', 2),
  ('Base adicional', 'ingreso', false, false, false, null, 3),
  ('Otros ingresos', 'ingreso', false, false, false, null, 4);

-- ---------------------------------------------------------------------
-- Parámetros por sección
-- ---------------------------------------------------------------------
create table public.parametros (
  seccion text primary key check (seccion in ('facturacion', 'ordenes', 'domicilios', 'documentos_caja', 'facturacion_electronica', 'tienda_virtual')),
  valores jsonb not null default '{}',
  updated_at timestamptz not null default now()
);
insert into public.parametros (seccion, valores) values
  ('facturacion', jsonb_build_object(
    'nombre_comercial', 'Ikigai Fusion Food', 'razon_social', '', 'nit', '', 'regimen', 'Por definir con el contador',
    'impuesto_id', null, 'texto_encabezado', '', 'texto_pie', 'Gracias por su compra',
    'texto_precuenta', 'Este documento no equivale a factura. La propina es voluntaria.', 'imprimir_al_cobrar', false)),
  ('ordenes', jsonb_build_object('exigir_personas', false, 'bloquear_sin_caja', false, 'minutos_alerta_mesa', 90)),
  ('domicilios', jsonb_build_object('tiempo_estimado_min', 45, 'pago_domiciliario', 'igual_al_cobrado')),
  ('documentos_caja', jsonb_build_object('tope_egreso_cajero', 200000, 'imprimir_comprobante', true, 'cierre_ciego', true)),
  ('facturacion_electronica', jsonb_build_object(
    'activa', false, 'proveedor', 'simulado', 'ambiente', 'pruebas', 'documento', 'pos_electronico',
    'valor_uvt', 52374, 'tope_pos_uvt', 5, 'correo_copia', '')),
  ('tienda_virtual', jsonb_build_object('puntos_por_mil', 1, 'tiempo_preparacion_min', 30));

create or replace function public.parametro(p_seccion text, p_clave text)
returns jsonb
language sql stable security definer
set search_path = public
as $$ select valores -> p_clave from public.parametros where seccion = p_seccion $$;

-- Costo y código de cada plato para utilidad e informes
alter table public.productos
  add column if not exists costo integer check (costo >= 0),
  add column if not exists codigo text;

-- ---------------------------------------------------------------------
-- Seguridad: el personal lee, administración cambia. Terceros también
-- los crea caja. Las formas de pago no se crean ni se borran
-- ---------------------------------------------------------------------
create or replace function public._auditar_catalogo()
returns trigger
language plpgsql security definer
set search_path = public
as $$
begin
  perform public._auditar('cambiar_' || tg_table_name, null, jsonb_build_object(
    'operacion', lower(tg_op),
    'antes', case when tg_op in ('UPDATE', 'DELETE') then to_jsonb(old) end,
    'despues', case when tg_op in ('INSERT', 'UPDATE') then to_jsonb(new) end));
  return coalesce(new, old);
end;
$$;

do $$
declare
  t text;
begin
  foreach t in array array['clases_tercero', 'almacenes', 'unidades_medida', 'denominaciones', 'bancos', 'tarjetas',
    'listas_precios', 'precios_lista', 'impuestos', 'retenciones', 'areas_servicio', 'tipos_preparacion', 'conceptos_caja']
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy "personal lee" on public.%I for select to authenticated using (public.es_staff())', t);
    execute format('create policy "admin gestiona" on public.%I for all to authenticated using (public.es_admin()) with check (public.es_admin())', t);
    execute format('create trigger auditar_cambios after insert or update or delete on public.%I for each row execute function public._auditar_catalogo()', t);
  end loop;
end;
$$;

alter table public.formas_pago enable row level security;
create policy "personal lee" on public.formas_pago for select to authenticated using (public.es_staff());
create policy "admin cambia" on public.formas_pago for update to authenticated using (public.es_admin()) with check (public.es_admin());
create trigger auditar_cambios after update on public.formas_pago for each row execute function public._auditar_catalogo();

alter table public.terceros enable row level security;
create policy "caja lee" on public.terceros for select to authenticated using (public.puede_cobrar());
create policy "caja crea" on public.terceros for insert to authenticated with check (public.puede_cobrar());
create policy "caja cambia" on public.terceros for update to authenticated using (public.puede_cobrar()) with check (public.puede_cobrar());
create trigger auditar_cambios after insert or update or delete on public.terceros for each row execute function public._auditar_catalogo();

alter table public.parametros enable row level security;
create policy "personal lee" on public.parametros for select to authenticated using (public.es_staff());
create policy "admin cambia" on public.parametros for update to authenticated using (public.es_admin()) with check (public.es_admin());
create trigger auditar_cambios after update on public.parametros for each row execute function public._auditar_catalogo();

-- El costo de los platos solo lo cambia administración
create or replace function public._proteger_costo()
returns trigger
language plpgsql security definer
set search_path = public
as $$
begin
  if new.costo is distinct from old.costo and auth.uid() is not null and not public.es_admin() then
    raise exception 'Solo un administrador cambia el costo de los platos';
  end if;
  return new;
end;
$$;
create trigger proteger_costo before update on public.productos for each row execute function public._proteger_costo();

grant execute on function public.precio_en_canal(bigint, public.canal_pedido, boolean), public.parametro(text, text) to authenticated;

-- ===== supabase/migrations/20261206000010_transacciones.sql =====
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

-- ===== supabase/migrations/20261206000011_presencia_propinas.sql =====
-- =====================================================================
-- IKIGAI · Presencia en el restaurante y reparto de propinas
-- Cada trabajador marca entrada y salida con su clave de 4 dígitos.
-- Cada propina se reparte entre quienes estaban en el restaurante en el
-- momento en que se cobró, según el peso de cada uno (1 por defecto,
-- es decir, partes iguales)
-- =====================================================================

create table public.trabajadores (
  id bigint generated always as identity primary key,
  nombre text not null check (length(trim(nombre)) >= 2),
  cargo text not null default 'Mesero',
  perfil_id uuid unique references public.perfiles (id),
  participa_propinas boolean not null default true,
  peso numeric(4, 2) not null default 1 check (peso > 0 and peso <= 10),
  activo boolean not null default true,
  created_at timestamptz not null default now()
);

-- Las claves van aparte y nadie las puede leer desde el navegador
create table public.trabajadores_clave (
  trabajador_id bigint primary key references public.trabajadores (id) on delete cascade,
  sal text not null,
  hash text not null
);

create table public.asistencias (
  id bigint generated always as identity primary key,
  trabajador_id bigint not null references public.trabajadores (id),
  entrada_at timestamptz not null default now(),
  salida_at timestamptz,
  registrado_por uuid references public.perfiles (id),
  cerrado_por uuid references public.perfiles (id),
  salida_automatica boolean not null default false,
  corregida boolean not null default false,
  notas text,
  check (salida_at is null or salida_at >= entrada_at)
);
create unique index una_asistencia_abierta on public.asistencias (trabajador_id) where salida_at is null;
create index on public.asistencias (entrada_at);

alter table public.trabajadores enable row level security;
alter table public.trabajadores_clave enable row level security;
alter table public.asistencias enable row level security;
create policy "personal lee" on public.trabajadores for select to authenticated using (public.es_staff());
create policy "personal lee" on public.asistencias for select to authenticated using (public.es_staff());
revoke insert, update, delete on public.trabajadores, public.asistencias from authenticated, anon;
revoke all on public.trabajadores_clave from authenticated, anon;

create or replace function public._hash_clave(p_sal text, p_clave text)
returns text
language sql immutable
as $$ select encode(sha256(convert_to(p_sal || ':' || p_clave, 'UTF8')), 'hex') $$;

create or replace function public.guardar_trabajador(
  p_id bigint,
  p_nombre text,
  p_cargo text,
  p_perfil_id uuid default null,
  p_participa boolean default true,
  p_peso numeric default 1,
  p_activo boolean default true,
  p_clave text default null
)
returns bigint
language plpgsql security definer
set search_path = public
as $$
declare
  v_id bigint;
  v_sal text;
begin
  if not public.es_admin() then
    raise exception 'Solo un administrador gestiona trabajadores';
  end if;
  if p_clave is not null and p_clave !~ '^[0-9]{4,6}$' then
    raise exception 'La clave debe tener de 4 a 6 números';
  end if;
  if p_id is null then
    if p_clave is null then
      raise exception 'Asigna una clave de 4 números para marcar entrada y salida';
    end if;
    insert into public.trabajadores (nombre, cargo, perfil_id, participa_propinas, peso, activo)
    values (trim(p_nombre), coalesce(nullif(trim(p_cargo), ''), 'Mesero'), p_perfil_id, coalesce(p_participa, true),
            coalesce(p_peso, 1), coalesce(p_activo, true))
    returning id into v_id;
  else
    update public.trabajadores
    set nombre = trim(p_nombre), cargo = coalesce(nullif(trim(p_cargo), ''), cargo), perfil_id = p_perfil_id,
        participa_propinas = coalesce(p_participa, participa_propinas), peso = coalesce(p_peso, peso), activo = coalesce(p_activo, activo)
    where id = p_id
    returning id into v_id;
    if v_id is null then
      raise exception 'Trabajador no encontrado';
    end if;
  end if;
  if p_clave is not null then
    v_sal := md5(random()::text || clock_timestamp()::text);
    insert into public.trabajadores_clave (trabajador_id, sal, hash) values (v_id, v_sal, public._hash_clave(v_sal, p_clave))
    on conflict (trabajador_id) do update set sal = excluded.sal, hash = excluded.hash;
  end if;
  perform public._auditar('guardar_trabajador', null, jsonb_build_object('trabajador_id', v_id, 'nombre', p_nombre,
    'cargo', p_cargo, 'participa', p_participa, 'peso', p_peso, 'activo', p_activo, 'cambio_clave', p_clave is not null));
  return v_id;
end;
$$;

-- Marca entrada si está afuera o salida si está adentro. El trabajador
-- que tiene usuario en el sistema puede marcarse desde su sesión
create or replace function public.marcar_asistencia(p_trabajador_id bigint, p_clave text default null)
returns jsonb
language plpgsql security definer
set search_path = public
as $$
declare
  v_t public.trabajadores;
  v_c public.trabajadores_clave;
  v_abierta public.asistencias;
  v_intentos integer;
begin
  if not public.es_staff() then
    raise exception 'No autorizado';
  end if;
  select * into v_t from public.trabajadores where id = p_trabajador_id and activo;
  if not found then
    raise exception 'Trabajador no encontrado';
  end if;

  if v_t.perfil_id is distinct from auth.uid() then
    select count(*) into v_intentos from public.auditoria
    where accion = 'clave_presencia_errada' and created_at > now() - interval '10 minutes'
      and (detalle ->> 'trabajador_id')::bigint = p_trabajador_id;
    if v_intentos >= 5 then
      raise exception 'Demasiados intentos. Espera 10 minutos o pide ayuda a un administrador';
    end if;
    select * into v_c from public.trabajadores_clave where trabajador_id = p_trabajador_id;
    if not found or public._hash_clave(v_c.sal, coalesce(p_clave, '')) <> v_c.hash then
      perform public._auditar('clave_presencia_errada', null, jsonb_build_object('trabajador_id', p_trabajador_id));
      return jsonb_build_object('error', 'Clave incorrecta');
    end if;
  end if;

  select * into v_abierta from public.asistencias where trabajador_id = p_trabajador_id and salida_at is null for update;
  if found then
    update public.asistencias set salida_at = now(), cerrado_por = auth.uid() where id = v_abierta.id;
    perform public._auditar('marcar_salida', null, jsonb_build_object('trabajador_id', p_trabajador_id, 'nombre', v_t.nombre));
    return jsonb_build_object('accion', 'salida', 'nombre', v_t.nombre, 'hora', now(), 'entrada', v_abierta.entrada_at);
  end if;
  insert into public.asistencias (trabajador_id, registrado_por) values (p_trabajador_id, auth.uid());
  perform public._auditar('marcar_entrada', null, jsonb_build_object('trabajador_id', p_trabajador_id, 'nombre', v_t.nombre));
  return jsonb_build_object('accion', 'entrada', 'nombre', v_t.nombre, 'hora', now());
end;
$$;

-- Correcciones de administración. Quedan marcadas y en la auditoría
create or replace function public.corregir_asistencia(
  p_id bigint,
  p_trabajador_id bigint,
  p_entrada timestamptz,
  p_salida timestamptz,
  p_motivo text
)
returns bigint
language plpgsql security definer
set search_path = public
as $$
declare
  v_antes public.asistencias;
  v_id bigint;
begin
  if not public.es_admin() then
    raise exception 'Solo un administrador corrige la presencia';
  end if;
  if length(trim(coalesce(p_motivo, ''))) < 4 then
    raise exception 'Escribe el motivo de la corrección';
  end if;
  if p_entrada is null or (p_salida is not null and p_salida < p_entrada) then
    raise exception 'Revisa las horas de entrada y salida';
  end if;
  if p_id is null then
    insert into public.asistencias (trabajador_id, entrada_at, salida_at, registrado_por, corregida, notas)
    values (p_trabajador_id, p_entrada, p_salida, auth.uid(), true, trim(p_motivo))
    returning id into v_id;
  else
    select * into v_antes from public.asistencias where id = p_id for update;
    update public.asistencias
    set entrada_at = p_entrada, salida_at = p_salida, corregida = true,
        notas = trim(coalesce(notas || '. ', '') || trim(p_motivo))
    where id = p_id
    returning id into v_id;
  end if;
  perform public._auditar('corregir_asistencia', null, jsonb_build_object('asistencia_id', v_id, 'trabajador_id', p_trabajador_id,
    'antes', to_jsonb(v_antes), 'entrada', p_entrada, 'salida', p_salida, 'motivo', p_motivo));
  return v_id;
end;
$$;

-- Reparto de las propinas cobradas en un rango
create or replace function public.reparto_propinas(p_desde timestamptz, p_hasta timestamptz)
returns jsonb
language plpgsql stable security definer
set search_path = public
as $$
declare
  v_res jsonb;
begin
  if not public.puede_cobrar() then
    raise exception 'No autorizado';
  end if;

  with propinas as (
    select p.id as pedido_id, p.cerrado_at, p.propina, p.factura_prefijo, p.factura_numero, m.nombre as mesa
    from public.pedidos p left join public.mesas m on m.id = p.mesa_id
    where p.estado = 'cerrado' and p.propina > 0 and p.cerrado_at >= p_desde and p.cerrado_at < p_hasta
  ),
  presentes as (
    select pr.pedido_id, t.id as trabajador_id, t.nombre, t.peso
    from propinas pr
    join public.asistencias a on a.entrada_at <= pr.cerrado_at and coalesce(a.salida_at, now()) >= pr.cerrado_at
    join public.trabajadores t on t.id = a.trabajador_id and t.participa_propinas
  ),
  pesos as (
    select pedido_id, sum(peso) as total_peso, count(*) as personas from presentes group by pedido_id
  ),
  partes as (
    select pr.pedido_id, pr.trabajador_id, pr.nombre,
           round(p.propina * pr.peso / ps.total_peso)::integer as parte
    from presentes pr join propinas p on p.pedido_id = pr.pedido_id join pesos ps on ps.pedido_id = pr.pedido_id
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
    'total', (select coalesce(sum(propina), 0) from propinas),
    'repartido', (select coalesce(sum(parte), 0) from partes),
    'sin_repartir', (select coalesce(sum(propina), 0) from propinas where pedido_id not in (select pedido_id from pesos)),
    'trabajadores', coalesce((
      select jsonb_agg(x order by (x ->> 'propinas')::numeric desc) from (
        select jsonb_build_object(
          'trabajador_id', t.id, 'nombre', t.nombre, 'cargo', t.cargo, 'peso', t.peso,
          'propinas', coalesce((select sum(parte) from partes where trabajador_id = t.id), 0),
          'propinas_compartidas', (select count(*) from partes where trabajador_id = t.id),
          'horas', round(coalesce(h.horas, 0)::numeric, 1), 'turnos', coalesce(h.turnos, 0)) x
        from public.trabajadores t left join horas h on h.trabajador_id = t.id
        where t.id in (select trabajador_id from horas) or t.id in (select trabajador_id from partes)
      ) y), '[]'),
    'detalle', coalesce((
      select jsonb_agg(jsonb_build_object(
        'pedido_id', p.pedido_id, 'hora', p.cerrado_at, 'mesa', p.mesa, 'propina', p.propina,
        'factura', coalesce(p.factura_prefijo, '') || coalesce(p.factura_numero::text, ''),
        'personas', coalesce(ps.personas, 0),
        'presentes', coalesce((select string_agg(nombre, ', ' order by nombre) from presentes where pedido_id = p.pedido_id), 'Nadie marcado'),
        'por_persona', case when ps.personas > 0 then round(p.propina / ps.personas) end) order by p.cerrado_at)
      from propinas p left join pesos ps on ps.pedido_id = p.pedido_id), '[]')
  ) into v_res;
  return v_res;
end;
$$;

-- Los meseros con usuario quedan como trabajadores. Sin clave todavía:
-- se marcan desde su propia sesión o un administrador les asigna una
insert into public.trabajadores (nombre, cargo, perfil_id)
select nombre, case rol when 'mesero' then 'Mesero' when 'cajero' then 'Cajero' else 'Administración' end, id
from public.perfiles where rol in ('mesero', 'cajero');

-- Cada mesero o cajero nuevo queda también como trabajador
create or replace function public._crear_trabajador_de_perfil()
returns trigger
language plpgsql security definer
set search_path = public
as $$
begin
  if new.rol in ('mesero', 'cajero') and not exists (select 1 from public.trabajadores where perfil_id = new.id) then
    insert into public.trabajadores (nombre, cargo, perfil_id)
    values (coalesce(nullif(trim(new.nombre), ''), 'Sin nombre'), case new.rol when 'mesero' then 'Mesero' else 'Cajero' end, new.id);
  end if;
  return new;
end;
$$;
create trigger crear_trabajador after insert or update of rol on public.perfiles
for each row execute function public._crear_trabajador_de_perfil();

-- ===== supabase/migrations/20261206000012_informes.sql =====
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

-- ===== supabase/migrations/20261206000013_dian_y_permisos.sql =====
-- =====================================================================
-- IKIGAI · Documentos electrónicos para la DIAN y permisos
-- Cada factura cobrada con la facturación electrónica activa queda en
-- cola. El servidor la envía al proveedor tecnológico con la llave que
-- vive en las variables de entorno, nunca en la base de datos
-- =====================================================================

create table public.documentos_electronicos (
  id bigint generated always as identity primary key,
  pedido_id bigint references public.pedidos (id),
  devolucion_id bigint references public.devoluciones (id),
  tipo text not null check (tipo in ('pos_electronico', 'factura_electronica', 'nota_credito')),
  prefijo text,
  numero bigint,
  estado text not null default 'pendiente' check (estado in ('pendiente', 'enviado', 'aceptado', 'rechazado', 'error')),
  proveedor text,
  ambiente text,
  cufe text,
  qr text,
  mensaje text,
  respuesta jsonb,
  intentos integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index on public.documentos_electronicos (estado);
create index on public.documentos_electronicos (pedido_id);
alter table public.documentos_electronicos enable row level security;
create policy "caja ve documentos" on public.documentos_electronicos for select to authenticated using (public.puede_cobrar());
revoke insert, update, delete on public.documentos_electronicos from authenticated, anon;

create or replace function public._encolar_documento()
returns trigger
language plpgsql security definer
set search_path = public
as $$
declare
  v_fe jsonb;
begin
  select valores into v_fe from public.parametros where seccion = 'facturacion_electronica';
  if not coalesce((v_fe ->> 'activa')::boolean, false) then
    return new;
  end if;
  if tg_table_name = 'pedidos' then
    if new.factura_numero is not null and old.factura_numero is null then
      insert into public.documentos_electronicos (pedido_id, tipo, prefijo, numero, proveedor, ambiente)
      values (new.id,
              coalesce((select case when tipo = 'factura_electronica' then 'factura_electronica' else 'pos_electronico' end
                        from public.resoluciones where id = new.resolucion_id), 'pos_electronico'),
              new.factura_prefijo, new.factura_numero, v_fe ->> 'proveedor', v_fe ->> 'ambiente');
    end if;
  elsif tg_table_name = 'devoluciones' then
    if new.estado = 'aprobada' and old.estado <> 'aprobada' then
      insert into public.documentos_electronicos (pedido_id, devolucion_id, tipo, proveedor, ambiente)
      values (new.pedido_id, new.id, 'nota_credito', v_fe ->> 'proveedor', v_fe ->> 'ambiente');
    end if;
  end if;
  return new;
end;
$$;
create trigger encolar_documento after update of factura_numero on public.pedidos
for each row execute function public._encolar_documento();
create trigger encolar_documento after update of estado on public.devoluciones
for each row execute function public._encolar_documento();

create or replace function public.reintentar_documento(p_id bigint)
returns void
language plpgsql security definer
set search_path = public
as $$
begin
  if not public.puede_cobrar() then
    raise exception 'No autorizado';
  end if;
  update public.documentos_electronicos set estado = 'pendiente', updated_at = now()
  where id = p_id and estado in ('error', 'rechazado');
  if not found then
    raise exception 'Solo se reintentan documentos con error o rechazados';
  end if;
  perform public._auditar('reintentar_documento', null, jsonb_build_object('documento_id', p_id));
end;
$$;

-- ---------------------------------------------------------------------
-- Permisos de ejecución
-- ---------------------------------------------------------------------
revoke execute on all functions in schema public from public, anon;
grant execute on function
  public.promociones_vigentes(public.canal_pedido), public.mi_rol(), public.es_staff(), public.puede_cobrar(),
  public.es_admin(), public.es_dueno(), public.costo_domicilio_por_km(numeric), public.productos_populares(integer)
to anon;

grant execute on function
  public.abrir_caja(integer, jsonb),
  public.cerrar_caja(integer, text, jsonb, jsonb),
  public.cobrar_pedido(bigint, integer, jsonb, bigint),
  public.registrar_movimiento(bigint, integer, text, bigint, bigint, text, bigint),
  public.anular_movimiento(bigint, text),
  public.trasladar_efectivo(integer, text, bigint, text),
  public.emitir_bono(text, integer, text, text, bigint, date, text),
  public.anular_bono(bigint, text),
  public.saldo_credito(bigint),
  public.solicitar_devolucion(bigint, jsonb, text, text),
  public.resolver_devolucion(bigint, boolean, text),
  public.guardar_cotizacion(bigint, text, text, bigint, jsonb, integer, text),
  public.convertir_en_pedido_comercial(bigint, timestamptz, integer, text),
  public.abrir_orden_de_cotizacion(bigint),
  public.anular_cotizacion(bigint),
  public.guardar_trabajador(bigint, text, text, uuid, boolean, numeric, boolean, text),
  public.marcar_asistencia(bigint, text),
  public.corregir_asistencia(bigint, bigint, timestamptz, timestamptz, text),
  public.reparto_propinas(timestamptz, timestamptz),
  public.informe(text, timestamptz, timestamptz, jsonb),
  public.reintentar_documento(bigint),
  public.precio_en_canal(bigint, public.canal_pedido, boolean),
  public.parametro(text, text)
to authenticated;

-- Las funciones internas que empiezan con guion bajo no se llaman desde la API
do $$
declare
  r record;
begin
  for r in
    select p.oid::regprocedure as fn
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname like '\_%'
  loop
    execute format('revoke execute on function %s from authenticated', r.fn);
  end loop;
end;
$$;

-- Tiempo real para la caja: documentos, devoluciones, bonos y presencia
alter publication supabase_realtime add table
  public.movimientos_caja, public.devoluciones, public.bonos, public.asistencias,
  public.cotizaciones_venta, public.documentos_electronicos;

-- ===== supabase/migrations/20261206000014_dian_envio.sql =====
-- =====================================================================
-- IKIGAI · Envío de documentos electrónicos
-- Solo el servidor con la llave de servicio usa estas funciones. Toman
-- los pendientes sin que dos envíos choquen, arman los datos de cada
-- documento y guardan la respuesta del proveedor tecnológico
-- =====================================================================

-- Marca hasta p_limite pendientes como enviados y devuelve sus id.
-- skip locked evita que dos procesos manden el mismo documento
create or replace function public._tomar_pendientes_dian(p_limite integer default 20)
returns setof bigint
language plpgsql security definer
set search_path = public
as $$
begin
  return query
  update public.documentos_electronicos d
  set estado = 'enviado', intentos = d.intentos + 1, updated_at = now()
  where d.id in (
    select id from public.documentos_electronicos
    where estado = 'pendiente'
       -- Un envío que se quedó a medias se vuelve a tomar después de 10 minutos
       or (estado = 'enviado' and updated_at < now() - interval '10 minutes' and intentos < 5)
    order by id
    limit greatest(1, least(coalesce(p_limite, 20), 100))
    for update skip locked
  )
  returning d.id;
end;
$$;

-- Todo lo que el proveedor necesita para armar el documento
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
      select jsonb_agg(jsonb_build_object('metodo', pg.metodo, 'monto', pg.monto, 'codigo_dian', coalesce(f.codigo_dian, 'ZZZ')) order by pg.id)
      from public.pagos pg left join public.formas_pago f on f.codigo = pg.metodo::text
      where pg.pedido_id = v_doc.pedido_id), '[]'::jsonb),
    'adquirente', coalesce(
      (select to_jsonb(t) from public.terceros t where t.id = v_ped.tercero_id),
      (select to_jsonb(t) from public.terceros t where t.documento = '222222222222' limit 1)),
    'resolucion', (select to_jsonb(r) from public.resoluciones r where r.id = v_ped.resolucion_id),
    'impuesto', (select to_jsonb(im) from public.impuestos im where im.id = nullif(v_fact ->> 'impuesto_id', '')::bigint),
    'devolucion', v_devolucion,
    'referencia', case when v_doc.tipo = 'nota_credito' then (
      select jsonb_build_object('prefijo', d.prefijo, 'numero', d.numero, 'cufe', d.cufe, 'fecha', d.created_at)
      from public.documentos_electronicos d
      where d.pedido_id = v_doc.pedido_id and d.tipo <> 'nota_credito' order by d.id desc limit 1) end,
    'emisor', v_fact,
    'configuracion', v_fe
  );
end;
$$;

-- Guarda la respuesta del proveedor
create or replace function public._registrar_envio_dian(
  p_id bigint,
  p_estado text,
  p_cufe text,
  p_qr text,
  p_mensaje text,
  p_respuesta jsonb
)
returns void
language plpgsql security definer
set search_path = public
as $$
begin
  if p_estado not in ('aceptado', 'rechazado', 'error') then
    raise exception 'Estado no válido';
  end if;
  update public.documentos_electronicos
  set estado = p_estado, cufe = coalesce(p_cufe, cufe), qr = coalesce(p_qr, qr), mensaje = p_mensaje,
      respuesta = p_respuesta, updated_at = now()
  where id = p_id;
  insert into public.auditoria (actor_nombre, actor_rol, accion, pedido_id, detalle)
  select 'Envío automático', 'sistema', 'envio_dian', pedido_id, jsonb_build_object('documento_id', id, 'estado', p_estado, 'mensaje', p_mensaje)
  from public.documentos_electronicos where id = p_id;
end;
$$;

-- Reintentar también los que quedaron enviados sin respuesta
create or replace function public.reintentar_documento(p_id bigint)
returns void
language plpgsql security definer
set search_path = public
as $$
begin
  if not public.puede_cobrar() then
    raise exception 'No autorizado';
  end if;
  update public.documentos_electronicos set estado = 'pendiente', updated_at = now()
  where id = p_id and (estado in ('error', 'rechazado') or (estado = 'enviado' and updated_at < now() - interval '2 minutes'));
  if not found then
    raise exception 'Solo se reintentan documentos con error, rechazados o sin respuesta';
  end if;
  perform public._auditar('reintentar_documento', null, jsonb_build_object('documento_id', p_id));
end;
$$;

revoke execute on function public._tomar_pendientes_dian(integer), public._documento_dian(bigint),
  public._registrar_envio_dian(bigint, text, text, text, text, jsonb) from public, anon, authenticated;
grant execute on function public._tomar_pendientes_dian(integer), public._documento_dian(bigint),
  public._registrar_envio_dian(bigint, text, text, text, text, jsonb) to service_role;

-- ===== supabase/migrations/20261206000015_propinas_y_ordenes.sql =====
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

-- ===== supabase/migrations/20261207000016_eventos_y_presencia.sql =====
-- =====================================================================
-- IKIGAI · Eventos y mejoras de presencia
-- Eventos: ferias como Sushi Master donde se venden pocos productos
-- propios. Cada evento tiene su categoría y sus productos, que solo se
-- ven en caja mientras el evento está activo. Toda venta con un producto
-- del evento queda marcada con el evento para sus informes.
-- Presencia: caja puede agregar personas nuevas, que quedan por aprobar
-- y sin propina hasta que administración las apruebe
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Eventos
-- ---------------------------------------------------------------------
create table public.eventos (
  id bigint generated always as identity primary key,
  nombre text not null check (length(trim(nombre)) >= 2),
  descripcion text,
  lugar text,
  desde date not null,
  hasta date not null,
  estado text not null default 'preparacion' check (estado in ('preparacion', 'activo', 'cerrado')),
  meta_ventas integer check (meta_ventas >= 0),
  categoria_id bigint references public.categorias (id),
  creado_por uuid references public.perfiles (id),
  created_at timestamptz not null default now(),
  activado_at timestamptz,
  cerrado_at timestamptz,
  check (hasta >= desde)
);

alter table public.categorias add column if not exists evento_id bigint references public.eventos (id);
alter table public.productos add column if not exists evento_id bigint references public.eventos (id);
-- Si el producto sigue en el evento. Al activar el evento se publican
-- solo estos, al cerrarlo se esconden todos
alter table public.productos add column if not exists en_evento boolean not null default true;
alter table public.pedidos add column if not exists evento_id bigint references public.eventos (id);
create index if not exists pedidos_evento on public.pedidos (evento_id) where evento_id is not null;
create index if not exists productos_evento on public.productos (evento_id) where evento_id is not null;

create trigger eventos_sin_borrado before delete on public.eventos
for each row execute function public.bloquear_borrado();

alter table public.eventos enable row level security;
create policy "personal lee" on public.eventos for select to authenticated using (public.es_staff());
revoke insert, update, delete on public.eventos from authenticated, anon;

-- Toda orden que tenga un producto del evento queda marcada con él
create or replace function public._marcar_evento()
returns trigger
language plpgsql security definer
set search_path = public
as $$
declare
  v_evento bigint;
begin
  select evento_id into v_evento from public.productos where id = new.producto_id;
  if v_evento is not null then
    update public.pedidos set evento_id = v_evento where id = new.pedido_id and evento_id is null;
  end if;
  return new;
end;
$$;
revoke execute on function public._marcar_evento() from public, anon, authenticated;

create trigger pedido_items_evento after insert or update of pedido_id on public.pedido_items
for each row execute function public._marcar_evento();

-- Crear o editar un evento con sus productos.
-- p_productos: [{id, nombre, descripcion, precio, costo, en_evento}]
-- Un producto sin id es nuevo. Los que no vienen salen del evento
create or replace function public.guardar_evento(
  p_id bigint,
  p_nombre text,
  p_descripcion text,
  p_lugar text,
  p_desde date,
  p_hasta date,
  p_meta integer,
  p_productos jsonb
)
returns bigint
language plpgsql security definer
set search_path = public
as $$
declare
  v_e public.eventos;
  v_id bigint;
  v_p record;
  v_ids bigint[] := '{}';
  v_pid bigint;
  v_n integer := 0;
begin
  if not public.es_admin() then
    raise exception 'Solo administración crea y edita eventos';
  end if;
  if length(trim(coalesce(p_nombre, ''))) < 2 then
    raise exception 'Escribe el nombre del evento';
  end if;
  if p_desde is null or p_hasta is null or p_hasta < p_desde then
    raise exception 'Revisa las fechas del evento';
  end if;
  if p_productos is null or jsonb_typeof(p_productos) <> 'array' then
    p_productos := '[]';
  end if;

  if p_id is null then
    insert into public.categorias (nombre, descripcion, orden, activo)
    values ('Evento · ' || trim(p_nombre), nullif(trim(coalesce(p_descripcion, '')), ''), -100, false)
    returning id into v_pid;
    insert into public.eventos (nombre, descripcion, lugar, desde, hasta, meta_ventas, categoria_id, creado_por)
    values (trim(p_nombre), nullif(trim(coalesce(p_descripcion, '')), ''), nullif(trim(coalesce(p_lugar, '')), ''),
            p_desde, p_hasta, nullif(p_meta, 0), v_pid, auth.uid())
    returning * into v_e;
    update public.categorias set evento_id = v_e.id where id = v_pid;
  else
    select * into v_e from public.eventos where id = p_id for update;
    if not found then
      raise exception 'Evento no encontrado';
    end if;
    update public.eventos
    set nombre = trim(p_nombre), descripcion = nullif(trim(coalesce(p_descripcion, '')), ''),
        lugar = nullif(trim(coalesce(p_lugar, '')), ''), desde = p_desde, hasta = p_hasta, meta_ventas = nullif(p_meta, 0)
    where id = p_id
    returning * into v_e;
    update public.categorias set nombre = 'Evento · ' || trim(p_nombre), descripcion = v_e.descripcion where id = v_e.categoria_id;
  end if;

  for v_p in
    select * from jsonb_to_recordset(p_productos) as x (id bigint, nombre text, descripcion text, precio integer, costo integer, en_evento boolean)
  loop
    if length(trim(coalesce(v_p.nombre, ''))) < 2 then
      raise exception 'Cada producto necesita nombre';
    end if;
    if v_p.precio is null or v_p.precio < 0 then
      raise exception 'Revisa el precio de %', v_p.nombre;
    end if;
    v_n := v_n + 1;
    if v_p.id is null then
      insert into public.productos (categoria_id, nombre, descripcion, precio, costo, en_app, orden, evento_id, en_evento, activo)
      values (v_e.categoria_id, trim(v_p.nombre), nullif(trim(coalesce(v_p.descripcion, '')), ''), v_p.precio, v_p.costo, false, v_n,
              v_e.id, coalesce(v_p.en_evento, true), v_e.estado = 'activo' and coalesce(v_p.en_evento, true))
      returning id into v_pid;
    else
      update public.productos
      set nombre = trim(v_p.nombre), descripcion = nullif(trim(coalesce(v_p.descripcion, '')), ''), precio = v_p.precio,
          costo = v_p.costo, orden = v_n, en_evento = coalesce(v_p.en_evento, true),
          activo = v_e.estado = 'activo' and coalesce(v_p.en_evento, true), updated_at = now()
      where id = v_p.id and evento_id = v_e.id
      returning id into v_pid;
      if v_pid is null then
        raise exception 'Un producto no es de este evento';
      end if;
    end if;
    v_ids := v_ids || v_pid;
  end loop;
  -- Los que ya no vienen salen del evento. No se borran por las ventas
  update public.productos set en_evento = false, activo = false
  where evento_id = v_e.id and not (id = any (v_ids));

  perform public._auditar('guardar_evento', null, jsonb_build_object('evento_id', v_e.id, 'nombre', v_e.nombre,
    'nuevo', p_id is null, 'productos', p_productos));
  return v_e.id;
end;
$$;

-- Activar, cerrar o volver a preparación
create or replace function public.cambiar_estado_evento(p_id bigint, p_estado text)
returns void
language plpgsql security definer
set search_path = public
as $$
declare
  v_e public.eventos;
begin
  if not public.es_admin() then
    raise exception 'Solo administración activa o cierra eventos';
  end if;
  if p_estado not in ('preparacion', 'activo', 'cerrado') then
    raise exception 'Estado no válido';
  end if;
  select * into v_e from public.eventos where id = p_id for update;
  if not found then
    raise exception 'Evento no encontrado';
  end if;
  if p_estado = 'activo' and not exists (select 1 from public.productos where evento_id = p_id and en_evento) then
    raise exception 'Agrega al menos un producto antes de activar el evento';
  end if;
  if p_estado <> 'activo' and exists (
    select 1 from public.pedidos where evento_id = p_id and estado in ('abierto', 'listo', 'en_camino') and not pagado
  ) then
    raise exception 'Hay órdenes del evento sin cobrar. Cóbralas o anúlalas antes';
  end if;

  update public.eventos
  set estado = p_estado,
      activado_at = case when p_estado = 'activo' then coalesce(activado_at, now()) else activado_at end,
      cerrado_at = case when p_estado = 'cerrado' then now() else null end
  where id = p_id;
  update public.categorias set activo = p_estado = 'activo' where id = v_e.categoria_id;
  update public.productos set activo = p_estado = 'activo' and en_evento, updated_at = now() where evento_id = p_id;
  perform public._auditar('estado_evento', null, jsonb_build_object('evento_id', p_id, 'nombre', v_e.nombre,
    'antes', v_e.estado, 'despues', p_estado));
end;
$$;

-- Todo lo del evento en un solo llamado para su pantalla de informes
create or replace function public.informe_evento(p_id bigint)
returns jsonb
language plpgsql stable security definer
set search_path = public
as $$
declare
  v_e public.eventos;
  v_desde timestamptz;
  v_hasta timestamptz;
  v_res jsonb;
begin
  if not public.puede_cobrar() then
    raise exception 'No autorizado';
  end if;
  select * into v_e from public.eventos where id = p_id;
  if not found then
    raise exception 'Evento no encontrado';
  end if;
  select min(cerrado_at), max(cerrado_at) + interval '1 second' into v_desde, v_hasta
  from public.pedidos where evento_id = p_id and estado = 'cerrado';

  with ped as (
    select p.* from public.pedidos p where p.evento_id = p_id and p.estado = 'cerrado'
  ),
  it as (
    select i.*, pr.costo as costo_unit, pr.evento_id as del_evento
    from public.pedido_items i
    join ped on ped.id = i.pedido_id
    left join public.productos pr on pr.id = i.producto_id
    where i.estado <> 'anulado'
  ),
  tot as (
    select coalesce(sum(subtotal - descuento), 0) as ventas, count(*) as pedidos, coalesce(sum(propina), 0) as propinas,
           coalesce(sum(descuento), 0) as descuentos, coalesce(sum(personas), 0) as personas
    from ped
  ),
  prod as (
    select i.nombre, coalesce(nullif(i.variante, 'Entero'), '') as variante, bool_or(i.del_evento is not null) as del_evento,
           sum(i.cantidad) as cantidad, sum(i.precio_unitario * i.cantidad) as ventas,
           sum(coalesce(i.costo_unit, 0) * i.cantidad) as costo,
           sum(case when i.cortesia then i.cantidad else 0 end) as cortesias
    from it i group by 1, 2
  ),
  partes as (
    select x.trabajador_id, sum(x.parte) as valor, count(*) as ordenes
    from public._partes_propinas(coalesce(v_desde, now()), coalesce(v_hasta, now())) x
    where x.pedido_id in (select id from ped)
    group by x.trabajador_id
  )
  select jsonb_build_object(
    'evento', to_jsonb(v_e),
    'resumen', (
      select jsonb_build_object(
        'ventas', t.ventas, 'pedidos', t.pedidos, 'propinas', t.propinas, 'descuentos', t.descuentos, 'personas', t.personas,
        'ticket', case when t.pedidos > 0 then round(t.ventas::numeric / t.pedidos) else 0 end,
        'unidades', (select coalesce(sum(cantidad), 0) from it),
        'unidades_evento', (select coalesce(sum(cantidad), 0) from it where del_evento is not null),
        'costo', (select coalesce(sum(coalesce(costo_unit, 0) * cantidad), 0) from it),
        'cortesias', (select coalesce(sum(cantidad), 0) from it where cortesia),
        'cortesias_valor', (select coalesce(sum(precio_original * cantidad), 0) from it where cortesia),
        'abiertas', (select count(*) from public.pedidos where evento_id = p_id and estado in ('abierto', 'listo', 'en_camino') and not pagado),
        'anuladas', (select count(*) from public.pedidos where evento_id = p_id and estado = 'anulado' and unido_a is null),
        'primera', v_desde, 'ultima', v_hasta)
      from tot t),
    'productos', coalesce((
      select jsonb_agg(jsonb_build_object('producto', nombre, 'variante', variante, 'del_evento', del_evento,
        'cantidad', cantidad, 'ventas', ventas, 'costo', costo, 'utilidad', ventas - costo, 'cortesias', cortesias,
        'participacion', case when (select ventas from tot) > 0 then round(100.0 * ventas / (select ventas from tot), 1) else 0 end)
        order by ventas desc, cantidad desc)
      from prod), '[]'),
    'dias', coalesce((
      select jsonb_agg(jsonb_build_object('dia', d, 'pedidos', n, 'ventas', v, 'propinas', pr) order by d)
      from (
        select (cerrado_at at time zone 'America/Bogota')::date as d, count(*) as n, sum(subtotal - descuento) as v, sum(propina) as pr
        from ped group by 1
      ) x), '[]'),
    'horas', coalesce((
      select jsonb_agg(jsonb_build_object('hora', h, 'pedidos', n, 'ventas', v) order by h)
      from (
        select extract(hour from cerrado_at at time zone 'America/Bogota')::integer as h, count(*) as n, sum(subtotal - descuento) as v
        from ped group by 1
      ) x), '[]'),
    'pagos', coalesce((
      select jsonb_agg(jsonb_build_object('metodo', metodo, 'nombre', nombre, 'pagos', n, 'valor', v) order by v desc)
      from (
        select pg.metodo::text as metodo, coalesce(fp.nombre, pg.metodo::text) as nombre, count(*) as n, sum(pg.monto) as v
        from public.pagos pg join ped on ped.id = pg.pedido_id
        left join public.formas_pago fp on fp.codigo = pg.metodo::text
        group by 1, 2
      ) x), '[]'),
    'vendedores', coalesce((
      select jsonb_agg(jsonb_build_object('nombre', nombre, 'pedidos', n, 'ventas', v) order by v desc)
      from (
        select coalesce(trim(pe.nombre || ' ' || coalesce(pe.apellido, '')), 'Sin mesero') as nombre, count(*) as n, sum(ped.subtotal - ped.descuento) as v
        from ped left join public.perfiles pe on pe.id = ped.mesero_id
        group by 1
      ) x), '[]'),
    'propinas', coalesce((
      select jsonb_agg(jsonb_build_object('nombre', t.nombre, 'cargo', t.cargo, 'valor', pa.valor, 'ordenes', pa.ordenes) order by pa.valor desc)
      from partes pa join public.trabajadores t on t.id = pa.trabajador_id), '[]'),
    'ordenes', coalesce((
      select jsonb_agg(jsonb_build_object('orden', ped.id, 'factura', ped.factura_numero, 'fecha', ped.cerrado_at,
        'canal', ped.canal, 'mesa', m.nombre, 'cliente', ped.cliente_nombre,
        'mesero', (select nombre from public.perfiles where id = ped.mesero_id),
        'ventas', ped.subtotal - ped.descuento, 'propina', ped.propina, 'total', ped.total) order by ped.cerrado_at desc)
      from ped left join public.mesas m on m.id = ped.mesa_id), '[]')
  ) into v_res;
  return v_res;
end;
$$;

-- Ventas por evento en los informes generales: la función informe de
-- la migración anterior pasa a ser interna y la nueva agrega este tipo
alter function public.informe(text, timestamptz, timestamptz, jsonb) rename to _informe_filtros;
revoke execute on function public._informe_filtros(text, timestamptz, timestamptz, jsonb) from public, anon, authenticated;

create or replace function public.informe(p_tipo text, p_desde timestamptz, p_hasta timestamptz, p_filtros jsonb default '{}')
returns jsonb
language plpgsql stable security definer
set search_path = public
as $$
declare
  v_res jsonb;
begin
  if not public.puede_cobrar() then
    raise exception 'No autorizado';
  end if;
  if p_tipo = 'ventas_evento' then
    select coalesce(jsonb_agg(jsonb_build_object(
      'id', e.id, 'evento', e.nombre, 'lugar', e.lugar, 'desde', e.desde, 'hasta', e.hasta,
      'estado', case e.estado when 'activo' then 'Activo' when 'cerrado' then 'Cerrado' else 'En preparación' end,
      'pedidos', x.n, 'unidades', x.u, 'ventas', x.v, 'propinas', x.pr,
      'ticket', case when x.n > 0 then round(x.v::numeric / x.n) else 0 end,
      'meta', e.meta_ventas,
      'cumplimiento', case when e.meta_ventas > 0 then round(100.0 * x.v / e.meta_ventas, 1) end)
      order by x.v desc), '[]')
    into v_res
    from public.eventos e
    join lateral (
      select count(*) as n, coalesce(sum(p.subtotal - p.descuento), 0) as v, coalesce(sum(p.propina), 0) as pr,
             coalesce((select sum(i.cantidad) from public.pedido_items i join public.pedidos q on q.id = i.pedido_id
                       where q.evento_id = e.id and q.estado = 'cerrado' and q.cerrado_at >= p_desde and q.cerrado_at < p_hasta
                         and i.estado <> 'anulado'), 0) as u
      from public.pedidos p
      where p.evento_id = e.id and p.estado = 'cerrado' and p.cerrado_at >= p_desde and p.cerrado_at < p_hasta
    ) x on true
    where x.n > 0 or e.estado = 'activo';
    return v_res;
  end if;
  return public._informe_filtros(p_tipo, p_desde, p_hasta, p_filtros);
end;
$$;

-- ---------------------------------------------------------------------
-- 2. Presencia: caja agrega personas, administración aprueba
-- ---------------------------------------------------------------------
alter table public.trabajadores add column if not exists aprobado boolean not null default true;
alter table public.trabajadores add column if not exists creado_por uuid references public.perfiles (id);
alter table public.trabajadores add column if not exists telefono text;
alter table public.trabajadores add column if not exists documento text;

-- Igual que antes, más teléfono y documento. Si quien agrega no es
-- administrador, la persona queda por aprobar y sin propina
drop function if exists public.guardar_trabajador(bigint, text, text, uuid, boolean, numeric, boolean, text);
create or replace function public.guardar_trabajador(
  p_id bigint,
  p_nombre text,
  p_cargo text,
  p_perfil_id uuid default null,
  p_participa boolean default true,
  p_peso numeric default 1,
  p_activo boolean default true,
  p_clave text default null,
  p_telefono text default null,
  p_documento text default null
)
returns bigint
language plpgsql security definer
set search_path = public
as $$
declare
  v_id bigint;
  v_sal text;
  v_admin boolean := public.es_admin();
begin
  if not (v_admin or (p_id is null and public.puede_cobrar())) then
    raise exception 'Solo administración edita trabajadores';
  end if;
  if length(trim(coalesce(p_nombre, ''))) < 2 then
    raise exception 'Escribe el nombre';
  end if;
  if p_clave is not null and p_clave !~ '^[0-9]{4,6}$' then
    raise exception 'La clave debe tener de 4 a 6 números';
  end if;
  if p_peso is not null and (p_peso <= 0 or p_peso > 10) then
    raise exception 'El peso va de 0,1 a 10';
  end if;
  if p_id is null then
    if p_clave is null then
      raise exception 'Asigna una clave de 4 números para marcar entrada y salida';
    end if;
    if exists (select 1 from public.trabajadores where lower(trim(nombre)) = lower(trim(p_nombre)) and activo) then
      raise exception 'Ya hay una persona activa con ese nombre. Agrega el apellido';
    end if;
    insert into public.trabajadores (nombre, cargo, perfil_id, participa_propinas, peso, activo, aprobado, creado_por, telefono, documento)
    values (trim(p_nombre), coalesce(nullif(trim(p_cargo), ''), 'Mesero'), case when v_admin then p_perfil_id end,
            v_admin and coalesce(p_participa, true), coalesce(p_peso, 1), true, v_admin, auth.uid(),
            nullif(trim(coalesce(p_telefono, '')), ''), nullif(trim(coalesce(p_documento, '')), ''))
    returning id into v_id;
  else
    update public.trabajadores
    set nombre = trim(p_nombre), cargo = coalesce(nullif(trim(p_cargo), ''), cargo), perfil_id = p_perfil_id,
        participa_propinas = coalesce(p_participa, participa_propinas), peso = coalesce(p_peso, peso), activo = coalesce(p_activo, activo),
        telefono = nullif(trim(coalesce(p_telefono, '')), ''), documento = nullif(trim(coalesce(p_documento, '')), ''),
        aprobado = true
    where id = p_id
    returning id into v_id;
    if v_id is null then
      raise exception 'Trabajador no encontrado';
    end if;
  end if;
  if p_clave is not null then
    v_sal := md5(random()::text || clock_timestamp()::text);
    insert into public.trabajadores_clave (trabajador_id, sal, hash) values (v_id, v_sal, public._hash_clave(v_sal, p_clave))
    on conflict (trabajador_id) do update set sal = excluded.sal, hash = excluded.hash;
  end if;
  perform public._auditar(case when p_id is null and not v_admin then 'trabajador_por_aprobar' else 'guardar_trabajador' end, null,
    jsonb_build_object('trabajador_id', v_id, 'nombre', p_nombre, 'cargo', p_cargo, 'participa', p_participa, 'peso', p_peso,
      'activo', p_activo, 'cambio_clave', p_clave is not null));
  return v_id;
end;
$$;

-- Administración aprueba con la propina y el peso, o rechaza
create or replace function public.aprobar_trabajador(p_id bigint, p_aprobar boolean, p_participa boolean default true, p_peso numeric default 1)
returns void
language plpgsql security definer
set search_path = public
as $$
declare
  v_t public.trabajadores;
begin
  if not public.es_admin() then
    raise exception 'Solo administración aprueba personas nuevas';
  end if;
  select * into v_t from public.trabajadores where id = p_id for update;
  if not found or v_t.aprobado then
    raise exception 'Esta persona no está por aprobar';
  end if;
  if p_aprobar then
    update public.trabajadores set aprobado = true, participa_propinas = coalesce(p_participa, true), peso = coalesce(p_peso, 1)
    where id = p_id;
  else
    -- Se desactiva y se cierra su turno si estaba adentro
    update public.asistencias set salida_at = greatest(now(), entrada_at), cerrado_por = auth.uid(), notas = 'Persona no aprobada'
    where trabajador_id = p_id and salida_at is null;
    update public.trabajadores set activo = false, participa_propinas = false where id = p_id;
  end if;
  perform public._auditar(case when p_aprobar then 'aprobar_trabajador' else 'rechazar_trabajador' end, null,
    jsonb_build_object('trabajador_id', p_id, 'nombre', v_t.nombre, 'participa', p_participa, 'peso', p_peso));
end;
$$;

-- ---------------------------------------------------------------------
-- 3. Permisos
-- ---------------------------------------------------------------------
grant execute on function public.guardar_evento(bigint, text, text, text, date, date, integer, jsonb),
  public.cambiar_estado_evento(bigint, text), public.informe_evento(bigint),
  public.informe(text, timestamptz, timestamptz, jsonb),
  public.guardar_trabajador(bigint, text, text, uuid, boolean, numeric, boolean, text, text, text),
  public.aprobar_trabajador(bigint, boolean, boolean, numeric)
  to authenticated;
revoke execute on function public.guardar_evento(bigint, text, text, text, date, date, integer, jsonb),
  public.cambiar_estado_evento(bigint, text), public.informe_evento(bigint),
  public.informe(text, timestamptz, timestamptz, jsonb),
  public.guardar_trabajador(bigint, text, text, uuid, boolean, numeric, boolean, text, text, text),
  public.aprobar_trabajador(bigint, boolean, boolean, numeric)
from public, anon;

alter publication supabase_realtime add table public.eventos;

-- ===== supabase/migrations/20261207000017_caja_maneja.sql =====
-- =====================================================================
-- Ikigai Fusion Food · El restaurante vive solo
-- Los dueños casi nunca están, así que caja (cajero, administrador y
-- dueño) maneja todo el día a día: carta, eventos, personas, descuentos,
-- cortesías, catálogos, parámetros y liquidación de propinas.
-- Con los dueños y administración quedan solo las anulaciones: de
-- productos, de órdenes, de documentos de caja, de bonos, de
-- liquidaciones de propinas y las devoluciones. También el tablero en
-- vivo, la auditoría y los informes de utilidad.
-- Todo sigue quedando en la auditoría con quién lo hizo.
-- =====================================================================

-- Cambia un texto exacto dentro de una función ya creada y la vuelve a
-- crear igual. Si el texto no está, para la migración para no dejar un
-- permiso a medias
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
-- Descuentos y cortesías: caja los aplica directo
-- ---------------------------------------------------------------------
select public._ajustar_funcion('solicitar_descuento',
  'if public.es_admin() then
    perform public._aplicar_solicitud(v_id, true, ''Aplicado directamente por administrador'');',
  'if public.puede_cobrar() then
    perform public._aplicar_solicitud(v_id, true, ''Aplicado directamente por caja'');');

select public._ajustar_funcion('solicitar_cortesia',
  'if public.es_admin() then
    perform public._aplicar_solicitud(v_id, true, ''Aplicada directamente por administrador'');',
  'if public.puede_cobrar() then
    perform public._aplicar_solicitud(v_id, true, ''Aplicada directamente por caja'');');

-- Caja aprueba descuentos y cortesías que piden los meseros.
-- Las anulaciones siguen siendo solo de administración y dueños
create or replace function public.resolver_solicitud(p_id bigint, p_aprobar boolean, p_nota text default null)
returns void
language plpgsql security definer
set search_path = public
as $$
declare
  v_s public.solicitudes;
begin
  select * into v_s from public.solicitudes where id = p_id;
  if not found then
    raise exception 'Solicitud no encontrada';
  end if;
  if v_s.tipo in ('anular_item', 'anular_pedido') then
    if not public.es_admin() then
      raise exception 'Las anulaciones las aprueba un administrador o el dueño';
    end if;
  elsif not public.puede_cobrar() then
    raise exception 'Solo caja puede aprobar';
  end if;
  if v_s.solicitado_por = auth.uid() and not public.es_dueno() and v_s.tipo in ('anular_item', 'anular_pedido') then
    raise exception 'No puedes aprobar tu propia solicitud';
  end if;
  perform public._aplicar_solicitud(p_id, p_aprobar, p_nota);
end;
$$;

-- ---------------------------------------------------------------------
-- Eventos: caja los crea, edita, activa y cierra
-- ---------------------------------------------------------------------
select public._ajustar_funcion('guardar_evento',
  'if not public.es_admin() then
    raise exception ''Solo administración crea y edita eventos'';',
  'if not public.puede_cobrar() then
    raise exception ''Solo caja crea y edita eventos'';');

select public._ajustar_funcion('cambiar_estado_evento',
  'if not public.es_admin() then
    raise exception ''Solo administración activa o cierra eventos'';',
  'if not public.puede_cobrar() then
    raise exception ''Solo caja activa o cierra eventos'';');

-- ---------------------------------------------------------------------
-- Personas: caja agrega y edita sin esperar aprobación
-- ---------------------------------------------------------------------
select public._ajustar_funcion('guardar_trabajador',
  'v_admin boolean := public.es_admin();',
  'v_admin boolean := public.puede_cobrar();');

select public._ajustar_funcion('aprobar_trabajador',
  'if not public.es_admin() then
    raise exception ''Solo administración aprueba personas nuevas'';',
  'if not public.puede_cobrar() then
    raise exception ''Solo caja aprueba personas nuevas'';');

select public._ajustar_funcion('corregir_asistencia',
  'if not public.es_admin() then
    raise exception ''Solo un administrador corrige la presencia'';',
  'if not public.puede_cobrar() then
    raise exception ''Solo caja corrige la presencia'';');

-- Quien quedó pendiente con la regla anterior queda aprobado
update public.trabajadores set aprobado = true, participa_propinas = true where not aprobado and activo;

-- ---------------------------------------------------------------------
-- Plata del día a día
-- ---------------------------------------------------------------------
select public._ajustar_funcion('liquidar_propinas',
  'if not (public.es_admin() or (v_caja_puede and public.puede_cobrar())) then
    raise exception ''Solo un administrador liquida las propinas'';',
  'if not public.puede_cobrar() then
    raise exception ''Solo caja liquida las propinas'';');

select public._ajustar_funcion('cambiar_costo_domicilio',
  'if not public.es_admin() then
    raise exception ''Solo un administrador o el dueño puede cambiar el valor del domicilio'';',
  'if not public.puede_cobrar() then
    raise exception ''Solo caja puede cambiar el valor del domicilio'';');

select public._ajustar_funcion('_proteger_costo',
  'and not public.es_admin() then
    raise exception ''Solo un administrador cambia el costo de los platos'';',
  'and not public.puede_cobrar() then
    raise exception ''Solo caja cambia el costo de los platos'';');

drop function public._ajustar_funcion(text, text, text);

-- ---------------------------------------------------------------------
-- Tablas que antes solo cambiaba administración
-- ---------------------------------------------------------------------
drop policy if exists "admin gestiona zonas" on public.zonas_domicilio;
create policy "caja gestiona zonas" on public.zonas_domicilio
  for all to authenticated using (public.puede_cobrar()) with check (public.puede_cobrar());

drop policy if exists "admin gestiona mesas" on public.mesas;
create policy "caja gestiona mesas" on public.mesas
  for all to authenticated using (public.puede_cobrar()) with check (public.puede_cobrar());

do $$
declare
  t text;
begin
  foreach t in array array['clases_tercero', 'almacenes', 'unidades_medida', 'denominaciones', 'bancos', 'tarjetas',
    'listas_precios', 'precios_lista', 'impuestos', 'retenciones', 'areas_servicio', 'tipos_preparacion', 'conceptos_caja', 'resoluciones']
  loop
    execute format('drop policy if exists "admin gestiona" on public.%I', t);
    execute format('create policy "caja gestiona" on public.%I for all to authenticated using (public.puede_cobrar()) with check (public.puede_cobrar())', t);
  end loop;
end;
$$;

drop policy if exists "admin cambia" on public.formas_pago;
create policy "caja cambia" on public.formas_pago for update to authenticated using (public.puede_cobrar()) with check (public.puede_cobrar());

drop policy if exists "admin cambia" on public.parametros;
create policy "caja cambia" on public.parametros for update to authenticated using (public.puede_cobrar()) with check (public.puede_cobrar());

-- ===== supabase/migrations/20261214000018_solo_factura_electronica.sql =====
-- =====================================================================
-- Ikigai Fusion Food · Solo factura electrónica
-- Toda venta sale como factura electrónica de venta, a nombre del cliente
-- o de consumidor final. No se usa el documento equivalente POS
-- electrónico: el proveedor elegido no lo emite y la DIAN permite
-- facturar todo con factura electrónica. Se quita el tope en UVT, que
-- solo aplicaba al tiquete POS.
-- =====================================================================

update public.parametros
set valores = (valores - 'tope_pos_uvt' - 'valor_uvt') || jsonb_build_object('documento', 'factura_electronica')
where seccion = 'facturacion_electronica';

-- Las resoluciones nuevas son de factura electrónica salvo que se diga otra cosa
alter table public.resoluciones alter column tipo set default 'factura_electronica';

-- No se puede activar una resolución de POS. Las viejas quedan como histórico
create or replace function public._resolucion_sin_pos()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.activa and new.tipo in ('pos_electronico', 'pos_papel') then
    raise exception 'El restaurante factura solo con factura electrónica. Registra la resolución de factura electrónica de la DIAN';
  end if;
  return new;
end;
$$;
create trigger resolucion_sin_pos before insert or update on public.resoluciones
for each row execute function public._resolucion_sin_pos();
revoke execute on function public._resolucion_sin_pos() from public, anon, authenticated;

-- Cada venta entra a la cola como factura electrónica
create or replace function public._encolar_documento()
returns trigger
language plpgsql security definer
set search_path = public
as $$
declare
  v_fe jsonb;
begin
  select valores into v_fe from public.parametros where seccion = 'facturacion_electronica';
  if not coalesce((v_fe ->> 'activa')::boolean, false) then
    return new;
  end if;
  if tg_table_name = 'pedidos' then
    if new.factura_numero is not null and old.factura_numero is null then
      insert into public.documentos_electronicos (pedido_id, tipo, prefijo, numero, proveedor, ambiente)
      values (new.id, 'factura_electronica', new.factura_prefijo, new.factura_numero, v_fe ->> 'proveedor', v_fe ->> 'ambiente');
    end if;
  elsif tg_table_name = 'devoluciones' then
    if new.estado = 'aprobada' and old.estado <> 'aprobada' then
      insert into public.documentos_electronicos (pedido_id, devolucion_id, tipo, proveedor, ambiente)
      values (new.pedido_id, new.id, 'nota_credito', v_fe ->> 'proveedor', v_fe ->> 'ambiente');
    end if;
  end if;
  return new;
end;
$$;

-- ===== supabase/migrations/20261214000019_siigo_y_tres_documentos.sql =====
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

-- ===== supabase/migrations/20261214000020_controles_solo_admin.sql =====
-- =====================================================================
-- Ikigai Fusion Food · Controles de caja que solo cambia administración
-- Caja maneja los parámetros, pero el tope de egresos y el cierre ciego
-- son controles sobre la misma caja: si el cajero los pudiera cambiar,
-- podría subir su propio tope o ver el efectivo esperado antes de contar.
-- Solo un administrador o el dueño los cambia. Las migraciones y el
-- servidor, que no tienen usuario, no quedan bloqueados.
-- =====================================================================

create or replace function public._proteger_controles_caja()
returns trigger
language plpgsql security definer
set search_path = public
as $$
begin
  if new.seccion = 'documentos_caja'
     and auth.uid() is not null
     and not public.es_admin()
     and (new.valores -> 'tope_egreso_cajero' is distinct from old.valores -> 'tope_egreso_cajero'
          or new.valores -> 'cierre_ciego' is distinct from old.valores -> 'cierre_ciego') then
    raise exception 'El tope de egresos y el cierre ciego solo los cambia un administrador o el dueño';
  end if;
  return new;
end;
$$;
revoke execute on function public._proteger_controles_caja() from public, anon, authenticated;

drop trigger if exists proteger_controles_caja on public.parametros;
create trigger proteger_controles_caja before update on public.parametros
for each row execute function public._proteger_controles_caja();

-- ===== supabase/migrations/20261217000021_domicilio_por_ruta_y_mensajes.sql =====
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

-- ===== supabase/migrations/20261222000022_rappi_promos_egresos_informe_diario.sql =====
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

-- ===== supabase/migrations/20261223000023_portada_y_avisos.sql =====
-- =====================================================================
-- IKIGAI · Portada de la app del cliente y avisos
-- 1. Contenido de la portada que el dueño edita: frase, historia,
--    horario, redes y fotos del lugar. La frase queda igual hasta que el
--    dueño elija la nueva
-- 2. Avisos que administración pone en la app: una franja arriba o una
--    ventana al entrar, por fechas y días
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Portada
-- ---------------------------------------------------------------------
alter table public.configuracion
  add column if not exists frase_portada text not null default 'Lo extraordinario está en el detalle',
  add column if not exists historia_titulo text not null default 'Nuestra historia',
  add column if not exists historia_texto text default
    'Ikigai es cocina fusión en Envigado. Mezclamos la tradición japonesa con los sabores de nuestra tierra. Cada plato se prepara al momento, con producto fresco y mucho detalle.',
  add column if not exists horario text,
  add column if not exists instagram text,
  add column if not exists whatsapp text,
  add column if not exists fotos_lugar text[] not null default '{}';

alter table public.configuracion
  add constraint configuracion_frase check (char_length(trim(frase_portada)) between 3 and 60),
  add constraint configuracion_historia check (historia_texto is null or char_length(historia_texto) <= 1500),
  add constraint configuracion_fotos check (coalesce(array_length(fotos_lugar, 1), 0) <= 12);

-- ---------------------------------------------------------------------
-- 2. Avisos de la app
-- ---------------------------------------------------------------------
create table if not exists public.avisos_app (
  id bigint generated always as identity primary key,
  titulo text not null check (char_length(trim(titulo)) between 2 and 70),
  texto text check (texto is null or char_length(texto) <= 240),
  -- franja: arriba de la portada. ventana: sale una vez al día al entrar
  estilo text not null default 'franja' check (estilo in ('franja', 'ventana')),
  enlace_texto text check (enlace_texto is null or char_length(enlace_texto) <= 30),
  enlace text check (enlace is null or enlace ~ '^/[a-z0-9/_-]*$'),
  -- 0 domingo a 6 sábado. Vacío o nulo es todos los días
  dias smallint[] check (dias is null or dias <@ array[0, 1, 2, 3, 4, 5, 6]::smallint[]),
  desde date,
  hasta date,
  activo boolean not null default true,
  orden integer not null default 0,
  creado_por uuid default auth.uid(),
  created_at timestamptz not null default now(),
  constraint aviso_fechas check (hasta is null or desde is null or hasta >= desde)
);

alter table public.avisos_app enable row level security;
create policy "todos leen avisos activos" on public.avisos_app
  for select to anon, authenticated using (activo or public.es_admin());
create policy "administracion gestiona avisos" on public.avisos_app
  for all to authenticated using (public.es_admin()) with check (public.es_admin());
grant select on public.avisos_app to anon, authenticated;
grant insert, update, delete on public.avisos_app to authenticated;

drop trigger if exists auditar_cambios on public.avisos_app;
create trigger auditar_cambios after insert or update or delete on public.avisos_app
  for each row execute function public._auditar_catalogo();

-- ===== supabase/migrations/20261223000024_terminos_y_privacidad.sql =====
-- =====================================================================
-- IKIGAI · Términos y condiciones y política de privacidad
-- 1. Datos del responsable que salen en los textos legales
-- 2. Prueba de la autorización que pide la Ley 1581 de 2012: cuándo
--    aceptó cada cliente y qué versión, y si quiere recibir promociones
-- El cliente no puede escribir estas columnas directo: solo con la
-- función guardar_consentimiento, que pone la fecha del servidor
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Responsable de los datos
-- ---------------------------------------------------------------------
alter table public.configuracion
  add column if not exists razon_social text,
  add column if not exists nit text,
  add column if not exists correo_contacto text,
  add column if not exists version_terminos text not null default '2026-12-23';

alter table public.configuracion
  add constraint configuracion_correo_contacto check (correo_contacto is null or correo_contacto ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  add constraint configuracion_nit check (nit is null or nit ~ '^[0-9.\- ]{5,20}$');

-- ---------------------------------------------------------------------
-- 2. Consentimiento de cada cliente
-- ---------------------------------------------------------------------
alter table public.perfiles
  add column if not exists acepto_terminos_at timestamptz,
  add column if not exists version_terminos text,
  add column if not exists acepta_promociones boolean not null default false,
  add column if not exists promociones_at timestamptz;

-- Al crear la cuenta queda guardado si aceptó y si quiere promociones
create or replace function public.crear_perfil_usuario()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_acepta boolean := coalesce(new.raw_user_meta_data ->> 'acepta_terminos', '') = 'true';
  v_promos boolean := coalesce(new.raw_user_meta_data ->> 'acepta_promociones', '') = 'true';
begin
  insert into public.perfiles (id, nombre, apellido, rol, usuario, telefono, acepto_terminos_at, version_terminos, acepta_promociones, promociones_at)
  values (
    new.id,
    left(trim(coalesce(new.raw_user_meta_data ->> 'nombre', '')), 60),
    left(trim(coalesce(new.raw_user_meta_data ->> 'apellido', '')), 60),
    coalesce((new.raw_app_meta_data ->> 'rol')::public.rol_usuario, 'cliente'),
    new.raw_app_meta_data ->> 'usuario',
    new.raw_user_meta_data ->> 'telefono',
    case when v_acepta then now() end,
    case when v_acepta then (select version_terminos from public.configuracion where id = 1) end,
    v_acepta and v_promos,
    case when v_acepta and v_promos then now() end
  );
  return new;
end;
$$;

-- Aceptar los términos, para cuentas creadas antes, y cambiar si quiere
-- promociones. La fecha la pone el servidor
create or replace function public.guardar_consentimiento(p_acepta_terminos boolean, p_promociones boolean)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_perfil public.perfiles;
  v_version text;
begin
  select * into v_perfil from public.perfiles where id = auth.uid();
  if not found then
    raise exception 'Inicia sesión';
  end if;
  if not coalesce(p_acepta_terminos, false) and v_perfil.acepto_terminos_at is null then
    raise exception 'Para usar la app debes aceptar los términos y la política de privacidad';
  end if;
  select version_terminos into v_version from public.configuracion where id = 1;

  update public.perfiles
  set acepto_terminos_at = case
        when p_acepta_terminos and (acepto_terminos_at is null or version_terminos is distinct from v_version) then now()
        else acepto_terminos_at
      end,
      version_terminos = case when p_acepta_terminos then v_version else version_terminos end,
      acepta_promociones = coalesce(p_promociones, false),
      promociones_at = case when coalesce(p_promociones, false) is distinct from acepta_promociones then now() else promociones_at end
  where id = auth.uid()
  returning * into v_perfil;
  return jsonb_build_object(
    'acepto_terminos_at', v_perfil.acepto_terminos_at,
    'version_terminos', v_perfil.version_terminos,
    'acepta_promociones', v_perfil.acepta_promociones
  );
end;
$$;

revoke all on function public.guardar_consentimiento(boolean, boolean) from public, anon;
grant execute on function public.guardar_consentimiento(boolean, boolean) to authenticated;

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
