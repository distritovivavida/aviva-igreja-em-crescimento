export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function normalizeTextKey(value: string): string {
  return value
    .trim()
    .replace(/\s+/g, ' ')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

export function extractEmailDomain(email: string): string {
  const normalized = normalizeEmail(email);
  const atIndex = normalized.lastIndexOf('@');
  if (atIndex < 0) return '';
  return normalized.slice(atIndex + 1);
}

export function isAllowedCorporateEmail(email: string, allowedDomains: string[]): boolean {
  const domain = extractEmailDomain(email);
  if (!domain) return false;
  return allowedDomains.some((allowed) => {
    const clean = allowed.trim().toLowerCase();
    return domain === clean || domain.endsWith(`.${clean}`);
  });
}
