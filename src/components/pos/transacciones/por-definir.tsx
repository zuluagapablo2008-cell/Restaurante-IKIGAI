import { Tarjeta } from "@/components/ui";

// Opciones que dependen de decisiones del dueño. Quedan visibles con lo que se necesita saber
const TEXTOS: Record<string, { que: string; preguntas: string[]; propuesta: string }> = {
  produccion: {
    que: "Producción es convertir insumos en preparaciones, por ejemplo arroz cocido o salsas de la casa. Descomposición es lo contrario, por ejemplo un salmón entero que se porciona en cortes para rollos y nigiris.",
    preguntas: [
      "¿Quieren llevar inventario de insumos en el sistema o solo controlar ventas?",
      "¿Quién recibe la mercancía y quién hace los conteos?",
      "¿Qué preparaciones de la casa se hacen por tandas cada día?",
      "¿El salmón y el atún llegan enteros o ya porcionados?",
    ],
    propuesta:
      "Si dicen que sí, se activan las recetas por plato y cada venta descuenta los insumos. Producción suma preparaciones y descomposición reparte un insumo entero en porciones con su costo. Con eso el informe de utilidad por producto queda exacto.",
  },
  seriales: {
    que: "El registro de seriales sirve para negocios que venden equipos con número de serie, como celulares o electrodomésticos, y deben saber qué serial salió en cada factura.",
    preguntas: [
      "¿Venden algo con serial, por ejemplo vajillas en préstamo, tarjetas regalo físicas o equipos para eventos?",
      "¿Los datáfonos o impresoras deben quedar registrados como activos del restaurante?",
    ],
    propuesta:
      "En un restaurante normalmente no aplica. Los bonos y vales ya tienen código único. Si el dueño confirma un uso, se activa con la lista de seriales por producto y su estado.",
  },
};

export function PorDefinir({ clave }: { clave: string }) {
  const t = TEXTOS[clave];
  if (!t) return null;
  return (
    <div className="grid gap-4 md:grid-cols-2">
      <Tarjeta>
        <p className="mb-2 font-bold">Qué es</p>
        <p className="text-sm text-carbon">{t.que}</p>
        <p className="mb-2 mt-4 font-bold">Cómo quedaría</p>
        <p className="text-sm text-carbon">{t.propuesta}</p>
      </Tarjeta>
      <Tarjeta className="border-oro bg-oro/5">
        <p className="mb-2 font-bold">Preguntas para el dueño antes de activarlo</p>
        <ul className="list-disc space-y-1.5 pl-5 text-sm">
          {t.preguntas.map((p) => (
            <li key={p}>{p}</li>
          ))}
        </ul>
      </Tarjeta>
    </div>
  );
}
