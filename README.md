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
- Al entrar solo pide nombre y apellido. La cuenta queda guardada en el celular, sin
  correo ni clave. El nombre queda fijo en la base de datos y el cliente no lo puede
  cambiar, para los beneficios por número de pedidos que vendrán después. El celular
  se pide al hacer el primer pedido
- En la portada el cliente elige Domicilio o Recoger en el local. Con domicilio se le
  pide la dirección al pagar, para recoger no
- Carta organizada en una cuadrícula de grupos: Combos, Entradas, Rollos,
  Especialidades, Ensaladas, Ramen, bowls y wok, Menú infantil, Postres y Bebidas.
  Debajo va Lo más pedido del último mes. Cada grupo abre su propia página, donde
  los platos se ven como en la carta impresa: nombre, descripción y precio, y se
  agregan con un toque, entero o medio rollo
- En Tu pedido siempre están los botones Agregar otro plato, Agregar bebida y Agregar
  postre, que llevan directo a esa sección de la carta
- Rollo entero o medio rollo, notas por plato y promociones que se aplican solas:
  porcentaje o lleva y paga menos como el 2x1, cobrando el más caro o el más barato
- En computador el pedido se ve en un panel a la derecha cuando ya tiene algo
- Tipografía propia del cliente: Gotu en los títulos, Cormorant Garamond en los nombres
  de los platos y Jost en el texto. El logo y la rama del fondo salen de la carta impresa
- La portada es completa: primero la carta y el domicilio, luego Lo más pedido, Tus
  favoritos, Nuestra historia con números que cuentan, Nuestra sede con un carrusel de fotos y Visítanos con
  mapa, horario, Cómo llegar, WhatsApp e Instagram. El dueño edita la frase, la historia,
  el horario, las redes y las fotos en Ajustes, Portada de la app. La frase sale en
  blanco y la última palabra en dorado
- Avisos: en el panel del dueño, Avisos, administración crea franjas arriba de la
  portada o ventanas que salen una vez al día al entrar, por días y fechas, con un botón
  a una sección de la carta. La promoción lleva y paga del día, como el 2x1 de los
  martes, sale sola al entrar
- Términos y condiciones y política de privacidad en /terminos y /privacidad, con
  enlaces al pie de la portada y en Mi cuenta. Se pueden leer sin cuenta
- Al crear la cuenta hay que marcar la casilla de aceptación, y los textos se leen ahí
  mismo. La base guarda la fecha del servidor y la versión aceptada como prueba de la
  autorización de la Ley 1581. Las cuentas que ya existían, o las de antes de un cambio
  de versión, deben aceptarlos al volver a entrar. El cliente no puede escribir esa fecha
- Recibir promociones es una casilla aparte y opcional, y se cambia en Mi cuenta
- La razón social, el NIT y el correo de contacto que salen en los textos se llenan en
  Ajustes, Portada de la app, en Datos legales
- Detalles de movimiento: botones que se aprietan, carga con brillo, el plato vuela al
  pedido y el contador rebota, barra fija para pedir en el celular, check al escribir
  bien la dirección, el barrio y el celular, pestañas que se deslizan, números que
  cuentan, secciones que suben al aparecer, el botón de pedir pasa a progreso y check,
  y corazón de favoritos que se llena. Todo respeta a quien pide menos movimiento
- Al pagar un domicilio se pide en orden: dirección, barrio, edificio o apartamento
  e indicaciones para el domiciliario. El barrio se escribe, no se elige de una lista,
  y no cambia el precio. Debajo sale el mapa de Google con el punto de la dirección
- Domicilio cobrado por los km de la ruta más corta en carro que mide Google desde el
  restaurante, con la tabla de precios
- Si la dirección queda en duda, el pedido no se frena: entra con el aviso Revisar bien
  la dirección para caja. Pasa cuando Google no la encuentra, solo ubica la zona, la
  cambia por una parecida, la pone fuera del área metropolitana, la ruta pasa del máximo
  de km o Google no responde. Caja la confirma con el cliente y quita el aviso
