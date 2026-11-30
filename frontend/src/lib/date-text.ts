import { format, isValid, parse } from 'date-fns';

/** Date -> "yyyy-MM-dd" (formato do DatePicker). */
export const toDateText = (date?: Date): string => (date ? format(date, 'yyyy-MM-dd') : '');

/** "yyyy-MM-dd" -> Date (ou undefined se vazio/inválido). */
export const fromDateText = (text: string): Date | undefined => {
  if (!text) return undefined;
  const date = parse(text, 'yyyy-MM-dd', new Date());
  return isValid(date) ? date : undefined;
};
