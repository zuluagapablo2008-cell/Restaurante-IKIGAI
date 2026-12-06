// Motor de la demostración: un Postgres real (PGlite) dentro del navegador
// con las mismas migraciones del sistema, y un cliente que imita la parte de
// supabase-js que usan las apps. Las reglas de seguridad y las funciones de
// negocio son exactamente las de producción.
import { PGlite, types, type Transaction } from "@electric-sql/pglite";

type Fila = Record<string, unknown>;
type Respuesta<T = unknown> = { data: T | null; error: { message: string } | null; count?: number | null };

export const PARSERS = {
  [types.INT8]: (v: string) => Number(v),
  [types.NUMERIC]: (v: string) => Number(v),
  [types.TIMESTAMPTZ]: (v: string) => new Date(v).toISOString(),
  [types.TIMESTAMP]: (v: string) => v,
  [types.DATE]: (v: string) => v,
};

// Funciones que solo leen: no avisan cambios en tiempo real
const SOLO_LECTURA = new Set(["promociones_vigentes", "reporte", "en_vivo", "mi_rol", "es_staff", "es_admin", "es_dueno", "puede_cobrar", "informe", "reparto_propinas", "saldo_credito", "parametro", "precio_en_canal"]);
const DEVUELVEN_TABLA = new Set(["promociones_vigentes"]);

export class Motor {
  oyentes = new Set<() => void>();
  private aviso: ReturnType<typeof setTimeout> | null = null;

  constructor(public db: PGlite) {}

  avisarCambio() {
    if (this.aviso) return;
    this.aviso = setTimeout(() => {
      this.aviso = null;
      this.oyentes.forEach((o) => {
        try {
          o();
        } catch {
          // un oyente con error no detiene a los demás
        }
      });
    }, 30);
  }

  // Corre una consulta como el usuario, con su rol y sus reglas de acceso
  async comoUsuario<T>(uid: string | null, fn: (tx: Transaction) => Promise<T>): Promise<T> {
    return this.db.transaction(async (tx) => {
      await tx.query("select set_config('request.jwt.claim.sub', $1, true)", [uid ?? ""]);
      await tx.query(uid ? "set local role authenticated" : "set local role anon");
      return fn(tx);
    });
  }

  async crearUsuario(email: string, clave: string, app: Fila, datos: Fila) {
    const r = await this.db.query<{ id: string }>(
      "insert into auth.users (email, clave, raw_app_meta_data, raw_user_meta_data) values ($1, $2, $3, $4) returning id",
      [email.toLowerCase(), clave, JSON.stringify(app), JSON.stringify(datos)],
    );
    return r.rows[0].id;
  }
}

function q(id: string) {
  return `"${id.replace(/"/g, "")}"`;
}

function valorParam(v: unknown) {
  if (v === undefined) return null;
  if (v !== null && typeof v === "object" && !Array.isArray(v)) return JSON.stringify(v);
  return v;
}

function error(e: unknown) {
  return { message: (e as Error)?.message ?? String(e) };
}

class Consulta implements PromiseLike<Respuesta> {
  private op: "select" | "insert" | "update" | "delete" = "select";
  private columnas = "*";
  private filtros: string[] = [];
  private params: unknown[] = [];
  private orden: string[] = [];
  private lim: number | null = null;
  private off: number | null = null;
  private modo: "lista" | "uno" | "quizas" = "lista";
  private contar = false;
  private soloConteo = false;
  private valores: Fila | Fila[] | null = null;
  private devolver = false;

  constructor(
    private motor: Motor,
    private uid: () => string | null,
    private tabla: string,
  ) {}

  private p(v: unknown) {
    this.params.push(valorParam(v));
    return `$${this.params.length}`;
  }

  select(columnas = "*", opciones?: { count?: string; head?: boolean }) {
    this.columnas = columnas;
    this.devolver = true;
    if (opciones?.count) this.contar = true;
    if (opciones?.head) this.soloConteo = true;
    return this;
  }
  insert(v: Fila | Fila[]) {
    this.op = "insert";
    this.valores = v;
    return this;
  }
  update(v: Fila) {
    this.op = "update";
    this.valores = v;
    return this;
  }
  delete() {
    this.op = "delete";
    return this;
  }
  eq(c: string, v: unknown) {
    this.filtros.push(`${q(c)} = ${this.p(v)}`);
    return this;
  }
  neq(c: string, v: unknown) {
    this.filtros.push(`${q(c)} is distinct from ${this.p(v)}`);
    return this;
  }
  gt(c: string, v: unknown) {
    this.filtros.push(`${q(c)} > ${this.p(v)}`);
    return this;
  }
  gte(c: string, v: unknown) {
    this.filtros.push(`${q(c)} >= ${this.p(v)}`);
    return this;
  }
  lt(c: string, v: unknown) {
    this.filtros.push(`${q(c)} < ${this.p(v)}`);
    return this;
  }
  lte(c: string, v: unknown) {
    this.filtros.push(`${q(c)} <= ${this.p(v)}`);
    return this;
  }
  in(c: string, v: unknown[]) {
    this.filtros.push(`${q(c)} = any(${this.p(v)})`);
    return this;
  }
  is(c: string, v: null | boolean) {
    this.filtros.push(`${q(c)} is ${v === null ? "null" : v ? "true" : "false"}`);
    return this;
  }
  not(c: string, operador: string, v: unknown) {
    if (operador === "is") this.filtros.push(`${q(c)} is not ${v === null ? "null" : String(v)}`);
    else if (operador === "eq") this.filtros.push(`${q(c)} <> ${this.p(v)}`);
    return this;
  }
  order(c: string, o?: { ascending?: boolean }) {
    this.orden.push(`${q(c)} ${o?.ascending === false ? "desc" : "asc"} nulls last`);
    return this;
  }
  limit(n: number) {
    this.lim = n;
    return this;
  }
  range(desde: number, hasta: number) {
    this.off = desde;
    this.lim = hasta - desde + 1;
    return this;
  }
  single() {
    this.modo = "uno";
    return this;
  }
  maybeSingle() {
    this.modo = "quizas";
    return this;
  }

