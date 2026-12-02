#!/bin/sh
# Crea los usuarios de prueba en el Supabase local. Todos con clave 123456
for u in "daniel dueno Daniel" "admin admin Administrador" "caja cajero Caja" "laura mesero Laura" "pedro mesero Pedro"; do
  set -- $u
  node --env-file=.env.local scripts/crear-usuario.mjs --usuario "$1" --clave 123456 --rol "$2" --nombre "$3"
done
