'use client';

import { Suspense, useEffect, useState, useCallback, useRef } from 'react';
import Link from 'next/link';
import { useParams, usePathname, useRouter, useSearchParams } from 'next/navigation';
import {
  studentApi, StudentUnitDetail, StudentBlock, StudentCourseDetail,
  StudentBlockQuizQuestion, QuizSubmitResult,
} from '@/lib/api';
import { Card } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Progress } from '@/components/ui/progress';
import {
  ArrowLeft, ArrowRight, CheckCircle2, Info, Lock, ListTree,
  FileText, CheckSquare, MessageSquare, Target, Calculator, ClipboardList,
  Loader2, ExternalLink, Trophy, XCircle, RefreshCw, AlertCircle,
  Download, Upload, Clock, UserX,
} from 'lucide-react';
import { uploadFile } from '@/lib/supabase';
import { useAuth } from '@/contexts/AuthContext';
import { ApiError } from '@/lib/api';
import { blockTypes } from '@/lib/block-types';
import { resultStyle, resultTone } from '@/lib/quiz-result';
import { startDiscordLink } from '@/lib/discord-link';
import { CourseOutline } from '@/modules/student/components/CourseOutline';

import { formatNumber } from '@/lib/format-number';
import { evaluationScoreText, evaluationWaitingText } from '@/lib/evaluation-display';
import { notify } from '@/lib/notify';
type BType = 'content' | 'activity' | 'exam' | 'interaction' | 'consolidation' | 'evaluation';

function blockStyle(type: string) {
  const meta = blockTypes[type as BType];
  if (!meta) {
    return {
      bg: 'bg-slate-50', text: 'text-slate-900', icon: 'text-slate-600',
      badge: 'bg-slate-100 text-slate-700', border: 'border-slate-200', Icon: FileText,
    };
  }
  return {
    bg: meta.tile, text: 'text-slate-900', icon: meta.text,
    badge: meta.style, border: meta.card.split(' ')[1], Icon: meta.icon as React.ElementType,
  };
}

const BLOCK_LABELS: Record<string, string> = Object.fromEntries(
  Object.entries(blockTypes).map(([type, meta]) => [type, meta.label]),
);

function cfg(block: StudentBlock): Record<string, unknown> {
  return (block.config_json as Record<string, unknown>) ?? {};
}

function getLinkEmbed(url: string): { type: 'youtube' | 'drive'; src: string } | null {
  if (url.includes('youtube.com') || url.includes('youtu.be')) {
    if (url.includes('youtube.com/embed/')) return { type: 'youtube', src: url };
    const short = url.match(/youtu\.be\/([a-zA-Z0-9_-]+)/);
    if (short) return { type: 'youtube', src: `https://www.youtube.com/embed/${short[1]}` };
    const watch = url.match(/[?&]v=([a-zA-Z0-9_-]+)/);
    if (watch) return { type: 'youtube', src: `https://www.youtube.com/embed/${watch[1]}` };
  }
  if (url.includes('drive.google.com')) {
    const fileId = url.match(/\/file\/d\/([a-zA-Z0-9_-]+)/)?.[1]
      ?? url.match(/[?&]id=([a-zA-Z0-9_-]+)/)?.[1]
      ?? '';
    if (fileId) return { type: 'drive', src: `https://drive.google.com/file/d/${fileId}/preview` };
  }
  return null;
}

function LinkEmbed({ url }: { url: string }) {
  const embed = getLinkEmbed(url);
  if (!embed) return null;
  if (embed.type === 'youtube') {
    return (
      <div className="aspect-video rounded-xl overflow-hidden bg-black">
        <iframe src={embed.src} className="w-full h-full" allowFullScreen
          allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture" />
      </div>
    );
  }
  return (
    <div className="aspect-video overflow-hidden rounded-xl border border-slate-200 bg-slate-50">
      <iframe src={embed.src} className="h-full w-full" allowFullScreen title="Visualizador" />
    </div>
  );
}

function linkButtonLabel(url: string): string {
  if (url.includes('youtube.com') || url.includes('youtu.be')) return 'Abrir no YouTube';
  if (url.includes('drive.google.com')) return 'Abrir no Google Drive';
  return 'Acessar link externo';
}

/** Link discreto para abrir o material fora do site (ex.: Abrir no YouTube). */
function ExternalLinkText({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer"
      className="inline-flex items-center gap-1.5 text-sm text-zinc-600 transition-colors hover:text-primary">
      {children}<ExternalLink className="h-4 w-4" aria-hidden="true" />
    </a>
  );
}

/** Link discreto de download, com a mesma altura do link "Abrir no YouTube" (mantém os blocos com a mesma altura). */
function DownloadLinkText({ href }: { href: string }) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer"
      className="inline-flex items-center gap-1.5 text-sm text-zinc-600 transition-colors hover:text-primary">
      Baixar material<Download className="h-4 w-4" aria-hidden="true" />
    </a>
  );
}

function ContentRenderer({ block, onComplete }: { block: StudentBlock; onComplete: () => void }) {
  const c = cfg(block);
  const contentType = (c.contentType as string) || 'text';
  const bodyText = c.text as string | undefined;
  const videoUrl = c.videoUrl as string | undefined;
  const fileUrl = c.fileUrl as string | undefined;
  const externalUrl = c.externalUrl as string | undefined;

  const [completing, setCompleting] = useState(false);
  const [done, setDone] = useState(block.student_status === 'completed');

  const isPdf = !!fileUrl && fileUrl.toLowerCase().includes('.pdf');
  const videoEmbed = videoUrl ? getLinkEmbed(videoUrl) : null;

  const handleComplete = async () => {
    if (done) return;
    setCompleting(true);
    try { await studentApi.completeBlock(block.id); setDone(true); onComplete(); }
    finally { setCompleting(false); }
  };

  const hasBottomLink =
    (contentType === 'file' && !!fileUrl) ||
    (contentType === 'external' && !!externalUrl) ||
    (contentType === 'video' && !!videoUrl && videoEmbed?.type !== 'youtube');
  const showBottomActions = hasBottomLink;

  return (
    <div className="space-y-4">
      {contentType === 'text' && bodyText && (
        <div className="prose prose-sm max-w-none text-slate-700 leading-relaxed whitespace-pre-wrap bg-slate-50 rounded-xl p-4 border border-slate-100">
          {bodyText}
        </div>
      )}
      {contentType === 'text' && !bodyText && (
        <p className="text-sm text-slate-500 italic bg-slate-50 rounded-xl p-4 border border-slate-100">
          Seu professor não adicionou texto a este bloco ainda.
        </p>
      )}

      {contentType === 'video' && videoUrl && <LinkEmbed url={videoUrl} />}
      {contentType === 'video' && !videoUrl && (
        <p className="text-sm text-slate-500 italic bg-blue-50 rounded-xl p-4 border border-blue-100">
          Seu professor disponibilizou um vídeo nesta aula. O link ainda não foi configurado.
        </p>
      )}

      {contentType === 'file' && fileUrl && (
        isPdf ? (
          // PDF: o visualizador é o conteúdo, em 16:9 como o vídeo (sem caixa de aviso por cima)
          <div className="aspect-video overflow-hidden rounded-xl border border-slate-200 bg-slate-50">
            <iframe src={`https://docs.google.com/viewer?embedded=true&url=${encodeURIComponent(fileUrl)}`}
              className="h-full w-full" title="Visualizador de PDF" />
          </div>
        ) : (
          <p className="text-sm text-slate-600 bg-blue-50 rounded-xl p-3 border border-blue-100">
            <FileText className="w-4 h-4 inline mr-1.5 text-blue-500" />
            Seu professor disponibilizou este documento como material de apoio para a aula.
          </p>
        )
      )}
      {contentType === 'file' && !fileUrl && (
        <p className="text-sm text-slate-500 italic bg-blue-50 rounded-xl p-4 border border-blue-100">
          Seu professor disponibilizou um arquivo para download nesta aula.
        </p>
      )}

      {contentType === 'external' && !externalUrl && (
        <p className="text-sm text-slate-500 italic bg-blue-50 rounded-xl p-4 border border-blue-100">
          Seu professor compartilhou um link externo nesta aula.
        </p>
      )}
      {contentType === 'external' && externalUrl && <LinkEmbed url={externalUrl} />}

      {showBottomActions && (
        <div className="flex items-center justify-end gap-2 pt-1">
          {/* no PDF o visualizador ocupa o lugar do aviso; a autoria vai na mesma linha do link, sem aumentar a altura */}
          {contentType === 'file' && fileUrl && isPdf && (
            <span className="mr-auto inline-flex items-center gap-1.5 text-sm text-zinc-500">
              <FileText className="h-4 w-4" aria-hidden="true" />Material de apoio do professor
            </span>
          )}
          {contentType === 'file' && fileUrl && <DownloadLinkText href={fileUrl} />}
          {contentType === 'external' && externalUrl && (
            <ExternalLinkText href={externalUrl}>{linkButtonLabel(externalUrl)}</ExternalLinkText>
          )}
          {contentType === 'video' && videoUrl && videoEmbed?.type !== 'youtube' && (
            <ExternalLinkText href={videoUrl}>{linkButtonLabel(videoUrl)}</ExternalLinkText>
          )}
        </div>
      )}
    </div>
  );
}