- Bono por lluvia opcional para el domiciliario cuando caja activa Está lloviendo
- Pago contraentrega en efectivo o transferencia. El datáfono es solo del punto de venta.
  Wompi queda listo para activar
- Seguimiento del pedido en tiempo real y chat directo con el restaurante
- El chat recibe mensajes automáticos: al pedir, Gracias por pedir en Ikigai, estamos
  revisando tu pedido. Luego pedido aceptado, listo para recoger, despachado, rechazado
  con el motivo o cancelado
- El cliente puede cancelar mientras el restaurante no haya aceptado

**Web del restaurante**
- Mapa de mesas: 10 adentro y 2 afuera, con valor de la cuenta, mesero y tiempo
- Rappi, DiDi y Para llevar como opciones dentro del mapa, con código del pedido
- Toma de pedido rápida en celular, tablet o computador, con buscador y notas para cocina
- Comanda impresa automática en la impresora térmica de caja
- El mesero solo ve las mesas. Domicilios, carta y caja son de caja y administración
- Carta en caja con la misma vista del cliente: cada plato se marca agotado con un toque
  y la app y las mesas lo ven al instante. Desde ahí también se cambian precios, fotos,
  platos nuevos y promociones, todo en la auditoría
- Cada pedido tiene tres documentos: comanda para cocina, prefactura para el cliente
  y factura electrónica, que hace Siigo
- Domicilios de la app con alerta sonora. Se cobran primero: "Cobrar y enviar a
  cocina" registra el pago, manda el pedido a cocina y salen juntas la comanda y la
  prefactura. La factura electrónica se hace en ese mismo cobro. Si el cliente paga
  al recibir, "Enviar a cocina, paga al recibir" saca la comanda y la prefactura, y la
  factura electrónica sale al cobrar en la entrega
- Un domicilio pagado sigue en el tablero con la marca Pagado hasta que se toca Entregado
- La prefactura se puede ver, corregir y volver a imprimir: nombre, dirección, forma de
  pago y notas. El valor del domicilio lo cambia caja con motivo.
  Cada corrección e impresión queda en la auditoría
- En mesa la comanda sale al enviar a cocina. Al pagar sale la prefactura y se hace la
  factura electrónica. En la pantalla del cobro se puede imprimir también la factura
  electrónica con su CUFE y su QR
- Cobro con propina sugerida del 10%, pagos divididos y cálculo de cambio
- Apertura y cierre de caja con conteo por billetes, propinas por mesero y diferencia.
  Fuera del cierre ciego muestra el cuadre de efectivo: ventas más ingresos menos
  egresos más base
- Tiempos del plato: entrada, fuerte, postre y bebida. La comanda sale agrupada por tiempo
- Cortesías: apagadas para evitar fraudes. Solo un administrador o el dueño las prende en
  Parámetros, Órdenes. Prendidas, caja las da de una y aprueba las que piden los meseros.
  El producto queda en $0 y sale en el informe de cortesías
- Separar cuenta en la misma mesa para cobrar aparte, unir cuentas y cambiar el número
  de personas. Todo queda en la auditoría
- Precuenta y recibo con el formato del restaurante: datos del negocio, mesero, cliente,
  pregunta del servicio voluntario y detalle de formas de pago

**Caja: transacciones, tablas, parámetros e informes**
- Transacciones: solo lo de todos los días, en el orden en que se usa. Con la caja
  cerrada solo se ve en negro la apertura
- Ingresos y egresos con consecutivo y concepto. Basta escribir qué se compra o a
  quién se le paga, sin crear un tercero. El pago al domiciliario sale ligado a su domicilio
- Rappi y DiDi: se elige el producto y se escribe el precio que cobró la plataforma
- Cotizaciones en Eventos, que se vuelven pedidos con anticipo. El anticipo se
  descuenta solo al cobrar la orden
