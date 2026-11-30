'use client';

import { useCallback, useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { teacherApi, type AttendanceRow, type AttendanceStatus, type BlockAttendance } from '@/lib/api';

const statusLabel: Record<AttendanceStatus, string> = { present: 'Presente', absent: 'Ausente', pending: 'Aguardando' };
const statusClass: Record<AttendanceStatus, string> = {
  present: 'border-green-200 bg-green-100 text-green-700',
  absent: 'border-red-200 bg-red-100 text-red-700',
  pending: 'border-slate-200 bg-slate-100 text-slate-700',
};

function formatDuration(seconds: number) {
  if (seconds <= 0) return '—';
  const minutes = Math.round(seconds / 60);
  if (minutes < 1) return 'menos de 1 min';
  if (minutes < 60) return `${minutes} min`;
  return `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
}

/** Lista de presença de um encontro de voz, com ajuste manual do professor. */
export function AttendanceDialog({ blockId, title, open, onClose }: { blockId: string; title: string; open: boolean; onClose: () => void }) {
  const [data, setData] = useState<BlockAttendance | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState<string | null>(null);

  const load = useCallback(() => {
    setLoading(true);
    setError(null);
    teacherApi.getAttendance(blockId)
      .then(setData)
      .catch(() => setError('Não foi possível carregar a presença.'))
      .finally(() => setLoading(false));
  }, [blockId]);

  useEffect(() => { if (open) load(); }, [open, load]);

  async function adjust(row: AttendanceRow, status: 'present' | 'absent' | null) {
    setSaving(row.student_id);
    setError(null);
    try {
      setData(await teacherApi.setAttendance(blockId, row.student_id, status));
    } catch {
      setError('Não foi possível salvar o ajuste. Tente de novo.');
    } finally {
      setSaving(null);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next) onClose(); }}>
      <DialogContent className="max-h-[85vh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Presença: {title}</DialogTitle>
          <DialogDescription>
            {data?.scheduled_at
              ? `Encontro em ${new Date(data.scheduled_at).toLocaleString('pt-BR')}. `
              : 'Encontro sem horário marcado. '}
            O bot registra quem entra no canal de voz{data ? ` até ${data.join_window_minutes} min depois do horário` : ''}. Passada a janela de entrada, quem não entrou aparece como ausente.
          </DialogDescription>
        </DialogHeader>

        {loading && !data && <Loader2 className="mx-auto my-6 h-6 w-6 animate-spin text-primary" aria-label="Carregando" />}
        {error && <p role="alert" className="text-sm text-red-700">{error}</p>}

        {data && (
          <>
            <p className="text-sm text-slate-700">
              {data.summary.present} presente(s), {data.summary.absent} ausente(s), {data.summary.pending} aguardando, de {data.summary.total} matriculado(s).
            </p>
            {data.rows.length === 0 ? (
              <p className="py-4 text-center text-sm text-slate-600">Nenhum estudante matriculado.</p>
            ) : (
              <ul className="divide-y divide-slate-200 rounded-lg border border-slate-200">
                {data.rows.map((row) => (
                  <li key={row.student_id} className="flex flex-wrap items-center justify-between gap-3 p-3">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-slate-900">{row.name}</p>
                      <p className="text-xs text-slate-600">
                        {row.first_joined_at ? `Entrou às ${new Date(row.first_joined_at).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })} · ${formatDuration(row.total_seconds)}` : 'Sem registro no canal'}
                        {row.manual && ' · ajustado por você'}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <Badge variant="outline" className={statusClass[row.status]}>{statusLabel[row.status]}</Badge>
                      <Button size="sm" variant="outline" disabled={saving === row.student_id || row.status === 'present'} onClick={() => adjust(row, 'present')}>Marcar presente</Button>
                      <Button size="sm" variant="outline" disabled={saving === row.student_id || row.status === 'absent'} onClick={() => adjust(row, 'absent')}>Marcar ausente</Button>
                      {row.manual && <Button size="sm" variant="ghost" disabled={saving === row.student_id} onClick={() => adjust(row, null)}>Desfazer</Button>}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
