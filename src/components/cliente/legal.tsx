"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import type { Configuracion } from "@/lib/tipos";

// Textos de términos y condiciones y de política de privacidad. Los datos
// del responsable salen de Ajustes, Portada de la app, para que el dueño
// los complete sin tocar el código

export const ACTUALIZACION_LEGAL = "23 de diciembre de 2026";

function datos(config: Configuracion | null) {
  const nombre = config?.razon_social?.trim() || config?.nombre_negocio || "Ikigai Fusion Food";
  const nit = config?.nit?.trim();
  const direccion = [config?.direccion, config?.ciudad].filter(Boolean).join(", ") || "Envigado, Antioquia";
  const correo = config?.correo_contacto?.trim();
  // Solo se muestra un celular si de verdad es un número
  const celular = [config?.whatsapp, config?.telefono].map((t) => t?.trim()).find((t) => t && /\d{7,}/.test(t.replace(/\D/g, "")));
  return { nombre, nit, direccion, correo, celular };
}

function Seccion({ n, titulo, children }: { n: number; titulo: string; children: ReactNode }) {
  return (
    <section className="space-y-2">
      <h2 className="text-lg font-bold">
        {n}. {titulo}
      </h2>
      <div className="space-y-2 text-[15px] leading-relaxed text-carbon/90">{children}</div>
    </section>
  );
}

function Lista({ items }: { items: ReactNode[] }) {
  return (
    <ul className="list-disc space-y-1 pl-5">
      {items.map((t, i) => (
        <li key={i}>{t}</li>
      ))}
    </ul>
  );
}

function Contacto({ correo, celular }: { correo?: string; celular?: string | null }) {
  if (correo && celular) return <>{correo} o al celular {celular}</>;
  if (correo) return <>{correo}</>;
  if (celular) return <>el celular {celular}</>;
  return <>el chat de tu pedido en la app</>;
}

