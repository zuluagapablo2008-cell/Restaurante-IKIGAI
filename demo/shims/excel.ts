"use client";
import { avisar } from "../../src/components/avisos";

export async function descargarExcel() {
  avisar("En la app publicada este botón descarga el Excel con todas las hojas. Aquí la página no permite descargas.", "info");
}
