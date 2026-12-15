-- labor.owner-email-confirmation: nota de bienvenida opcional en el primer correo del ciclo.
-- Solo una columna opcional; no toca datos existentes.

-- AlterTable
ALTER TABLE "OwnerReviewCycle" ADD COLUMN     "welcomeNote" TEXT;
