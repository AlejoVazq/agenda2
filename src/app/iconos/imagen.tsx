/* eslint-disable @next/next/no-img-element -- next/og (Satori) solo entiende <img> */
import { ImageResponse } from "next/og";
import { ISOTIPO_DATA_URI } from "@/lib/isotipo";

/**
 * El isotipo en un cuadrado verde sin transparencia (iPhone y Android recortan las esquinas
 * solos). `escala` achica el dibujo para que no se corte con un recorte redondo.
 */
export function imagenIcono(lado: number, escala = 1) {
  const dibujo = Math.round(lado * escala);
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", alignItems: "center", justifyContent: "center", background: "#1f4d3a" }}>
        <img src={ISOTIPO_DATA_URI} width={dibujo} height={dibujo} alt="" />
      </div>
    ),
    { width: lado, height: lado },
  );
}
