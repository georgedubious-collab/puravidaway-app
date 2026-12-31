import type { Metadata } from "next";
import { ErrorScreen } from "@/components/ErrorScreen";

export const metadata: Metadata = {
  title: "Página no encontrada | Costa Rica Private Transfers",
};

/**
 * "Page not found" in Spanish for every wrong address under /es: the ones a Spanish page
 * refuses itself (an unknown route, tour or guide) and, through ./[...notFound]/page.tsx,
 * the ones no page matches. Every other address keeps the English src/app/not-found.tsx.
 */
export default function PaginaNoEncontrada() {
  return (
    <ErrorScreen
      lang="es"
      eyebrow="404 · Página no encontrada"
      title="Este camino no lleva a ninguna parte"
      text="La página que buscaba cambió de lugar o nunca existió. Vuelva al inicio para planear sus traslados, tours y paradas."
      whatsAppMessage="¡Hola! Seguí un enlace que no funcionó. ¿Me pueden ayudar con mi viaje a Costa Rica?"
    />
  );
}
