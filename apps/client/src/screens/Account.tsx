import * as Linking from "expo-linking";
import * as WebBrowser from "expo-web-browser";
import { useState } from "react";
import { ScrollView, View } from "react-native";
import { api } from "../api";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useBooking } from "../booking";
import { SITE_URL } from "../config";
import { LangToggle, useT } from "../i18n";
import { LogoMark } from "../Logo";
import { goToTab } from "../nav";
import { upcomingBookings, useSession } from "../session";
import { supabase } from "../supabase";
import { C, S, SP, T } from "../theme";
import { Bar, Btn, Card, Divider, ListRow, ScreenTitle, Text } from "../ui";
import { SignInCard } from "./SignIn";

/** Who is signed in, how to reach us, the language, the policies, sign out and delete the account. */
export function Account() {
  const { lang, setLang, t } = useT();
  const insets = useSafeAreaInsets();
  const { email, whatsapp, signOut } = useSession();
  const { reset } = useBooking();

  async function out() {
    await signOut();
    reset();
    goToTab("Explore");
  }

  return (
    <ScrollView style={S.screen} contentContainerStyle={[S.pad, { paddingTop: insets.top + SP.lg }]} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false} automaticallyAdjustKeyboardInsets>
      <Bar style="dark" />
      <ScreenTitle title={t("Account", "Cuenta")} right={<LangToggle />} />
      {email === null ? (
        <SignInCard />
      ) : (
        <Card>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 14 }}>
            <View style={{ width: 60, height: 60, borderRadius: 30, backgroundColor: C.emerald, alignItems: "center", justifyContent: "center" }}>
              <Text maxFontSizeMultiplier={1} style={{ color: "#fff", fontSize: 24, fontWeight: "700" }}>
                {(email[0] ?? "?").toUpperCase()}
              </Text>
            </View>
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={T.caption}>{t("Signed in as", "Sesión iniciada como")}</Text>
              <Text style={T.h3} numberOfLines={1}>
                {email}
              </Text>
            </View>
          </View>
          <Text style={T.small}>{t("Your trips are found by this email. Use the same address when you send a trip request.", "Sus viajes se encuentran con este correo. Use la misma dirección cuando envíe una solicitud de viaje.")}</Text>
        </Card>
      )}
      <Card>
        <View>
          {whatsapp ? (
            <>
              <ListRow icon="logo-whatsapp" title={t("Message us on WhatsApp", "Escríbanos por WhatsApp")} detail={t("Questions before or during your trip", "Preguntas antes o durante su viaje")} onPress={() => void Linking.openURL("https://wa.me/" + whatsapp)} />
              <Divider />
            </>
          ) : null}
          <ListRow icon="language-outline" title="Language / Idioma" detail={lang === "es" ? "Español · toque para cambiar a inglés" : "English · tap to switch to Spanish"} onPress={() => setLang(lang === "es" ? "en" : "es")} />
        </View>
      </Card>
      <Card>
        <View>
          <ListRow icon="document-text-outline" title={t("Terms", "Términos")} onPress={() => void WebBrowser.openBrowserAsync(SITE_URL + "/terms")} />
          <Divider />
          <ListRow icon="lock-closed-outline" title={t("Privacy policy", "Política de privacidad")} onPress={() => void WebBrowser.openBrowserAsync(SITE_URL + "/privacy")} />
          <Divider />
          <ListRow icon="calendar-clear-outline" title={t("Cancellation policy", "Política de cancelación")} detail={t("Refund up to 24 hours before pickup, minus the card fee", "Reembolso hasta 24 horas antes de la recogida, menos la comisión de la tarjeta")} onPress={() => void WebBrowser.openBrowserAsync(SITE_URL + "/cancellation")} />
        </View>
      </Card>
      {email !== null ? (
        <Card>
          <ListRow icon="log-out-outline" title={t("Sign out", "Cerrar sesión")} onPress={() => void out()} tone="red" />
        </Card>
      ) : null}
      {email !== null ? <DeleteAccount /> : null}
      <View style={{ alignItems: "center", gap: 6, paddingTop: SP.sm }}>
        <LogoMark size={40} />
        <Text style={T.caption}>Costa Rica Private Transfers</Text>
      </View>
    </ScrollView>
  );
}

/**
 * "Delete my account" (Jorge, 2026-12-19): removes the sign-in, push notifications and the details
 * saved with the account; bookings stay and rides still happen. Two taps, both on this screen:
 * the first opens the explanation, the second deletes. The server only ever deletes the account
 * that is signed in (POST /api/v1/client/delete-account); then this phone signs out.
 */
function DeleteAccount() {
  const { lang, t } = useT();
  const { trips } = useSession();
  const { reset } = useBooking();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const upcoming = upcomingBookings(trips).length;

  async function remove() {
    setBusy(true);
    setError("");
    const res = await api("/client/delete-account", { lang });
    if (!res.ok) {
      setBusy(false);
      return setError(res.error ?? t("We couldn't delete your account. Please try again or contact our team.", "No pudimos eliminar su cuenta. Inténtelo de nuevo o contacte a nuestro equipo."));
    }
    // The account no longer exists on the server: forget it on this phone only.
    await supabase.auth.signOut({ scope: "local" }).catch(() => {});
    reset();
    goToTab("Explore");
  }

  if (!open) {
    return (
      <Card>
        <ListRow icon="trash-outline" title={t("Delete my account", "Eliminar mi cuenta")} onPress={() => setOpen(true)} tone="red" />
      </Card>
    );
  }
  return (
    <Card>
      <Text style={T.h3}>{t("Delete your account?", "¿Eliminar su cuenta?")}</Text>
      <Text style={T.body}>
        {t(
          "This removes your sign-in, the notifications on your phones and the details saved with your account.",
          "Esto elimina su inicio de sesión, las notificaciones en sus teléfonos y los datos guardados con su cuenta.",
        )}
      </Text>
      <Text style={T.body}>
        {t(
          "Your bookings stay with us for our accounting, and booked rides still go ahead. You can open each trip with the link in your booking email.",
          "Sus reservas se conservan para nuestra contabilidad y los traslados reservados se realizan igual. Puede abrir cada viaje con el enlace de su correo de reserva.",
        )}
      </Text>
      <Text style={T.bodyStrong}>
        {(upcoming > 0
          ? t(
              "You have " + upcoming + (upcoming === 1 ? " upcoming ride. " : " upcoming rides. "),
              "Tiene " + upcoming + (upcoming === 1 ? " traslado próximo. " : " traslados próximos. "),
            )
          : "") +
          t(
            "Deleting your account does not cancel any ride: to cancel, contact our team first.",
            "Eliminar su cuenta no cancela ningún traslado: para cancelar, contacte primero a nuestro equipo.",
          )}
      </Text>
      {error ? <Text style={S.error}>{error}</Text> : null}
      <Btn label={t("Yes, delete my account", "Sí, eliminar mi cuenta")} color={C.red} busy={busy} onPress={() => void remove()} />
      <Btn label={t("Keep my account", "Conservar mi cuenta")} alt disabled={busy} onPress={() => setOpen(false)} />
    </Card>
  );
}
