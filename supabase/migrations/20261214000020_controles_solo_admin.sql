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
