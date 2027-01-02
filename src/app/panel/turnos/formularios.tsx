"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { BotonEnviar, MensajeAccion, useFormulario } from "@/components/formularios";
import { Aviso, Boton, Campo, Casilla, Input, Select, Textarea } from "@/components/ui";
import { errorDeConexion } from "@/lib/accion-segura";
import type { EstadoAccion, EstadoTurno } from "@/lib/tipos";
import { cambiarEstadoTurno } from "../agenda/acciones";
import { guardarNotas, reprogramarTurno } from "./acciones";

export function AccionesEstado({ id, estado, yaEmpezo }: { id: string; estado: EstadoTurno; yaEmpezo: boolean }) {
  const router = useRouter();
  const [resultado, setResultado] = useState<EstadoAccion>();
  const [pendiente, iniciar] = useTransition();
  const [confirmarCancelacion, setConfirmarCancelacion] = useState(false);

  function cambiar(nuevo: EstadoTurno) {
    iniciar(async () => {
      const r = await cambiarEstadoTurno({ id, estado: nuevo }).catch(errorDeConexion);
      setResultado(r);
      setConfirmarCancelacion(false);
      if (!r.error) router.refresh();
    });
  }

  return (
    <div className="space-y-3">
      {resultado?.error ? <Aviso tipo="error">{resultado.error}</Aviso> : null}
      <div className="flex flex-wrap gap-2">
        {estado === "pendiente" ? (
          <Boton disabled={pendiente} onClick={() => cambiar("confirmado")}>
            Confirmar
          </Boton>
        ) : null}
        {yaEmpezo && estado === "confirmado" ? (
          <Boton variante="secundario" disabled={pendiente} onClick={() => cambiar("completado")}>
            Marcar como atendido
          </Boton>
        ) : null}
        {estado === "completado" ? (
          <Boton variante="secundario" disabled={pendiente} onClick={() => cambiar("confirmado")}>
            Deshacer “atendido”
          </Boton>
        ) : null}
        {estado === "cancelado" ? (
          <Boton variante="secundario" disabled={pendiente} onClick={() => cambiar("confirmado")}>
            Reactivar turno
          </Boton>
        ) : null}
        {yaEmpezo && (estado === "pendiente" || estado === "confirmado") ? (
          <Boton variante="secundario" disabled={pendiente} onClick={() => cambiar("ausente")}>
            No asistió
          </Boton>
        ) : null}
        {estado === "ausente" ? (
          <Boton variante="secundario" disabled={pendiente} onClick={() => cambiar("confirmado")}>
            Deshacer “no asistió”
          </Boton>
        ) : null}
        {(estado === "pendiente" || estado === "confirmado") &&
          (confirmarCancelacion ? (
            <>
              <Boton variante="peligro" disabled={pendiente} onClick={() => cambiar("cancelado")}>
                Sí, cancelar
              </Boton>
              <Boton variante="fantasma" onClick={() => setConfirmarCancelacion(false)}>
                No
              </Boton>
            </>
          ) : (
            <Boton variante="peligro" onClick={() => setConfirmarCancelacion(true)}>
              Cancelar turno
            </Boton>
          ))}
      </div>
    </div>
  );
}

export function FormularioReprogramar({
  id,
  fecha,
  hora,
  profesionalId,
  profesionales,
  puedeAvisar,
}: {
  id: string;
  fecha: string;
  hora: string;
  profesionalId: string;
  /** A quiénes se les puede pasar el turno; con uno solo no se pregunta. */
  profesionales: { id: string; nombre: string }[];
  puedeAvisar: boolean;
}) {
  const { estado, accion, valor, marcado, intento } = useFormulario(reprogramarTurno.bind(null, id));
  return (
    <form key={intento} action={accion} className="space-y-3" noValidate>
      <MensajeAccion estado={estado} />
      <div className="grid grid-cols-2 gap-3">
        <Campo etiqueta="Nuevo día" htmlFor="r-fecha" errores={estado.errores?.fecha}>
          <Input id="r-fecha" name="fecha" type="date" defaultValue={valor("fecha", fecha)} required />
        </Campo>
        <Campo etiqueta="Nueva hora" htmlFor="r-hora" errores={estado.errores?.hora}>
          <Input id="r-hora" name="hora" type="time" step={300} defaultValue={valor("hora", hora)} required />
        </Campo>
      </div>
      {profesionales.length > 1 ? (
        <Campo etiqueta="Profesional" htmlFor="r-prof" errores={estado.errores?.profesional_id}>
          <Select id="r-prof" name="profesional_id" defaultValue={valor("profesional_id", profesionalId)}>
            {profesionales.map((p) => (
              <option key={p.id} value={p.id}>
                {p.nombre}
              </option>
            ))}
          </Select>
        </Campo>
      ) : null}
      {puedeAvisar ? <Casilla etiqueta="Avisarle por mail" name="avisar" defaultChecked={marcado("avisar", true)} /> : null}
      <BotonEnviar variante="secundario">Reprogramar</BotonEnviar>
    </form>
  );
}

export function FormularioNotas({ id, notas }: { id: string; notas: string | null }) {
  const { estado, accion, valor, intento } = useFormulario(guardarNotas.bind(null, id));
  return (
    <form key={intento} action={accion} className="space-y-3" noValidate>
      <MensajeAccion estado={estado} />
      <Campo etiqueta="Notas internas" htmlFor="notas" errores={estado.errores?.notas} ayuda="El cliente no las ve.">
        <Textarea id="notas" name="notas" rows={3} defaultValue={valor("notas", notas)} />
      </Campo>
      <BotonEnviar variante="secundario">Guardar notas</BotonEnviar>
    </form>
  );
}
