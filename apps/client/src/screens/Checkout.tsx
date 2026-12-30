import { Ionicons } from "@expo/vector-icons";
import { useRoute, type RouteProp } from "@react-navigation/native";
import { useEffect, useRef, useState } from "react";
import { Alert, Animated, Easing, Platform, ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { api } from "../api";
import { useBooking } from "../booking";
import { cardSettled, checkoutView, withdrawRefusal } from "../checkoutState";
import { useDemo } from "../demo";
import { usd } from "../format";
import { success } from "../haptics";
import { useT } from "../i18n";
import { useNav, type RootParams } from "../nav";
import { payByCard } from "../pay";
import { useSession } from "../session";
import { C, R, S, SP, T } from "../theme";
import { Bar, Btn, Card, IconLine, LinkBtn, Text } from "../ui";

const native = Platform.OS !== "web";

/** The green tick that pops in, with a ring that ripples out once. */
function SuccessMark({ done }: { done: boolean }) {
  const pop = useRef(new Animated.Value(0)).current;
  const ring = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    pop.setValue(0);
    ring.setValue(0);
    Animated.parallel([
      Animated.spring(pop, { toValue: 1, friction: 5, tension: 90, useNativeDriver: native }),
      Animated.timing(ring, { toValue: 1, duration: 900, delay: 150, easing: Easing.out(Easing.quad), useNativeDriver: native }),
    ]).start();
  }, [done, pop, ring]);
  return (
    <View style={{ width: 132, height: 132, alignItems: "center", justifyContent: "center" }}>
      <Animated.View
        style={{
          position: "absolute",
          width: 96,
          height: 96,
          borderRadius: 48,
          borderWidth: 3,
          borderColor: C.emeraldBright,
          opacity: ring.interpolate({ inputRange: [0, 1], outputRange: [0.5, 0] }),
          transform: [{ scale: ring.interpolate({ inputRange: [0, 1], outputRange: [1, 1.45] }) }],
        }}
      />
      <Animated.View style={{ width: 96, height: 96, borderRadius: 48, backgroundColor: C.emerald, alignItems: "center", justifyContent: "center", opacity: pop, transform: [{ scale: pop.interpolate({ inputRange: [0, 1], outputRange: [0.6, 1] }) }] }}>
        <Ionicons name={done ? "checkmark-done" : "checkmark"} size={52} color="#fff" />
      </Animated.View>
    </View>
  );
}

/**
 * After a request is sent. Paying online:
 * - card checkout (Stripe, 2026-11-22): "Pay by card" opens Stripe's page; the card is held and
 *   charged once the driver is confirmed. Back in the app, the trips reload to see it.
 * - otherwise the TEST checkout (Jorge, 2026-11-09): no card, no money; the server records a
 *   "test" payment so the whole flow can be tried. The server refuses it once the site is live.
 */