function ExamBlockRenderer({ block, onComplete }: { block: StudentBlock; onComplete: () => void }) {
  const { courseId, lessonId } = useParams<{ courseId: string; lessonId: string }>();
  const activity = block.activity;
  const isCompleted = block.student_status === 'completed';

  if (!activity) {
    return (
      <p className="text-sm text-slate-500 italic bg-red-50 rounded-xl p-4 border border-red-100">
        Este exame ainda não foi configurado pelo professor.
      </p>
    );
  }

  if (activity.activity_type === 'assignment') {
    return <AssignmentRenderer block={block} onComplete={onComplete} />;
  }

  const quiz = activity.quiz;
  if (!quiz) {
    return (
      <p className="text-sm text-slate-500 italic bg-red-50 rounded-xl p-4 border border-red-100">
        Este exame ainda não foi configurado pelo professor.
      </p>
    );
  }

  return (
    <div className="space-y-4">
      <div className="bg-red-50 border border-red-100 rounded-xl p-4 space-y-3">
        <p className="font-semibold text-red-900 text-sm">{quiz.title}</p>
        <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-red-700">
          <span>{quiz.questions.length} questão{quiz.questions.length !== 1 ? 'ões' : ''}</span>
          {activity.time_limit_minutes && (
            <span className="flex items-center gap-1">
              <Clock className="w-3 h-3" />{activity.time_limit_minutes} minutos
            </span>
          )}
          {activity.passing_score != null && (
            <span>Mínimo para aprovação: {activity.passing_score}%</span>
          )}
          {activity.max_attempts != null && activity.max_attempts < 9999 && (
            <span>Máx. tentativas: {activity.max_attempts}</span>
          )}
        </div>
        {activity.description && (
          <p className="text-xs text-red-700 leading-relaxed">{activity.description}</p>
        )}
      </div>

      {block.attempts_done > 0 && (
        <div className={`flex items-center gap-3 rounded-xl p-3 border text-sm ${block.latest_passed ? 'bg-green-50 border-green-200 text-green-700' : 'bg-slate-50 border-slate-200 text-slate-600'}`}>
          {block.latest_passed
            ? <CheckCircle2 className="w-4 h-4 flex-shrink-0 text-green-500" />
            : <XCircle className="w-4 h-4 flex-shrink-0 text-slate-500" />}
          <span>
            Tentativa {block.attempts_done}: {formatNumber(block.latest_score)} pts
            {block.latest_passed !== null && ` — ${block.latest_passed ? 'Aprovado' : 'Não aprovado'}`}
          </span>
        </div>
      )}

      {isCompleted && !(activity.max_attempts != null && block.attempts_done < activity.max_attempts) ? (
        <div className="flex items-center gap-2 text-green-600 text-sm font-medium">
          <CheckCircle2 className="w-4 h-4" />Exame concluído
        </div>
      ) : (
        <Link href={`/student/courses/${courseId}/lessons/${lessonId}/exam/${block.id}`}>
          <Button className="w-full bg-red-600 hover:bg-red-700">
            <ClipboardList className="w-4 h-4 mr-2" />
            {block.attempts_done > 0 ? 'Tentar novamente' : 'Iniciar Exame'}
          </Button>
        </Link>
      )}
    </div>
  );
}

