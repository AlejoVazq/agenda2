import { IconoWhatsApp } from "@/components/icono-whatsapp";
import { formatPrecio } from "@/lib/fechas";
import type { ServicioEmergencia } from "@/lib/publico";
import { linkWhatsApp } from "@/lib/whatsapp";

/** Servicios que no se reservan online (tinturas, mechas…): precio y un botón para escribir. */
export function PorWhatsapp({ servicios }: { servicios: ServicioEmergencia[] }) {
  if (servicios.length === 0) return null;
  return (
    <div aria-labelledby="t-por-whatsapp" role="group" className="mt-6 border-t border-zinc-100 pt-5">
      <h3 id="t-por-whatsapp" className="font-display text-lg font-bold">
        Se coordinan por WhatsApp
      </h3>
      <p className="mt-1 text-sm text-zinc-600">Escribí para consultar el día y el horario.</p>
      <ul className="mt-4 divide-y divide-zinc-100 overflow-hidden rounded-2xl border border-zinc-200">
        {servicios.map((s) => (
          <li key={s.id} className="flex flex-wrap items-center gap-x-4 gap-y-2.5 p-4">
            <div className="min-w-0 flex-1 basis-48">
              <div className="flex items-baseline justify-between gap-3">
                <p className="font-semibold">{s.nombre}</p>
                {s.precio !== null ? <p className="shrink-0 font-semibold text-marca-800">{formatPrecio(s.precio)}</p> : null}
              </div>
              {s.descripcion ? <p className="mt-1 text-sm text-zinc-600">{s.descripcion}</p> : null}
            </div>
            <a
              href={linkWhatsApp(s.whatsapp, `Hola, quiero consultar por un turno (${s.nombre})`)}
              target="_blank"
              className="inline-flex h-10 shrink-0 items-center justify-center gap-2 rounded-xl border border-emerald-600/40 px-4 text-sm font-semibold text-emerald-700 transition hover:bg-emerald-50"
            >
              <IconoWhatsApp className="size-4" />
              Consultar
            </a>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Servicios de emergencia: no se reservan, van destacados y se escribe por WhatsApp. */
export function Emergencias({ servicios }: { servicios: ServicioEmergencia[] }) {
  if (servicios.length === 0) return null;
  return (
    <div
      aria-labelledby="t-emergencias"
      role="group"
      className="mt-6 rounded-3xl border border-acento-200 bg-acento-50 p-4 sm:p-5"
    >
      <h3 id="t-emergencias" className="flex items-center gap-2 font-display text-lg font-bold">
        <svg viewBox="0 0 24 24" fill="none" className="size-5 text-acento-600" aria-hidden>
          <path d="M13 3 5 13.5h6L10 21l8-10.5h-6L13 3Z" fill="currentColor" />
        </svg>
        ¿Necesitás un turno urgente?
      </h3>
      <p className="mt-1 text-sm text-zinc-700">Se coordina por WhatsApp, fuera de los horarios de la agenda.</p>
      <ul className="mt-4 space-y-3">
        {servicios.map((s) => (
          <li key={s.id} className="rounded-2xl border border-acento-100 bg-white p-4">
            <div className="flex items-baseline justify-between gap-3">
              <p className="font-semibold">{s.nombre}</p>
              {s.precio !== null ? <p className="shrink-0 font-semibold text-marca-800">{formatPrecio(s.precio)}</p> : null}
            </div>
            {s.descripcion ? <p className="mt-1 text-sm text-zinc-600">{s.descripcion}</p> : null}
            <a
              href={linkWhatsApp(s.whatsapp, `Hola, quiero pedir un turno de emergencia (${s.nombre})`)}
              target="_blank"
              className="mt-3 inline-flex h-11 w-full items-center justify-center gap-2 rounded-2xl bg-emerald-600 px-5 font-semibold text-white shadow-[0_8px_20px_-8px_rgb(5_150_105/0.6)] transition hover:bg-emerald-700 sm:w-auto"
            >
              <IconoWhatsApp className="size-5" />
              Hablar por WhatsApp
            </a>
          </li>
        ))}
      </ul>
    </div>
  );
}
