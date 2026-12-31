import { Ionicons } from "@expo/vector-icons";
import { useState, type ReactNode } from "react";
import { ScrollView, Text, View } from "react-native";
import { api } from "../api";
import { townShort } from "../format";
import { useT } from "../i18n";
import { C, S } from "../theme";
import type { DriverInfo, Vehicle } from "../types";
import { Badge, Btn, Card, Chip, Divider, ListRow } from "../ui";

/** Approval status as [Spanish, English]. */
const KYC: Record<string, [string, string]> = {
  pending: ["En revisión", "Waiting for review"],
  approved: ["Aprobado", "Approved"],
  rejected: ["No aprobado", "Not approved"],
  suspended: ["Suspendido", "Suspended"],
};

/** Who the driver is at a glance (status, rating, base, vehicles) and the way in to everything else. */
export function Profile({
  email,
  driver,
  vehicles,
  onSignOut,
  onDeleted,
  onDocuments,
  onHelp,
  location,
}: {
  email: string;
  driver: DriverInfo | null;
  vehicles: Vehicle[];
  onSignOut: () => void;
  /** After the account was deleted on the server: forget it on this phone. */
  onDeleted: () => void;
  /** Open the documents and vehicles screen. */
  onDocuments: () => void;
  /** Open the help screen (FAQs and support). */
  onHelp: () => void;
  /** The location-sharing card. */
  location?: ReactNode;
}) {
  const { t, lang, setLang } = useT();
  const approved = driver?.kyc_status === "approved";
  const initial = (email[0] ?? "?").toUpperCase();
  const kyc = driver ? KYC[driver.kyc_status] : undefined;
  return (
    <ScrollView style={S.screen} contentContainerStyle={S.pad}>
      <Card>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 14 }}>
          <View style={{ width: 56, height: 56, borderRadius: 28, backgroundColor: C.emeraldDark, alignItems: "center", justifyContent: "center" }}>
            <Text style={{ color: "#fff", fontSize: 22, fontWeight: "800" }}>{initial}</Text>
          </View>
          <View style={{ flex: 1, gap: 4 }}>
            <Text style={[S.text, { color: C.text, fontWeight: "700" }]} numberOfLines={1}>
              {email}
            </Text>
            <Badge
              text={driver ? (kyc ? t(...kyc) : driver.kyc_status) : t("Aún sin solicitud", "No application yet")}
              tone={approved ? undefined : "amber"}
              icon={approved ? "shield-checkmark" : "time-outline"}
            />
          </View>
        </View>
        {driver ? (
          <View style={{ flexDirection: "row", marginTop: 6 }}>
            <Stat
              value={driver.rating_count ? "★ " + Number(driver.rating_avg).toFixed(1) : "—"}
              label={
                driver.rating_count
                  ? driver.rating_count + t(driver.rating_count === 1 ? " calificación" : " calificaciones", driver.rating_count === 1 ? " rating" : " ratings")
                  : t("Aún sin calificaciones", "No ratings yet")
              }
            />
            <View style={{ width: 1, backgroundColor: C.border }} />
            <Stat
              value={driver.home_hub ? townShort(driver.home_hub, lang) : "—"}
              label={driver.home_hub ? t("Su base", "Your base") : t("Base sin definir", "Base not set")}
            />
            <View style={{ width: 1, backgroundColor: C.border }} />
            <Stat value={String(vehicles.filter((v) => v.status === "approved").length)} label={t("Vehículos aprobados", "Approved vehicles")} />
          </View>
        ) : null}
      </Card>

      {location}

      <Card>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
          <View style={{ width: 36, height: 36, borderRadius: 10, backgroundColor: C.emeraldTint, alignItems: "center", justifyContent: "center" }}>
            <Ionicons name="language-outline" size={18} color={C.emerald} />
          </View>
          <Text style={{ fontSize: 16, fontWeight: "700", color: C.text, flex: 1 }}>Idioma / Language</Text>
        </View>
        <View accessibilityRole="radiogroup" style={{ flexDirection: "row", gap: 8 }}>
          <Chip label="Español" on={lang === "es"} onPress={() => setLang("es")} />
          <Chip label="English" on={lang === "en"} onPress={() => setLang("en")} />
        </View>
      </Card>

      <Card>
        <ListRow
          icon="document-text-outline"
          title={driver ? t("Documentos y vehículos", "Documents and vehicles") : t("Postularse como conductor", "Apply to drive")}
          detail={
            driver
              ? vehicles.map((v) => (v.make_model ?? t("Vehículo", "Vehicle")) + " " + (v.plate ?? "")).join(" · ") || t("Agregue su primer vehículo", "Add your first vehicle")
              : t("Empiece su solicitud aquí", "Start your application here")
          }
          onPress={onDocuments}
        />
        <Divider />
        <ListRow
          icon="help-buoy-outline"
          title={t("Ayuda y soporte", "Help and support")}
          detail={t("Preguntas frecuentes, WhatsApp y correo", "FAQs, WhatsApp and email")}
          onPress={onHelp}
        />
        <Divider />
        <ListRow icon="log-out-outline" title={t("Cerrar sesión", "Sign out")} onPress={onSignOut} tone="red" />
      </Card>

      <DeleteAccount onDeleted={onDeleted} />

      <View style={{ flexDirection: "row", gap: 6, alignItems: "center", justifyContent: "center" }}>
        <Ionicons name="star" size={13} color={C.faint} />
        <Text style={[S.muted, { fontSize: 12, flexShrink: 1 }]}>
          {t(
            "Los conductores mejor calificados reciben más viajes. Una calificación con comentario cuenta doble.",
            "Better-rated drivers get more trips. A rating with a comment counts double.",
          )}
        </Text>
      </View>
    </ScrollView>
  );
}

