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