export function TextoTerminos({ config }: { config: Configuracion | null }) {
  const d = datos(config);
  return (
    <div className="space-y-6">
      <p className="text-sm text-humo">Última actualización: {ACTUALIZACION_LEGAL}</p>
      <Seccion n={1} titulo="Quiénes somos">
        <p>
          Esta app es de {d.nombre}
          {d.nit ? `, NIT ${d.nit}` : ""}, que opera el restaurante Ikigai Fusion Food en {d.direccion}. Puedes escribirnos a{" "}
          <Contacto correo={d.correo} celular={d.celular} />.
        </p>
      </Seccion>
      <Seccion n={2} titulo="Uso de la app">
        <p>
          Para pedir hay que crear una cuenta con nombre y apellido reales y un celular de contacto. La cuenta es personal. Si alguien usa la app para hacer
          pedidos falsos o de mala fe, podemos bloquear la cuenta.
        </p>
      </Seccion>
      <Seccion n={3} titulo="Cómo funciona un pedido">
        <Lista
          items={[
            "El pedido queda confirmado cuando el restaurante lo acepta. Te avisamos en el chat del pedido.",
            "Podemos rechazar un pedido si un plato se agotó, si la dirección queda fuera de nuestra zona o si estamos cerrados. En ese caso te explicamos el motivo y no se cobra nada.",
            "Los mensajes del chat te cuentan en qué va tu pedido: recibido, aceptado, en camino o listo para recoger.",
          ]}
        />
      </Seccion>
      <Seccion n={4} titulo="Precios">
        <Lista
          items={[
            `Los precios de la carta incluyen el impuesto al consumo del ${config?.impuesto_consumo ?? 8}%.`,
            "El domicilio se cobra según los kilómetros de la ruta en carro desde el restaurante hasta tu dirección. El valor se muestra antes de confirmar.",
            "Cuando llueve puede haber un bono para el domiciliario, que eliges tú.",
            "Los precios pueden cambiar, pero siempre se respeta el valor que aceptaste al hacer el pedido.",
          ]}
        />
      </Seccion>
      <Seccion n={5} titulo="Pagos">
        <p>
          Por ahora se paga al recibir, en efectivo o por transferencia. Cuando activemos el pago en línea, lo procesará una pasarela de pagos autorizada y nosotros
          no guardamos los datos de tu tarjeta.
        </p>
      </Seccion>
      <Seccion n={6} titulo="Entrega">
        <Lista
          items={[
            "Los tiempos de entrega son aproximados y pueden variar por clima, tráfico o volumen de pedidos.",
            "Revisa bien la dirección, el barrio y las indicaciones. Si la dirección está en duda, te contactamos para confirmarla antes de enviar el pedido.",
            "Si eliges recoger en el local, te avisamos cuando tu pedido esté listo.",
          ]}
        />
      </Seccion>
      <Seccion n={7} titulo="Cancelaciones">
        <Lista
          items={[
            "Puedes cancelar tu pedido escribiéndonos por el chat mientras el restaurante no lo haya aceptado.",
            "Una vez aceptado, la cocina empieza a prepararlo y ya no se puede cancelar.",
            "El derecho de retracto no aplica a la comida, porque es un bien perecedero que se prepara al momento, según el artículo 47 de la Ley 1480 de 2011.",
          ]}
        />
      </Seccion>
      <Seccion n={8} titulo="Si algo sale mal">
        <p>
          Si tu pedido llega incompleto, equivocado o en mal estado, escríbenos por el chat del pedido lo antes posible, ojalá el mismo día. Revisamos el caso y,
          según corresponda, reponemos el plato o devolvemos el valor, como lo indica el Estatuto del Consumidor.
        </p>
      </Seccion>
      <Seccion n={9} titulo="Alergias">
        <p>
          En nuestra cocina se usan mariscos, pescado, ajonjolí, maní, soya, huevo, lácteos y gluten. Si tienes alguna alergia, escríbela en la nota del pedido.
          Aunque tenemos cuidado, no podemos garantizar que un plato no tenga trazas de estos ingredientes.
        </p>
      </Seccion>
      <Seccion n={10} titulo="Promociones">
        <p>
          Cada promoción tiene sus propias condiciones, como días, productos y vigencia, que se muestran en la app. Salvo que digamos otra cosa, las promociones no
          se acumulan entre sí.
        </p>
      </Seccion>
      <Seccion n={11} titulo="Factura electrónica">
        <p>
          Por cada venta emitimos factura electrónica ante la DIAN. Si no das tus datos, sale a nombre de consumidor final. Si la quieres a tu nombre, te pedimos
          tipo y número de documento, nombre o razón social, correo y dirección.
        </p>
      </Seccion>
      <Seccion n={12} titulo="Marca y contenido">
        <p>El nombre Ikigai, el logo, las fotos y los textos de la app son del restaurante. No se pueden copiar ni usar sin autorización.</p>
      </Seccion>
      <Seccion n={13} titulo="Cambios a estos términos">
        <p>Podemos actualizar estos términos. Cuando haya un cambio importante te avisaremos en la app y te pediremos aceptarlos de nuevo.</p>
      </Seccion>
      <Seccion n={14} titulo="Ley aplicable">
        <p>
          Estos términos se rigen por las leyes de Colombia. Si tienes una queja que no resolvimos, puedes acudir a la Superintendencia de Industria y Comercio.
        </p>
      </Seccion>
    </div>
  );
}