- Factura electrónica a nombre del cliente con todos los datos que pide la DIAN:
  documento, dígito de verificación, nombre o razón social, correo, teléfono,
  dirección, ciudad y responsabilidad fiscal
- Mesas nuevas desde la pantalla de Mesas
- Cierre ciego con conteo por billetes y valor declarado por forma de pago
- Informe diario con todo el día: facturas, ventas, promociones, propinas, formas de
  pago, canales, cierre de caja, egresos y anulaciones. Los informes se imprimen en el
  rollo de la caja y los del equipo son solo para administración
- Tablas principales: terceros, formas de pago, denominaciones, impuestos,
  conceptos de caja, listas de precios y demás catálogos. Cada una dice si es
  propia del restaurante, general o fiscal
- Parámetros: resoluciones de facturación, datos del negocio, órdenes, domicilios,
  documentos de caja y facturación electrónica
- 50 informes por fechas, por número de arqueo o por rango de facturas. Los 23 principales
  salen al frente y los demás quedan en Más informes, filtros, totales, gráfica e impresión. El Excel
  de cada uno trae índice, resumen con fórmulas, cancelaciones, venta acumulada y
  formas de pago conectadas
- Presencia: entrada y salida con clave. Caja agrega y edita personas con su propina y
  peso, y quedan listas desde el primer turno. Muestra
  quién está adentro y afuera, la propina de hoy de cada uno, el registro de cualquier
  día y un aviso cuando alguien parece haber olvidado marcar la salida
- Eventos: para ferias como Sushi Master. Caja crea el evento con Crear nuevo evento desde
  Eventos, Mesas o Carta, con sus productos, lo activa y sus productos salen primero en la carta de caja. Toda venta con ellos queda
  marcada y el evento tiene sus propios informes con impresión y Excel. También suman en
  los informes generales y en Ventas por evento
- Propinas del equipo: cada propina se reparte solo entre quienes estuvieron presentes
  durante la orden, según el peso de cada uno. Se puede cambiar a solo los del cobro o
  proporcional a los minutos. Muestra por persona y por orden cuánto le tocó a cada
  uno, lo pagado y lo pendiente. Admin liquida el periodo, de la caja o por nómina, e
  imprime el recibo con la firma de cada trabajador
- Documentos DIAN: cola de facturación electrónica con estado, CUFE y reintentos
- El mapa completo de cómo se conecta todo está en `docs/mapa-del-sistema.xlsx`.
  Se regenera con `npm run mapa`

**App del dueño**
- Tablero de hoy en vivo: ventas, mesas ocupadas, caja, lo más vendido y alertas
- Reportes por rango de fechas: ventas por día, hora y día de la semana, canales,
  métodos de pago, productos, categorías, meseros, mesas, propinas, impuesto al
  consumo, anulaciones, descuentos, cierres de caja, clientes de la app y pedidos perdidos
- Descarga de todo en Excel, con una hoja por reporte y el detalle de cada pedido
- Aprobación de anulaciones y descuentos
- Auditoría completa que nadie puede borrar
- Personal con usuario propio y roles, tabla de precios por distancia, mesas y ajustes

## Control contra robos

Esto fue lo que pidió Daniel. Las reglas viven en la base de datos, así que no se
pueden saltar desde el navegador ni con conocimientos técnicos.

- Nadie puede borrar un pedido, un producto de un pedido ni un pago. Solo se anulan
- El restaurante vive solo: caja maneja carta, productos nuevos, eventos, personas,
  descuentos, cortesías, tablas, parámetros y liquidación de propinas sin esperar a los dueños
- Con los dueños y administración quedan solo las anulaciones: de productos, de cuentas,
  de documentos de caja, de bonos, de liquidaciones de propinas y las devoluciones.
  También el tablero en vivo, la auditoría y los informes de utilidad
