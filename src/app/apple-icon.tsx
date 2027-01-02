import { imagenIcono } from "./iconos/imagen";

// Ícono al agregar la página a la pantalla de inicio del iPhone.
export const size = { width: 180, height: 180 };
export const contentType = "image/png";

export default function IconoApple() {
  return imagenIcono(size.width);
}
