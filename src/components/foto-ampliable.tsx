"use client";

import { useRef } from "react";
import { cx } from "@/components/ui";

/** Miniatura de un producto que, al tocarla, se ve grande en un diálogo. */
export function FotoAmpliable({ nombre, url, className }: { nombre: string; url: string; className?: string }) {
  const dialogo = useRef<HTMLDialogElement>(null);

  return (
    <>
      <button
        type="button"
        onClick={() => dialogo.current?.showModal()}
        aria-label={`Ver la foto de ${nombre} más grande`}
        className={cx("relative shrink-0 cursor-zoom-in overflow-hidden transition active:scale-[0.97]", className)}
      >
        {/* eslint-disable-next-line @next/next/no-img-element -- imagen propia, ya chica (≤512 px) */}
        <img src={url} alt={nombre} loading="lazy" className="size-full bg-arena/30 object-cover ring-1 ring-inset ring-zinc-200" />
        <span className="absolute right-1 bottom-1 grid size-6 place-items-center rounded-full bg-white/90 text-tinta shadow-suave" aria-hidden>
          <svg viewBox="0 0 24 24" fill="none" className="size-3.5">
            <circle cx="11" cy="11" r="6" stroke="currentColor" strokeWidth="2.2" />
            <path d="m20 20-4.5-4.5M11 8.5v5M8.5 11h5" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
          </svg>
        </span>
      </button>
      <dialog
        ref={dialogo}
        aria-label={nombre}
        // Tocar afuera de la foto (el fondo) cierra.
        onClick={(e) => {
          if (e.target === e.currentTarget) e.currentTarget.close();
        }}
        className="m-auto open:animate-ventana backdrop:animate-fundido max-h-[90dvh] w-[min(92vw,512px)] overflow-visible bg-transparent p-0 backdrop:bg-noche/80"
      >
        {/* eslint-disable-next-line @next/next/no-img-element -- la misma foto, ya cargada */}
        <img src={url} alt={nombre} className="max-h-[80dvh] w-full rounded-3xl bg-white object-contain shadow-flotante" />
        <p className="mt-3 text-center text-sm font-semibold text-white [overflow-wrap:anywhere]">{nombre}</p>
        <form method="dialog" className="absolute -top-3 -right-3">
          <button
            aria-label="Cerrar"
            className="grid size-10 place-items-center rounded-full bg-white text-tinta shadow-flotante transition hover:bg-zinc-100"
            autoFocus
          >
            <svg viewBox="0 0 24 24" fill="none" className="size-5" aria-hidden>
              <path d="M6 6l12 12M18 6 6 18" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
            </svg>
          </button>
        </form>
      </dialog>
    </>
  );
}
