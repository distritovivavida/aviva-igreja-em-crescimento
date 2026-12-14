export function formatRoleLabel(role: 'PRIMARY_ADMIN' | 'ADMIN' | 'VIEWER'): string {
  switch (role) {
    case 'PRIMARY_ADMIN':
      return 'Administrador principal (Pastor)';
    case 'ADMIN':
      return 'Administrador';
    case 'VIEWER':
      return 'Visualizador';
  }
}

export function formatDateBR(isoOrDateOnly: string | null | undefined, timeZone?: string): string {
  if (!isoOrDateOnly) return '—';
  if (/^\d{4}-\d{2}-\d{2}$/.test(isoOrDateOnly)) {
    const [y, m, d] = isoOrDateOnly.split('-');
    return `${d}/${m}/${y}`;
  }
  const date = new Date(isoOrDateOnly);
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    ...(timeZone ? { timeZone } : {}),
  }).format(date);
}

export function formatDateTimeBR(iso: string | null | undefined, timeZone?: string): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    ...(timeZone ? { timeZone } : {}),
  }).format(date);
}

export function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'U';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}
