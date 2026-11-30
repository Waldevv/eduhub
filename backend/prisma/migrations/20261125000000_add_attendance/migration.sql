-- CreateTable
CREATE TABLE "PresencaBloco" (
    "id" TEXT NOT NULL,
    "block_id" TEXT NOT NULL,
    "student_id" TEXT NOT NULL,
    "first_joined_at" TIMESTAMP(3),
    "last_left_at" TIMESTAMP(3),
    "open_since" TIMESTAMP(3),
    "total_seconds" INTEGER NOT NULL DEFAULT 0,
    "manual_status" TEXT,

    CONSTRAINT "PresencaBloco_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "PresencaBloco_block_id_student_id_key" ON "PresencaBloco"("block_id", "student_id");

-- AddForeignKey
ALTER TABLE "PresencaBloco" ADD CONSTRAINT "PresencaBloco_block_id_fkey" FOREIGN KEY ("block_id") REFERENCES "Bloco"("id") ON DELETE CASCADE ON UPDATE CASCADE;