- Un mesero que quiere un descuento o una cortesía crea una solicitud que aprueba caja.
  Una anulación la aprueba solo un administrador o el dueño
- Nadie puede aprobar su propia anulación, salvo el dueño
- Si lo anulado ya estaba en cocina, se imprime un aviso de anulación para cocina
- Una cuenta con solicitudes pendientes no se puede cobrar
- Un pedido ya cobrado no se puede anular
- Los precios los calcula el servidor. Nadie puede cambiar un total desde su pantalla
- El cierre de caja es ciego: el cajero cuenta el efectivo sin ver cuánto debería haber
- Caja maneja los parámetros, pero el tope de egresos y el cierre ciego solo los cambia
  un administrador o el dueño, también en la base de datos
- Cada acción queda en la auditoría con quién, cuándo y qué: comandas, reimpresiones,
  anulaciones, cobros, cambios de precio y cambios de personal
- El reporte muestra quién pide más anulaciones y descuentos

### Roles

| Rol | Puede |
| --- | --- |
| Mesero | Solo mesas: abrir, tomar pedidos, pedir anulaciones y descuentos |
| Cajero | Lo del mesero, más domicilios, carta y productos nuevos, eventos, personas, descuentos, cortesías, tablas, parámetros, propinas, cobrar, abrir y cerrar caja |
| Administrador | Lo del cajero, más aprobar anulaciones y devoluciones, ver utilidad y auditoría |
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

Para probar la caja, la presencia, los 40 informes y la DIAN simulada sin servidor:

```bash
npm run probar:caja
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

3. En Supabase, en Authentication, activa Allow anonymous sign-ins, que es como entran
   los clientes con solo nombre y apellido, y pon la dirección final de la app como
   Site URL
4. Crea el primer usuario dueño. Después el dueño crea al resto desde la app:

```bash
npm run usuario -- --usuario daniel --clave UNA_CLAVE_SEGURA --rol dueno --nombre "Daniel"
```

## Domicilio por distancia con Google Maps

La app toma la dirección del cliente, la ubica en Google Maps y mide la ruta en
carro desde el restaurante. Con los kilómetros busca el precio en la tabla, que
sube cada 100 metros. El cálculo se hace en el servidor y queda guardado, así el
cliente no puede cambiar el valor.

1. En Google Cloud crea un proyecto, activa la facturación y habilita Geocoding API
   y Routes API. Google da un cupo gratis cada mes que alcanza para un restaurante
2. Crea una llave de API, restríngela a esas dos API y ponla en `GOOGLE_MAPS_API_KEY`.
   Esta llave nunca lleva `NEXT_PUBLIC`
3. Para el mapa que ve el cliente, opcionalmente crea otra llave con Maps Embed API,
   restringida a la dirección de la app, y ponla en `NEXT_PUBLIC_GOOGLE_MAPS_EMBED_KEY`.
   Sin ella el mapa también sale, con el modo público de Google Maps
4. En la app del dueño, en Ajustes, toca Ubicar con Google. Toma la dirección del
   restaurante, Transversal 31 Sur # 32D-70, Zona 2, Envigado, y guarda el punto.
   Revisa el punto con el enlace

Para probar la llave antes de publicar: `npm run probar:google` ubica el restaurante,
mide la ruta más corta a varias direcciones reales y muestra el valor del domicilio
y un enlace para comparar cada ruta en Google Maps.

La dirección del cliente se busca cerca del restaurante, así una dirección de
Medellín, Sabaneta o Itagüí sale en el municipio correcto. Si la llave no está o
Google no responde, se cobra la tarifa más baja y el pedido entra con el aviso de
revisar la dirección para que caja confirme el valor.

## Publicar

Se puede publicar en Vercel. Hay que poner las variables de `.env.example`.
Las llaves de servicio y de Google nunca llevan `NEXT_PUBLIC`.

## Facturación electrónica

Toda venta sale como factura electrónica de venta, a nombre del cliente o de
consumidor final. No se usa el documento equivalente POS electrónico y la base no
deja activar una resolución de POS. El proveedor previsto es Siigo.

El sistema no firma XML ni habla directo con la DIAN. Lo hace Siigo, el proveedor
tecnológico. Al cobrar, si la facturación electrónica está activa en Parámetros, la
venta queda en cola. El servidor la manda a la API de Siigo por `/api/dian/enviar`
y Siigo la envía a la DIAN de una vez y devuelve el número, el CUFE y el estado.
La caja espera unos segundos. Si Siigo no ha recibido la respuesta de la DIAN, el
documento queda Enviado y se vuelve a consultar solo a los 10 minutos.

El conector está en `src/lib/siigo.ts`:

- Inicia sesión en `https://api.siigo.com/auth` con el usuario y la llave de API y
  manda el Partner-Id en cada llamada
