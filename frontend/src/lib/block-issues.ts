import type { Block, BlockType } from '@/types/lesson';

type Config = NonNullable<Block['config']>;

/**
 * Pendências de configuração de um bloco (o que falta para ele estar pronto para os estudantes).
 * As regras seguem os padrões do modal de configuração; só alertam, não impedem a publicação.
 */
export function getBlockIssues(block: { type: BlockType; config?: Config | null }): string[] {
  const cfg = (block.config ?? {}) as Config;
  if (Object.keys(cfg).length === 0) return ['Ainda não foi configurado'];

  const issues: string[] = [];

  switch (block.type) {
    case 'content': {
      const type = cfg.contentType ?? 'text';
      if (type === 'video' && !cfg.videoUrl) issues.push('Falta o link do vídeo');
      if (type === 'text' && !cfg.text) issues.push('Falta o texto do conteúdo');
      if (type === 'file' && !cfg.fileUrl) issues.push('Falta enviar o arquivo');
      if (type === 'external' && !cfg.externalUrl) issues.push('Falta o link externo');
      break;
    }
    case 'activity':
    case 'exam': {
      const type = cfg.activityType ?? 'quiz';
      if (type === 'quiz' && !cfg.quizId) issues.push('Falta escolher o quiz');
      if (type === 'link' && !cfg.externalUrl) issues.push('Falta o link da atividade');
      break;
    }
    case 'interaction': {
      if (cfg.channelSource === 'existing' && !cfg.existingChannelId) issues.push('Falta escolher o canal do Discord');
      if (cfg.interactionType === 'thread' && !cfg.initialMessage) issues.push('Falta a mensagem inicial do tópico');
      break;
    }
    case 'consolidation': {
      const type = cfg.consolidationType ?? 'quiz';
      if (type === 'quiz' && !cfg.quizId) issues.push('Falta escolher o quiz');
      if (type === 'summary') {
        const summaryType = cfg.summaryType ?? 'text';
        if (summaryType === 'text' && !cfg.summaryText) issues.push('Falta o texto do resumo');
        if (summaryType === 'file' && !cfg.summaryFileUrl) issues.push('Falta enviar o arquivo do resumo');
      }
      break;
    }
    case 'evaluation': {
      if (!cfg.selectedBlocks || cfg.selectedBlocks.length === 0) issues.push('Falta selecionar os blocos que compõem a nota');
      if (cfg.evaluationType === 'custom' && !cfg.customFormula?.trim()) issues.push('Falta escrever a fórmula da avaliação');
      if (cfg.evaluationType === 'weighted_average' && cfg.selectedBlocks && cfg.selectedBlocks.length > 0) {
        const total = cfg.selectedBlocks.reduce((sum, id) => sum + (cfg.weights?.[id] ?? 1), 0);
        if (total <= 0) issues.push('A soma dos pesos precisa ser maior que zero');
      }
      break;
    }
  }
  return issues;
}
