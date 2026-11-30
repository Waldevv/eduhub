'use client';

import Link from 'next/link';
import { AlertTriangle, ArchiveRestore, BookOpen, Edit, Eye, Loader2, MoreVertical, Trash2, TrendingUp, Upload } from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { InfoTip } from '@/components/ui/info-tip';
import { DiscordIcon } from '@/components/auth/provider-icons';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { lessonLinks } from '@/lib/lesson-flow';
import { type Unit } from '@/lib/api';

interface LessonCardProps {
  courseId: string;
  unit: Unit;
  index: number;
  onDelete: (unit: Unit) => void;
  onPublish?: (unit: Unit) => void;
  onUnarchive?: (unit: Unit) => void;
  publishing?: boolean;
  /** o curso tem servidor Discord vinculado? (null enquanto não se sabe: não mostra o aviso) */
  discordServerLinked?: boolean | null;
}

const statusConfig: Record<string, { label: string; className: string }> = {
  draft:     { label: 'Rascunho',  className: 'border-slate-200 bg-slate-100 text-slate-700' },
  published: { label: 'Publicada', className: 'border-green-200 bg-green-100 text-green-700' },
  archived:  { label: 'Arquivada', className: 'border-amber-200 bg-amber-100 text-amber-700' },
};

export function LessonCard({ unit, index, onDelete, onPublish, onUnarchive, publishing, discordServerLinked = null }: LessonCardProps) {
  const status = statusConfig[unit.status] ?? statusConfig.draft;
  const blocks = unit._count.blocks;
  const discordBlocks = unit.discord_blocks ?? 0;
  // aula que usa o Discord em curso sem servidor vinculado: aviso amarelo
  const missingServer = discordBlocks > 0 && discordServerLinked === false;

  return (
    <Card className="transition-shadow hover:shadow-md">
      <CardContent className="p-5">
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0 flex-1">
            <div className="mb-2 flex items-center gap-2">
              <span className="text-xs font-medium text-slate-500">Aula {index}</span>
              <Badge variant="outline" className={status.className}>{status.label}</Badge>
            </div>
            <h3 className="truncate text-lg font-semibold text-slate-900">{unit.title}</h3>
            {unit.description && <p className="mt-1 line-clamp-2 text-sm text-slate-600">{unit.description}</p>}
          </div>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon" aria-label={`Ações da aula ${unit.title}`}>
                <MoreVertical />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem asChild>
                <Link href={lessonLinks.info(unit.id)}><Edit />Editar</Link>
              </DropdownMenuItem>
              <DropdownMenuItem asChild>
                <Link href={`/student/courses/${unit.course_id}/lessons/${unit.id}?preview=1`}><Eye />Visualizar como estudante</Link>
              </DropdownMenuItem>
              {unit.status === 'archived' && onUnarchive && (
                <DropdownMenuItem onClick={() => onUnarchive(unit)}><ArchiveRestore />Desarquivar</DropdownMenuItem>
              )}
              <DropdownMenuItem variant="destructive" onClick={() => onDelete(unit)}>
                <Trash2 />Excluir
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>

        <div className="my-4 flex items-center gap-2 text-sm text-slate-600">
          <BookOpen className="h-4 w-4" aria-hidden="true" />
          <span>{blocks} {blocks === 1 ? 'bloco' : 'blocos'}</span>
          {discordBlocks > 0 && (
            <span className="ml-1 inline-flex items-center gap-0.5">
              <span
                role="img"
                aria-label={missingServer ? 'Usa o Discord, mas o servidor não está vinculado' : 'Usa o Discord'}
                className={`inline-flex ${missingServer ? 'text-amber-600' : 'text-[#5865F2]'} [&>svg]:h-4 [&>svg]:w-4`}
              >
                <DiscordIcon />
              </span>
              <InfoTip label="Sobre o Discord nesta aula" side="top">
                {missingServer
                  ? 'Esta aula usa o Discord, mas o curso ainda não tem um servidor vinculado. Vincule o servidor na página do curso antes de publicar a aula.'
                  : `Esta aula tem ${discordBlocks} ${discordBlocks === 1 ? 'bloco' : 'blocos'} de interação ou revisão guiada, que acontecem no Discord.`}
              </InfoTip>
              {unit.needs_republish && (
                <InfoTip
                  icon={AlertTriangle}
                  label="Aula precisa ser publicada de novo"
                  side="top"
                  className="text-amber-600 hover:text-amber-700 focus-visible:text-amber-700"
                >
                  Esta aula já estava publicada, mas os canais do Discord foram perdidos quando o servidor foi desvinculado. Vincule um servidor e publique a aula de novo.
                </InfoTip>
              )}
            </span>
          )}
        </div>

        <div className="grid grid-cols-2 gap-2">
          <Button variant="outline" size="sm" asChild>
            <Link href={lessonLinks.info(unit.id, 'view')}><Eye />Ver estrutura</Link>
          </Button>
          {!unit.is_published && onPublish ? (
            <Button size="sm" disabled={publishing} aria-busy={publishing} aria-label={publishing ? 'Publicando a aula' : undefined} onClick={() => onPublish(unit)}>
              {publishing ? <Loader2 className="animate-spin" aria-hidden="true" /> : <><Upload />Publicar</>}
            </Button>
          ) : (
            <Button variant="outline" size="sm" asChild>
              <Link href={`/lessons/${unit.id}/monitoring`}><TrendingUp />Monitorar</Link>
            </Button>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