function AssignmentRenderer({ block, onComplete }: { block: StudentBlock; onComplete: () => void }) {
  const c = cfg(block);
  const submissionType = (c.submissionType as string) || 'file_upload';
  const description = c.description as string | undefined;
  const materialType = c.materialType as string | undefined;
  const materialUrl = c.materialUrl as string | undefined;

  const [textContent, setTextContent] = useState('');
  const [linkUrl, setLinkUrl] = useState('');
  const [fileName, setFileName] = useState('');
  const [fileUrl, setFileUrl] = useState('');
  const [uploading, setUploading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(block.student_status === 'completed');
  const fileRef = useRef<HTMLInputElement>(null);

  const isMaterialPdf = !!materialUrl && materialUrl.toLowerCase().includes('.pdf');
  const isExam = block.block_type === 'exam';

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true); setError(null);
    try { const url = await uploadFile(file); setFileUrl(url); setFileName(file.name); }
    catch (err) { setError(err instanceof Error ? err.message : 'Erro ao fazer upload'); }
    finally { setUploading(false); }
  };

  const canSubmit = submissionType === 'file_upload' ? !!fileUrl
    : submissionType === 'text' ? !!textContent.trim()
    : submissionType === 'link' ? !!linkUrl.trim()
    : !!fileUrl && !!textContent.trim();

  const handleSubmit = async () => {
    setSubmitting(true); setError(null);
    try {
      await studentApi.submitAssignment(block.id, {
        submission_type: submissionType,
        file_url: fileUrl || undefined,
        text_content: textContent || undefined,
        link_url: linkUrl || undefined,
      });
      setDone(true); onComplete();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao enviar entrega');
    } finally { setSubmitting(false); }
  };

  return (
    <div className="space-y-4">
      {description && (
        <div className="bg-slate-50 rounded-xl p-4 text-sm text-slate-700 whitespace-pre-wrap border border-slate-100">
          {description}
        </div>
      )}

      {materialType === 'file' && materialUrl && isMaterialPdf && (
        <div className="rounded-xl overflow-hidden border border-slate-200 bg-slate-50">
          <iframe src={`https://docs.google.com/viewer?embedded=true&url=${encodeURIComponent(materialUrl)}`}
            className="w-full" style={{ height: 360 }} title="Material de apoio" />
        </div>
      )}
      {materialType === 'link' && materialUrl && (
        <div className="space-y-2">
          <LinkEmbed url={materialUrl} />
          {!getLinkEmbed(materialUrl) && (
            <a
              href={materialUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center gap-3 bg-green-50 border border-green-200 rounded-xl p-4 hover:bg-green-100 transition-colors group"
            >
              <div className="w-9 h-9 rounded-lg bg-green-200 flex items-center justify-center flex-shrink-0">
                <ExternalLink className="w-4 h-4 text-green-700" />
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold text-green-800">Material de Apoio</p>
                <p className="text-xs text-green-600 truncate mt-0.5">{materialUrl}</p>
              </div>
              <ExternalLink className="w-4 h-4 text-green-400 group-hover:text-green-600 flex-shrink-0" />
            </a>
          )}
        </div>
      )}

      {done ? (
        <div className="flex items-center gap-3 bg-green-50 border border-green-200 rounded-xl p-4">
          <CheckCircle2 className="w-5 h-5 text-green-600 flex-shrink-0" />
          <div>
            <p className="font-semibold text-green-700 text-sm">Entrega realizada!</p>
            <p className="text-green-500 text-xs mt-0.5">Tentativa {block.attempts_done + 1}</p>
          </div>
        </div>
      ) : (
        <div className="border-t border-slate-100 pt-4 space-y-3">
          <p className="text-xs font-semibold text-slate-500 uppercase tracking-wide">Sua entrega</p>
          {(submissionType === 'file_upload' || submissionType === 'file_text') && (
            <div>
              <input ref={fileRef} type="file" className="hidden" onChange={handleFileUpload} />
              {fileUrl ? (
                <div className="flex items-center gap-2 bg-green-50 border border-green-200 rounded-lg px-3 py-2 text-sm">
                  <CheckCircle2 className="w-4 h-4 text-green-600" />
                  <span className="text-green-700 font-medium truncate">{fileName}</span>
                  <button onClick={() => { setFileUrl(''); setFileName(''); }}
                    className="ml-auto text-xs text-red-500 hover:underline flex-shrink-0">
                    Remover
                  </button>
                </div>
              ) : (
                <button onClick={() => fileRef.current?.click()} disabled={uploading}
                  className="w-full border-2 border-dashed border-slate-200 rounded-xl p-4 text-center hover:border-primary-soft-border hover:bg-primary-soft/50 transition-colors disabled:opacity-50">
                  {uploading
                    ? <p className="text-sm text-primary"><Loader2 className="w-4 h-4 animate-spin inline mr-2" />Enviando...</p>
                    : <><Upload className="w-5 h-5 mx-auto mb-1 text-slate-500" /><p className="text-sm text-slate-600">Clique para selecionar um arquivo</p></>}
                </button>
              )}
            </div>
          )}
          {(submissionType === 'text' || submissionType === 'file_text') && (
            <textarea rows={4} placeholder="Escreva sua resposta..." value={textContent}
              onChange={e => setTextContent(e.target.value)}
              className="w-full border border-slate-200 rounded-xl px-3 py-2.5 text-sm resize-none focus:outline-none focus:ring-2 focus:ring-primary" />
          )}
          {submissionType === 'link' && (
            <input type="url" placeholder="https://..." value={linkUrl}
              onChange={e => setLinkUrl(e.target.value)}
              className="w-full border border-slate-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-primary" />
          )}
        </div>
      )}

      {error && <div className="flex items-center gap-2 text-red-600 text-sm"><AlertCircle className="w-4 h-4" />{error}</div>}

      <div className="flex items-center justify-end gap-2 pt-1">
        {materialType === 'file' && materialUrl && (
          <Button size="sm" variant="outline"
            className={isExam ? 'border-red-200 text-red-700 hover:bg-red-50' : 'border-green-200 text-green-700 hover:bg-green-50'}
            asChild>
            <a href={materialUrl} target="_blank" rel="noopener noreferrer">
              <Download className="w-4 h-4 mr-2" />Baixar material
            </a>
          </Button>
        )}
        {materialType === 'link' && materialUrl && (
          <Button size="sm" variant="outline"
            className={isExam ? 'border-red-200 text-red-700 hover:bg-red-50' : 'border-green-200 text-green-700 hover:bg-green-50'}
            asChild>
            <a href={materialUrl} target="_blank" rel="noopener noreferrer">
              <ExternalLink className="w-4 h-4 mr-2" />Acessar material
            </a>
          </Button>
        )}
        <Button size="sm"
          className={`${isExam ? 'bg-red-600 hover:bg-red-700' : 'bg-success hover:bg-success/90'} ${done ? 'opacity-50 cursor-not-allowed' : ''}`}
          disabled={(!canSubmit && !done) || submitting || done}
          onClick={!done ? handleSubmit : undefined}>
          {submitting ? <><Loader2 className="w-4 h-4 animate-spin mr-2" />Enviando...</> : <><Upload className="w-4 h-4 mr-2" />{done ? 'Entregue' : 'Entregar'}</>}
        </Button>
      </div>
    </div>
  );
}

function ActivityRenderer({ block, onComplete }: { block: StudentBlock; onComplete: () => void }) {
  const { courseId, lessonId } = useParams<{ courseId: string; lessonId: string }>();
  const c = cfg(block);
  const activityType = (c.activityType as string) || 'quiz';
  const [completing, setCompleting] = useState(false);
  const [done, setDone] = useState(block.student_status === 'completed');

  if (activityType === 'quiz') {
    const activity = block.activity;
    const quiz = activity?.quiz;
    const isCompleted = block.student_status === 'completed';
    if (!activity || !quiz) {
      return <p className="text-sm text-slate-500 italic bg-green-50 rounded-xl p-4 border border-green-100">Atividade não configurada pelo professor.</p>;
    }
    return (
      <div className="space-y-4">
        <div className="bg-green-50 border border-green-100 rounded-xl p-4 space-y-2">
          <p className="font-semibold text-green-900 text-sm">{quiz.title}</p>
          <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-green-700">
            <span>{quiz.questions.length} questão{quiz.questions.length !== 1 ? 'ões' : ''}</span>
            {activity.time_limit_minutes && <span className="flex items-center gap-1"><Clock className="w-3 h-3" />{activity.time_limit_minutes} minutos</span>}
            {activity.passing_score != null && <span>Mínimo: {activity.passing_score}%</span>}
            {activity.max_attempts != null && activity.max_attempts < 9999 && <span>Máx. tentativas: {activity.max_attempts}</span>}
          </div>
          {activity.description && <p className="text-xs text-green-700 leading-relaxed">{activity.description}</p>}
        </div>
        {block.attempts_done > 0 && (
          <div className={`flex items-center gap-3 rounded-xl p-3 border text-sm ${block.latest_passed ? 'bg-green-50 border-green-200 text-green-700' : 'bg-slate-50 border-slate-200 text-slate-600'}`}>
            {block.latest_passed ? <CheckCircle2 className="w-4 h-4 flex-shrink-0 text-green-500" /> : <XCircle className="w-4 h-4 flex-shrink-0 text-slate-500" />}
            <span>Tentativa {block.attempts_done}: {formatNumber(block.latest_score)} pts{block.latest_passed !== null ? ` — ${block.latest_passed ? 'Aprovado' : 'Não aprovado'}` : ''}</span>
          </div>
        )}
        {isCompleted && !(activity.max_attempts != null && block.attempts_done < activity.max_attempts) ? (
          <div className="flex items-center gap-2 text-green-600 text-sm font-medium">
            <CheckCircle2 className="w-4 h-4" />Atividade concluída
          </div>
        ) : (
          <Link href={`/student/courses/${courseId}/lessons/${lessonId}/exam/${block.id}`}>
            <Button className="w-full bg-success hover:bg-success/90">
              <CheckSquare className="w-4 h-4 mr-2" />
              {block.attempts_done > 0 ? 'Tentar novamente' : 'Iniciar Atividade'}
            </Button>
          </Link>
        )}
      </div>
    );
  }
  if (activityType === 'assignment') return <AssignmentRenderer block={block} onComplete={onComplete} />;

  const externalUrl = c.externalUrl as string | undefined;
  const handleComplete = async () => {
    setCompleting(true);
    try { await studentApi.completeBlock(block.id); setDone(true); onComplete(); }
    finally { setCompleting(false); }
  };

  return (
    <div className="space-y-4">
      {externalUrl && <LinkEmbed url={externalUrl} />}
      <div className="flex items-center justify-end gap-2 pt-1">
        {externalUrl && (
          <ExternalLinkText href={externalUrl}>{linkButtonLabel(externalUrl)}</ExternalLinkText>
        )}
      </div>
    </div>
  );
}