export function TextoPrivacidad({ config }: { config: Configuracion | null }) {
  const d = datos(config);
  return (
    <div className="space-y-6">
      <p className="text-sm text-humo">Última actualización: {ACTUALIZACION_LEGAL}</p>
      <p className="text-[15px] leading-relaxed">
        Esta política cumple la Ley 1581 de 2012 y el Decreto 1377 de 2013, hoy compilado en el Decreto 1074 de 2015.
      </p>
      <Seccion n={1} titulo="Responsable de tus datos">
        <p>
          {d.nombre}
          {d.nit ? `, NIT ${d.nit}` : ""}, {d.direccion}. Para temas de datos personales escríbenos a <Contacto correo={d.correo} celular={d.celular} />.
        </p>
      </Seccion>
      <Seccion n={2} titulo="Qué datos recogemos">
        <Lista
          items={[
            <>
              <b>Tu cuenta:</b> nombre, apellido y celular.
            </>,
            <>
              <b>Tus entregas:</b> dirección, barrio, edificio o apartamento, indicaciones para el domiciliario y el punto en el mapa que resulta de ubicar tu
              dirección.
            </>,
            <>
              <b>Tus pedidos:</b> lo que pides, cuándo, cómo pagas, el valor y los mensajes del chat del pedido.
            </>,
            <>
              <b>Tu factura, solo si la pides a tu nombre:</b> tipo y número de documento, nombre o razón social, correo, teléfono, dirección y ciudad.
            </>,
            <>
              <b>En tu celular:</b> la app guarda en tu propio teléfono tu pedido en curso, tus favoritos y tus últimos datos de entrega, para que no tengas que
              escribirlos otra vez.
            </>,
          ]}
        />
        <p>No pedimos datos sensibles ni datos de tarjetas.</p>
      </Seccion>
      <Seccion n={3} titulo="Para qué los usamos">
        <Lista
          items={[
            "Recibir, preparar y entregar tus pedidos.",
            "Calcular el valor del domicilio según la ruta.",
            "Avisarte en qué va tu pedido.",
            "Emitir la factura electrónica ante la DIAN.",
            "Atender tus reclamos y preguntas.",
            "Cumplir obligaciones legales y tributarias.",
            "Solo si nos das permiso aparte: enviarte promociones. Puedes quitar ese permiso cuando quieras en Mi cuenta.",
          ]}
        />
      </Seccion>
      <Seccion n={4} titulo="Con quién los compartimos">
        <p>No vendemos ni alquilamos tus datos. Solo los compartimos con quienes nos ayudan a prestar el servicio, y únicamente lo necesario:</p>
        <Lista
          items={[
            <>
              <b>El domiciliario:</b> tu nombre, celular y dirección, para llevarte el pedido.
            </>,
            <>
              <b>Supabase:</b> guarda la base de datos de la app.
            </>,
            <>
              <b>Google Maps:</b> ubica tu dirección y mide la ruta.
            </>,
            <>
              <b>Siigo y la DIAN:</b> emiten y reciben la factura electrónica.
            </>,
            <>
              <b>Autoridades:</b> cuando la ley nos lo exija.
            </>,
          ]}
        />
        <p>
          Algunos de estos servicios tienen sus servidores fuera de Colombia. Al aceptar esta política autorizas esa transferencia, y solo trabajamos con proveedores
          que protegen los datos.
        </p>
      </Seccion>
      <Seccion n={5} titulo="Tus derechos">
        <p>Como titular de tus datos puedes:</p>
        <Lista
          items={[
            "Conocer, actualizar y corregir tus datos.",
            "Pedir prueba de la autorización que nos diste.",
            "Saber cómo hemos usado tus datos.",
            "Revocar tu autorización y pedir que borremos tus datos, salvo los que la ley nos obliga a conservar, como las facturas.",
            "Presentar quejas ante la Superintendencia de Industria y Comercio.",
            "Consultar tus datos gratis.",
          ]}
        />
      </Seccion>
      <Seccion n={6} titulo="Cómo ejercerlos">
        <p>
          Escríbenos a <Contacto correo={d.correo} celular={d.celular} /> con tu nombre, celular y lo que necesitas.
        </p>
        <Lista items={["Respondemos las consultas en máximo 10 días hábiles.", "Respondemos los reclamos en máximo 15 días hábiles."]} />
        <p>Si necesitamos más tiempo, te avisamos antes del plazo, como lo indica la ley.</p>
      </Seccion>
      <Seccion n={7} titulo="Cuánto tiempo los guardamos">
        <p>
          Mientras tengas cuenta en la app y después el tiempo que exigen las normas tributarias y comerciales para las facturas y los registros de ventas.
        </p>
      </Seccion>
      <Seccion n={8} titulo="Seguridad">
        <p>Tus datos viajan cifrados y cada persona del restaurante solo ve lo que necesita para su trabajo. Todo cambio queda registrado.</p>
      </Seccion>
      <Seccion n={9} titulo="Menores de edad">
        <p>La app es para mayores de edad. Si eres menor, pide a tus padres que hagan el pedido.</p>
      </Seccion>
      <Seccion n={10} titulo="Autorización">
        <p>Al crear tu cuenta y aceptar esta política, nos autorizas a tratar tus datos como se explica aquí.</p>
      </Seccion>
    </div>
  );
}

// Enlaces para el pie de página
export function EnlacesLegales({ className = "" }: { className?: string }) {
  return (
    <p className={`flex flex-wrap items-center justify-center gap-x-4 gap-y-1 ${className}`}>
      <Link href="/terminos" className="underline underline-offset-2 hover:text-oro-oscuro">
        Términos y condiciones
      </Link>
      <Link href="/privacidad" className="underline underline-offset-2 hover:text-oro-oscuro">
        Política de privacidad
      </Link>
    </p>
  );
}