- Crea la factura en `/v1/invoices` con `stamp.send` para que vaya a la DIAN y
  `mail.send` para que llegue al correo del cliente
- Cada plato va con su nombre sobre un solo producto creado en Siigo con el impuesto
  al consumo, así no hay que crear la carta en Siigo
- Si el cliente dio su NIT o cédula y no existe en Siigo, lo crea antes
- La propina queda por fuera de la factura y los pagos se ajustan. Si el contador
  dice otra cosa, se pone un producto de propina en Parámetros
- Siigo pone su consecutivo y el documento queda con ese número
- Nunca crea una factura dos veces: guarda el id de Siigo y, si se perdió la
  respuesta, la busca por una marca en las observaciones
- Las devoluciones aprobadas salen como nota crédito en `/v1/credit-notes` contra la
  factura de Siigo

Para activarlo:

1. En Siigo Nube, Alianzas, Mi credencial API, sacar el usuario y la llave de API
2. Ponerlos en el servidor como `SIIGO_USUARIO` y `SIIGO_ACCESS_KEY`, con
   `SIIGO_PARTNER_ID`. Nunca en el código ni en la base
3. En Parámetros, Facturación electrónica: proveedor Siigo y los ID del tipo de
   factura, de la nota crédito y del vendedor, y el código del producto de venta
4. En Tablas: el ID de Siigo de cada forma de pago y del impuesto al consumo
5. Probar en el ambiente de pruebas con `npm run probar:siigo` y luego con una venta real

- Sin proveedor funciona en modo simulado: calcula un CUFE de prueba con la
  fórmula oficial, dice qué datos faltan y no envía nada
- Queda el adaptador genérico por si algún día se cambia de proveedor:
  `DIAN_PROVEEDOR_URL`, `DIAN_PROVEEDOR_TOKEN` y "Otro proveedor con API" en Parámetros
- Con `CRON_SECRET` un cron puede llamar la misma ruta para reenviar pendientes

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
- Faltan del POS anterior: reservas, anticipos sobre una orden y pesar productos
- Revisar la tabla de precios por distancia. Algunos valores de la foto no se leían
  bien: de 1,6 a 1,7 km y de 7,6 a 9,3 km. Se corrigen en Ajustes
- Llave de Google Maps. Con ella se toca Ubicar con Google en Ajustes
- La cuenta del cliente vive en su celular. Si cambia de celular o borra la app empieza
  una cuenta nueva. Para los descuentos por número de pedidos conviene unirlas por el
  número de celular
- Cuenta de Wompi para el pago en línea
- Cómo elige el cliente los rollos y bebidas de los combos. Hoy se escribe en la nota
- Seguridad de la app del dueño: verificación en dos pasos y alertas al celular
- Facturación electrónica: NIT, razón social, responsabilidad fiscal, resolución real,
  credenciales de API de Siigo y los ID de Siigo. El conector ya está listo
- Si la propina va por fuera de la factura electrónica o como producto sin impuesto
- Las demás preguntas están en la hoja Preguntas al dueño de `docs/mapa-del-sistema.xlsx`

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
