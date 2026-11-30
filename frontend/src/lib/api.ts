const BASE_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001';

export class ApiError extends Error {
  status: number;
  code?: string;
  data?: Record<string, unknown>;
  constructor(message: string, status: number, code?: string, data?: Record<string, unknown>) {
    super(message);
    this.status = status;
    this.code = code;
    this.data = data;
  }
}

async function request<T>(path: string, options?: RequestInit): Promise<T> {
  const token = typeof window !== 'undefined' ? localStorage.getItem('auth_token') : null;

  const res = await fetch(`${BASE_URL}${path}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(options?.headers ?? {}),
    },
  });

  if (res.status === 401) {
    if (typeof window !== 'undefined') {
      localStorage.removeItem('auth_token');
      window.location.href = '/login';
    }
    throw new Error('Unauthorized');
  }

  if (!res.ok) {
    const error = await res.json().catch(() => ({ error: 'Erro desconhecido' }));
    // professor em pré-visualização: o layout do estudante avisa que a ação não foi registrada
    if (error.code === 'preview_readonly' && typeof window !== 'undefined') window.dispatchEvent(new Event('eduhub:preview-readonly'));
    throw new ApiError(error.error ?? 'Erro na requisição', res.status, error.code, error);
  }
  if (res.status === 204) return undefined as T;
  return res.json();
}

export interface Course {
  id: string;
  title: string;
  description: string | null;
  category: string | null;
  objectives: string | null;
  start_date: string | null;
  end_date: string | null;
  status: string;
  invite_code: string | null;
  created_at: string;
  _count: { units: number; enrollments: number };
}

export interface CoursePublic {
  id: string;
  title: string;
  description: string | null;
  category: string | null;
  objectives: string | null;
  start_date: string | null;
  end_date: string | null;
  status: string;
  invite_code: string | null;
  teacher: { id: string; name: string; avatar: string | null };
  enrollments: number;
}

export interface CreateCourseInput {
  title: string;
  description?: string;
  category?: string;
  objectives?: string;
  start_date?: string;
  end_date?: string;
  teacher_id?: string;
}

export interface UpdateCourseInput extends Partial<CreateCourseInput> {
  status?: string;
}

export interface Unit {
  id: string;
  course_id: string;
  title: string;
  description: string | null;
  pedagogical_guidance: string | null;
  sequence_order: number;
  status: string;
  is_published: boolean;
  created_at: string;
  _count: { blocks: number };
  /** blocos que acontecem no Discord (interação e revisão guiada); só vem na lista de aulas do curso */
  discord_blocks?: number;
  /** estava publicada com blocos do Discord e voltou a rascunho ao desvincular o servidor */
  needs_republish?: boolean;
}

export interface CreateUnitInput {
  title: string;
  description?: string;
  pedagogical_guidance?: string;
}

export interface UpdateUnitInput extends Partial<CreateUnitInput> {
  status?: string;
  is_published?: boolean;
}

export const unitsApi = {
  listByCourse: (courseId: string) =>
    request<Unit[]>(`/api/units/course/${courseId}`),

  get: (id: string) => request<Unit>(`/api/units/${id}`),

  create: (courseId: string, data: CreateUnitInput) =>
    request<Unit>('/api/units', {
      method: 'POST',
      body: JSON.stringify({ ...data, course_id: courseId }),
    }),

  update: (id: string, data: UpdateUnitInput) =>
    request<Unit>(`/api/units/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    }),

  reorder: (items: { id: string; sequence_order: number }[]) =>
    request<void>('/api/units/reorder', {
      method: 'PATCH',
      body: JSON.stringify({ items }),
    }),

  delete: (id: string) =>
    request<void>(`/api/units/${id}`, { method: 'DELETE' }),

  /** Cria a aula já com os blocos, em uma transação. */
  createWithStructure: (data: { course_id: string; title: string; description?: string | null; pedagogical_guidance?: string | null; blocks: StructureBlockPayload[] }) =>
    request<StructureResult>('/api/units/structure', { method: 'POST', body: JSON.stringify(data) }),

  /** Salva informações e blocos da aula de uma vez (o "Salvar" da edição). Pode responder 409 blocks_with_progress. */
  saveStructure: (id: string, data: StructurePayload) =>
    request<StructureResult>(`/api/units/${id}/structure`, { method: 'PUT', body: JSON.stringify(data) }),
};

