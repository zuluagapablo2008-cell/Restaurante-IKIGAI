# Ikigai Fusion Food · Sistema del restaurante

Sistema a la medida hecho por KairoEscala. Tres aplicaciones conectadas a una
misma base de datos en tiempo real:

| App | Dirección | Para quién |
| --- | --- | --- |
| App del cliente | `/` | Clientes que piden a domicilio o para recoger |
| Web del restaurante | `/pos` | Meseros, caja y administración. Es el POS y la toma de pedidos en un solo lugar |
| App del dueño | `/dueno` | Dueño y administradores. Datos, reportes, aprobaciones y control |

Las tres se pueden instalar en el celular o el computador desde el navegador,
con la opción "Agregar a la pantalla de inicio".

## Qué hace cada app

**App del cliente**
- Al entrar pide crear la cuenta con nombre, apellido, celular y correo. El nombre queda
  fijo en la base de datos y el cliente no lo puede cambiar, para los beneficios por
  número de pedidos que vendrán después
- En la portada el cliente elige Domicilio o Recoger en el local. Con domicilio se le
  pide la dirección al pagar, para recoger no
- Carta completa de Ikigai 2025 con fotos, rollo entero o medio rollo, notas por plato
- Promociones con el precio rebajado
- Domicilio por zona con su costo o recoger en el local
- Pago contraentrega en efectivo, datáfono o transferencia. Wompi queda listo para activar
- Seguimiento del pedido en tiempo real y chat directo con el restaurante
- El cliente puede cancelar mientras el restaurante no haya aceptado

**Web del restaurante**
- Mapa de mesas: 10 adentro y 2 afuera, con valor de la cuenta, mesero y tiempo
- Rappi, DiDi y Para llevar como opciones dentro del mapa, con código del pedido
- Toma de pedido rápida en celular, tablet o computador, con buscador y notas para cocina
- Comanda impresa automática en la impresora térmica de caja
- Domicilios de la app con alerta sonora, aceptar, rechazar, listo, salió y cobrar
- Cobro con propina sugerida del 10%, pagos divididos y cálculo de cambio
- Apertura y cierre de caja con conteo por billetes, propinas por mesero y diferencia
- Precuenta y comprobante impresos

**App del dueño**
- Tablero de hoy en vivo: ventas, mesas ocupadas, caja, lo más vendido y alertas
- Reportes por rango de fechas: ventas por día, hora y día de la semana, canales,
  métodos de pago, productos, categorías, meseros, mesas, propinas, impuesto al
  consumo, anulaciones, descuentos, cierres de caja, clientes de la app y pedidos perdidos
- Descarga de todo en Excel, con una hoja por reporte y el detalle de cada pedido
- Aprobación de anulaciones y descuentos
- Auditoría completa que nadie puede borrar
- Gestión de carta, precios, fotos, agotados y promociones
- Personal con usuario propio y roles, zonas de domicilio, mesas y ajustes

## Control contra robos

Esto fue lo que pidió Daniel. Las reglas viven en la base de datos, así que no se
pueden saltar desde el navegador ni con conocimientos técnicos.

- Nadie puede borrar un pedido, un producto de un pedido ni un pago. Solo se anulan
- Un mesero o cajero que quiere anular un producto, una cuenta o hacer un descuento
  crea una solicitud. Un administrador o el dueño la aprueba o la rechaza
- Nadie puede aprobar su propia solicitud, salvo el dueño
- Si lo anulado ya estaba en cocina, se imprime un aviso de anulación para cocina
- Una cuenta con solicitudes pendientes no se puede cobrar
- Un pedido ya cobrado no se puede anular
- Los precios los calcula el servidor. Nadie puede cambiar un total desde su pantalla
- El cierre de caja es ciego: el cajero cuenta el efectivo sin ver cuánto debería haber
- Cada acción queda en la auditoría con quién, cuándo y qué: comandas, reimpresiones,
  anulaciones, cobros, cambios de precio y cambios de personal
- El reporte muestra quién pide más anulaciones y descuentos

### Roles

