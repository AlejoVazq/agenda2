"use client";

import { useEffect, useRef, type RefObject } from "react";

/**
 * Deslizar el dedo a los costados sobre la agenda para ir al día (o semana)
 * anterior o siguiente, sin tener que subir hasta las flechas.
 *
 * - El calendario sigue al dedo y, si se pasa el umbral o se lo tira rápido,
 *   sale para ese lado y entra el día nuevo desde el otro.
 * - Se decide el eje con los primeros píxeles: si el gesto es vertical, la
 *   página scrollea como siempre y esto no hace nada.
 * - No compite con FullCalendar: si el dedo queda quieto (mantener apretado
 *   para mover un turno o elegir horario) o hay un arrastre en curso, se ignora.
 */
export function useDeslizarAgenda(
  contenedor: RefObject<HTMLElement | null>,
  { anterior, siguiente, ocupado }: { anterior: () => void; siguiente: () => void; ocupado: RefObject<boolean> },
) {
  const acciones = useRef({ anterior, siguiente });
  useEffect(() => {
    acciones.current = { anterior, siguiente };
  });

  useEffect(() => {
    const el = contenedor.current;
    if (!el) return;

    const sinMovimiento = window.matchMedia("(prefers-reduced-motion: reduce)");
    let inicio: { x: number; y: number; t: number } | null = null;
    let eje: "x" | "y" | null = null;
    let ultimo = { x: 0, t: 0 };
    let velocidad = 0;
    let animando = false;

    const mover = (dx: number, transicion: string) => {
      el.style.transition = transicion;
      el.style.transform = dx ? `translate3d(${dx}px,0,0)` : "";
      el.style.opacity = dx ? String(Math.max(0.4, 1 - Math.abs(dx) / el.offsetWidth)) : "";
    };

    const cancelar = () => {
      if (eje === "x") mover(0, "transform 200ms ease-out, opacity 200ms ease-out");
      inicio = null;
      eje = null;
    };

    const alTocar = (e: TouchEvent) => {
      if (animando || e.touches.length !== 1 || ocupado.current) {
        inicio = null;
        return;
      }
      const t = e.touches[0];
      inicio = { x: t.clientX, y: t.clientY, t: e.timeStamp };
      ultimo = { x: t.clientX, t: e.timeStamp };
      velocidad = 0;
      eje = null;
    };

    const alMover = (e: TouchEvent) => {
      if (!inicio) return;
      if (ocupado.current || e.touches.length !== 1) return cancelar();
      const t = e.touches[0];
      const dx = t.clientX - inicio.x;
      const dy = t.clientY - inicio.y;

      if (!eje) {
        if (Math.abs(dx) < 10 && Math.abs(dy) < 10) return;
        // Quieto un rato antes de moverse = FullCalendar está por arrastrar.
        if (e.timeStamp - inicio.t > 300) return cancelar();
        eje = Math.abs(dx) > Math.abs(dy) * 1.2 ? "x" : "y";
        if (eje === "y") {
          inicio = null;
          return;
        }
      }

      const dt = e.timeStamp - ultimo.t;
      if (dt > 0) velocidad = (t.clientX - ultimo.x) / dt;
      ultimo = { x: t.clientX, t: e.timeStamp };
      if (e.cancelable) e.preventDefault();
      mover(dx, "none");
    };

    const alSoltar = (e: TouchEvent) => {
      if (!inicio || eje !== "x") {
        inicio = null;
        eje = null;
        return;
      }
      const dx = (e.changedTouches[0]?.clientX ?? inicio.x) - inicio.x;
      inicio = null;
      eje = null;

      const ancho = el.offsetWidth;
      const pasa = Math.abs(dx) > ancho * 0.25 || (Math.abs(dx) > 40 && Math.abs(velocidad) > 0.4);
      if (!pasa || ocupado.current) return mover(0, "transform 200ms ease-out, opacity 200ms ease-out");

      const haciaAtras = dx > 0;
      const cambiar = haciaAtras ? acciones.current.anterior : acciones.current.siguiente;
      if (sinMovimiento.matches) {
        mover(0, "none");
        cambiar();
        return;
      }

      animando = true;
      const salida = haciaAtras ? ancho : -ancho;
      mover(salida * 0.6, "transform 140ms ease-in, opacity 140ms ease-in");
      setTimeout(() => {
        cambiar();
        mover(-salida * 0.3, "none");
        requestAnimationFrame(() =>
          requestAnimationFrame(() => {
            mover(0, "transform 220ms cubic-bezier(0.2, 0.8, 0.2, 1), opacity 220ms ease-out");
            setTimeout(() => {
              el.style.transition = "";
              animando = false;
            }, 230);
          }),
        );
      }, 140);
    };

    el.addEventListener("touchstart", alTocar, { passive: true });
    el.addEventListener("touchmove", alMover, { passive: false });
    el.addEventListener("touchend", alSoltar);
    el.addEventListener("touchcancel", cancelar);
    return () => {
      el.removeEventListener("touchstart", alTocar);
      el.removeEventListener("touchmove", alMover);
      el.removeEventListener("touchend", alSoltar);
      el.removeEventListener("touchcancel", cancelar);
    };
  }, [contenedor, ocupado]);
}
