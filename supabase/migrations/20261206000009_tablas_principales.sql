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
