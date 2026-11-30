/**
 * Ilustrações dos modais de confirmação, num lugar só. Os arquivos ficam em `public/modais/` (WebP, 720 px de largura).
 * Várias situações parecidas reaproveitam a mesma imagem.
 */
export interface ModalImage {
  src: string;
  width: number;
  height: number;
}

export const modalImages = {
  /** sair do curso (estudante) */
  sairDoCurso: { src: '/modais/sair_do_curso.webp', width: 720, height: 359 },
  /** sair do servidor Discord do curso (estudante) */
  sairDiscord: { src: '/modais/sair_discord.webp', width: 720, height: 480 },
  /** excluir curso, excluir aula */
  excluirItem: { src: '/modais/excluir_item.webp', width: 720, height: 480 },
  /** remover um estudante do curso */
  removerAluno: { src: '/modais/remover_aluno.webp', width: 720, height: 480 },
  /** remover um bloco, ou blocos com progresso, de uma aula */
  removerBlocos: { src: '/modais/remover_blocos.webp', width: 720, height: 480 },
  /** gerar um novo código de convite */
  trocarCodigoCurso: { src: '/modais/trocar_codigo_curso.webp', width: 720, height: 480 },
  /** excluir quiz, excluir questão */
  excluirQuizQuestao: { src: '/modais/excluir_quiz_questao.webp', width: 720, height: 480 },
  /** desvincular o servidor Discord de um curso */
  desvincularServidor: { src: '/modais/desvincular_servidor.webp', width: 720, height: 720 },
  /** enviar quiz ou exame com questões em branco */
  enviarQuizBranco: { src: '/modais/enviar_quiz_branco.webp', width: 720, height: 480 },
} as const satisfies Record<string, ModalImage>;

export type ModalImageKey = keyof typeof modalImages;
