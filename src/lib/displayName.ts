/**
 * Extract a clean first name for greetings so emails or long strings never cut off on mobile.
 */
export function getFirstName(
  profile: { displayName?: string | null; email?: string | null } | null | undefined,
  fallback = 'Guest'
): string {
  const display = String(profile?.displayName || '').trim();
  const email = String(profile?.email || '').trim();

  // Prefer a real display name that isn't an email address
  if (display && !display.includes('@')) {
    const token = display.split(/[\s._-]+/).filter(Boolean)[0] || '';
    const cleaned = token.replace(/\d+$/g, '').trim();
    if (cleaned) {
      return cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
    }
  }

  // Fallback to email prefix cleanly stripped of domain, separators, and trailing digits
  const source = display.includes('@') ? display : email;
  if (source) {
    const local = source.split('@')[0] || '';
    const spaced = local
      .replace(/([a-z])([A-Z])/g, '$1 $2')
      .replace(/[._-]+/g, ' ')
      .trim();
    const first = spaced.split(/\s+/).filter(Boolean)[0] || '';
    const cleaned = first.replace(/\d+/g, '').trim();
    if (cleaned) {
      return cleaned.charAt(0).toUpperCase() + cleaned.slice(1).toLowerCase();
    }
  }

  return fallback;
}