export interface StructureBlockPayload {
  id: string;
  title: string;
  block_type: string;
  is_required: boolean;
  enabled: boolean;
  config_json?: Record<string, unknown> | null;
}

export interface StructurePayload {
  title?: string;
  description?: string | null;
  pedagogical_guidance?: string | null;
  blocks: StructureBlockPayload[];
  force?: boolean;
}

export interface StructureResult {
  unit: Unit;
  blocks: ApiBlock[];
  idMap: Record<string, string>;
}

export interface ApiBlock {
  id: string;
  unit_id: string;
  title: string;
  block_type: string;
  sequence_order: number;
  is_required: boolean;
  status: string;
  completion_mode: string;
  config_json: Record<string, unknown> | null;
}

export const blocksApi = {
  listByUnit: (unitId: string) =>
    request<ApiBlock[]>(`/api/blocks/unit/${unitId}`),

  create: (data: { unit_id: string; title: string; block_type: string; is_required?: boolean; config_json?: Record<string, unknown> }) =>
    request<ApiBlock>('/api/blocks', { method: 'POST', body: JSON.stringify(data) }),

  update: (id: string, data: { title?: string; is_required?: boolean; status?: string; config_json?: Record<string, unknown> }) =>
    request<ApiBlock>(`/api/blocks/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),

  reorder: (items: { id: string; sequence_order: number }[]) =>
    request<{ ok: boolean }>('/api/blocks/reorder', { method: 'PATCH', body: JSON.stringify(items) }),

  delete: (id: string) =>
    request<void>(`/api/blocks/${id}`, { method: 'DELETE' }),
};

export interface QuizOption {
  id: string;
  question_id: string;
  option_text: string;
  is_correct: boolean;
  sequence_order: number;
}

export interface QuizQuestion {
  id: string;
  quiz_id: string;
  statement: string;
  question_type: string;
  sequence_order: number;
  score: number;
  options: QuizOption[];
}

export interface Quiz {
  id: string;
  title: string;
  description: string | null;
  created_by: string;
  created_at: string;
  _count?: { questions: number };
  questions?: QuizQuestion[];
}

export const quizzesApi = {
  list: () => request<Quiz[]>('/api/quizzes'),

  get: (id: string) => request<Quiz>(`/api/quizzes/${id}`),

  create: (data: { title: string; description?: string }) =>
    request<Quiz>('/api/quizzes', { method: 'POST', body: JSON.stringify(data) }),

  update: (id: string, data: { title?: string; description?: string }) =>
    request<Quiz>(`/api/quizzes/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),

  delete: (id: string) =>
    request<void>(`/api/quizzes/${id}`, { method: 'DELETE' }),

  addQuestion: (quizId: string, data: { statement: string; score?: number }) =>
    request<QuizQuestion>(`/api/quizzes/${quizId}/questions`, { method: 'POST', body: JSON.stringify(data) }),

  updateQuestion: (id: string, data: { statement?: string; score?: number }) =>
    request<QuizQuestion>(`/api/quizzes/questions/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),

  deleteQuestion: (id: string) =>
    request<void>(`/api/quizzes/questions/${id}`, { method: 'DELETE' }),

  reorderQuestions: (quizId: string, items: { id: string; sequence_order: number }[]) =>
    request<void>(`/api/quizzes/${quizId}/questions/reorder`, { method: 'PATCH', body: JSON.stringify({ items }) }),

  addOption: (questionId: string, data: { option_text: string; is_correct?: boolean }) =>
    request<QuizOption>(`/api/quizzes/questions/${questionId}/options`, { method: 'POST', body: JSON.stringify(data) }),

  updateOption: (id: string, data: { option_text?: string; is_correct?: boolean }) =>
    request<QuizOption>(`/api/quizzes/options/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),

  deleteOption: (id: string) =>
    request<void>(`/api/quizzes/options/${id}`, { method: 'DELETE' }),
};

export interface DiscordServer {
  id: string;
  course_id: string;
  teacher_id: string;
  discord_guild_id: string;
  server_name: string;
  is_active: boolean;
  discord_invite_url?: string | null;
  channels: DiscordChannel[];
}

export interface DiscordChannel {
  id: string;
  server_id: string;
  discord_channel_id: string;
  name: string;
  channel_type: string;
  is_active: boolean;
}

export interface PublishedChannel {
  label: string;
  kind: 'interaction' | 'guided_stage' | 'announcement';
  status: 'created' | 'reused';
}