  private donde() {
    return this.filtros.length ? ` where ${this.filtros.join(" and ")}` : "";
  }

  private devuelto(filas: Fila[]): Respuesta {
    if (!this.devolver) return { data: null, error: null };
    if (this.modo === "uno") return filas.length === 1 ? { data: filas[0], error: null } : { data: null, error: { message: "No se encontró el registro" } };
    if (this.modo === "quizas") return { data: filas[0] ?? null, error: null };
    return { data: filas, error: null };
  }

  private async correr(): Promise<Respuesta> {
    const t = `public.${q(this.tabla)}`;
    try {
      if (this.op === "insert") {
        const filas = Array.isArray(this.valores) ? this.valores : [this.valores!];
        const cols = [...new Set(filas.flatMap((f) => Object.keys(f)))];
        const vals = filas.map((f) => `(${cols.map((c) => (c in f ? this.p(f[c]) : "default")).join(", ")})`).join(", ");
        const r = await this.motor.comoUsuario(this.uid(), (tx) =>
          tx.query<Fila>(`insert into ${t} (${cols.map(q).join(", ")}) values ${vals}${this.devolver ? " returning *" : ""}`, this.params),
        );
        this.motor.avisarCambio();
        return this.devuelto(r.rows);
      }
      if (this.op === "update") {
        const sets = Object.entries(this.valores as Fila).map(([c, v]) => `${q(c)} = ${this.p(v)}`);
        const r = await this.motor.comoUsuario(this.uid(), (tx) =>
          tx.query<Fila>(`update ${t} set ${sets.join(", ")}${this.donde()}${this.devolver ? " returning *" : ""}`, this.params),
        );
        this.motor.avisarCambio();
        return this.devuelto(r.rows);
      }
      if (this.op === "delete") {
        await this.motor.comoUsuario(this.uid(), (tx) => tx.query(`delete from ${t}${this.donde()}`, this.params));
        this.motor.avisarCambio();
        return { data: null, error: null };
      }
      if (this.soloConteo) {
        const r = await this.motor.comoUsuario(this.uid(), (tx) => tx.query<{ n: number }>(`select count(*)::int as n from ${t}${this.donde()}`, this.params));
        return { data: null, error: null, count: r.rows[0].n };
      }
      const cols = this.columnas.trim() === "*" ? "*" : this.columnas.split(",").map((c) => q(c.trim())).join(", ");
      let sql = `select ${cols} from ${t}${this.donde()}`;
      if (this.orden.length) sql += ` order by ${this.orden.join(", ")}`;
      if (this.lim !== null) sql += ` limit ${Math.floor(this.lim)}`;
      if (this.off !== null) sql += ` offset ${Math.floor(this.off)}`;
      const r = await this.motor.comoUsuario(this.uid(), (tx) => tx.query<Fila>(sql, this.params));
      const filas = r.rows;
      if (this.modo === "uno") {
        if (filas.length !== 1) return { data: null, error: { message: "No se encontró el registro" } };
        return { data: filas[0], error: null };
      }
      if (this.modo === "quizas") return { data: filas[0] ?? null, error: null };
      return { data: filas, error: null, count: this.contar ? filas.length : null };
    } catch (e) {
      return { data: null, error: error(e) };
    }
  }

  then<A = Respuesta, B = never>(ok?: ((v: Respuesta) => A | PromiseLike<A>) | null, mal?: ((e: unknown) => B | PromiseLike<B>) | null) {
    return this.correr().then(ok, mal);
  }
}

interface Sesion {
  access_token: string;
  user: { id: string; email: string };
}

