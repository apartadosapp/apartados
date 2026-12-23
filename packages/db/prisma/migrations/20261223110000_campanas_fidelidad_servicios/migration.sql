-- Campañas de fidelidad por servicio: un negocio puede tener varias
-- campañas a la vez y cada una se asigna a uno o varios servicios.
-- - LoyaltyCampaign deja de ser única por negocio y gana `name`.
-- - Nueva tabla de asignación LoyaltyCampaignService (muchos a muchos).
-- - Appointment.loyaltyCampaignId guarda qué campaña dio el descuento
--   de la cita (POST /payments), para registrar la redemption contra
--   ella al confirmar. SET NULL al borrar la campaña: la cita conserva
--   su discountAmount histórico.
-- - Backfill: la campaña existente de cada negocio queda asignada a
--   TODOS los servicios actuales de ese negocio, para que su
--   comportamiento no cambie al desplegar. Los servicios creados
--   después no se asignan solos.
--
-- OJO: aplicar esta migración ANTES de desplegar el código nuevo en
-- cada entorno (beta y prod). Sin estas columnas y tabla, la API nueva
-- truena contra la base vieja. Render no corre migraciones al arrancar.

-- AlterTable
ALTER TABLE "LoyaltyCampaign" ADD COLUMN "name" TEXT NOT NULL DEFAULT 'Campaña de fidelidad';

-- DropIndex
DROP INDEX "LoyaltyCampaign_businessId_key";

-- CreateIndex
CREATE INDEX "LoyaltyCampaign_businessId_idx" ON "LoyaltyCampaign"("businessId");

-- AlterTable
ALTER TABLE "Appointment" ADD COLUMN "loyaltyCampaignId" TEXT;

-- CreateTable
CREATE TABLE "LoyaltyCampaignService" (
    "campaignId" TEXT NOT NULL,
    "serviceId" TEXT NOT NULL,

    CONSTRAINT "LoyaltyCampaignService_pkey" PRIMARY KEY ("campaignId", "serviceId")
);

-- CreateIndex
CREATE INDEX "LoyaltyCampaignService_serviceId_idx" ON "LoyaltyCampaignService"("serviceId");

-- AddForeignKey
ALTER TABLE "LoyaltyCampaignService" ADD CONSTRAINT "LoyaltyCampaignService_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "LoyaltyCampaign"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LoyaltyCampaignService" ADD CONSTRAINT "LoyaltyCampaignService_serviceId_fkey" FOREIGN KEY ("serviceId") REFERENCES "Service"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Appointment" ADD CONSTRAINT "Appointment_loyaltyCampaignId_fkey" FOREIGN KEY ("loyaltyCampaignId") REFERENCES "LoyaltyCampaign"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Backfill: cada campaña existente se asigna a todos los servicios
-- actuales de su negocio.
INSERT INTO "LoyaltyCampaignService" ("campaignId", "serviceId")
SELECT c."id", s."id"
FROM "LoyaltyCampaign" c
JOIN "Service" s ON s."businessId" = c."businessId";
