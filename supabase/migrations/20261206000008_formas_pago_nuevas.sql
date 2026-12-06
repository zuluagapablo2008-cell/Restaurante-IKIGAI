-- =====================================================================
-- IKIGAI · Formas de pago nuevas
-- Van en su propio archivo porque Postgres no deja usar un valor nuevo
-- de un tipo en la misma transacción en que se crea
-- =====================================================================
alter type public.metodo_pago add value if not exists 'qr';
alter type public.metodo_pago add value if not exists 'credito';
alter type public.metodo_pago add value if not exists 'bono';
alter type public.metodo_pago add value if not exists 'retencion';
