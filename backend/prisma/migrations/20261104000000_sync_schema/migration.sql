-- AlterTable
ALTER TABLE "CanalDiscord" ADD COLUMN     "block_type_group" TEXT,
ADD COLUMN     "unit_id" TEXT;

-- AlterTable
ALTER TABLE "Curso" ADD COLUMN     "invite_code" TEXT;

-- AlterTable
ALTER TABLE "ServidorDiscord" ADD COLUMN     "discord_invite_url" TEXT;

-- AlterTable
ALTER TABLE "Submissao" ADD COLUMN     "submission_data" JSONB;

-- AlterTable
ALTER TABLE "Unidade" ADD COLUMN     "discord_category_id" TEXT;

-- AlterTable
ALTER TABLE "Usuario" ADD COLUMN     "avatar" TEXT,
ADD COLUMN     "birth_date" TIMESTAMP(3),
ADD COLUMN     "discord_access_token" TEXT,
ADD COLUMN     "discord_id" TEXT,
ADD COLUMN     "discord_token_expires" TIMESTAMP(3),
ADD COLUMN     "gender" TEXT,
ADD COLUMN     "profile_completed" BOOLEAN NOT NULL DEFAULT false,
ALTER COLUMN "password_hash" DROP NOT NULL,
ALTER COLUMN "role" SET DEFAULT 'pending';

-- CreateIndex
CREATE UNIQUE INDEX "Curso_invite_code_key" ON "Curso"("invite_code");

-- CreateIndex
CREATE UNIQUE INDEX "Usuario_discord_id_key" ON "Usuario"("discord_id");

-- AddForeignKey
ALTER TABLE "BlocoConsolidacao" ADD CONSTRAINT "BlocoConsolidacao_channel_id_fkey" FOREIGN KEY ("channel_id") REFERENCES "CanalDiscord"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CanalDiscord" ADD CONSTRAINT "CanalDiscord_unit_id_fkey" FOREIGN KEY ("unit_id") REFERENCES "Unidade"("id") ON DELETE SET NULL ON UPDATE CASCADE;

