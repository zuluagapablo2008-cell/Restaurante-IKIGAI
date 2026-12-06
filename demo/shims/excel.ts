"use client";
import { avisar } from "../../src/components/avisos";

export async function descargarExcel() {
  avisar("En la app publicada este botón descarga el Excel con todas las hojas. Aquí la página no permite descargas.", "info");
}

export async function descargarLibroInforme() {
  avisar("En la app publicada este botón descarga el libro de Excel del informe con índice, resumen, cancelaciones, venta acumulada y formas de pago. Aquí la página no permite descargas.", "info");
}

export async function descargarHojas() {
  avisar("En la app publicada este botón descarga el Excel del evento con una hoja por informe. Aquí la página no permite descargas.", "info");
}
