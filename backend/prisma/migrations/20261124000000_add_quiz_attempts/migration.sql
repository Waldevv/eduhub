-- CreateTable
CREATE TABLE "TentativaQuiz" (
    "id" TEXT NOT NULL,
    "block_id" TEXT NOT NULL,
    "student_id" TEXT NOT NULL,
    "started_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deadline_at" TIMESTAMP(3),
    "finished_at" TIMESTAMP(3),
    "status" TEXT NOT NULL DEFAULT 'open',

    CONSTRAINT "TentativaQuiz_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "TentativaQuiz_block_id_student_id_status_idx" ON "TentativaQuiz"("block_id", "student_id", "status");

-- AddForeignKey
ALTER TABLE "TentativaQuiz" ADD CONSTRAINT "TentativaQuiz_block_id_fkey" FOREIGN KEY ("block_id") REFERENCES "Bloco"("id") ON DELETE CASCADE ON UPDATE CASCADE;

