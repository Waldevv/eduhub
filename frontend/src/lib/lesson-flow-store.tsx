'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  ApiError,
  blocksApi,
  coursesApi,
  unitsApi,
  type ApiBlock,
  type StructureBlockPayload,
  type StructureResult,
} from '@/lib/api';
import { blockTypes } from '@/lib/block-types';
import type { Block, BlockType } from '@/types/lesson';

export interface FlowInfo {
  title: string;
  description: string;
  pedagogicalGuidance: string;
}

interface Snapshot {
  info: FlowInfo;
  blocks: Block[];
}

interface FlowState extends Snapshot {
  /** null enquanto a aula está sendo criada */
  lessonId: string | null;
  courseId: string;
  courseName: string;
  isPublished: boolean;
  loaded: boolean;
  original: Snapshot | null;
}

export interface ProgressConflict {
  students: number;
  blocks: { id: string; title: string; students: number }[];
}

export interface SaveOutcome {
  lessonId: string;
  title: string;
  wasPublished: boolean;
  newBlockTypes: string[];
}

const emptyInfo: FlowInfo = { title: '', description: '', pedagogicalGuidance: '' };

const emptyState: FlowState = {
  lessonId: null,
  courseId: '',
  courseName: '',
  isPublished: false,
  loaded: false,
  info: emptyInfo,
  blocks: [],
  original: null,
};

export function apiBlockToBlock(b: ApiBlock): Block {
  return {
    id: b.id,
    type: b.block_type as BlockType,
    title: b.title,
    enabled: b.status !== 'disabled',
    required: b.is_required,
    order: b.sequence_order,
    config: (b.config_json ?? undefined) as Block['config'],
  };
}

const toPayload = (b: Block): StructureBlockPayload => ({
  id: b.id,
  title: b.title,
  block_type: b.type,
  is_required: !!b.required,
  enabled: b.enabled,
  config_json: (b.config ?? {}) as Record<string, unknown>,
});

const clone = <T,>(value: T): T => JSON.parse(JSON.stringify(value)) as T;
const reorder = (blocks: Block[]) => blocks.map((b, order) => ({ ...b, order }));

interface FlowApi {
  state: FlowState;
  dirty: boolean;
  /** false até o estado guardado antes de ir ao Discord ser (ou não) recuperado. */
  ready: boolean;
  loading: boolean;
  loadError: string | null;
  /** Carrega uma aula existente (ignora se já está carregada). */
  loadLesson: (lessonId: string) => Promise<void>;
  /** Começa uma aula nova para o curso (mantém o que já foi digitado se for o mesmo curso). */
  startNew: (courseId: string, courseName?: string, reset?: boolean) => void;
  /** Troca o curso de uma aula nova sem perder o que já foi digitado. */
  setCourse: (courseId: string, courseName?: string) => void;
  setInfo: (patch: Partial<FlowInfo>) => void;
  addBlock: (type: BlockType) => void;
  updateBlock: (block: Block) => void;
  toggleBlock: (id: string, enabled: boolean) => void;
  removeBlock: (id: string) => void;
  moveBlock: (from: number, to: number) => void;
  /** Descarta as alterações (volta ao que foi carregado) e, na criação, limpa tudo. */
  discard: () => void;
  /** Guarda o estado no navegador antes de sair para autorizar o Discord; ele volta sozinho ao reabrir o fluxo. */
  persistForResume: () => void;
  /** Grava tudo. Lança ProgressConflictError se remover blocos com progresso sem `force`. */
  save: (options?: { force?: boolean }) => Promise<SaveOutcome>;
}

export class ProgressConflictError extends Error {
  conflict: ProgressConflict;
  constructor(conflict: ProgressConflict) {
    super('Há estudantes com progresso nos blocos removidos');
    this.conflict = conflict;
  }
}

const FlowContext = createContext<FlowApi | null>(null);

const RESUME_KEY = 'eduhub_lesson_flow_resume';
const RESUME_MAX_AGE_MS = 15 * 60 * 1000;

