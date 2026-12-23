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
