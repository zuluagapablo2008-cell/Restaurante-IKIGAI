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