function Stat({ value, label }: { value: string; label: string }) {
  return (
    <View style={{ flex: 1, alignItems: "center", gap: 2, paddingHorizontal: 4 }}>
      <Text style={{ fontSize: 17, fontWeight: "800", color: C.text }} numberOfLines={1}>
        {value}
      </Text>
      <Text style={{ fontSize: 11, color: C.muted, textAlign: "center" }}>{label}</Text>
    </View>
  );
}

/**
 * "Eliminar mi cuenta" (Jorge, 2026-12-30; Google Play and the App Store require it because drivers
 * create their account in this app). Two taps on this screen: the first explains, the second
 * deletes. The server deletes only the signed-in account and refuses while a trip is still
 * assigned or a finished trip isn't settled (POST /api/v1/driver/delete-account).
 */
function DeleteAccount({ onDeleted }: { onDeleted: () => void }) {
  const { t, lang } = useT();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function remove() {
    setBusy(true);
    setError("");
    const res = await api("/driver/delete-account", { lang });
    if (!res.ok) {
      setBusy(false);
      return setError(res.error ?? t("No pudimos eliminar su cuenta. Inténtelo de nuevo o contacte a nuestro equipo.", "We couldn't delete your account. Please try again or contact our team."));
    }
    onDeleted();
  }

  if (!open) {
    return (
      <Card>
        <ListRow icon="trash-outline" title={t("Eliminar mi cuenta", "Delete my account")} onPress={() => setOpen(true)} tone="red" />
      </Card>
    );
  }
  return (
    <Card>
      <Text style={S.title}>{t("¿Eliminar su cuenta?", "Delete your account?")}</Text>
      <Text style={S.text}>
        {t(
          "Se eliminan su inicio de sesión, su perfil de conductor, sus vehículos, sus documentos y fotos, sus ofertas, su calendario y las notificaciones en este teléfono. No se puede deshacer.",
          "This removes your sign-in, your driver profile, your vehicles, your documents and photos, your offers, your calendar and the notifications on this phone. It can't be undone.",
        )}
      </Text>
      <Text style={S.text}>
        {t(
          "Conservamos los viajes que ya hizo, para nuestra contabilidad. Si tiene viajes asignados o pagos sin liquidar, primero lo resolvemos con nuestro equipo.",
          "We keep the trips you already drove, for our accounting. If you have trips assigned or payments not yet settled, we sort those out with our team first.",
        )}
      </Text>
      {error ? <Text style={S.error}>{error}</Text> : null}
      <Btn label={t("Sí, eliminar mi cuenta", "Yes, delete my account")} color={C.red} busy={busy} onPress={() => void remove()} />
      <Btn label={t("Conservar mi cuenta", "Keep my account")} alt disabled={busy} onPress={() => setOpen(false)} />
    </Card>
  );
}
