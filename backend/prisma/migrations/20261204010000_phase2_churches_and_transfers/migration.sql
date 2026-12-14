-- CreateEnum
CREATE TYPE "ChurchType" AS ENUM ('CHURCH', 'GROUP');

-- AlterTable
ALTER TABLE "invitations" ADD COLUMN     "arrival_date" TIMESTAMP(3),
ADD COLUMN     "is_district_transfer" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "keep_previous_as_viewer" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "churches" (
    "id" TEXT NOT NULL,
    "district_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "type" "ChurchType" NOT NULL DEFAULT 'CHURCH',
    "city" TEXT NOT NULL,
    "address" TEXT,
    "leaders" TEXT,
    "member_count" INTEGER NOT NULL DEFAULT 0,
    "deleted_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "churches_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "churches_district_id_deleted_at_idx" ON "churches"("district_id", "deleted_at");

-- AddForeignKey
ALTER TABLE "churches" ADD CONSTRAINT "churches_district_id_fkey" FOREIGN KEY ("district_id") REFERENCES "districts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

