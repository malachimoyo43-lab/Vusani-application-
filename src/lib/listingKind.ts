/**
 * Classifies a marketplace listing as a Service vs physical Product.
 * Keeps Buyer Home filtering, Product Detail, Cart, and Checkout consistent.
 */
const SERVICE_CATEGORY_PATTERN =
  /service|services|consulting|repair|repairs|delivery|cleaning|tutor|tutoring|design|salon|hair|beauty service|barber|tailor|plumbing|electrician|transport|catering|photo|photography|coaching|training|legal|accounting|mechanics|install/i;

export function isServiceListing(item: {
  category?: string | null;
  type?: string | null;
  listingType?: string | null;
  title?: string | null;
}): boolean {
  const explicitType = String(item.type || item.listingType || '').trim().toLowerCase();
  if (explicitType === 'service') return true;
  if (explicitType === 'product') return false;
  const cat = String(item.category || '');
  if (SERVICE_CATEGORY_PATTERN.test(cat)) return true;
  const title = String(item.title || '');
  return /\b(service|repair|tutoring|cleaning|consulting|booking|installation|salon)\b/i.test(title);
}
