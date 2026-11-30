// src/app/lib/blockTypes.ts
// Fonte única dos tipos de bloco. BlockCard, PublishedLesson, StudentLesson e
// qualquer tela nova importam daqui. Nenhuma tela define cor de tipo por conta própria.
import { FileText, CheckSquare, ClipboardList, MessageSquare, Target, Calculator } from "lucide-react";
import type { BlockType } from "@/types/lesson";

interface BlockTypeMeta {
  label: string;
  description: string;
  icon: typeof FileText;
  tile: string;
  text: string;
  card: string;
  style: string;
  picker: string;
}

export const blockTypes: Record<BlockType, BlockTypeMeta> = {
  content: {
    label: "Conteúdo",
    description: "Texto, vídeo, arquivo ou link externo",
    icon: FileText,
    tile: "bg-blue-50",
    text: "text-blue-700",
    card: "bg-blue-50 border-blue-200",
    style: "bg-blue-100 text-blue-700",
    picker: "border-blue-200 bg-blue-50 text-blue-900",
  },
  activity: {
    label: "Atividade",
    description: "Quiz, tarefa ou exercício prático",
    icon: CheckSquare,
    tile: "bg-green-50",
    text: "text-green-700",
    card: "bg-green-50 border-green-200",
    style: "bg-green-100 text-green-700",
    picker: "border-green-200 bg-green-50 text-green-900",
  },
  exam: {
    label: "Exame",
    description: "Avaliação formal individual com quiz ou tarefa",
    icon: ClipboardList,
    tile: "bg-red-50",
    text: "text-red-700",
    card: "bg-red-50 border-red-200",
    style: "bg-red-100 text-red-700",
    picker: "border-red-200 bg-red-50 text-red-900",
  },
  interaction: {
    label: "Interação",
    description: "Canal, fórum, thread ou palco no Discord",
    icon: MessageSquare,
    tile: "bg-purple-50",
    text: "text-purple-700",
    card: "bg-purple-50 border-purple-200",
    style: "bg-purple-100 text-purple-700",
    picker: "border-purple-200 bg-purple-50 text-purple-900",
  },
  consolidation: {
    label: "Consolidação",
    description: "Quiz de revisão, revisão guiada ou resumo",
    icon: Target,
    tile: "bg-orange-50",
    text: "text-orange-700",
    card: "bg-orange-50 border-orange-200",
    style: "bg-orange-100 text-orange-700",
    picker: "border-orange-200 bg-orange-50 text-orange-900",
  },
  evaluation: {
    label: "Avaliação",
    description: "Cálculo da nota final da aula",
    icon: Calculator,
    tile: "bg-slate-100",
    text: "text-slate-700",
    card: "bg-slate-50 border-slate-200",
    style: "bg-slate-100 text-slate-700",
    picker: "border-slate-200 bg-slate-50 text-slate-900",
  },
};

export const blockTypeList = (Object.entries(blockTypes) as Array<[BlockType, BlockTypeMeta]>)
  .map(([type, meta]) => ({ type, ...meta }));
