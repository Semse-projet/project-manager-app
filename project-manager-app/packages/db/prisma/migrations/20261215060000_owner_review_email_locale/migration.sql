-- labor.owner-email-confirmation: idioma del correo al dueño por ciclo.
-- Columna con valor por defecto "es": los ciclos existentes siguen en español.

-- AlterTable
ALTER TABLE "OwnerReviewCycle" ADD COLUMN     "emailLocale" TEXT NOT NULL DEFAULT 'es';
