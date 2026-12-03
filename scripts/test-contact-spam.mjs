/**
 * Cases for the contact form's spam filter (src/lib/contactSpam.ts).
 *
 *   npm run test:contact-spam        (Node 22.6+; Node runs the TypeScript directly)
 *
 * SPAM: every case must be caught. KEEP: real traveller, hotel and driver
 * messages must pass, so a filter that is too eager fails here.
 */
import { looksLikeContactSpam } from "../src/lib/contactSpam.ts";

const OUR = "costaricaprivatetransfers.com";

/** [email, message] */
const SPAM = [
  // The real one from 2026-12-02.
  [
    "domains@search-costaricaprivatetransfers.com",
    `Dear Sir/Madam Add ${OUR} in Google's Search Index so it can be displayed in online search results! List ${OUR} now: indexsubmit.live`,
  ],
  ["seo@example.com", "Submit your website to 300 search engines today, only $49."],
  ["info@rankfast.io", "We can get your site on the first page of Google in 30 days."],
  ["mark@agency.net", "Hi, I noticed your website is not ranking. We offer SEO services and high quality backlinks."],
  ["noreply@listings.co", `Register ${OUR} in Bing and Google search engine index now`],
  // A look-alike of our own domain as the sender, whatever the text.
  ["admin@costaricaprivatetransfers-support.com", "Your domain listing expires soon, renew here."],
  ["billing@mail.costaricaprivatetransfers.net", "Invoice for your website hosting attached."],
];

/** [email, message] */
const KEEP = [
  ["emily.r@gmail.com", "Hi! We land at SJO on March 4 at 2pm, 4 adults and 2 kids. Can you take us to La Fortuna?"],
  ["jj@info.com", "How much is a private transfer from Liberia airport to Tamarindo for 3 people?"],
  ["frontdesk@hotelarenal.com", "We're a hotel in La Fortuna and would like to send you our guests. Do you have agent rates?"],
  ["carlos.mora@hotmail.com", "Soy conductor con permiso del ICT y microbús de 12 pasajeros. ¿Cómo me registro?"],
  ["sam@outlook.com", "I found you on Google. Can you list the stops you make on the way to Manuel Antonio?"],
  ["travel@agency-tours.com", "We are a travel agency in Toronto. Please send your price list for transfers."],
  ["anna@web.de", "My booking reference is CRPT-4821. Can we change the pickup to 9:00?"],
  ["guest@costaricaprivatetransfers.com", "Testing the form from our own address."],
  ["mike@gmail.com", "Is your website the best place to book, or should I message you on WhatsApp?"],
];

let failed = 0;
for (const [email, message] of SPAM) {
  if (!looksLikeContactSpam({ email, message })) {
    failed++;
    console.error(`MISSED spam: ${email} | ${message}`);
  }
}
for (const [email, message] of KEEP) {
  if (looksLikeContactSpam({ email, message })) {
    failed++;
    console.error(`BLOCKED a real message: ${email} | ${message}`);
  }
}

if (failed) {
  console.error(`\n${failed} contact spam case(s) failed`);
  process.exit(1);
}
console.log(`contact spam: ${SPAM.length} spam caught, ${KEEP.length} real messages kept`);
