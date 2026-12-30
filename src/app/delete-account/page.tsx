import type { Metadata } from "next";
import Link from "next/link";
import { LegalPage, LegalSection } from "@/components/legal/LegalPage";
import { whatsAppLink } from "@/lib/cart";
import { bilingualAlternates } from "@/lib/publicLang";

export const metadata: Metadata = {
  title: "Delete your account | Costa Rica Private Transfers",
  description:
    "How to delete your Costa Rica Private Transfers account, in the traveller app, the driver app or by message, and what is deleted and what we keep.",
  alternates: bilingualAlternates("/delete-account", "en"),
};

/*
 * The public account-deletion page Google Play and the App Store ask for (2026-12-30). What the
 * apps delete is in src/lib/accountDeletion.ts; keep this page in step with it.
 */
export default function DeleteAccountPage() {
  return (
    <LegalPage
      title="Delete your account"
      intro={
        <p>
          You can delete your Costa Rica Private Transfers account at any time, yourself in the app or
          by asking our team. This page explains how, and what is deleted and what we have to keep.
        </p>
      }
    >
      <LegalSection id="traveller" title="1. Travellers">
        <p>
          In the Costa Rica Private Transfers app, open <strong>Account</strong> and tap{" "}
          <strong>Delete my account</strong>, then confirm. It happens at once.
        </p>
        <p className="mt-3">
          <strong>Deleted:</strong> your sign-in, the details saved with your account (name, email,
          phone) and the notifications on your phones.
        </p>
        <p className="mt-3">
          <strong>Kept:</strong> your bookings and payments, which we must keep for our accounting and
          tax records, and the messages on those trips. Booked rides still go ahead; deleting your
          account doesn&rsquo;t cancel them (see the{" "}
          <Link href="/cancellation">Cancellation &amp; Refund Policy</Link>).
        </p>
      </LegalSection>

      <LegalSection id="driver" title="2. Drivers">
        <p>
          In the driver app, open the menu, then <strong>My account</strong>, tap{" "}
          <strong>Delete my account</strong> and confirm. If a trip is still assigned to you or a
          finished trip isn&rsquo;t settled yet, the app tells you, and our team sorts that out with you
          first.
        </p>
        <p className="mt-3">
          <strong>Deleted:</strong> your sign-in, driver profile, documents and photos, vehicles,
          offers, ratings, location and calendar, and the notifications on your phone.
        </p>
        <p className="mt-3">
          <strong>Kept:</strong> the trips you drove, with your name in their history, and your
          messages on those trips, for our accounting and tax records.
        </p>
      </LegalSection>

      <LegalSection id="ask-us" title="3. Without the app">
        <p>
          Email{" "}
          <a href="mailto:hello@costaricaprivatetransfers.com?subject=Delete%20my%20account">hello@costaricaprivatetransfers.com</a>{" "}
          from the address you sign in with, or{" "}
          <a href={whatsAppLink("Hi! Please delete my Costa Rica Private Transfers account.")} target="_blank" rel="noopener noreferrer">
            message us on WhatsApp
          </a>
          . We confirm it is your account and delete it within 30 days, usually much sooner, as
          described above.
        </p>
        <p className="mt-3">
          More about the data we hold is in our <Link href="/privacy">Privacy Policy</Link>.
        </p>
      </LegalSection>
    </LegalPage>
  );
}