| Rol | Puede |
| --- | --- |
| Mesero | Abrir mesas, tomar pedidos, aceptar domicilios, pedir anulaciones y descuentos |
| Cajero | Lo del mesero, más cobrar, abrir y cerrar caja y rechazar pedidos de la app |
| Administrador | Lo del cajero, más aprobar solicitudes, ver reportes, auditoría y editar la carta |
| Dueño | Todo, más personal y ajustes |

## Tecnología

- Next.js 16 con React 19 y Tailwind CSS 4
- Supabase: base de datos Postgres, usuarios, tiempo real y fotos
- Toda la lógica de dinero está en `supabase/migrations`, con reglas de acceso por rol

Cada negocio de KairoEscala tiene su propio proyecto de Supabase. Este repositorio
es solo de Ikigai.

## Correr en local

Necesitas Node 20 o superior y Docker.

```bash
npm install
```

```bash
npx supabase start
```

```bash
npm run usuarios:demo
```

```bash
npm run dev
```

Abre http://localhost:3000. Los usuarios de prueba tienen la clave `123456`:
`daniel` es dueño, `admin` es administrador, `caja` es cajero, `laura` y `pedro`
son meseros.

Para ver los reportes con datos se puede llenar la base local con un mes de ventas
de prueba. Este script se niega a correr contra una base que no sea local.

```bash
npm run datos:demo
```

Para comprobar todas las reglas del negocio:

```bash
npm run probar
```

## Conectar el proyecto de Supabase de Ikigai

1. Crea el proyecto en Supabase y copia `.env.example` como `.env.local` con la URL,
   la llave pública y la llave de servicio del proyecto
2. Enlaza el proyecto y sube la base de datos con la carta:

```bash
npx supabase link --project-ref TU_PROYECTO
```

```bash
npx supabase db push --include-seed
```

3. En Supabase, en Authentication, activa la confirmación de correo para los clientes
   y pon la dirección final de la app como Site URL
4. Crea el primer usuario dueño. Después el dueño crea al resto desde la app:

```bash
npm run usuario -- --usuario daniel --clave UNA_CLAVE_SEGURA --rol dueno --nombre "Daniel"
```

## Publicar

Se puede publicar en Vercel. Hay que poner las mismas tres variables de
`.env.example`. La llave de servicio nunca lleva `NEXT_PUBLIC`.

## Impresora térmica de comandas

La impresora va por cable al computador de caja.

1. Instala la impresora en el computador y déjala como impresora predeterminada
2. Crea un acceso directo de Chrome a la web del restaurante con la opción
   `--kiosk-printing`, así imprime sin mostrar la ventana de impresión. En Windows:
   `"C:\Program Files\Google\Chrome\Application\chrome.exe" --kiosk-printing https://DIRECCION/pos`
3. Entra con el usuario de caja, toca tu nombre arriba a la derecha y activa
   "Este computador imprime las comandas"

Desde ese momento todo lo que envíen los meseros y todo pedido de la app que se
acepte sale impreso en caja. Si el computador se apaga, al volver imprime lo que
quedó pendiente de las últimas 12 horas. El papel por defecto es de 80 mm; para
58 mm se guarda `ikigai-papel` con el valor `58mm` en el navegador de caja.

## Pendiente por definir con el restaurante

- Conectar el proyecto de Supabase nuevo
- Revisar el POS que usan hoy para no perder ningún dato o reporte que ya tengan
- Zonas de domicilio reales con sus precios. Las actuales son de ejemplo
- Cuenta de Wompi para el pago en línea
- Si Rappi y DiDi deben registrarse con el precio de la carta o con el precio de cada plataforma
- Cómo elige el cliente los rollos y bebidas de los combos. Hoy se escribe en la nota
- Seguridad de la app del dueño: verificación en dos pasos y alertas al celular
- Facturación electrónica ante la DIAN, que no está incluida en la propuesta

## Demostración sin servidor

En `demo` hay una versión de las tres apps que corre completa en el navegador:
un Postgres real dentro de la página con las mismas migraciones, reglas de
seguridad y funciones, más un mes de ventas de prueba. Sirve para mostrar el
sistema sin publicar nada. Lo que se hace ahí solo existe en ese navegador y se
borra al recargar.

```bash
npm run demo
```

Eso deja la página lista en `demo/dist`.
