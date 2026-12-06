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
