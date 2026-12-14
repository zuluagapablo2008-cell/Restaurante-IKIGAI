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
