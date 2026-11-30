'use client';

// src/app/components/ui/date-picker.tsx
// Campo de data sem depender do ícone nativo do navegador.
// Recebe e devolve texto no formato yyyy-MM-dd, o mesmo que os formulários já usam.
import { useState } from "react";
import { format, isValid, parse } from "date-fns";
import { ptBR } from "date-fns/locale";
import { CalendarIcon } from "lucide-react";
import { Button } from "./button";
import { Calendar } from "./calendar";
import { Popover, PopoverContent, PopoverTrigger } from "./popover";
import { cn } from "./utils";

interface DatePickerProps {
  id?: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  min?: string;
  max?: string;
  invalid?: boolean;
}

const toDate = (text?: string) => {
  if (!text) return undefined;
  const date = parse(text, "yyyy-MM-dd", new Date());
  return isValid(date) ? date : undefined;
};

export function DatePicker({ id, value, onChange, placeholder = "Selecionar data", min, max, invalid }: DatePickerProps) {
  const [open, setOpen] = useState(false);
  const selected = toDate(value);
  const minDate = toDate(min);
  const maxDate = toDate(max);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          id={id}
          type="button"
          variant="outline"
          aria-invalid={invalid || undefined}
          className={cn(
            "w-full justify-start bg-input-background text-left font-normal",
            !selected && "text-slate-500",
            invalid && "border-destructive",
          )}
        >
          <CalendarIcon className="mr-2 h-4 w-4 shrink-0 text-slate-600" aria-hidden="true" />
          {selected ? format(selected, "dd 'de' MMMM 'de' yyyy", { locale: ptBR }) : placeholder}
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-auto p-0" align="start">
        <Calendar
          mode="single"
          locale={ptBR}
          selected={selected}
          defaultMonth={selected ?? minDate}
          disabled={(date) => (minDate ? date < minDate : false) || (maxDate ? date > maxDate : false)}
          onSelect={(date) => {
            onChange(date ? format(date, "yyyy-MM-dd") : "");
            setOpen(false);
          }}
          initialFocus
        />
      </PopoverContent>
    </Popover>
  );
}
