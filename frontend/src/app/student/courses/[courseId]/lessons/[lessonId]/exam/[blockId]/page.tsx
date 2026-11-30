'use client';

import { useEffect, useState, useCallback, useRef } from 'react';
import { useParams, useRouter } from 'next/navigation';
import Link from 'next/link';
import {
  ApiError, studentApi, StudentBlock, StudentBlockQuizQuestion, QuizSubmitResult,
} from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Progress } from '@/components/ui/progress';
import { Badge } from '@/components/ui/badge';
import {
  ArrowLeft, Clock, AlertTriangle, CheckCircle2, XCircle, Trophy, Loader2,
} from 'lucide-react';
import { resultStyle, resultTone } from '@/lib/quiz-result';
import { formatNumber } from '@/lib/format-number';
import { ModalIllustration } from '@/components/feedback/ModalIllustration';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';

const sessionKey = (id: string) => `exam_session_${id}`;

interface ExamSession {
  answers: Record<string, string>;
}

function formatTime(sec: number) {
  const m = Math.floor(sec / 60).toString().padStart(2, '0');
  const s = (sec % 60).toString().padStart(2, '0');
  return `${m}:${s}`;
}

export default function ExamPage() {
  const { courseId, lessonId, blockId } = useParams<{
    courseId: string; lessonId: string; blockId: string;
  }>();
  const router = useRouter();

  const [block, setBlock] = useState<StudentBlock | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [timeLeft, setTimeLeft] = useState<number | null>(null);
  const [result, setResult] = useState<QuizSubmitResult | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [showLeaveWarning, setShowLeaveWarning] = useState(false);
  const [confirmBlank, setConfirmBlank] = useState(false);
  const [timeNotice, setTimeNotice] = useState('');
  const [expired, setExpired] = useState(false);
  // professor em pré-visualização: vê as questões, mas não há tentativa, tempo nem envio
  const [preview, setPreview] = useState(false);
  // prazo vindo do servidor + diferença entre o relógio do servidor e o do navegador
  const [deadline, setDeadline] = useState<{ at: number; offset: number } | null>(null);

  const hasSubmitted = useRef(false);

  useEffect(() => {
    studentApi.getUnit(lessonId)
      .then(unit => {
        const b = unit.blocks.find(b => b.id === blockId);
        if (!b) { setError('Bloco não encontrado.'); return; }
        if (!['exam', 'activity', 'consolidation'].includes(b.block_type)) {
          setError('Este bloco não possui quiz.');
          return;
        }
        setBlock(b);
        if (unit.preview) { setPreview(true); return; }

        // as respostas já marcadas ficam guardadas só para não se perderem num recarregamento
        const key = sessionKey(blockId);
        const saved = sessionStorage.getItem(key);
        if (saved) setAnswers((JSON.parse(saved) as ExamSession).answers);
        else sessionStorage.setItem(key, JSON.stringify({ answers: {} }));

        // o tempo é do servidor: ele guarda o início e calcula o prazo, então recarregar a página não reinicia o relógio
        if (b.activity?.time_limit_minutes) {
          return studentApi.startAttempt(blockId).then((attempt) => {
            if (!attempt.deadline_at) return;
            const offset = new Date(attempt.server_now).getTime() - Date.now();
            setDeadline({ at: new Date(attempt.deadline_at).getTime(), offset });
          });
        }
      })
      .catch((err) => setError(err instanceof ApiError && err.code === 'no_attempts_left' ? 'Você já usou todas as tentativas deste exame.' : 'Não foi possível carregar o exame.'))
      .finally(() => setLoading(false));
  }, [lessonId, blockId]);

  const saveSession = useCallback((newAnswers: Record<string, string>) => {
    const key = sessionKey(blockId);
    const saved = sessionStorage.getItem(key);
    if (saved) {
      const session: ExamSession = JSON.parse(saved);
      sessionStorage.setItem(key, JSON.stringify({ ...session, answers: newAnswers }));
    }
  }, [blockId]);

  const handleSubmit = useCallback(async () => {
    if (!block?.activity?.quiz || hasSubmitted.current) return;
    hasSubmitted.current = true;
    setSubmitting(true);
    setSubmitError(null);

    const answersArr = Object.entries(answers).map(([question_id, option_id]) => ({
      question_id, option_id,
    }));

    try {
      const res = await studentApi.submitQuiz(blockId, answersArr);
      sessionStorage.removeItem(sessionKey(blockId));
      setResult(res);
      setTimeLeft(null);
    } catch (e: unknown) {
      hasSubmitted.current = false;
      if (e instanceof ApiError && e.code === 'time_expired') {
        hasSubmitted.current = true;
        sessionStorage.removeItem(sessionKey(blockId));
        setExpired(true);
        setTimeLeft(null);
        setSubmitError(e.message);
      } else if (e instanceof ApiError && e.code === 'attempt_required') {
        // a tentativa não existe mais no servidor: reabre e pede para enviar de novo
        await studentApi.startAttempt(blockId).catch(() => {});
        setSubmitError('A tentativa foi reaberta. Envie as respostas novamente.');
      } else {
        setSubmitError(e instanceof Error ? e.message : 'Erro ao enviar respostas.');
      }
    } finally {
      setSubmitting(false);
    }
  }, [block, answers, blockId]);

  // anuncia os marcos do tempo (leitor de tela) sem narrar cada segundo
  useEffect(() => {
    if (timeLeft === null || result) return;
    const marks: Record<number, string> = {
      300: 'Faltam 5 minutos.', 120: 'Faltam 2 minutos.', 60: 'Falta 1 minuto.', 10: 'Faltam 10 segundos. O exame será enviado ao zerar.',
    };
    if (marks[timeLeft]) setTimeNotice(marks[timeLeft]);
  }, [timeLeft, result]);

  // a cada segundo recalcula o que falta a partir do prazo guardado no servidor (não acumula atraso)
  useEffect(() => {
    if (!deadline || result || expired) return;
    const tick = () => setTimeLeft(Math.max(0, Math.ceil((deadline.at - (Date.now() + deadline.offset)) / 1000)));
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [deadline, result, expired]);

  useEffect(() => {
    if (timeLeft === null || result || expired) return;
    if (timeLeft <= 0) handleSubmit();
  }, [timeLeft, result, expired, handleSubmit]);

  useEffect(() => {
    if (result) return;
    window.history.pushState(null, '', window.location.href);
    const onPop = () => {
      window.history.pushState(null, '', window.location.href);
      setShowLeaveWarning(true);
    };
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      return (e.returnValue = '');
    };
    window.addEventListener('popstate', onPop);
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => {
      window.removeEventListener('popstate', onPop);
      window.removeEventListener('beforeunload', onBeforeUnload);
    };
  }, [result]);

  const handleLeaveConfirm = async () => {
    setShowLeaveWarning(false);
    if (!result && !hasSubmitted.current) await handleSubmit();
    sessionStorage.removeItem(sessionKey(blockId));
    router.push(`/student/courses/${courseId}/lessons/${lessonId}`);
  };

  const setAnswer = (qId: string, optId: string) => {
    const next = { ...answers, [qId]: optId };
    setAnswers(next);
    saveSession(next);
  };

  if (loading) return (
    <div className="flex justify-center py-16">
      <Loader2 className="w-6 h-6 animate-spin text-violet-600" />
    </div>
  );

  if (error || !block) return (
    <div className="text-center py-16 text-slate-500">
      {error ?? 'Erro ao carregar exame.'}
      <div className="mt-4">
        <Link href={`/student/courses/${courseId}/lessons/${lessonId}`}
          className="text-primary hover:underline text-sm">
          Voltar à aula
        </Link>
      </div>
    </div>
  );

  const quiz = block.activity?.quiz;
  if (!quiz) return (
    <div className="text-center py-16 text-slate-500">
      Quiz não configurado neste bloco.
      <div className="mt-4">
        <Link href={`/student/courses/${courseId}/lessons/${lessonId}`}
          className="text-primary hover:underline text-sm">
          Voltar à aula
        </Link>
      </div>
    </div>
  );

  const answeredCount = Object.keys(answers).length;
  const totalQuestions = quiz.questions.length;
  const progressPct = totalQuestions > 0 ? Math.round((answeredCount / totalQuestions) * 100) : 0;
  const isTimeWarning = timeLeft !== null && timeLeft <= 120;

  const blockColors = {
    exam:         { header: 'bg-red-50 border-red-100',   info: 'text-red-700',   btn: 'bg-primary hover:bg-primary-hover',   spinner: 'text-red-600' },
    activity:     { header: 'bg-green-50 border-green-100', info: 'text-green-700', btn: 'bg-primary hover:bg-primary-hover', spinner: 'text-green-600' },
    consolidation:{ header: 'bg-orange-50 border-orange-100', info: 'text-orange-700', btn: 'bg-primary hover:bg-primary-hover', spinner: 'text-orange-600' },
  } as const;
  const colors = blockColors[(block.block_type as keyof typeof blockColors)] ?? blockColors.exam;

  if (result) {
    return (
      <div className="max-w-2xl mx-auto py-8 px-4">
        {(() => {
          const tone = resultTone(result.passed, block.activity?.passing_score);
          const style = resultStyle[tone];
          return (
            <div role="status" className={`rounded-2xl border p-8 text-center mb-6 ${style.box}`}>
              {tone === 'pass'
                ? <Trophy className="w-16 h-16 text-green-700 mx-auto mb-4" aria-hidden="true" />
                : tone === 'fail'
                ? <XCircle className="w-16 h-16 text-red-700 mx-auto mb-4" aria-hidden="true" />
                : <CheckCircle2 className="w-16 h-16 text-slate-600 mx-auto mb-4" aria-hidden="true" />}
              <h1 className={`text-2xl font-bold mb-2 ${style.title}`}>{style.heading(result.passed)}</h1>
              <p className={`text-lg mb-1 ${style.text}`}>
                {formatNumber(result.score)} / {formatNumber(result.total_score)} pts · {result.score_percent}%
              </p>
              {!!result.blank_questions && (
                <p className="text-sm text-slate-700 mb-1">{result.blank_questions} questão(ões) ficaram em branco</p>
              )}
          {block.activity?.passing_score != null && (
            <p className="text-sm text-slate-500 mb-2">
              Mínimo para aprovação: {block.activity.passing_score}%
            </p>
          )}
          <p className="text-sm text-slate-500 mb-6">
            Tentativa {result.attempt_number}
            {result.max_attempts < 9999 ? ` de ${result.max_attempts}` : ''}
          </p>

          <div className="space-y-2 text-left mb-6">
            {quiz.questions.map((q, i) => {
              const resp = result.responses.find(r => r.question_id === q.id);
              return (
                <div key={q.id}
                  className={`flex items-start gap-2 text-sm rounded-lg px-3 py-2 ${resp?.is_correct ? 'bg-green-100 text-green-700' : 'bg-red-100 text-red-600'}`}>
                  {resp?.is_correct
                    ? <CheckCircle2 className="w-4 h-4 flex-shrink-0 mt-0.5" />
                    : <XCircle className="w-4 h-4 flex-shrink-0 mt-0.5" />}
                  <span>Q{i + 1}: {q.statement}</span>
                </div>
              );
            })}
          </div>

          <Link href={`/student/courses/${courseId}/lessons/${lessonId}`}>
            <Button className="bg-primary hover:bg-primary-hover">
              <ArrowLeft className="w-4 h-4 mr-2" />
              Voltar à Aula
            </Button>
          </Link>
            </div>
          );
        })()}
      </div>
    );
  }

  return (
    <div className="max-w-3xl mx-auto pb-12">
      {showLeaveWarning && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-2xl p-6 max-w-sm w-full shadow-xl">
            <div className="flex items-center gap-3 mb-3">
              <div className="w-10 h-10 bg-amber-100 rounded-full flex items-center justify-center flex-shrink-0">
                <AlertTriangle className="w-5 h-5 text-amber-600" />
              </div>
              <h3 className="font-bold text-slate-800">Sair do exame?</h3>
            </div>
            <p className="text-slate-600 text-sm mb-5 leading-relaxed">
              Suas respostas preenchidas até agora serão enviadas automaticamente e uma nota será atribuída com base no que você respondeu.
            </p>
            <div className="flex gap-3">
              <Button variant="outline" className="flex-1" onClick={() => setShowLeaveWarning(false)}>
                Continuar exame
              </Button>
              <Button className="flex-1 bg-red-600 hover:bg-red-700" onClick={handleLeaveConfirm}>
                Sair e enviar
              </Button>
            </div>
          </div>
        </div>
      )}

      <div className="sticky top-0 bg-white border-b border-slate-200 py-3 mb-6 z-10">
        <div className="flex items-center gap-3 mb-2">
          <button onClick={() => setShowLeaveWarning(true)}
            aria-label="Sair do exame"
            className="p-1.5 hover:bg-slate-100 rounded-lg transition-colors flex-shrink-0">
            <ArrowLeft className="w-5 h-5 text-slate-600" aria-hidden="true" />
          </button>
          <div className="flex-1 min-w-0">
            <h1 className="font-bold text-slate-800 truncate">{block.title}</h1>
            <p className="text-xs text-slate-500">
              {answeredCount}/{totalQuestions} questões respondidas
            </p>
          </div>
          {timeLeft !== null && (
            <div
              role="timer"
              aria-label={`Tempo restante: ${formatTime(timeLeft)}`}
              className={`flex items-center gap-1.5 text-sm font-mono font-bold px-3 py-1.5 rounded-lg flex-shrink-0 ${isTimeWarning ? 'bg-red-100 text-red-700' : 'bg-slate-100 text-slate-700'}`}
            >
              {isTimeWarning ? <AlertTriangle className="w-4 h-4" aria-hidden="true" /> : <Clock className="w-4 h-4" aria-hidden="true" />}
              {formatTime(timeLeft)}
              {isTimeWarning && <span className="font-sans text-xs font-semibold">Pouco tempo</span>}
            </div>
          )}
        </div>
        <Progress value={progressPct} className="h-1.5" />
        <p role="status" className="sr-only">{timeNotice}</p>
      </div>

      {preview && (
        <p role="status" className="mb-4 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
          Pré-visualização: você vê o exame como o estudante, mas o tempo não corre e as respostas não são enviadas.
        </p>
      )}

      <div className={`${colors.header} border rounded-xl p-4 mb-6 flex flex-wrap gap-4 text-sm ${colors.info}`}>
        <span className="font-medium">{quiz.title}</span>
        <span className="opacity-40">·</span>
        <span>{totalQuestions} questões</span>
        {block.activity?.time_limit_minutes && (
          <><span className="opacity-40">·</span>
          <span>{block.activity.time_limit_minutes} min</span></>
        )}
        {block.activity?.passing_score && (
          <><span className="opacity-40">·</span>
          <span>Aprovação: {block.activity.passing_score}%</span></>
        )}
      </div>

      <div className="space-y-5">
        {quiz.questions.map((q: StudentBlockQuizQuestion, idx: number) => (
          <fieldset key={q.id}
            className={`rounded-xl border p-5 transition-colors ${answers[q.id] ? 'border-primary-soft-border bg-white' : 'border-slate-200 bg-white'}`}>
            <legend className="sr-only">Questão {idx + 1}: {q.statement}</legend>
            <div className="flex items-start gap-3 mb-4" aria-hidden="true">
              <span className={`flex-shrink-0 inline-flex items-center justify-center w-7 h-7 rounded-full text-xs font-bold ${answers[q.id] ? 'bg-primary-soft text-primary' : 'bg-slate-100 text-slate-600'}`}>
                {idx + 1}
              </span>
              <p className="font-medium text-slate-800 text-sm leading-relaxed">{q.statement}</p>
            </div>
            <div className="space-y-2 pl-10">
              {q.options.map(opt => (
                <label key={opt.id}
                  className={`flex items-start gap-3 p-3 rounded-xl cursor-pointer border transition-all text-sm ${answers[q.id] === opt.id ? 'bg-primary-soft border-primary text-primary-soft-foreground font-medium' : 'bg-slate-50 border-slate-200 hover:border-primary-soft-border hover:bg-primary-soft/50 text-slate-700'}`}>
                  <input type="radio" name={q.id} value={opt.id}
                    checked={answers[q.id] === opt.id}
                    onChange={() => setAnswer(q.id, opt.id)}
                    className="mt-0.5 accent-primary flex-shrink-0" />
                  {opt.option_text}
                </label>
              ))}
            </div>
          </fieldset>
        ))}
      </div>

      <div className="mt-8 pt-6 border-t border-slate-200 space-y-3">
        {submitError && (
          <div role="alert" className="flex items-center gap-2 text-red-600 text-sm">
            <AlertTriangle className="w-4 h-4" />{submitError}
          </div>
        )}
        <div className="flex items-center justify-between text-xs text-slate-500 mb-2">
          <span>
            {totalQuestions - answeredCount > 0
              ? `${totalQuestions - answeredCount} questão(ões) sem resposta — contarão como zero`
              : 'Todas as questões respondidas'}
          </span>
          <Badge variant="outline" className={progressPct === 100 ? 'text-primary border-primary-soft-border' : ''}>
            {progressPct}%
          </Badge>
        </div>
        {expired ? (
          <Link href={`/student/courses/${courseId}/lessons/${lessonId}`}>
            <Button className="w-full" size="lg"><ArrowLeft className="w-4 h-4 mr-2" />Voltar à Aula</Button>
          </Link>
        ) : (
        <Button onClick={() => (totalQuestions - answeredCount > 0 ? setConfirmBlank(true) : handleSubmit())} disabled={preview || submitting || answeredCount === 0}
          className={`w-full ${colors.btn} text-white`} size="lg">
          {submitting
            ? <><Loader2 className="w-4 h-4 animate-spin mr-2" />Enviando...</>
            : <><CheckCircle2 className="w-4 h-4 mr-2" />Finalizar Exame ({answeredCount}/{totalQuestions})</>}
        </Button>
        )}
      </div>

      <AlertDialog open={confirmBlank} onOpenChange={setConfirmBlank}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Enviar com questões em branco?</AlertDialogTitle>
            <ModalIllustration name="enviarQuizBranco" />
            <AlertDialogDescription>
              {totalQuestions - answeredCount} questão(ões) sem resposta contarão como zero. Depois do envio não dá para alterar.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Voltar ao exame</AlertDialogCancel>
            <AlertDialogAction onClick={() => { setConfirmBlank(false); handleSubmit(); }}>Enviar mesmo assim</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
