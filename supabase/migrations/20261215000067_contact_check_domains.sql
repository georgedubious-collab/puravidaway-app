-- Contact details: websites on any common domain, not only .com and .cr (launch test sweep,
-- 2026-12-15). "Book direct: puravidavans.net" or "mytours.travel" got through
-- no_contact_details(), which guards what travellers see about a driver (bio, name, car make /
-- model, colour and plate, migration 0065), review comments and offer notes. The chat already
-- hides these (hide_contact_details, migration 0034; src/lib/contactFilter.ts); this uses the
-- same list of domain endings. The website's own check (hasContactDetails in
-- src/lib/preferences.ts) changes the same way.
--
-- Checked before writing: no live bio, name, car detail, review or offer note matches the new
-- rule (2026-12-15), so no existing row is refused on its next edit.
-- Safe to run once: replaces one function.

create or replace function public.no_contact_details(t text)
returns boolean
language sql
immutable
set search_path = public
as $$
  select t is null or not (
    t ~* '[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}'                          -- email
    or t ~* '(https?://|www\.|\.com\y|\.cr\y|wa\.me|\ydot\s+com\y)'        -- links
    or t ~* '\m[a-z0-9-]+(\.[a-z0-9-]+)*\.(com|net|org|cr|io|me|co|info|biz|app|us|ca|uk|es|de|fr|nl|ly|gl|link|site|online|travel|tours|store|shop|xyz|ws|tv|club)\M' -- websites
    or t ~* '\y(gmail|hotmail|yahoo|outlook|icloud|proton)\y'              -- email providers
    or t ~* '(^|\s)@[a-z0-9_.]{3,}'                                        -- social handles
    or regexp_replace(
         regexp_replace(
           regexp_replace(t, '(19|20)[0-9]{2}\s*[-–]\s*(19|20)[0-9]{2}', '', 'g'),          -- year ranges
           '[0-9]{4}[-/.][0-9]{1,2}[-/.][0-9]{1,2}|[0-9]{1,2}[-/.][0-9]{1,2}[-/.][0-9]{2,4}', '', 'g'), -- dates
         '(?<=[0-9])[ ().+_/,-]+(?=[0-9])', '', 'g') ~ '[0-9]{8,}'           -- phone numbers
  );
$$;
