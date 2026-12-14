export interface TimeInDistrict {
  years: number;
  months: number;
  days: number;
  totalDays: number;
  isFuture: boolean;
  label: string;
}

export function calculateTimeInDistrict(
  arrivalDate: Date | null | undefined,
  referenceDate: Date = new Date()
): TimeInDistrict | null {
  if (!arrivalDate) return null;

  const start = new Date(
    Date.UTC(arrivalDate.getUTCFullYear(), arrivalDate.getUTCMonth(), arrivalDate.getUTCDate())
  );
  const end = new Date(
    Date.UTC(
      referenceDate.getUTCFullYear(),
      referenceDate.getUTCMonth(),
      referenceDate.getUTCDate()
    )
  );

  const diffMs = end.getTime() - start.getTime();
  const totalDays = Math.floor(diffMs / 86_400_000);

  if (totalDays < 0) {
    const formatted = `${String(start.getUTCDate()).padStart(2, '0')}/${String(
      start.getUTCMonth() + 1
    ).padStart(2, '0')}/${start.getUTCFullYear()}`;
    return {
      years: 0,
      months: 0,
      days: 0,
      totalDays,
      isFuture: true,
      label: `Chegada prevista em ${formatted}`,
    };
  }

  let years = end.getUTCFullYear() - start.getUTCFullYear();
  let months = end.getUTCMonth() - start.getUTCMonth();
  let days = end.getUTCDate() - start.getUTCDate();

  if (days < 0) {
    months -= 1;
    const prevMonthLastDay = new Date(
      Date.UTC(end.getUTCFullYear(), end.getUTCMonth(), 0)
    ).getUTCDate();
    days += prevMonthLastDay;
  }

  if (months < 0) {
    years -= 1;
    months += 12;
  }

  const parts: string[] = [];
  if (years > 0) parts.push(`${years} ${years === 1 ? 'ano' : 'anos'}`);
  if (months > 0) parts.push(`${months} ${months === 1 ? 'mês' : 'meses'}`);
  if (parts.length === 0) {
    parts.push(`${days} ${days === 1 ? 'dia' : 'dias'}`);
  }

  return {
    years,
    months,
    days,
    totalDays,
    isFuture: false,
    label: parts.join(' e '),
  };
}
