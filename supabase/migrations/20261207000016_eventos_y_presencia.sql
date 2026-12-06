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
