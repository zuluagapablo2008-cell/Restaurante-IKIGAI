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
