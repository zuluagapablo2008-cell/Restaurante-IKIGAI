// Arma la demostración en demo/dist: página, código, estilos, Postgres y fotos.
// Uso: node demo/construir.mjs
import * as esbuild from "esbuild";
import { execSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const raiz = path.resolve(".");
const src = path.join(raiz, "src");
const shims = path.join(raiz, "demo", "shims");
const dist = path.join(raiz, "demo", "dist");
fs.mkdirSync(dist, { recursive: true });

const reemplazos = {
  [path.join(src, "lib", "supabase")]: path.join(shims, "supabase.ts"),
  [path.join(src, "lib", "impresion")]: path.join(shims, "impresion.ts"),
  [path.join(src, "lib", "excel")]: path.join(shims, "excel.ts"),
  [path.join(src, "lib", "excel-informes")]: path.join(shims, "excel.ts"),
};
const extensiones = ["", ".ts", ".tsx", ".js", "/index.ts", "/index.tsx"];
const existe = (b) => extensiones.map((e) => b + e).find((f) => fs.existsSync(f) && fs.statSync(f).isFile());

const demoPlugin = {
  name: "demo",
  setup(b) {
    b.onResolve({ filter: /^(fs|path|url|crypto|module|worker_threads|child_process)$/ }, () => ({ path: path.join(shims, "vacio.js") }));
    b.onResolve({ filter: /^next\/link$/ }, () => ({ path: path.join(shims, "next-link.tsx") }));
    b.onResolve({ filter: /^next\/navigation$/ }, () => ({ path: path.join(shims, "next-navigation.ts") }));
    b.onResolve({ filter: /^(@\/|\.)/ }, (args) => {
      const base = args.path.startsWith("@/") ? path.join(src, args.path.slice(2)) : path.join(args.resolveDir, args.path);
      const sinExt = base.replace(/\.(ts|tsx)$/, "");
      if (reemplazos[sinExt] && !args.importer.startsWith(shims)) return { path: reemplazos[sinExt] };
      const f = existe(base);
      return f ? { path: f } : undefined;
    });
  },
};

await esbuild.build({
  entryPoints: ["demo/app.tsx"],
  bundle: true,
  format: "esm",
  platform: "browser",
  target: "es2022",
  outfile: path.join(dist, "app.js"),
  jsx: "automatic",
  minify: true,
  define: { "process.env.NODE_ENV": '"production"', "process.env.NEXT_PUBLIC_DEMO": '"1"' },
  plugins: [demoPlugin],
  logLevel: "warning",
  external: ["node:*"],
});

// En el artifact la página no está en la raíz: las fotos y la marca van con ruta relativa
{
  const js = path.join(dist, "app.js");
  fs.writeFileSync(js, fs.readFileSync(js, "utf8").replace(/(["'`])\/(fotos|marca)\//g, "$1$2/"));
}

execSync(`npx @tailwindcss/cli -i demo/estilos.css -o ${path.join(dist, "app.css")} --minify`, { stdio: "inherit" });
// Los anchos sm, md, lg y xl pasan de la ventana al contenedor más cercano: el
// body en la demo normal y la pantalla del celular en la app del cliente
{
  const css = path.join(dist, "app.css");
  fs.writeFileSync(css, fs.readFileSync(css, "utf8").replace(/@media \(min-width:(\d+(?:\.\d+)?rem)\)/g, "@container (min-width:$1)"));
}

const pg = path.join(raiz, "node_modules", "@electric-sql", "pglite", "dist");
fs.copyFileSync(path.join(pg, "pglite.wasm"), path.join(dist, "pglite.wasm"));
// El servidor de artifacts solo sirve tipos de texto conocidos: los binarios van en base64
fs.writeFileSync(path.join(dist, "pglite-data.txt"), fs.readFileSync(path.join(pg, "pglite.data")).toString("base64"));
fs.writeFileSync(path.join(dist, "datos.txt"), fs.readFileSync(path.join(dist, "datos.tar.gz")).toString("base64"));
for (const viejo of ["pglite.data"]) fs.rmSync(path.join(dist, viejo), { force: true });
fs.mkdirSync(path.join(dist, "fotos"), { recursive: true });
for (const f of fs.readdirSync("public/fotos")) fs.copyFileSync(path.join("public/fotos", f), path.join(dist, "fotos", f));
fs.mkdirSync(path.join(dist, "marca"), { recursive: true });
for (const f of fs.readdirSync("public/marca")) fs.copyFileSync(path.join("public/marca", f), path.join(dist, "marca", f));

const bytes = ["pglite.wasm", "pglite-data.txt", "datos.txt"].reduce((a, f) => a + fs.statSync(path.join(dist, f)).size, 0);
fs.writeFileSync(
  path.join(dist, "index.html"),
  `<!DOCTYPE html>
<html lang="es">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Ikigai demostración</title>
<link rel="icon" href="data:,">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Bebas+Neue&family=Josefin+Sans:wght@200;300&family=Jost:wght@300;400;500;600;700&family=Montserrat:wght@400;500;600;700&family=Gotu&family=Cormorant+Garamond:wght@600;700&display=swap">
<link rel="stylesheet" href="app.css">
<style>
  /* VOICE: el sistema real de Ikigai, sobrio y elegante
     IDEA: la carta del restaurante en negro y dorado
     PICTURE: las apps mismas, a pantalla completa
     COLOUR and TYPE: negro tinta, dorado y mármol; Bebas Neue, Montserrat y Josefin Sans
     LAYOUT: barra para cambiar de app arriba y la app debajo */
  #carga{position:fixed;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:18px;background:#141414;color:#d8bd8a;font-family:Montserrat,system-ui,sans-serif;padding:24px;text-align:center}
  #carga h1{font-family:"Josefin Sans",system-ui,sans-serif;font-weight:200;letter-spacing:.32em;font-size:42px;margin:0}
  #carga small{letter-spacing:.45em;font-size:10px;font-weight:600}
  #barra{width:min(320px,80vw);height:4px;border-radius:4px;background:#2a2826;overflow:hidden}
  #progreso{height:100%;width:2%;background:linear-gradient(90deg,#8a6a3b,#d8bd8a);transition:width .2s}
  #progreso-texto{font-size:13px;color:#a8a098}
</style>
</head>
<body data-bytes="${bytes}">
<div id="carga"><div><h1>IKIGAI</h1><small>FUSION FOOD</small></div><div id="barra"><div id="progreso"></div></div><p id="progreso-texto">Preparando la demostración</p></div>
<div id="app"></div>
<script type="module" src="app.js"></script>
</body>
</html>
`,
);
for (const f of fs.readdirSync(dist)) {
  const s = fs.statSync(path.join(dist, f));
  if (s.isFile()) console.log(f.padEnd(16), (s.size / 1048576).toFixed(2), "MB");
}
