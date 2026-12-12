-- Horario de servicio y periodos (issue #47): cada negocio configura
-- su rango de servicio (minutos desde medianoche, hora de Ciudad de
-- México) y el tamaño del periodo en que se ofrecen las citas. Las
-- citas ocupan periodos continuos según su duración.
--
-- Los defaults reproducen el comportamiento histórico (10:00–18:00,
-- periodos de 60 min): los negocios existentes, incluida la demo,
-- quedan igual sin tocar nada.
--
-- OJO: aplicar esta migración ANTES de desplegar el código nuevo en
-- cada entorno (beta y prod). Sin las columnas, la API nueva truena
-- contra la base vieja.
ALTER TABLE "Business" ADD COLUMN "openMinutes" INTEGER NOT NULL DEFAULT 600;
ALTER TABLE "Business" ADD COLUMN "closeMinutes" INTEGER NOT NULL DEFAULT 1080;
ALTER TABLE "Business" ADD COLUMN "slotMinutes" INTEGER NOT NULL DEFAULT 60;
