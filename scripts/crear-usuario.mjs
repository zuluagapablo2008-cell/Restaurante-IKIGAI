// Crea un usuario del personal de Ikigai.
// Uso:
//   node --env-file=.env.local scripts/crear-usuario.mjs --usuario daniel --clave 123456 --rol dueno --nombre "Daniel"
// Roles: mesero, cajero, admin, dueno
import { createClient } from "@supabase/supabase-js";

const DOMINIO = "staff.ikigai.app";
const args = Object.fromEntries(
  process.argv.slice(2).reduce((acc, val, i, arr) => {
    if (val.startsWith("--")) acc.push([val.slice(2), arr[i + 1]]);
    return acc;
  }, []),
);

const { usuario, clave, rol, nombre } = args;
const roles = ["mesero", "cajero", "admin", "dueno"];
if (!usuario || !clave || !roles.includes(rol)) {
  console.error("Faltan datos. Ejemplo: --usuario daniel --clave 123456 --rol dueno --nombre Daniel");
  process.exit(1);
}

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) {
  console.error("Configura NEXT_PUBLIC_SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY en .env.local");
  process.exit(1);
}

const supabase = createClient(url, key, { auth: { persistSession: false } });
const email = `${usuario.toLowerCase()}@${DOMINIO}`;
const { data, error } = await supabase.auth.admin.createUser({
  email,
  password: clave,
  email_confirm: true,
  app_metadata: { rol, usuario: usuario.toLowerCase() },
  user_metadata: { nombre: nombre || usuario },
});
if (error) {
  console.error("No se pudo crear:", error.message);
  process.exit(1);
}
console.log(`Listo: ${usuario} con rol ${rol} (${data.user.id})`);