export function LessonFlowProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<FlowState>(emptyState);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const stateRef = useRef(state);
  stateRef.current = state;
  const loadingFor = useRef<string | null>(null);

  // volta da autorização do Discord: recupera o que estava sendo montado (vale por alguns minutos)
  useEffect(() => {
    try {
      const raw = sessionStorage.getItem(RESUME_KEY);
      if (raw) {
        sessionStorage.removeItem(RESUME_KEY);
        const saved = JSON.parse(raw) as { at: number; state: FlowState };
        if (Date.now() - saved.at <= RESUME_MAX_AGE_MS && saved.state?.loaded) {
          stateRef.current = saved.state;
          setState(saved.state);
        }
      }
    } catch {
      /* sem armazenamento: o fluxo recomeça do zero */
    }
    setReady(true);
  }, []);

  const update = useCallback((fn: (current: FlowState) => FlowState) => {
    setState((current) => {
      const next = fn(current);
      stateRef.current = next;
      return next;
    });
  }, []);

  const loadLesson = useCallback(async (lessonId: string) => {
    const current = stateRef.current;
    if (current.loaded && current.lessonId === lessonId) return;
    if (loadingFor.current === lessonId) return;
    loadingFor.current = lessonId;
    setLoading(true);
    setLoadError(null);
    try {
      const [unit, blocks] = await Promise.all([unitsApi.get(lessonId), blocksApi.listByUnit(lessonId)]);
      let courseName = '';
      try {
        courseName = (await coursesApi.get(unit.course_id)).title;
      } catch {
        /* o nome só enfeita a tela */
      }
      const info: FlowInfo = {
        title: unit.title,
        description: unit.description ?? '',
        pedagogicalGuidance: unit.pedagogical_guidance ?? '',
      };
      const mapped = reorder(blocks.map(apiBlockToBlock));
      update(() => ({
        lessonId,
        courseId: unit.course_id,
        courseName,
        isPublished: unit.is_published,
        loaded: true,
        info,
        blocks: mapped,
        original: clone({ info, blocks: mapped }),
      }));
    } catch {
      setLoadError('Não foi possível carregar a aula.');
    } finally {
      loadingFor.current = null;
      setLoading(false);
    }
  }, [update]);

  const startNew = useCallback((courseId: string, courseName = '', reset = false) => {
    const current = stateRef.current;
    // voltar para a etapa 1 não pode apagar o que já foi montado (a menos que seja uma criação nova)
    if (!reset && current.loaded && current.lessonId === null && (!courseId || current.courseId === courseId)) return;
    update(() => ({ ...emptyState, courseId, courseName, loaded: true }));
  }, [update]);

  const setCourse = useCallback((courseId: string, courseName = '') => {
    update((s) => (s.lessonId === null ? { ...s, courseId, courseName } : s));
  }, [update]);

  const setInfo = useCallback((patch: Partial<FlowInfo>) => {
    update((s) => ({ ...s, info: { ...s.info, ...patch } }));
  }, [update]);

  const addBlock = useCallback((type: BlockType) => {
    update((s) => ({
      ...s,
      blocks: reorder([
        ...s.blocks,
        {
          id: `tmp-${crypto.randomUUID()}`,
          type,
          title: `Novo bloco de ${blockTypes[type].label.toLowerCase()}`,
          enabled: true,
          required: true,
          order: s.blocks.length,
        },
      ]),
    }));
  }, [update]);

  const updateBlock = useCallback((block: Block) => {
    update((s) => ({ ...s, blocks: s.blocks.map((b) => (b.id === block.id ? { ...block, order: b.order } : b)) }));
  }, [update]);

  const toggleBlock = useCallback((id: string, enabled: boolean) => {
    update((s) => ({ ...s, blocks: s.blocks.map((b) => (b.id === id ? { ...b, enabled } : b)) }));
  }, [update]);

  const removeBlock = useCallback((id: string) => {
    update((s) => ({ ...s, blocks: reorder(s.blocks.filter((b) => b.id !== id)) }));
  }, [update]);

  const moveBlock = useCallback((from: number, to: number) => {
    update((s) => {
      if (from === to || from < 0 || to < 0 || from >= s.blocks.length || to >= s.blocks.length) return s;
      const next = [...s.blocks];
      const [item] = next.splice(from, 1);
      next.splice(to, 0, item);
      return { ...s, blocks: reorder(next) };
    });
  }, [update]);

  const discard = useCallback(() => {
    update((s) => {
      if (s.lessonId === null || !s.original) return { ...emptyState };
      return { ...s, info: clone(s.original.info), blocks: clone(s.original.blocks) };
    });
  }, [update]);

  const persistForResume = useCallback(() => {
    try {
      sessionStorage.setItem(RESUME_KEY, JSON.stringify({ at: Date.now(), state: stateRef.current }));
    } catch {
      /* sem armazenamento disponível */
    }
  }, []);

  const save = useCallback(async (options?: { force?: boolean }): Promise<SaveOutcome> => {
    const s = stateRef.current;
    const originalIds = new Set((s.original?.blocks ?? []).map((b) => b.id));
    const newBlockTypes = [...new Set(
      s.blocks.filter((b) => !originalIds.has(b.id) && (b.type === 'content' || b.type === 'activity')).map((b) => b.type),
    )];

    try {
      let result: StructureResult;
      if (s.lessonId === null) {
        result = await unitsApi.createWithStructure({
          course_id: s.courseId,
          title: s.info.title.trim(),
          description: s.info.description.trim() || null,
          pedagogical_guidance: s.info.pedagogicalGuidance.trim() || null,
          blocks: s.blocks.map(toPayload),
        });
      } else {
        result = await unitsApi.saveStructure(s.lessonId, {
          title: s.info.title.trim(),
          description: s.info.description.trim() || null,
          pedagogical_guidance: s.info.pedagogicalGuidance.trim() || null,
          blocks: s.blocks.map(toPayload),
          force: options?.force,
        });
      }

      const savedBlocks = reorder(result.blocks.map(apiBlockToBlock));
      const info: FlowInfo = {
        title: result.unit.title,
        description: result.unit.description ?? '',
        pedagogicalGuidance: result.unit.pedagogical_guidance ?? '',
      };
      update((current) => ({
        ...current,
        lessonId: result.unit.id,
        isPublished: result.unit.is_published,
        info,
        blocks: savedBlocks,
        original: clone({ info, blocks: savedBlocks }),
      }));
      return {
        lessonId: result.unit.id,
        title: result.unit.title,
        wasPublished: result.unit.is_published,
        newBlockTypes: s.lessonId === null ? [] : newBlockTypes,
      };
    } catch (err) {
      if (err instanceof ApiError && err.code === 'blocks_with_progress') {
        throw new ProgressConflictError({
          students: Number(err.data?.students ?? 0),
          blocks: (err.data?.blocks as ProgressConflict['blocks']) ?? [],
        });
      }
      throw err;
    }
  }, [update]);

  const dirty = useMemo(() => {
    if (!state.loaded) return false;
    if (state.lessonId === null) return state.info.title.trim() !== '' || state.blocks.length > 0;
    if (!state.original) return false;
    return JSON.stringify({ info: state.info, blocks: state.blocks }) !== JSON.stringify(state.original);
  }, [state]);

  const value = useMemo<FlowApi>(
    () => ({ state, dirty, ready, loading, loadError, loadLesson, startNew, setCourse, setInfo, addBlock, updateBlock, toggleBlock, removeBlock, moveBlock, discard, persistForResume, save }),
    [state, dirty, ready, loading, loadError, loadLesson, startNew, setCourse, setInfo, addBlock, updateBlock, toggleBlock, removeBlock, moveBlock, discard, persistForResume, save],
  );

  return <FlowContext.Provider value={value}>{children}</FlowContext.Provider>;
}

export function useLessonFlow(): FlowApi {
  const ctx = useContext(FlowContext);
  if (!ctx) throw new Error('useLessonFlow precisa estar dentro de LessonFlowProvider');
  return ctx;
}
