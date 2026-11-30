'use client';

import { Block, BlockType } from "@/types/lesson";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import {
  FileText, CheckSquare, MessageSquare, Target, Calculator, ClipboardList,
  GripVertical, Settings, Trash2, Lock, CheckCircle2, AlertTriangle, ChevronUp, ChevronDown,
} from "lucide-react";
import { getBlockIssues } from "@/lib/block-issues";
import { blockTypes } from "@/lib/block-types";

interface BlockCardProps {
  block: Block;
  onConfigure: (block: Block) => void;
  onToggle: (blockId: string, enabled: boolean) => void;
  onDelete: (blockId: string) => void;
  hasDependendencies?: boolean;
  dragHandleRef?: React.Ref<HTMLDivElement>;
  /** Modo ver: sem arrastar, sem interruptor e sem botões de ação. */
  readOnly?: boolean;
  /** Alternativa ao arrastar, que também funciona no teclado e no celular. */
  onMoveUp?: () => void;
  onMoveDown?: () => void;
}

export function BlockCard({ block, onConfigure, onToggle, onDelete, hasDependendencies, dragHandleRef, readOnly = false, onMoveUp, onMoveDown }: BlockCardProps) {
  const meta = blockTypes[block.type];
  const Icon = meta.icon;
  const colors = { bg: meta.tile, text: meta.text, icon: meta.text };
  const label = meta.label;

  return (
    <Card className={`p-4 ${!block.enabled ? 'opacity-60' : ''}`}>
      <div className="flex items-start gap-3">
        {!readOnly && (
          <div ref={dragHandleRef} className="cursor-grab active:cursor-grabbing text-slate-500 hover:text-slate-600 transition-colors self-center" aria-hidden="true">
            <GripVertical className="w-5 h-5" />
          </div>
        )}

        <div className={`w-10 h-10 ${colors.bg} rounded-lg flex items-center justify-center flex-shrink-0 mt-0.5`}>
          <Icon className={`w-5 h-5 ${colors.icon}`} />
        </div>

        <div className="flex-1 min-w-0">
          <div className="flex items-start justify-between gap-2 mb-2">
            <div className="flex-1">
              <div className="flex items-center gap-2 mb-1">
                <span className={`text-xs font-medium px-2 py-0.5 ${colors.bg} ${colors.text} rounded`}>
                  {label}
                </span>
                {block.required && (
                  <span className="text-xs font-medium px-2 py-0.5 bg-red-50 text-red-700 rounded">
                    Obrigatório
                  </span>
                )}
                {hasDependendencies && <Lock className="w-3 h-3 text-slate-500" />}
              </div>
              <h4 className="font-medium text-slate-900">{block.title}</h4>
            </div>

            <div className="flex items-center gap-2">
              <span className="text-xs text-slate-600">{block.enabled ? 'Ativo' : 'Inativo'}</span>
              {!readOnly && (
                <Switch
                  checked={block.enabled}
                  onCheckedChange={(checked) => onToggle(block.id, checked)}
                  aria-label={`${block.enabled ? 'Desativar' : 'Ativar'} ${block.title}`}
                />
              )}
            </div>
          </div>

          {(() => {
            const issues = getBlockIssues(block);
            if (issues.length === 0) {
              return (
                <p className="text-sm text-slate-600 mb-3 flex items-center gap-1">
                  <CheckCircle2 className="w-3.5 h-3.5 text-green-600" />Configurado
                </p>
              );
            }
            return (
              <p
                className="text-sm text-amber-700 mb-3 flex items-center gap-1"
                title={issues.join('\n')}
              >
                <AlertTriangle className="w-3.5 h-3.5 flex-shrink-0" />
                {issues[0] === 'Ainda não foi configurado' ? 'Não configurado' : `Incompleto: ${issues[0].toLowerCase()}`}
                {issues.length > 1 && <span className="text-xs text-amber-600">(+{issues.length - 1})</span>}
              </p>
            );
          })()}

          {!readOnly && (
            <div className="flex flex-wrap items-center gap-2">
              <Button variant="outline" size="sm" onClick={() => onConfigure(block)}>
                <Settings className="w-3 h-3 mr-1.5" />
                Configurar
              </Button>
              <Button variant="ghost" size="sm" onClick={() => onDelete(block.id)} className="text-red-600 hover:bg-red-50 hover:text-red-600">
                <Trash2 className="w-3 h-3 mr-1.5" />
                Remover
              </Button>
              {(onMoveUp || onMoveDown) && (
                <span className="ml-auto flex items-center gap-1">
                  <Button variant="ghost" size="icon" className="h-8 w-8" onClick={onMoveUp} disabled={!onMoveUp} aria-label={`Mover ${block.title} para cima`}>
                    <ChevronUp />
                  </Button>
                  <Button variant="ghost" size="icon" className="h-8 w-8" onClick={onMoveDown} disabled={!onMoveDown} aria-label={`Mover ${block.title} para baixo`}>
                    <ChevronDown />
                  </Button>
                </span>
              )}
            </div>
          )}
        </div>
      </div>
    </Card>
  );
}
