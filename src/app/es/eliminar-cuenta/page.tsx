import type { Metadata } from "next";
import Link from "next/link";
import { LegalPage, LegalSection } from "@/components/legal/LegalPage";
import { whatsAppLink } from "@/lib/cart";
import { bilingualAlternates } from "@/lib/publicLang";

export const metadata: Metadata = {
  title: "Eliminar su cuenta | Costa Rica Private Transfers",
  description:
    "Cómo eliminar su cuenta de Costa Rica Private Transfers, en la app para viajeros, la app para conductores o por mensaje, y qué se elimina y qué conservamos.",
  alternates: bilingualAlternates("/delete-account", "es"),
};

/*
 * La página pública de eliminación de cuenta que piden Google Play y el App Store (2026-12-30).
 * Lo que borran las apps está en src/lib/accountDeletion.ts; mantenga esta página igual.
 */
export default function EliminarCuentaPage() {
  return (
    <LegalPage
      lang="es"
      title="Eliminar su cuenta"
      intro={
        <p>
          Puede eliminar su cuenta de Costa Rica Private Transfers cuando quiera, usted mismo en la app o
          pidiéndolo a nuestro equipo. Aquí explicamos cómo, qué se elimina y qué debemos conservar.
        </p>
      }
    >
      <LegalSection id="viajeros" title="1. Viajeros">
        <p>
          En la app de Costa Rica Private Transfers, abra <strong>Cuenta</strong> y toque{" "}
          <strong>Eliminar mi cuenta</strong>, luego confirme. Se hace al instante.
        </p>
        <p className="mt-3">
          <strong>Se elimina:</strong> su inicio de sesión, los datos guardados con su cuenta (nombre,
          correo, teléfono) y las notificaciones en sus teléfonos.
        </p>
        <p className="mt-3">
          <strong>Se conserva:</strong> sus reservas y pagos, que debemos guardar para nuestra
          contabilidad e impuestos, y los mensajes de esos viajes. Los traslados reservados se realizan
          igual; eliminar la cuenta no los cancela (vea la{" "}
          <Link href="/es/cancelacion">Política de cancelación y reembolsos</Link>).
        </p>
      </LegalSection>

      <LegalSection id="conductores" title="2. Conductores">
        <p>
          En la app para conductores, abra el menú, luego <strong>Mi cuenta</strong>, toque{" "}
          <strong>Eliminar mi cuenta</strong> y confirme. Si todavía tiene un viaje asignado o un viaje
          terminado sin liquidar, la app se lo indica y nuestro equipo lo resuelve con usted primero.
        </p>
        <p className="mt-3">
          <strong>Se elimina:</strong> su inicio de sesión, su perfil de conductor, documentos y fotos,
          vehículos, ofertas, calificaciones, ubicación y calendario, y las notificaciones en su teléfono.
        </p>
        <p className="mt-3">
          <strong>Se conserva:</strong> los viajes que hizo, con su nombre en el historial, y sus
          mensajes en esos viajes, para nuestra contabilidad e impuestos.
        </p>
      </LegalSection>

      <LegalSection id="sin-la-app" title="3. Sin la app">
        <p>
          Escriba a{" "}
          <a href="mailto:hello@costaricaprivatetransfers.com?subject=Eliminar%20mi%20cuenta">hello@costaricaprivatetransfers.com</a>{" "}
          desde el correo con el que inicia sesión, o{" "}
          <a href={whatsAppLink("¡Hola! Por favor eliminen mi cuenta de Costa Rica Private Transfers.")} target="_blank" rel="noopener noreferrer">
            escríbanos por WhatsApp
          </a>
          . Confirmamos que la cuenta es suya y la eliminamos en un plazo de 30 días, normalmente mucho
          antes, como se describe arriba.
        </p>
        <p className="mt-3">
          Más sobre los datos que guardamos en nuestra <Link href="/es/privacidad">Política de privacidad</Link>.
        </p>
      </LegalSection>
    </LegalPage>
  );
}