export function Checkout() {
  const { t } = useT();
  const nav = useNav();
  const insets = useSafeAreaInsets();
  const demo = useDemo();
  const { reload } = useSession();
  const { tripToken, payOnline, totalCents, testCheckout, cardCheckout, checkoutUrl, draft } = useRoute<RouteProp<RootParams, "Sent">>().params;
  const { reset: resetPlan } = useBooking();
  const [withdrawn, setWithdrawn] = useState(false);
  const { trips } = useSession();
  const [busy, setBusy] = useState(false);
  const [paid, setPaid] = useState(Boolean(demo?.paid));
  const [error, setError] = useState("");
  const opened = useRef(false);

  async function pay() {
    if (!tripToken) return;
    setBusy(true);
    setError("");
    const res = await api("/client/pay-test", { trip: tripToken });
    setBusy(false);
    if (!res.ok) return setError(res.error ?? t("The payment didn't go through.", "El pago no se completó."));
    success();
    setPaid(true);
  }

  /** Stripe's page; back in the app, check whether the card is now held (or charged). */
  async function payCard() {
    if (!tripToken) return;
    setBusy(true);
    setError("");
    // The page opened with the request can only be used once; after that ask for a new one.
    const err = await payByCard(tripToken, opened.current ? null : checkoutUrl);
    opened.current = true;
    if (err) {
      setBusy(false);
      return setError(t(err, "No pudimos abrir la página de pago."));
    }
    await reload();
    setBusy(false);
  }
  // Paid or held once the trips reload: every online booking of this trip has nothing left to pay.
  // A withdrawn (cancelled) request has nothing left to pay either, and is not "paid" (checkoutState.ts).
  const trip = trips.find((x) => x.token === tripToken);
  const cardDone = cardSettled({ cardCheckout, withdrawn, bookings: trip?.bookings });
  const cardHeld = cardDone && Boolean(trip?.bookings.some((b) => (b.heldUsd ?? 0) > 0));
  useEffect(() => {
    if (cardDone && !paid) {
      success();
      setPaid(true);
    }
  }, [cardDone, paid]);

  /**
   * Withdraw this unpaid request (2026-12-29, /api/v1/client/cancel-request): to change it (the
   * booking steps reopen with the same choices) or to drop it. Only before any payment.
   */
  async function withdraw(change: boolean) {
    if (!tripToken) return;
    setBusy(true);
    setError("");
    const res = await api("/client/cancel-request", { trip: tripToken });
    setBusy(false);
    // The server's refusals are English only, so the app words them itself.
    const refusal = withdrawRefusal(res.status, change);
    if (!res.ok) return setError(t(refusal.en, refusal.es));
    // Mark it withdrawn before the trips reload, so the reload can't read as "paid".
    if (!(change && draft)) setWithdrawn(true);
    void reload();
    if (change && draft) {
      resetPlan(draft);
      if (draft.kind === "tour" && draft.tourId) nav.reset({ index: 1, routes: [{ name: "Tabs" }, { name: "TourDetail", params: { id: draft.tourId } }] });
      else nav.reset({ index: 1, routes: [{ name: "Tabs" }, { name: "BookRide" }] });
    }
  }

  function confirmCancel() {
    Alert.alert(
      t("Cancel this request?", "¿Cancelar esta solicitud?"),
      t("Nothing has been charged. The request is removed and no driver is booked.", "No se ha cobrado nada. La solicitud se elimina y no se reserva ningún conductor."),
      [
        { text: t("Keep it", "Conservarla"), style: "cancel" },
        { text: t("Cancel request", "Cancelar solicitud"), style: "destructive", onPress: () => void withdraw(false) },
      ],
    );
  }

  function done() {
    void reload();
    nav.reset({ index: 0, routes: [{ name: "Tabs", params: { screen: "Trips" } }] });
  }

  const view = checkoutView({ paid, withdrawn });
  const canPayNow = payOnline && view === "sent" && (testCheckout || Boolean(cardCheckout)) && Boolean(tripToken);
  return (
    <ScrollView style={S.screen} contentContainerStyle={{ paddingTop: insets.top + SP.xl, paddingHorizontal: SP.page, paddingBottom: insets.bottom + SP.xl, gap: SP.lg }} showsVerticalScrollIndicator={false}>
      <Bar style="dark" />
      <View style={{ alignItems: "center", gap: 8, paddingBottom: 4 }}>
        <SuccessMark done={view === "paid"} />
        <Text accessibilityRole="header" style={[T.display, { textAlign: "center" }]}>
          {view === "cancelled" ? t("Request cancelled", "Solicitud cancelada") : view === "paid" ? t("Payment received", "Pago recibido") : t("Request sent", "Solicitud enviada")}
        </Text>
        <Text style={[T.body, { textAlign: "center" }]}>
          {view === "cancelled"
            ? t("Nothing was charged. You can book again any time.", "No se cobró nada. Puede reservar de nuevo cuando quiera.")
            : view === "paid"
            ? cardHeld
              ? t("Thank you! Your card is held and charged once your driver is confirmed.", "¡Gracias! Su tarjeta queda retenida y se cobra cuando su conductor esté confirmado.")
              : t("Thank you! Your trip is paid.", "¡Gracias! Su viaje está pagado.")
            : cardCheckout && payOnline
              ? t("Your request is saved. One more step: pay by card to secure it.", "Su solicitud está guardada. Un paso más: pague con tarjeta para asegurarla.")
              : t("We got your request. Nothing has been charged.", "Recibimos su solicitud. No se ha cobrado nada.")}
        </Text>
      </View>
      {view === "cancelled" ? null : (
        <Card>
          <Text style={T.label}>{t("What happens next", "Qué sigue")}</Text>
          <IconLine icon="person-circle-outline" color={C.emerald} text={t("Our team confirms your driver and pickup time.", "Nuestro equipo confirma su conductor y la hora de recogida.")} />
          <IconLine icon="notifications-outline" color={C.emerald} text={t("You get a notification and an email.", "Recibirá una notificación y un correo electrónico.")} />
          <IconLine icon="map-outline" color={C.emerald} text={t("The trip is in My trips, with your driver, the car and a chat.", "El viaje aparece en Mis viajes, con su conductor, el vehículo y un chat.")} />
        </Card>
      )}

      {view === "cancelled" ? (
        <Card>
          <IconLine icon="checkmark-circle-outline" color={C.emerald} text={t("Your request was cancelled. Nothing was charged.", "Su solicitud fue cancelada. No se cobró nada.")} />
        </Card>
      ) : payOnline && view === "sent" ? (
        <Card>
          <View style={S.row}>
            <Text style={T.bodyStrong}>{t("To pay online", "Por pagar en línea")}</Text>
            <Text style={T.money}>{usd(totalCents / 100)}</Text>
          </View>
          {cardCheckout && tripToken ? (
            <>
              <IconLine
                icon="lock-closed-outline"
                text={t(
                  "On Stripe's secure page. Your card is charged when you pay. Cancel 24 hours or more before pickup and we refund it minus the card processing fee.",
                  "En la página segura de Stripe. Su tarjeta se cobra al pagar. Si cancela 24 horas o más antes de la recogida, se lo reembolsamos menos la comisión de procesamiento de la tarjeta.",
                )}
              />
              <Btn label={t("Pay " + usd(totalCents / 100) + " by card", "Pagar " + usd(totalCents / 100) + " con tarjeta")} icon="card-outline" onPress={() => void payCard()} busy={busy} />
              <View style={{ flexDirection: "row", justifyContent: "center", flexWrap: "wrap", gap: 16 }}>
                {draft ? <LinkBtn label={t("Change trip", "Cambiar viaje")} icon="create-outline" onPress={() => void withdraw(true)} disabled={busy} /> : null}
                <LinkBtn label={t("Cancel request", "Cancelar solicitud")} icon="close-circle-outline" color={C.red} onPress={confirmCancel} disabled={busy} />
              </View>
              {error ? (
                <Text accessibilityRole="alert" style={S.error}>
                  {error}
                </Text>
              ) : null}
            </>
          ) : testCheckout && tripToken ? (
            <>
              <View style={{ backgroundColor: C.amberSoft, borderRadius: R.control, padding: 14, gap: 2 }}>
                <Text style={{ color: C.amber, fontWeight: "700", fontSize: 15 }}>{t("Test checkout", "Pago de prueba")}</Text>
                <Text style={{ color: C.amber, fontSize: 15, lineHeight: 21 }}>
                  {t("No card is needed and no money is charged. This marks the trip as paid for testing.", "No se necesita tarjeta y no se cobra dinero. Esto marca el viaje como pagado para hacer pruebas.")}
                </Text>
              </View>
              <Btn label={t("Pay " + usd(totalCents / 100) + " (test)", "Pagar " + usd(totalCents / 100) + " (prueba)")} icon="lock-closed-outline" onPress={() => void pay()} busy={busy} />
              {error ? (
                <Text accessibilityRole="alert" style={S.error}>
                  {error}
                </Text>
              ) : null}
            </>
          ) : (
            <IconLine icon="card-outline" text={t("We'll send you a secure payment link once your trip is confirmed.", "Le enviaremos un enlace de pago seguro cuando su viaje esté confirmado.")} />
          )}
        </Card>
      ) : null}
      {!payOnline && view !== "cancelled" ? (
        <Card>
          <IconLine icon="cash-outline" text={t("You'll pay your driver in cash on the day. The amount is in My trips.", "Pagará a su conductor en efectivo el día del viaje. El monto está en Mis viajes.")} />
        </Card>
      ) : null}
      <Btn label={t("Go to my trips", "Ir a Mis viajes")} icon="map-outline" alt={canPayNow} onPress={done} />
    </ScrollView>
  );
}