export interface PublishFailure {
  label: string;
  kind: PublishedChannel['kind'];
  message: string;
}

export interface PublishLessonResult {
  ok?: boolean;
  created: number;
  channels: PublishedChannel[];
  failures: PublishFailure[];
}

/** o que se perde ao desvincular o servidor do curso */
export interface UnlinkImpact {
  linked: boolean;
  lessons: number;
  discordBlocks: number;
  students: number;
}

export const discordApi = {
  getServer: (courseId: string) =>
    request<DiscordServer>(`/api/discord/server/${courseId}`),

  linkServer: (data: { course_id: string; teacher_id?: string; discord_guild_id: string; server_name: string }) =>
    request<DiscordServer>('/api/discord/server', { method: 'POST', body: JSON.stringify(data) }),

  unlinkImpact: (courseId: string) =>
    request<UnlinkImpact>(`/api/discord/server/${courseId}/unlink-impact`),

  /** `deleteChannels`: apaga também, no servidor, os canais e categorias que a plataforma criou */
  unlinkServer: (courseId: string, options: { deleteChannels?: boolean } = {}) =>
    request<void>(`/api/discord/server/${courseId}${options.deleteChannels ? '?delete_channels=true' : ''}`, { method: 'DELETE' }),

  regenerateInvite: (courseId: string) =>
    request<{ discord_invite_url: string }>(`/api/discord/server/${courseId}/regenerate-invite`, { method: 'POST' }),

  /** Reaplica o acesso dos estudantes aos canais das aulas publicadas e informa quem está sem Discord vinculado. */
  syncAccess: (courseId: string) =>
    request<{ synced_units: number; students_with_discord: number; students_without_discord: string[] }>(
      `/api/discord/server/${courseId}/sync`, { method: 'POST' }),

  getUserGuilds: () =>
    request<{ id: string; name: string; icon: string | null; owner: boolean }[]>('/api/discord/user-guilds'),

  checkBotStatus: (guildId: string) =>
    request<{ inGuild: boolean; hasCommunity: boolean }>(`/api/discord/bot-status/${guildId}`),

  getChannels: (guildId: string) =>
    request<{ id: string; name: string; type: number }[]>(`/api/discord/channels/${guildId}`),

  /**
   * Publica os canais da aula. O servidor trabalha em segundo plano; aqui a chamada espera o fim consultando o andamento,
   * então quem usa recebe o mesmo resultado (ou o mesmo erro, com a lista de falhas) de antes.
   */
  publishLesson: async (unitId: string, body?: { newBlockTypes?: string[] }): Promise<PublishLessonResult> => {
    await request<{ status: string }>(`/api/discord/publish-lesson/${unitId}`, {
      method: 'POST',
      body: body ? JSON.stringify(body) : undefined,
    });
    const giveUpAt = Date.now() + 10 * 60 * 1000;
    let wait = 600;
    while (Date.now() < giveUpAt) {
      await new Promise((resolve) => setTimeout(resolve, wait));
      wait = 1500;
      const state = await request<{ status: 'running' | 'done' | 'idle'; httpStatus?: number; body?: Record<string, unknown> }>(
        `/api/discord/publish-lesson/${unitId}/status`,
      );
      if (state.status === 'running') continue;
      if (state.status === 'idle') {
        throw new ApiError('Não foi possível confirmar a publicação (o servidor pode ter reiniciado). Confira os canais e tente de novo.', 500);
      }
      const status = state.httpStatus ?? 500;
      if (status < 400) return state.body as unknown as PublishLessonResult;
      throw new ApiError(String(state.body?.error ?? 'Falha ao publicar a aula'), status, undefined, state.body);
    }
    throw new ApiError('A publicação está demorando mais que o normal. Confira os canais no Discord daqui a pouco.', 504);
  },
};