export function crearCliente(motor: Motor) {
  let sesion: Sesion | null = null;
  const oyentesAuth = new Set<(evento: string, s: Sesion | null) => void>();
  const canales = new Map<object, () => void>();
  const uid = () => sesion?.user.id ?? null;
  const fotos = new Map<string, string>();

  function cambiar(evento: string, s: Sesion | null) {
    sesion = s;
    setTimeout(() => oyentesAuth.forEach((o) => o(evento, s)), 0);
  }

  async function iniciar(id: string, email: string) {
    cambiar("SIGNED_IN", { access_token: `demo-${id}`, user: { id, email } });
  }

  const cliente = {
    from: (tabla: string) => new Consulta(motor, uid, tabla),

    async rpc(fn: string, args: Fila = {}): Promise<Respuesta> {
      const claves = Object.keys(args);
      const valores = claves.map((k) => {
        const v = args[k];
        return v !== null && typeof v === "object" ? JSON.stringify(v) : v === undefined ? null : v;
      });
      const lista = claves.map((k, i) => `${q(k)} => $${i + 1}`).join(", ");
      try {
        const r = await motor.comoUsuario(uid(), (tx) => tx.query<Fila>(`select * from public.${q(fn)}(${lista})`, valores));
        if (!SOLO_LECTURA.has(fn)) motor.avisarCambio();
        if (DEVUELVEN_TABLA.has(fn)) return { data: r.rows, error: null };
        const v = r.rows[0]?.[fn];
        return { data: v === "" ? null : (v ?? null), error: null };
      } catch (e) {
        return { data: null, error: error(e) };
      }
    },

    auth: {
      async getSession() {
        return { data: { session: sesion }, error: null };
      },
      async getUser() {
        return { data: { user: sesion?.user ?? null }, error: null };
      },
      onAuthStateChange(fn: (evento: string, s: Sesion | null) => void) {
        oyentesAuth.add(fn);
        return { data: { subscription: { unsubscribe: () => oyentesAuth.delete(fn) } } };
      },
      async signInWithPassword({ email, password }: { email: string; password: string }) {
        const r = await motor.db.query<{ id: string; email: string }>("select id, email from auth.users where email = lower($1) and clave = $2", [email.trim(), password]);
        if (!r.rows.length) return { data: { session: null }, error: { message: "Invalid login credentials" } };
        await iniciar(r.rows[0].id, r.rows[0].email);
        return { data: { session: sesion }, error: null };
      },
      async signUp({ email, password, options }: { email: string; password: string; options?: { data?: Fila } }) {
        if (password.length < 6) return { data: { session: null }, error: { message: "Password should be at least 6 characters" } };
        const ya = await motor.db.query("select 1 from auth.users where email = lower($1)", [email.trim()]);
        if (ya.rows.length) return { data: { session: null }, error: { message: "User already registered" } };
        const id = await motor.crearUsuario(email.trim(), password, {}, options?.data ?? {});
        motor.avisarCambio();
        await iniciar(id, email.trim().toLowerCase());
        return { data: { session: sesion }, error: null };
      },
      async signInAnonymously({ options }: { options?: { data?: Fila } } = {}) {
        const correo = `anonimo-${crypto.randomUUID()}@demo.local`;
        const id = await motor.crearUsuario(correo, crypto.randomUUID(), {}, options?.data ?? {});
        motor.avisarCambio();
        await iniciar(id, correo);
        return { data: { session: sesion }, error: null };
      },
      async signOut() {
        cambiar("SIGNED_OUT", null);
        return { error: null };
      },
      async updateUser({ password }: { password?: string }) {
        if (password && sesion) await motor.db.query("update auth.users set clave = $1 where id = $2", [password, sesion.user.id]);
        return { data: { user: sesion?.user ?? null }, error: null };
      },
      async resetPasswordForEmail() {
        return { data: {}, error: null };
      },
      // Solo para la demostración: entrar directo con un usuario
      async entrarComo(email: string) {
        const r = await motor.db.query<{ id: string; email: string }>("select id, email from auth.users where email = $1", [email]);
        if (r.rows[0]) await iniciar(r.rows[0].id, r.rows[0].email);
      },
    },

    channel() {
      const canal = {
        fns: [] as (() => void)[],
        on(_tipo: string, _filtro: unknown, fn: () => void) {
          canal.fns.push(fn);
          return canal;
        },
        subscribe() {
          const disparar = () => canal.fns.forEach((f) => f());
          canales.set(canal, disparar);
          motor.oyentes.add(disparar);
          return canal;
        },
      };
      return canal;
    },

    removeChannel(canal: object) {
      const f = canales.get(canal);
      if (f) motor.oyentes.delete(f);
      canales.delete(canal);
    },

    storage: {
      from: () => ({
        async upload(ruta: string, archivo: Blob) {
          fotos.set(ruta, URL.createObjectURL(archivo));
          return { data: { path: ruta }, error: null };
        },
        getPublicUrl(ruta: string) {
          return { data: { publicUrl: fotos.get(ruta) ?? "" } };
        },
      }),
    },
  };
  return cliente;
}

export type ClienteDemo = ReturnType<typeof crearCliente>;
