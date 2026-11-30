'use client';

import { Suspense, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { ArrowLeft, ArrowRight, Loader2, Plus } from 'lucide-react';
import { DndProvider, useDrag, useDrop } from 'react-dnd';
import { HTML5Backend } from 'react-dnd-html5-backend';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { InfoTip } from '@/components/ui/info-tip';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { BlockCard } from '@/modules/lessons/components/BlockCard';
import { BlockConfigModal } from '@/modules/lessons/components/BlockConfigModal';
import { LessonFlowActions, LessonFlowHeader } from '@/modules/lessons/components/LessonFlowHeader';
import { ProgressLossDialog } from '@/modules/lessons/components/ProgressLossDialog';
import { DiscordRequirementDialog } from '@/modules/courses/components/DiscordRequirementDialog';
import { useLessonSave } from '@/modules/lessons/useLessonSave';
import { blockTypeList } from '@/lib/block-types';
import { getBlockIssues } from '@/lib/block-issues';
import { NEW_LESSON, lessonLinks, useLessonMode } from '@/lib/lesson-flow';
import { useLessonFlow } from '@/lib/lesson-flow-store';
import { useAuth } from '@/contexts/AuthContext';
import type { Block, BlockType } from '@/types/lesson';

import { ModalIllustration } from '@/components/feedback/ModalIllustration';
const DRAG_TYPE_BLOCK = 'BLOCK';

const pageTip = (
  <>
    Uma <strong>aula</strong> é montada com <strong>blocos</strong>. Cada bloco é uma etapa da aula
    (conteúdo, atividade, interação...) e o estudante passa por eles na ordem da lista.
  </>
);
const addTip = (
  <>
    Cada tipo de bloco é um tipo de etapa: <strong>conteúdo</strong> para ensinar, <strong>atividade</strong> e
    <strong> exame</strong> para avaliar, <strong>interação</strong> para conversar no Discord,
    <strong> consolidação</strong> para revisar e <strong>avaliação</strong> para fechar a nota da aula.
  </>
);
const sequenceTip = (
  <>
    O estudante vê os blocos nesta ordem. Arraste os cards (ou use as setas) para reordenar e use o botão
    <strong> Configurar</strong> de cada bloco para definir seus detalhes.
  </>
);

interface DraggableBlockProps {
  block: Block;
  index: number;
  total: number;
  readOnly: boolean;
  onMove: (from: number, to: number) => void;
  onConfigure: (block: Block) => void;
  onToggle: (blockId: string, enabled: boolean) => void;
  onDelete: (blockId: string) => void;
}

function DraggableBlock({ block, index, total, readOnly, onMove, onConfigure, onToggle, onDelete }: DraggableBlockProps) {
  const ref = useRef<HTMLDivElement>(null);

  const [{ isDragging }, drag, dragPreview] = useDrag({
    type: DRAG_TYPE_BLOCK,
    item: { index },
    canDrag: !readOnly,
    collect: (monitor) => ({ isDragging: monitor.isDragging() }),
  });

  const [, drop] = useDrop({
    accept: DRAG_TYPE_BLOCK,
    hover(item: { index: number }) {
      if (item.index === index) return;
      onMove(item.index, index);
      item.index = index;
    },
  });

  drop(dragPreview(ref));

  return (
    <div ref={ref} className={`relative pl-5 ${isDragging ? 'opacity-40' : ''}`}>
      <span className="absolute -left-1 top-4 z-10 flex h-7 w-7 select-none items-center justify-center rounded-full bg-primary text-xs font-semibold text-white">
        {index + 1}
      </span>
      <BlockCard
        block={block}
        readOnly={readOnly}
        dragHandleRef={drag as unknown as React.Ref<HTMLDivElement>}
        onConfigure={onConfigure}
        onToggle={onToggle}
        onDelete={onDelete}
        onMoveUp={index > 0 ? () => onMove(index, index - 1) : undefined}
        onMoveDown={index < total - 1 ? () => onMove(index, index + 1) : undefined}
      />
    </div>
  );
}

function ConfigureFlowInner() {
  const params = useParams();
  const router = useRouter();
  const lessonParam = params.lessonId as string;
  const isNewRoute = lessonParam === NEW_LESSON;

  const { mode, readOnly, creating, startEditing, stopEditing } = useLessonMode(isNewRoute);
  const flow = useLessonFlow();
  const { state, loading, loadError, ready } = flow;
  const save = useLessonSave();
  const { user } = useAuth();

  const [selected, setSelected] = useState<Block | null>(null);
  const [discordGateOpen, setDiscordGateOpen] = useState(false);
  const [pendingDelete, setPendingDelete] = useState<Block | null>(null);

  const resumeKey = `resume_interaction_${lessonParam}`;

  useEffect(() => {
    if (ready && !isNewRoute) void flow.loadLesson(lessonParam);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lessonParam, ready]);

  // recarregou a página no meio da criação: não há o que mostrar, volta para a etapa 1
  useEffect(() => {
    if (ready && isNewRoute && !loading && !save.done && (!state.loaded || state.lessonId !== null)) {
      router.replace(lessonLinks.info(null, 'new'));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, isNewRoute, state.loaded, state.lessonId, loading, save.done]);

  // volta do Discord depois de conectar a conta: reabre o diálogo do bloco de interação
  useEffect(() => {
    if (!user?.discord_id || !state.loaded) return;
    try {
      if (sessionStorage.getItem(resumeKey)) {
        sessionStorage.removeItem(resumeKey);
        setDiscordGateOpen(true);
      }
    } catch { /* sem armazenamento */ }
  }, [user?.discord_id, state.loaded, resumeKey]);

  const lessonId = state.lessonId;
  const backTo = state.courseId ? `/courses/${state.courseId}` : '/courses';
  const blocks = state.blocks;
  const pending = blocks.filter((b) => b.enabled && getBlockIssues(b).length > 0).length;

  const handleAdd = (type: BlockType) => {
    if (type === 'interaction') {
      setDiscordGateOpen(true);
      return;
    }
    flow.addBlock(type);
  };

  const cancelCreation = () => {
    flow.discard();
    router.push(backTo);
  };
  const cancelEditing = () => {
    flow.discard();
    stopEditing();
  };

  const waiting = !ready || save.done || (isNewRoute ? !state.loaded || state.lessonId !== null : loading || !state.loaded || state.lessonId !== lessonParam);
  if (waiting) {
    return (
      <div className="min-h-screen bg-slate-50">
        <div role="status" className="flex justify-center py-24">
          {loadError ? <p className="text-sm text-red-700">{loadError}</p> : <Loader2 className="h-8 w-8 animate-spin text-primary" aria-label="Carregando" />}
        </div>
      </div>
    );
  }

  return (
    <DndProvider backend={HTML5Backend}>
      <div className="min-h-screen bg-slate-50">
        <LessonFlowHeader
          current={2}
          title={creating ? 'Nova Aula' : state.info.title}
          subtitle={`${blocks.length} bloco${blocks.length === 1 ? '' : 's'} na sequência`}
          backTo={backTo}
          titleAdornment={<InfoTip label="O que são aula e bloco?">{pageTip}</InfoTip>}
        />
        {!creating && (
          <LessonFlowActions
            readOnly={readOnly}
            onEdit={startEditing}
            onCancel={cancelEditing}
            onSave={save.save}
            saving={save.saving}
          />
        )}

        <main className={`mx-auto px-6 ${creating ? 'py-8' : 'pb-8 pt-4'} ${readOnly ? 'max-w-4xl' : 'max-w-7xl'}`}>
          <div className="grid gap-6 lg:grid-cols-3">
            {!readOnly && (
              <Card className="h-fit lg:sticky lg:top-6">
                <CardHeader>
                  <CardTitle className="flex items-center gap-1.5">
                    Adicionar Bloco
                    <InfoTip label="O que é um bloco?" side="right">{addTip}</InfoTip>
                  </CardTitle>
                  <p className="text-sm text-slate-600">Clique para adicionar à sequência</p>
                </CardHeader>
                <CardContent className="space-y-3">
                  {blockTypeList.map(({ type, label, description, icon: Icon, picker }) => (
                    <button
                      key={type}
                      type="button"
                      onClick={() => handleAdd(type)}
                      className={`w-full rounded-lg border-2 p-4 text-left transition-colors hover:shadow-sm ${picker}`}
                    >
                      <span className="flex items-start gap-3">
                        <Icon className="mt-0.5 h-5 w-5 shrink-0" />
                        <span className="min-w-0 flex-1">
                          <span className="block font-medium">{label}</span>
                          <span className="mt-1 block text-xs opacity-80">{description}</span>
                        </span>
                        <Plus className="h-5 w-5 shrink-0" />
                      </span>
                    </button>
                  ))}
                </CardContent>
              </Card>
            )}

            <Card className={readOnly ? 'lg:col-span-3' : 'lg:col-span-2'}>
              <CardHeader>
                <CardTitle className="flex items-center gap-1.5">
                  Sequência da Aula
                  <InfoTip label="Como funciona a sequência?">{sequenceTip}</InfoTip>
                </CardTitle>
              </CardHeader>
              <CardContent>
                {blocks.length === 0 ? (
                  <div className="py-14 text-center">
                    <Plus className="mx-auto mb-4 h-10 w-10 text-slate-300" aria-hidden="true" />
                    <h2 className="font-medium text-slate-900">Nenhum bloco adicionado</h2>
                    <p className="mt-1 text-sm text-slate-600">
                      {readOnly
                        ? 'Esta aula ainda não tem blocos. Clique em Editar para montar a sequência.'
                        : 'Use o painel ao lado para montar a sequência pedagógica'}
                    </p>
                  </div>
                ) : (
                  <div className="space-y-4">
                    {blocks.map((block, index) => (
                      <DraggableBlock
                        key={block.id}
                        block={block}
                        index={index}
                        total={blocks.length}
                        readOnly={readOnly}
                        onMove={flow.moveBlock}
                        onConfigure={setSelected}
                        onToggle={flow.toggleBlock}
                        onDelete={() => setPendingDelete(block)}
                      />
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>
          </div>

          {save.error && <p role="alert" className="mt-4 text-sm font-medium text-red-700">{save.error}</p>}

          {readOnly ? (
            <div className="mt-8 flex items-center justify-between">
              <Button variant="outline" asChild><Link href={lessonLinks.info(lessonId, mode)}><ArrowLeft />Anterior</Link></Button>
              <Button asChild><Link href={lessonLinks.review(lessonId, mode)}>Próximo<ArrowRight /></Link></Button>
            </div>
          ) : (
            <div className="mt-8 flex flex-wrap items-center justify-between gap-3">
              <div className="flex gap-3">
                {creating && <Button variant="ghost" onClick={cancelCreation}>Cancelar</Button>}
                <Button variant="outline" asChild><Link href={lessonLinks.info(lessonId, mode)}><ArrowLeft />Anterior</Link></Button>
              </div>
              <div className="flex flex-wrap items-center justify-end gap-3">
                {pending > 0 && (
                  <p className="text-sm font-medium text-amber-700">
                    {pending} bloco{pending === 1 ? '' : 's'} com pendências (você ainda pode revisar)
                  </p>
                )}
                {creating && (
                  <Button variant="outline" onClick={save.save} disabled={save.saving}>
                    {save.saving ? 'Criando...' : 'Criar Aula'}
                  </Button>
                )}
                <Button onClick={() => router.push(lessonLinks.review(lessonId, mode))}>Próximo<ArrowRight /></Button>
              </div>
            </div>
          )}
        </main>

        <BlockConfigModal
          block={selected}
          isOpen={!!selected}
          onClose={() => setSelected(null)}
          onSave={(updated) => flow.updateBlock(updated)}
          allBlocks={blocks}
          courseId={state.courseId}
          onBeforeDiscordConnect={flow.persistForResume}
        />

        {state.courseId && (
          <DiscordRequirementDialog
            open={discordGateOpen}
            courseId={state.courseId}
            resumeKey={resumeKey}
            onBeforeConnect={flow.persistForResume}
            onReady={() => { setDiscordGateOpen(false); flow.addBlock('interaction'); }}
            onClose={() => setDiscordGateOpen(false)}
          />
        )}

        <AlertDialog open={!!pendingDelete} onOpenChange={(open) => { if (!open) setPendingDelete(null); }}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Remover bloco?</AlertDialogTitle>
              <ModalIllustration name="removerBlocos" />
              <AlertDialogDescription>
                O bloco &quot;{pendingDelete?.title}&quot; sai da sequência da aula.
                {creating ? ' Nada é gravado até você criar a aula.' : ' A remoção só vale quando você salvar; cancelar a edição desfaz.'}
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Voltar</AlertDialogCancel>
              <AlertDialogAction
                className="bg-red-600 text-white hover:bg-red-700"
                onClick={() => { if (pendingDelete) flow.removeBlock(pendingDelete.id); setPendingDelete(null); }}
              >
                Remover
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>

        <ProgressLossDialog conflict={save.conflict} onConfirm={save.confirmConflict} onCancel={save.dismissConflict} />
      </div>
    </DndProvider>
  );
}

export default function ConfigureFlow() {
  return (
    <Suspense fallback={null}>
      <ConfigureFlowInner />
    </Suspense>
  );
}