export const coursesApi = {
  list: () => request<Course[]>('/api/courses'),

  get: (id: string) => request<Course>(`/api/courses/${id}`),

  create: (data: CreateCourseInput) =>
    request<Course>('/api/courses', {
      method: 'POST',
      body: JSON.stringify(data),
    }),

  update: (id: string, data: UpdateCourseInput) =>
    request<Course>(`/api/courses/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    }),

  delete: (id: string) =>
    request<void>(`/api/courses/${id}`, { method: 'DELETE' }),

  getByInviteCode: (code: string) =>
    request<CoursePublic>(`/api/courses/join/${code}`),

  /** Estudantes removidos do curso (podem ser restaurados). */
  listRemovedStudents: (id: string) =>
    request<{ id: string; name: string; email: string }[]>(`/api/courses/${id}/students/removed`),

  removeStudent: (id: string, studentId: string) =>
    request<void>(`/api/courses/${id}/students/${studentId}`, { method: 'DELETE' }),

  restoreStudent: (id: string, studentId: string) =>
    request<{ ok: boolean }>(`/api/courses/${id}/students/${studentId}/restore`, { method: 'POST' }),

  regenerateInviteCode: (id: string) =>
    request<{ invite_code: string }>(`/api/courses/${id}/invite/regenerate`, { method: 'POST' }),

  joinByCode: (code: string) =>
    request<{ ok: boolean; course_id: string }>(`/api/courses/join/${code}`, { method: 'POST' }),
};

export const authApi = {
  completeProfile: (role: 'teacher' | 'student') =>
    request<{ token: string }>('/api/auth/complete-profile', {
      method: 'POST',
      body: JSON.stringify({ role }),
    }),
};

export interface StudentCourse {
  id: string;
  title: string;
  description: string | null;
  category: string | null;
  status: string;
  teacher: { id: string; name: string; avatar: string | null };
  enrolled_at: string;
  total_units: number;
  progress: number;
}

export interface StudentUnit {
  id: string;
  title: string;
  description: string | null;
  sequence_order: number;
  is_published: boolean;
  total_blocks: number;
  countable_blocks: number;
  completed_blocks: number;
  progress: number;
  is_complete: boolean;
  is_locked: boolean;
  has_interaction: boolean;
}

export interface StudentDiscordServer {
  id: string;
  server_name: string;
  discord_guild_id: string;
  is_active: boolean;
  discord_invite_url?: string | null;
}

export interface StudentCourseDetail extends Omit<StudentCourse, 'total_units'> {
  units: StudentUnit[];
  objectives: string | null;
  start_date: string | null;
  end_date: string | null;
  invite_code: string | null;
  discord_server: StudentDiscordServer | null;
  requires_discord: boolean;
  /** professor do curso vendo como estudante */
  preview?: boolean;
}

export interface StudentBlockContent {
  id: string;
  content_type: string;
  body_text: string | null;
  url: string | null;
  open_in_new_tab: boolean;
  require_full_watch: boolean;
}

export interface StudentBlockQuizOption {
  id: string;
  option_text: string;
  sequence_order: number;
}

export interface StudentBlockQuizQuestion {
  id: string;
  statement: string;
  score: number;
  sequence_order: number;
  options: StudentBlockQuizOption[];
}

export interface StudentBlockActivity {
  id: string;
  activity_type: string;
  passing_score: number | null;
  max_attempts: number | null;
  time_limit_minutes: number | null;
  description: string | null;
  quiz: {
    id: string;
    title: string;
    questions: StudentBlockQuizQuestion[];
  } | null;
}

export interface StudentBlockInteraction {
  id: string;
  interaction_type: string;
  title: string | null;
  initial_message: string | null;
  channel: { id: string; name: string; channel_type: string; discord_channel_id: string } | null;
}

export interface StudentBlockConsolidation {
  id: string;
  consolidation_type: string;
  title: string | null;
  summary_text: string | null;
}

export interface StudentBlock {
  id: string;
  title: string;
  block_type: string;
  sequence_order: number;
  is_required: boolean;
  completion_mode: string;
  config_json: Record<string, unknown> | null;
  student_status: 'completed' | 'available' | 'locked' | 'absent';
  attempts_done: number;
  latest_score: number | null;
  latest_passed: boolean | null;
  /** só em blocos de avaliação */
  evaluation_result?: EvaluationResult | null;
  /** link direto do canal no Discord (interação e revisão guiada) */
  discord_url?: string | null;
  /** bloco do Discord sem canal (servidor trocado ou desvinculado) */
  discord_unavailable?: boolean;
  content: StudentBlockContent | null;
  activity: StudentBlockActivity | null;
  interaction: StudentBlockInteraction | null;
  consolidation: StudentBlockConsolidation | null;
}

export interface StudentUnitDetail {
  id: string;
  title: string;
  description: string | null;
  pedagogical_guidance: string | null;
  course: { id: string; title: string };
  blocks: StudentBlock[];
  /** professor do curso vendo como estudante: nada é salvo */
  preview?: boolean;
}

export interface QuizAttemptInfo {
  attempt_id: string;
  started_at: string;
  deadline_at: string | null;
  server_now: string;
  time_limit_minutes: number | null;
}

export interface QuizSubmitResult {
  score: number;
  blank_questions?: number;
  total_score: number;
  score_percent: number;
  passed: boolean;
  attempt_number: number;
  max_attempts: number;
  responses: { question_id: string; is_correct: boolean }[];
}

export const studentApi = {
  getCourses: () => request<StudentCourse[]>('/api/student/courses'),

  getCourse: (id: string) => request<StudentCourseDetail>(`/api/student/courses/${id}`),

  getUnit: (id: string) => request<StudentUnitDetail>(`/api/student/units/${id}`),

  completeBlock: (blockId: string) =>
    request<{ ok: boolean }>(`/api/student/blocks/${blockId}/complete`, { method: 'POST' }),

  syncDiscord: (unitId: string) =>
    request<{ ok: boolean }>(`/api/student/units/${unitId}/sync-discord`, { method: 'POST' }).catch(() => {}),

  /** Abre (ou retoma) a tentativa; o servidor guarda o início e calcula o prazo. */
  startAttempt: (blockId: string) =>
    request<QuizAttemptInfo>(`/api/student/blocks/${blockId}/attempt`, { method: 'POST' }),

  submitQuiz: (blockId: string, answers: { question_id: string; option_id: string }[]) =>
    request<QuizSubmitResult>(`/api/student/blocks/${blockId}/quiz`, {
      method: 'POST',
      body: JSON.stringify({ answers }),
    }),

  submitAssignment: (blockId: string, data: {
    file_url?: string;
    text_content?: string;
    link_url?: string;
    submission_type: string;
  }) =>
    request<{ ok: boolean; attempt_number: number }>(`/api/student/blocks/${blockId}/assignment`, {
      method: 'POST',
      body: JSON.stringify(data),
    }),

  /** Sai do curso: o progresso fica guardado e o mesmo código de convite reabre a matrícula. */
  leaveCourse: (courseId: string) =>
    request<{ ok: boolean }>(`/api/student/courses/${courseId}/leave`, { method: 'POST' }),

  checkDiscordMembership: (courseId: string) =>
    request<{ inServer: boolean; reason?: string; invite_url?: string | null }>(`/api/student/discord-membership/${courseId}`),

  leaveDiscordServer: (courseId: string) =>
    request<{ ok: boolean }>(`/api/student/discord-leave/${courseId}`, { method: 'POST' }),
};

/** Nota final de um bloco de avaliação, calculada no servidor com as mesmas regras usadas para aprovar. */
export type EvaluationResult =
  | { status: 'ready'; score: number; unit: 'percent' | 'points'; passing_score: number; passed: boolean }
  | { status: 'waiting'; done: number; total: number }
  | { status: 'unavailable' };

export interface TeacherBlock {
  id: string;
  title: string;
  block_type: string;
  sequence_order: number;
  is_required: boolean;
  /** estudantes que já abriram o bloco (têm algum progresso) */
  students_accessed: number;
  students_completed: number;
  /** títulos dos blocos obrigatórios que precisam ser concluídos antes deste */
  requires: string[];
  /** link direto do canal no Discord (interação e revisão guiada publicadas) */
  discord_url: string | null;
  /** bloco do Discord sem canal (servidor trocado ou desvinculado) */
  discord_unavailable?: boolean;
  /** encontro de voz: tem lista de presença */
  has_attendance: boolean;
}

export type AttendanceStatus = 'present' | 'absent' | 'pending';

export interface AttendanceRow {
  student_id: string;
  name: string;
  email: string;
  status: AttendanceStatus;
  /** ajustado pelo professor */
  manual: boolean;
  first_joined_at: string | null;
  total_seconds: number;
}

export interface BlockAttendance {
  block: { id: string; title: string; unit_id: string; course_id: string };
  supported: boolean;
  scheduled_at: string | null;
  ended: boolean;
  join_window_minutes: number;
  rows: AttendanceRow[];
  summary: { total: number; present: number; absent: number; pending: number };
}

/** Critério de risco calculado no servidor (ainda não iniciou, ou pouco progresso e sem atividade). */
export interface StudentRisk {
  is_at_risk: boolean;
  reason: string | null;
}

export interface RiskSummary {
  total: number;
  completed: number;
  in_progress: number;
  not_started: number;
  at_risk: number;
}

export interface TeacherStudentRow {
  id: string;
  name: string;
  avatar: string | null;
  email: string;
  completed_blocks: number;
  countable_blocks: number;
  progress: number;
  status: 'not_started' | 'in_progress' | 'at_risk' | 'completed';
  risk: StudentRisk;
  last_access: string | null;
  block_completions: Record<string, boolean>;
}

export interface UnitProgressData {
  unit: { id: string; title: string; course_id: string; status: string; is_published: boolean };
  course: { id: string; title: string };
  discord: { server_url: string; invite_url: string | null } | null;
  blocks: TeacherBlock[];
  students: TeacherStudentRow[];
  summary: RiskSummary;
}

export interface TeacherQuizResponse {
  question_id: string;
  statement: string;
  is_correct: boolean;
  selected_option_text: string | null;
}

export interface TeacherSubmission {
  id: string;
  submitted_at: string;
  score: number | null;
  total_score: number;
  is_approved: boolean | null;
  feedback_text: string | null;
  submission_data: Record<string, unknown> | null;
  responses: TeacherQuizResponse[];
}

export interface TeacherBlockDetail {
  id: string;
  title: string;
  block_type: string;
  sequence_order: number;
  is_completed: boolean;
  completed_at: string | null;
  latest_score: number | null;
  latest_passed: boolean | null;
  attempts: number;
  activity_type: string | null;
  content_info: { content_type: string; url: string | null; body_text: string | null } | null;
  interaction_info: { interaction_type: string; min_messages: number } | null;
  consolidation_type: string | null;
  evaluation_type: string | null;
  evaluation_result: EvaluationResult | null;
  /** ids dos blocos que entram na avaliação */
  evaluation_blocks: string[];
  submission: TeacherSubmission | null;
}

export interface StudentProgressDetail {
  student: { id: string; name: string; email: string; avatar: string | null };
  unit: { id: string; title: string; course_id: string };
  course: { id: string; title: string };
  progress: number;
  completed_blocks: number;
  countable_blocks: number;
  status: 'not_started' | 'in_progress' | 'at_risk' | 'completed';
  last_access: string | null;
  started_at: string | null;
  completed_at: string | null;
  blocks: TeacherBlockDetail[];
}

export interface CourseUnitSummary {
  id: string;
  title: string;
  sequence_order: number;
}

export interface CourseStudentRow {
  id: string;
  name: string;
  email: string;
  avatar: string | null;
  overall_status: 'not_started' | 'in_progress' | 'at_risk' | 'completed';
  overall_progress: number;
  risk: StudentRisk;
  last_access: string | null;
  unit_statuses: Record<string, {
    status: string;
    progress: number;
    completed_blocks: number;
    countable_blocks: number;
    last_access: string | null;
  }>;
}

export interface CourseStudentsProgress {
  course: { id: string; title: string };
  units: CourseUnitSummary[];
  students: CourseStudentRow[];
  summary: RiskSummary;
}

export const teacherApi = {
  getAttendance: (blockId: string) =>
    request<BlockAttendance>(`/api/teacher/blocks/${blockId}/attendance`),

  setAttendance: (blockId: string, studentId: string, status: 'present' | 'absent' | null) =>
    request<BlockAttendance>(`/api/teacher/blocks/${blockId}/attendance/${studentId}`, {
      method: 'PUT',
      body: JSON.stringify({ status }),
    }),

  getUnitProgress: (unitId: string) =>
    request<UnitProgressData>(`/api/teacher/units/${unitId}/progress`),

  getStudentProgress: (unitId: string, studentId: string) =>
    request<StudentProgressDetail>(`/api/teacher/units/${unitId}/students/${studentId}`),

  getCourseStudentsProgress: (courseId: string) =>
    request<CourseStudentsProgress>(`/api/teacher/courses/${courseId}/students-progress`),

  gradeSubmission: (submissionId: string, data: { score: number; feedback_text?: string; is_approved: boolean }) =>
    request<{ ok: boolean }>(`/api/teacher/submissions/${submissionId}/grade`, {
      method: 'POST',
      body: JSON.stringify(data),
    }),

  setBlockGrade: (blockId: string, studentId: string, data: { score: number; is_approved: boolean }) =>
    request<{ ok: boolean }>(`/api/teacher/blocks/${blockId}/students/${studentId}/grade`, {
      method: 'POST',
      body: JSON.stringify(data),
    }),
};
