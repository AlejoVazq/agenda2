"use client";

import { Boton } from "@/components/ui";

export function BotonImprimir() {
  return (
    <Boton type="button" onClick={() => window.print()}>
      Imprimir
    </Boton>
  );
}
