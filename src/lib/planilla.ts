// Planillas CSV para Excel y Google Sheets. Se usa en el servidor y puede usarse en el navegador.

export function celda(valor: unknown) {
  let texto = valor === null || valor === undefined ? "" : String(valor);
  // Evita que una planilla interprete el contenido como fórmula.
  if (/^[=+\-@\t\r]/.test(texto)) texto = `'${texto}`;
  return /[";\n\r]/.test(texto) ? `"${texto.replace(/"/g, '""')}"` : texto;
}

/** Separador ";" y BOM: así Excel en español lo abre bien. */
export function armarCsv(encabezado: string[], filas: unknown[][]) {
  return "\uFEFF" + [encabezado, ...filas].map((fila) => fila.map(celda).join(";")).join("\r\n");
}