function InteractionRenderer({ block, unitId, onRefresh }: { block: StudentBlock; unitId: string; onRefresh: () => void }) {
  const inter = block.interaction;
  const done = block.student_status === 'completed';
  const [checking, setChecking] = useState(false);
  const { user } = useAuth();
  const { courseId } = useParams<{ courseId: string }>();
  const needsDiscord = !done && !!user && !user.discord_id;
  const [membership, setMembership] = useState<{ inServer: boolean; reason?: string; invite_url?: string | null } | null>(null);

  useEffect(() => {
    if (done || !user?.discord_id) return;
    const check = () => studentApi.checkDiscordMembership(courseId).then(setMembership).catch(() => {});
    check();
    const onVisible = () => { if (!document.hidden) check(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [done, user?.discord_id, courseId]);

  const needsServer = !done && !needsDiscord && !!membership && !membership.inServer && membership.reason !== 'no_server';

  const handleCheck = async () => {
    setChecking(true);
    try {
      await studentApi.syncDiscord(unitId);
      await onRefresh();
    } finally { setChecking(false); }
  };

  return (
    <div className="space-y-4">
      {needsDiscord && (
        <div className="flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4">
          <AlertCircle className="mt-0.5 h-4 w-4 flex-shrink-0 text-amber-600" />
          <div className="flex-1 text-sm text-amber-900">
            <p className="font-medium">Conecte seu Discord para participar</p>
            <p className="mt-0.5 text-xs text-amber-800">
              Esta atividade acontece no Discord. Conecte sua conta para que sua participação seja registrada.
            </p>
            <Button
              size="sm"
              className="mt-2"
              onClick={() => startDiscordLink().catch(() => notify.error('Não foi possível conectar o Discord', 'Tente novamente em instantes.'))}
            >
              Conectar Discord
            </Button>
          </div>
        </div>
      )}
      {needsServer && (
        <div className="flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4">
          <AlertCircle className="mt-0.5 h-4 w-4 flex-shrink-0 text-amber-600" />
          <div className="flex-1 text-sm text-amber-900">
            <p className="font-medium">Entre no servidor do curso para participar</p>
            <p className="mt-0.5 text-xs text-amber-800">
              {membership?.invite_url
                ? 'Sua conta está conectada, mas você ainda não está no servidor Discord deste curso.'
                : 'Sua conta está conectada, mas você ainda não está no servidor deste curso. Peça o convite ao professor.'}
            </p>
            {membership?.invite_url && (
              <Button size="sm" className="mt-2" onClick={() => window.open(membership.invite_url!, '_blank')}>
                Entrar no servidor
              </Button>
            )}
          </div>
        </div>
      )}
      {inter?.channel ? (
        <div className="bg-purple-50 border border-purple-100 rounded-xl p-4">
          <div className="flex items-center gap-2 mb-2">
            <div className="w-7 h-7 bg-purple-600 rounded-lg flex items-center justify-center">
              <MessageSquare className="w-4 h-4 text-white" />
            </div>
            <div>
              <p className="font-medium text-purple-900 text-sm">#{inter.channel.name}</p>
              <p className="text-purple-500 text-xs capitalize">{inter.channel.channel_type}</p>
            </div>
          </div>
          {inter.initial_message && (
            <p className="text-purple-700 text-sm mt-2 italic">"{inter.initial_message}"</p>
          )}
        </div>
      ) : (
        <p className="text-sm text-slate-500 italic bg-purple-50 rounded-xl p-4 border border-purple-100">
          Seu professor configurou uma atividade de interação neste espaço.
        </p>
      )}
      <div className="flex items-center justify-between pt-1">
        <div className="flex items-center gap-2 text-sm text-purple-700">
          {done
            ? <><CheckCircle2 className="w-4 h-4 text-green-600" /><span className="text-green-700 font-medium">Participação registrada</span></>
            : <><Clock className="w-4 h-4" /><span>Participe no Discord — será registrado automaticamente.</span></>}
        </div>
        {!done && (
          <Button size="sm" variant="ghost" className="text-purple-600 hover:text-purple-800" onClick={handleCheck} disabled={checking}>
            {checking ? <Loader2 className="w-3 h-3 animate-spin mr-1" /> : <RefreshCw className="w-3 h-3 mr-1" />}
            Verificar
          </Button>
        )}
      </div>

      {/* ilustração decorativa que ocupa a área livre do bloco (o container tem altura padrão); quem pede menos movimento vê a imagem parada */}
      <div className="flex justify-center pt-6" aria-hidden="true">
        <picture>
          <source media="(prefers-reduced-motion: reduce)" srcSet="/bloco_interacao_fundo.png" />
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/bloco_interacao_fundo.gif" alt="" width={362} height={271} className="h-auto w-full max-w-[362px] select-none" draggable={false} />
        </picture>
      </div>
    </div>
  );
}

function ConsolidationRenderer({ block, onComplete }: { block: StudentBlock; onComplete: () => void }) {
  const { courseId, lessonId } = useParams<{ courseId: string; lessonId: string }>();
  const c = cfg(block);
  const consolidationType = (c.consolidationType as string) || 'quiz';
  const done = block.student_status === 'completed';
  const [completing, setCompleting] = useState(false);
  const [checking, setChecking] = useState(false);

  const handleComplete = async () => {
    setCompleting(true);
    try { await studentApi.completeBlock(block.id); onComplete(); }
    finally { setCompleting(false); }
  };

  if (consolidationType === 'quiz') {
    const activity = block.activity;
    const quiz = activity?.quiz;
    const materialType = c.materialType as string | undefined;
    const materialUrl = c.materialUrl as string | undefined;
    const isPdfMaterial = !!materialUrl && materialUrl.toLowerCase().includes('.pdf');

    if (!activity || !quiz) {
      return (
        <p className="text-sm text-slate-500 italic bg-orange-50 rounded-xl p-4 border border-orange-100">
          Quiz de consolidação não configurado.
        </p>
      );
    }

    return (
      <div className="space-y-4">
        {materialType === 'file' && materialUrl && (
          <div className="space-y-2">
            <p className="text-sm text-slate-600 bg-orange-50 rounded-xl p-3 border border-orange-100">
              <FileText className="w-4 h-4 inline mr-1.5 text-orange-500" />
              Material de apoio disponibilizado pelo professor
            </p>
            {isPdfMaterial && (
              <div className="rounded-xl overflow-hidden border border-slate-200 bg-slate-50">
                <iframe
                  src={`https://docs.google.com/viewer?embedded=true&url=${encodeURIComponent(materialUrl)}`}
                  className="w-full" style={{ height: 360 }}
                  title="Material de apoio"
                />
              </div>
            )}
            <div className="flex justify-end">
              <Button size="sm" variant="outline" className="border-orange-200 text-orange-700 hover:bg-orange-50" asChild>
                <a href={materialUrl} target="_blank" rel="noopener noreferrer">
                  <Download className="w-4 h-4 mr-2" />Baixar material
                </a>
              </Button>
            </div>
          </div>
        )}

        {materialType === 'link' && materialUrl && (
          <div className="space-y-2">
            <LinkEmbed url={materialUrl} />
            {!getLinkEmbed(materialUrl) && (
              <a
                href={materialUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center gap-3 bg-orange-50 border border-orange-200 rounded-xl p-4 hover:bg-orange-100 transition-colors group"
              >
                <div className="w-9 h-9 rounded-lg bg-orange-200 flex items-center justify-center flex-shrink-0">
                  <ExternalLink className="w-4 h-4 text-orange-700" />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold text-orange-800">Material de Apoio</p>
                  <p className="text-xs text-orange-600 truncate mt-0.5">{materialUrl}</p>
                </div>
                <ExternalLink className="w-4 h-4 text-orange-400 group-hover:text-orange-600 flex-shrink-0" />
              </a>
            )}
            <div className="flex justify-end">
              <Button size="sm" variant="outline" className="border-orange-200 text-orange-700 hover:bg-orange-50" asChild>
                <a href={materialUrl} target="_blank" rel="noopener noreferrer">
                  <ExternalLink className="w-4 h-4 mr-2" />Acessar material
                </a>
              </Button>
            </div>
          </div>
        )}

        <div className="bg-orange-50 border border-orange-100 rounded-xl p-4 space-y-2">
          <p className="font-semibold text-orange-900 text-sm">{quiz.title}</p>
          <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-orange-700">
            <span>{quiz.questions.length} questão{quiz.questions.length !== 1 ? 'ões' : ''}</span>
            {activity.time_limit_minutes && (
              <span className="flex items-center gap-1"><Clock className="w-3 h-3" />{activity.time_limit_minutes} min</span>
            )}
            {activity.passing_score != null && <span>Mínimo: {activity.passing_score}%</span>}
          </div>
        </div>

        {block.attempts_done > 0 && (
          <div className={`flex items-center gap-3 rounded-xl p-3 border text-sm ${block.latest_passed ? 'bg-green-50 border-green-200 text-green-700' : 'bg-slate-50 border-slate-200 text-slate-600'}`}>
            {block.latest_passed
              ? <CheckCircle2 className="w-4 h-4 flex-shrink-0 text-green-500" />
              : <XCircle className="w-4 h-4 flex-shrink-0 text-slate-500" />}
            <span>
              Tentativa {block.attempts_done}: {formatNumber(block.latest_score)} pts
              {block.latest_passed !== null ? ` — ${block.latest_passed ? 'Aprovado' : 'Não aprovado'}` : ''}
            </span>
          </div>
        )}

        {done && !(activity.max_attempts != null && block.attempts_done < activity.max_attempts) ? (
          <div className="flex items-center justify-end gap-2 text-orange-600 text-sm font-medium">
            <CheckCircle2 className="w-4 h-4" />Consolidação concluída
          </div>
        ) : (
          <Link href={`/student/courses/${courseId}/lessons/${lessonId}/exam/${block.id}`}>
            <Button className="w-full bg-primary hover:bg-primary-hover">
              <Target className="w-4 h-4 mr-2" />
              {block.attempts_done > 0 ? 'Tentar novamente' : 'Iniciar Quiz de Consolidação'}
            </Button>
          </Link>
        )}
      </div>
    );
  }

  if (consolidationType === 'guided_stage') {
    const scheduledAt = c.scheduledAt as string | undefined;
    const eventDescription = c.eventDescription as string | undefined;
    const callType = (c.callType as string) ?? 'voice';

    return (
      <div className="space-y-4">
        <div className="bg-orange-50 border border-orange-100 rounded-xl p-4 space-y-2">
          <p className="font-medium text-orange-900 text-sm">
            Revisão guiada — {callType === 'stage' ? 'Palco' : 'Chamada de voz'}
          </p>
          {scheduledAt && (
            <p className="text-orange-700 text-xs flex items-center gap-1">
              <Clock className="w-3.5 h-3.5" />
              {new Date(scheduledAt).toLocaleString('pt-BR', { dateStyle: 'long', timeStyle: 'short' })}
            </p>
          )}
          {eventDescription && (
            <p className="text-orange-700 text-sm mt-1 leading-relaxed">{eventDescription}</p>
          )}
        </div>

        <div className="flex items-center justify-between pt-1">
          <div className="flex items-center gap-2 text-sm">
            {done
              ? <><CheckCircle2 className="w-4 h-4 text-green-600" /><span className="text-green-700 font-medium">Participação registrada</span></>
              : <><Clock className="w-4 h-4 text-orange-400" /><span className="text-slate-600">Entre na chamada no Discord — será registrado automaticamente.</span></>}
          </div>
          {!done && (
            <Button size="sm" variant="ghost" className="text-orange-600 hover:text-orange-800 flex-shrink-0 ml-2"
              disabled={checking}
              onClick={async () => { setChecking(true); try { onComplete(); } finally { setChecking(false); } }}>
              {checking ? <Loader2 className="w-3 h-3 animate-spin mr-1" /> : <RefreshCw className="w-3 h-3 mr-1" />}
              Verificar
            </Button>
          )}
        </div>
      </div>
    );
  }

  const summaryText = c.summaryText as string | undefined;
  const summaryFileUrl = c.summaryFileUrl as string | undefined;
  const isPdf = !!summaryFileUrl && summaryFileUrl.toLowerCase().includes('.pdf');

  return (
    <div className="space-y-4">
      {summaryText && (
        <div className="bg-orange-50 border border-orange-100 rounded-xl p-4">
          <p className="text-orange-800 text-sm leading-relaxed whitespace-pre-wrap">{summaryText}</p>
        </div>
      )}
      {!summaryText && !summaryFileUrl && (
        <p className="text-sm text-slate-500 italic bg-orange-50 rounded-xl p-4 border border-orange-100">
          Seu professor preparou uma consolidação do conteúdo desta aula.
        </p>
      )}
      {summaryFileUrl && (
        <>
          <p className="text-sm text-slate-600 bg-orange-50 rounded-xl p-3 border border-orange-100">
            <FileText className="w-4 h-4 inline mr-1.5 text-orange-500" />
            Seu professor disponibilizou um material de encerramento para esta aula.
          </p>
          {isPdf && (
            <div className="aspect-video overflow-hidden rounded-xl border border-slate-200 bg-slate-50">
              <iframe
                src={`https://docs.google.com/viewer?embedded=true&url=${encodeURIComponent(summaryFileUrl)}`}
                className="h-full w-full"
                title="Visualizador de PDF"
              />
            </div>
          )}
        </>
      )}
      <div className="flex items-center justify-end gap-2 pt-1">
        {summaryFileUrl && <DownloadLinkText href={summaryFileUrl} />}
      </div>
    </div>
  );
}

function EvaluationRenderer({ block, allBlocks }: { block: StudentBlock; allBlocks: StudentBlock[] }) {
  const c = cfg(block);
  const evaluationType = (c.evaluationType as string) ?? 'simple_average';
  const labels: Record<string, string> = {
    simple_average: 'Média Simples', weighted_average: 'Média Ponderada',
    sum: 'Soma de Notas', custom: 'Fórmula Personalizada',
  };

  // só os blocos escolhidos pelo professor entram na avaliação; a nota final vem do servidor
  const selected = Array.isArray(c.selectedBlocks) ? (c.selectedBlocks as string[]) : [];
  const scoringBlocks = allBlocks.filter(b =>
    selected.length > 0
      ? selected.includes(b.id)
      : b.block_type !== 'evaluation' && b.block_type !== 'content' && b.block_type !== 'interaction'
  );
  const finalGradeText = evaluationScoreText(block.evaluation_result);
  const finalGrade = block.evaluation_result?.status === 'ready' ? block.evaluation_result.score : null;

  return (
    <div className="space-y-2">
      {scoringBlocks.length === 0 ? (
        <p className="text-sm text-slate-500">Nenhuma atividade avaliável nesta aula.</p>
      ) : (
        <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
          {scoringBlocks.map(b => {
            const { badge } = blockStyle(b.block_type);
            const typeLabel = BLOCK_LABELS[b.block_type] ?? b.block_type;
            return (
              <div key={b.id} className="flex items-center justify-between px-3 py-2.5 bg-white">
                <div className="flex items-center gap-2 min-w-0">
                  <span className={`text-xs px-1.5 py-0.5 rounded font-medium flex-shrink-0 ${badge}`}>
                    {typeLabel}
                  </span>
                  <span className="text-sm text-slate-700 truncate">{b.title}</span>
                </div>
                {b.latest_score != null ? (
                  <span className="ml-3 flex-shrink-0 text-sm font-semibold text-slate-700 tabular-nums">
                    {formatNumber(b.latest_score)} pts
                  </span>
                ) : b.student_status === 'completed' ? (
                  <span className="ml-3 flex-shrink-0 text-xs text-amber-600">Aguardando avaliação</span>
                ) : (
                  <span className="ml-3 flex-shrink-0 text-xs text-slate-500">Não concluído</span>
                )}
              </div>
            );
          })}

          <div className="flex items-center justify-between px-3 py-3 bg-slate-50">
            <div>
              <p className="text-xs font-semibold text-slate-600">Nota Final</p>
              <p className="text-xs text-slate-500">{labels[evaluationType] ?? 'Avaliação'}</p>
            </div>
            {finalGradeText ? (
              <span className="text-sm font-bold text-primary tabular-nums">{finalGradeText}</span>
            ) : (
              <span className="text-xs text-slate-500">{evaluationWaitingText(block.evaluation_result)}</span>
            )}
          </div>
          {block.latest_score != null && block.latest_score !== finalGrade && (
            <div className="flex items-center justify-between px-3 py-2.5 bg-primary-soft border-t border-primary-soft-border">
              <p className="text-xs font-semibold text-primary">Nota Final (Reajustada)</p>
              <span className="text-sm font-bold text-primary tabular-nums">{formatNumber(block.latest_score)} pts</span>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function getDefaultDescription(block: StudentBlock): string {
  const c = (block.config_json ?? {}) as Record<string, unknown>;
  switch (block.block_type) {
    case 'content': {
      const t = (c.contentType as string) || 'text';
      if (t === 'video')    return 'Assista ao vídeo disponibilizado para esta aula.';
      if (t === 'file')     return 'Acesse o documento disponibilizado pelo professor.';
      if (t === 'external') return 'Acesse o link externo indicado para esta aula.';
      return 'Leia o material disponibilizado nesta aula.';
    }
    case 'activity': {
      const t = (c.activityType as string) || 'quiz';
      if (t === 'assignment') return 'Realize a tarefa proposta pelo professor.';
      if (t === 'link')       return 'Acesse a atividade externa disponibilizada.';
      return 'Responda as questões para fixar o conteúdo.';
    }
    case 'exam':
      return 'Realize a avaliação desta aula.';
    case 'interaction': {
      const t = (c.interactionType as string) || 'text';
      if (t === 'forum')  return 'Participe da discussão no fórum.';
      if (t === 'thread') return 'Participe da discussão proposta no tópico.';
      if (t === 'voice')  return 'Participe da chamada agendada pelo professor.';
      return 'Escreva sua resposta de forma dissertativa.';
    }
    case 'consolidation': {
      const t = (c.consolidationType as string) || 'quiz';
      if (t === 'guided_stage') return 'Participe da revisão guiada ao vivo.';
      if (t === 'summary')      return 'Revise a síntese do conteúdo desta aula.';
      return 'Responda o quiz de revisão desta aula.';
    }
    case 'evaluation':
      return 'Este bloco calculará sua nota final nesta aula.';
    default:
      return '';
  }
}

function isBlockLocked(block: StudentBlock): boolean {
  return block.student_status === 'locked' && block.block_type !== 'evaluation';
}

/** Blocos que o estudante conclui manualmente: devolve o texto do botão, ou null se a conclusão é automática. */
function manualCompletionLabel(block: StudentBlock): string | null {
  const c = (block.config_json ?? {}) as Record<string, unknown>;
  if (block.block_type === 'content') return block.completion_mode === 'manual' ? 'Marcar como concluído' : null;
  if (block.block_type === 'activity') {
    const type = (c.activityType as string) || 'quiz';
    return type === 'quiz' || type === 'assignment' ? null : 'Marcar como concluído';
  }
  if (block.block_type === 'consolidation') {
    const type = (c.consolidationType as string) || 'quiz';
    return type === 'summary' ? 'Concluir consolidação' : null;
  }
  return null;
}

/** Área principal: o bloco escolhido, com o conteúdo e uma barra de ações única (Anterior, Discord, Concluir, Próximo). */
function BlockStage({ block, unitNumber, position, total, allBlocks, unitId, onComplete, previous, next, nextLabel, onGo }: {
  block: StudentBlock;
  /** número da aula no curso, ou null enquanto o curso carrega */
  unitNumber: number | null;
  /** posição do bloco na aula, a partir de 1 */
  position: number;
  total: number;
  allBlocks: StudentBlock[];
  unitId: string;
  onComplete: () => void;
  previous: StudentBlock | null;
  /** próximo bloco da aula, ou null quando este é o último */
  next: StudentBlock | null;
  /** o que o botão "Próximo" faz no fim da aula */
  nextLabel: { text: string; href: string } | null;
  onGo: (blockId: string) => void;
}) {
  const isCompleted = block.student_status === 'completed';
  const isAbsent = block.student_status === 'absent';
  const { badge } = blockStyle(block.block_type);
  const label = BLOCK_LABELS[block.block_type] ?? block.block_type;
  const c = (block.config_json ?? {}) as Record<string, unknown>;
  // só a descrição escrita pelo professor; o texto padrão do sistema não acrescenta nada
  const description = c.studentDescription as string | undefined;
  const nextLocked = !!next && isBlockLocked(next);
  const manualLabel = manualCompletionLabel(block);
  const [completing, setCompleting] = useState(false);

  const complete = async () => {
    setCompleting(true);
    try { await studentApi.completeBlock(block.id); onComplete(); }
    finally { setCompleting(false); }
  };

  return (
    <Card className="gap-0 border-slate-200/80 py-0 shadow-none">
      <div className="px-8 pt-7">
        <div className="flex items-start justify-between gap-3">
          <p className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5 text-[15px] text-zinc-500">
            <span>{unitNumber ? `Aula ${unitNumber} / ` : ''}Bloco {position} de {total}</span>
            <span aria-hidden="true">·</span>
            <span className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${badge}`}>{label}</span>
            {block.is_required && <span className="rounded-full bg-red-50 px-2.5 py-0.5 text-xs font-medium text-red-700">Obrigatório</span>}
          </p>
          <span className={`inline-flex flex-shrink-0 items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold ${
            isCompleted ? 'bg-green-100 text-green-700' : isAbsent ? 'bg-red-100 text-red-700' : 'bg-amber-100 text-amber-800'
          }`}>
            {isCompleted ? <CheckCircle2 className="h-3.5 w-3.5" /> : isAbsent ? <UserX className="h-3.5 w-3.5" /> : <Clock className="h-3.5 w-3.5" />}
            {isCompleted ? 'Concluído' : isAbsent ? 'Ausente' : 'Pendente'}
            {isCompleted && block.latest_score != null && block.block_type !== 'evaluation' && ` · ${formatNumber(block.latest_score)} pts`}
          </span>
        </div>
        <h2 className="mt-4 text-[28px] font-semibold leading-tight tracking-tight text-zinc-900">{block.title}</h2>
        {description && <p className="mt-1 text-sm text-zinc-600">{description}</p>}
      </div>

      <div id={`block-panel-${block.id}`} className="flow-root px-8 pb-8 pt-6 before:float-left before:content-[''] before:pt-[calc(56.25%+2.5rem)] after:clear-both after:table after:content-['']">
        {isAbsent && (
          <div className="mb-4 flex items-center gap-3 rounded-xl border border-red-100 bg-red-50 p-4">
            <UserX className="h-5 w-5 flex-shrink-0 text-red-400" />
            <div>
              <p className="text-sm font-semibold text-red-700">Ausência registrada</p>
              <p className="mt-0.5 text-xs text-red-700">Você não entrou dentro do prazo do evento. O próximo bloco foi liberado.</p>
            </div>
          </div>
        )}
        {block.block_type === 'content'       && <ContentRenderer       block={block} onComplete={onComplete} />}
        {block.block_type === 'activity'      && <ActivityRenderer      block={block} onComplete={onComplete} />}
        {block.block_type === 'exam'          && <ExamBlockRenderer     block={block} onComplete={onComplete} />}
        {block.block_type === 'interaction'   && <InteractionRenderer   block={block} unitId={unitId} onRefresh={onComplete} />}
        {block.block_type === 'consolidation' && <ConsolidationRenderer block={block} onComplete={onComplete} />}
        {block.block_type === 'evaluation'    && <EvaluationRenderer    block={block} allBlocks={allBlocks} />}
      </div>

      {block.discord_unavailable && (
        <div className="px-8 pb-6">
          <div role="status" className="flex items-center gap-2 rounded-lg border border-amber-200 bg-warning-soft px-4 py-3 text-sm text-amber-900">
            <Info className="h-4 w-4 flex-shrink-0" aria-hidden="true" />
            Canal do Discord indisponível: o professor trocou o servidor. Aguarde a nova publicação da aula.
          </div>
        </div>
      )}

      {/* barra fixa na parte de baixo da área de conteúdo: em blocos longos as ações continuam à vista */}
      <div className="sticky bottom-0 z-10 flex flex-wrap items-center justify-between gap-3 rounded-b-xl border-t border-slate-100 bg-white/95 px-8 py-4 backdrop-blur">
        <div className="flex flex-wrap items-center gap-3">
          {previous && (
            <Button variant="ghost" className="h-10 px-3 text-base text-zinc-600" onClick={() => onGo(previous.id)}>
              <ArrowLeft className="mr-1.5 h-4 w-4" aria-hidden="true" />Anterior
            </Button>
          )}
          {block.discord_url && (
            <Button variant="outline" className="h-10" asChild>
              <a href={block.discord_url} target="_blank" rel="noopener noreferrer">
                <MessageSquare className="mr-1.5 h-4 w-4" aria-hidden="true" />Abrir no Discord
              </a>
            </Button>
          )}
          {nextLocked && (
            <>
              <span aria-hidden="true" className="hidden h-8 w-px bg-slate-200 sm:block" />
              <span id="next-hint" className="inline-flex items-center gap-2 text-[15px] text-zinc-500">
                <Info className="h-4 w-4" aria-hidden="true" />Conclua este bloco para continuar.
              </span>
            </>
          )}
        </div>
        <div className="flex flex-wrap items-center justify-end gap-2">
          {manualLabel && (
            <Button className="h-10 px-5 text-base" onClick={complete} disabled={completing || isCompleted}>
              {completing
                ? <><Loader2 className="mr-1.5 h-4 w-4 animate-spin" aria-hidden="true" />Salvando...</>
                : <><CheckCircle2 className="mr-1.5 h-4 w-4" aria-hidden="true" />{isCompleted ? 'Concluído' : manualLabel}</>}
            </Button>
          )}
          {next ? (
            <Button className="h-10 px-5 text-base" variant={manualLabel && !isCompleted ? 'outline' : 'default'} onClick={() => onGo(next.id)} disabled={nextLocked} aria-describedby={nextLocked ? 'next-hint' : undefined}>
              Próximo<ArrowRight className="ml-1.5 h-4 w-4" aria-hidden="true" />
            </Button>
          ) : nextLabel ? (
            <Button className="h-10 px-5 text-base" asChild>
              <Link href={nextLabel.href}>{nextLabel.text}<ArrowRight className="ml-1.5 h-4 w-4" aria-hidden="true" /></Link>
            </Button>
          ) : null}
        </div>
      </div>
    </Card>
  );
}

export default function StudentLessonPage() {
  const { lessonId } = useParams<{ lessonId: string }>();
  // key: ao trocar de aula a tela recomeça do zero (aula, bloco escolhido, avisos)
  return (
    <Suspense fallback={<div className="flex justify-center py-16"><Loader2 className="h-6 w-6 animate-spin text-primary" aria-label="Carregando" /></div>}>
      <LessonView key={lessonId} />
    </Suspense>
  );
}

function LessonView() {
  const { courseId, lessonId } = useParams<{ courseId: string; lessonId: string }>();
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const wantedBlockId = searchParams.get('block');

  const [unit, setUnit] = useState<StudentUnitDetail | null>(null);
  const [course, setCourse] = useState<StudentCourseDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [outlineOpen, setOutlineOpen] = useState(false);
  const statusRef = useRef<Record<string, string>>({});
  // bloco aberto na primeira vez que a aula carrega (o próximo pendente); depois só o estudante troca
  const defaultBlockId = useRef<string | null>(null);

  // aplica a aula carregada e avisa quando uma etapa foi liberada
  const applyUnit = useCallback((u: StudentUnitDetail, announce: boolean) => {
    if (announce) {
      const unlocked = u.blocks.filter(b => statusRef.current[b.id] === 'locked' && b.student_status !== 'locked');
      if (unlocked.length > 0) notify.success('Etapa liberada', unlocked[0].title);
    }
    statusRef.current = Object.fromEntries(u.blocks.map(b => [b.id, b.student_status]));
    setUnit(u);
  }, []);

  const loadCourse = useCallback(() => {
    studentApi.getCourse(courseId).then(setCourse).catch(() => {});
  }, [courseId]);

  const loadUnit = useCallback(async () => {
    try { applyUnit(await studentApi.getUnit(lessonId), false); }
    catch (err) {
      setError(
        err instanceof ApiError && err.code === 'unit_locked'
          ? 'Esta aula está bloqueada. Conclua a aula anterior para acessá-la.'
          : 'Não foi possível carregar a aula.',
      );
    }
    finally { setLoading(false); }
  }, [lessonId, applyUnit]);

  useEffect(() => { loadUnit(); loadCourse(); }, [loadUnit, loadCourse]);

  const handleBlockComplete = useCallback(() => {
    setRefreshing(true);
    studentApi.getUnit(lessonId)
      .then(u => applyUnit(u, true))
      .catch(() => {})
      .finally(() => setRefreshing(false));
    loadCourse();
  }, [lessonId, applyUnit, loadCourse]);

  useEffect(() => {
    if (!unit) return;
    const hasPendingInteraction = unit.blocks.some(
      b => b.block_type === 'interaction' && b.student_status !== 'completed'
    );
    if (!hasPendingInteraction) return;

    const interval = setInterval(() => {
      studentApi.getUnit(lessonId).then(u => applyUnit(u, true)).catch(() => {});
    }, 5000);

    return () => clearInterval(interval);
  }, [unit, lessonId, applyUnit]);

  if (loading) return (
    <div className="flex justify-center py-16">
      <Loader2 className="w-6 h-6 animate-spin text-primary" aria-label="Carregando" />
    </div>
  );

  if (error || !unit) return (
    <div className="text-center py-16 text-slate-600">
      {error ?? 'Aula não encontrada.'}
      <div className="mt-4">
        <Link href={`/student/courses/${courseId}`} className="text-primary hover:underline text-sm">
          Voltar ao curso
        </Link>
      </div>
    </div>
  );

  const countableBlocks = unit.blocks.filter(b => b.block_type !== 'evaluation');
  const completedBlocks = countableBlocks.filter(b => b.student_status === 'completed').length;
  const totalCountable = countableBlocks.length;
  const isComplete = totalCountable > 0 && completedBlocks >= totalCountable;
  const nextPending = unit.blocks.find(
    b => b.block_type !== 'evaluation' && !['completed', 'locked', 'absent'].includes(b.student_status),
  );

  if (defaultBlockId.current === null) defaultBlockId.current = nextPending?.id ?? unit.blocks[0]?.id ?? '';
  const wanted = unit.blocks.find(b => b.id === wantedBlockId && !isBlockLocked(b));
  const selected = wanted ?? unit.blocks.find(b => b.id === defaultBlockId.current && !isBlockLocked(b)) ?? unit.blocks.find(b => !isBlockLocked(b)) ?? null;
  const selectedIndex = selected ? unit.blocks.findIndex(b => b.id === selected.id) : -1;
  const previous = selectedIndex > 0 ? unit.blocks[selectedIndex - 1] : null;
  const next = selectedIndex >= 0 && selectedIndex < unit.blocks.length - 1 ? unit.blocks[selectedIndex + 1] : null;

  // fim da aula: segue para a próxima aula do curso (se liberada) ou volta ao curso
  const unitIndex = course ? course.units.findIndex(u => u.id === unit.id) : -1;
  const followingUnit = course && unitIndex >= 0 ? course.units[unitIndex + 1] : undefined;
  const nextLabel = followingUnit && !followingUnit.is_locked
    ? { text: 'Próxima aula', href: `/student/courses/${courseId}/lessons/${followingUnit.id}` }
    : { text: 'Voltar ao curso', href: `/student/courses/${courseId}` };

  const goToBlock = (blockId: string) => {
    router.replace(`${pathname}?block=${blockId}`, { scroll: false });
    setOutlineOpen(false);
  };
  const selectFromOutline = (unitId: string, blockId: string) => {
    if (unitId === unit.id) goToBlock(blockId);
    else router.push(`/student/courses/${courseId}/lessons/${unitId}?block=${blockId}`);
  };

  return (
    <div>
      <div className="mb-4">
        <Link href={`/student/courses/${courseId}`}
          className="inline-flex items-center gap-2 text-base text-zinc-700 hover:text-primary transition-colors">
          <ArrowLeft className="w-5 h-5" />Voltar ao curso
        </Link>
      </div>

      {refreshing && (
        <div role="status" className="mb-4 flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm text-slate-700">
          <Loader2 className="h-4 w-4 animate-spin text-primary" />Atualizando suas etapas...
        </div>
      )}

      {isComplete && (
        <div className="mb-4 rounded-xl border border-green-200 bg-green-50 px-4 py-3 text-sm text-green-800">
          <strong>Aula concluída!</strong> Você pode seguir para a próxima aula pelo botão no fim da página ou voltar ao curso.{' '}
          <Link href={`/student/courses/${courseId}`} className="font-medium underline">Voltar ao curso</Link>
        </div>
      )}

      <div className="mb-3 lg:hidden">
        <Button variant="outline" size="sm" onClick={() => setOutlineOpen(open => !open)} aria-expanded={outlineOpen} aria-controls="course-outline">
          <ListTree className="mr-2 h-4 w-4" aria-hidden="true" />{outlineOpen ? 'Fechar conteúdo do curso' : 'Conteúdo do curso'}
        </Button>
      </div>

      <div className="grid gap-5 lg:grid-cols-[300px_minmax(0,1fr)]">
        <aside id="course-outline" className={`${outlineOpen ? 'block' : 'hidden'} lg:relative lg:block`}>
          {course
            ? <div className="lg:absolute lg:inset-0"><CourseOutline course={course} currentUnit={unit} selectedBlockId={selected?.id ?? null} onSelectBlock={selectFromOutline} /></div>
            : <p role="status" className="rounded-xl border border-slate-200 bg-white p-4 text-sm text-slate-600">Carregando o curso...</p>}
        </aside>

        <div className="min-w-0">
          {unit.blocks.length === 0 ? (
            <div className="text-center py-10 text-slate-600">
              <FileText className="w-8 h-8 mx-auto mb-2 opacity-30" />
              <p className="text-sm">Nenhum bloco nesta aula.</p>
            </div>
          ) : !selected ? (
            <div className="rounded-xl border border-slate-200 bg-white px-4 py-6 text-center text-sm text-slate-700">
              Os blocos serão liberados quando você concluir as etapas anteriores.
            </div>
          ) : (
            <BlockStage
              key={selected.id}
              block={selected}
              unitNumber={unitIndex >= 0 ? unitIndex + 1 : null}
              position={selectedIndex + 1}
              total={unit.blocks.length}
              allBlocks={unit.blocks}
              unitId={unit.id}
              onComplete={handleBlockComplete}
              previous={previous}
              next={next}
              nextLabel={nextLabel}
              onGo={goToBlock}
            />
          )}
        </div>
      </div>
    </div>
  );
}
