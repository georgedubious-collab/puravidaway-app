/**
 * Spam filter for the website contact form (src/app/contact/actions.ts).
 *
 * Catches the two kinds that reach us in practice:
 *  - SEO and "search engine index" sales pitches ("Add your site to Google's Search Index…").
 *  - Senders using a look-alike of our own domain (search-costaricaprivatetransfers.com).
 *
 * Kept deliberately narrow: a real traveller who mentions Google or our website must still
 * get through (cases in scripts/test-contact-spam.mjs). Spam is dropped quietly: the sender
 * sees "message sent", nothing is emailed or stored.
 */

const OUR_DOMAIN = "costaricaprivatetransfers.com";
const OUR_NAME = "costaricaprivatetransfers";

/** Phrases that only appear in SEO / directory-listing sales pitches. */
const PITCH = [
  /\bsearch(?:\s+engine)?\s+index/i,
  /\bindexsubmit\b/i,
  /\bsubmit\s+(?:your|the)\s+(?:site|website|url|domain)\b/i,
  /\b(?:register|list|add)\s+\S+\s+(?:in|on|to)\s+(?:google|bing)(?:'s)?\b(?:\s+and\s+(?:google|bing))?\s+(?:search|index)/i,
  /\bfirst\s+page\s+of\s+google\b/i,
  /\bseo\s+(?:services?|packages?|experts?|agency|audit)\b/i,
  /\bbacklinks?\b/i,
  /\bsearch\s+engines?\s+today\b/i,
];

function domainOf(email: string): string {
  return email.slice(email.lastIndexOf("@") + 1).toLowerCase();
}

/** A sender domain that contains our name but isn't our domain (or a subdomain of it). */
function isLookAlikeSender(email: string): boolean {
  const domain = domainOf(email);
  if (domain === OUR_DOMAIN || domain.endsWith(`.${OUR_DOMAIN}`)) return false;
  return domain.includes(OUR_NAME);
}

export function looksLikeContactSpam({ email, message }: { email: string; message: string }): boolean {
  if (isLookAlikeSender(email)) return true;
  return PITCH.some((re) => re.test(message));
}
