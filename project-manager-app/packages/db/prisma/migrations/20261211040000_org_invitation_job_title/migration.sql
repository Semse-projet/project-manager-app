-- T-08 (core.org-invitations-roles): columnas aditivas y anulables; sin backfill.
ALTER TABLE "OrgInvitation" ADD COLUMN "jobTitle" TEXT;
ALTER TABLE "OrgInvitation" ADD COLUMN "responsibilities" TEXT;
ALTER TABLE "Membership" ADD COLUMN "jobTitle" TEXT;
ALTER TABLE "Membership" ADD COLUMN "responsibilities" TEXT;
