-- Descripción del servicio: texto corto que el negocio escribe para
-- sus clientes y que se muestra en la página pública de reserva.
-- Default vacío: los servicios existentes quedan sin descripción y
-- la página pública no muestra nada, como hoy.
--
-- OJO: aplicar esta migración ANTES de desplegar el código nuevo en
-- cada entorno (beta y prod). Sin la columna, la API nueva truena
-- contra la base vieja. Render no corre migraciones al arrancar.
ALTER TABLE "Service" ADD COLUMN "description" TEXT NOT NULL DEFAULT '';
