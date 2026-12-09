-- AlterTable
ALTER TABLE "refresh_token" ADD COLUMN     "replaced_by_id" UUID,
ADD COLUMN     "rotated_at" TIMESTAMPTZ(3);
