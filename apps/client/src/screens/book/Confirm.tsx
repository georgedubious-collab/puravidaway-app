import { useState } from "react";
import { Pressable, View } from "react-native";
import { bagsFor, cents, useBooking } from "../../booking";
import { shortDate } from "../../DatePicker";
import { orSimilar } from "../../format";
import { useT } from "../../i18n";
import { useNav } from "../../nav";
import { SIGN_MAX } from "../../contact";
import { driveTime, nightLabel, time12 } from "../../prices";
import { useSession } from "../../session";
import { C, S, SP, T } from "../../theme";
import { Badge, Bar, BottomBar, Btn, Card, Choice, FieldLabel, IconLine, Input, Page, Skeleton, Stepper, Text, Toggle } from "../../ui";
import { NoSuggestions } from "./parts";
import { validEmail, sendCode } from "../SignIn";
import { ActionRow, BagNote, PromoField, QuoteProblem, RouteDots } from "./parts";
import { useSendRequest } from "./Review";

const BOX = { backgroundColor: C.card, borderRadius: 18, borderWidth: 1, borderColor: C.border, paddingHorizontal: SP.lg } as const;

/**
 * "Your ride": the last screen before a ride request is sent. The route and
 * price, who travels and their bags, the flight number, stops, driver
 * preferences and payment, then the traveller's contact details. Someone who
 * isn't signed in confirms their email with a code before it goes out.
 */
export function BookConfirm() {
  const { lang, t } = useT();
  const nav = useNav();
  const { email } = useSession();
  const { state, set, chosen, quote, quoteBusy, vehicle, stopsOn, ownStopsOn, ownStops, ownStopsError, effectivePrefs, itemCents: listCents, notesBlocked, signBlocked, promo } = useBooking();
  // What the traveller pays for the ride: the fixed price minus an accepted promo code.
  const discountCents = promo?.discountCents ?? 0;
  const itemCents = Math.max(0, listCents - discountCents);
  const send = useSendRequest();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [flightOpen, setFlightOpen] = useState(Boolean(state.notes));
  const [payOpen, setPayOpen] = useState(false);
  const guest = email === null;

  // The price is known as soon as a vehicle is priced; `chosen` (what would be sent) also needs the date to be confirmed.
  const priced = Boolean(vehicle);
  const feeBps = quote?.cashFeeBps ?? 0;
  const fee = Math.round((itemCents * feeBps) / 10000);
  const total = state.payMode === "cash_driver" ? itemCents + fee : itemCents;
  const detailsOk = Boolean(state.name.trim()) && state.phone.replace(/\D/g, "").length >= 7 && (!guest || validEmail(state.guestEmail));
  const bags = bagsFor(state);

  /** Signed in: send now. Not signed in: email them a code first, then the code panel sends it. */
  async function start() {
    setBusy(true);
    setError("");
    if (guest) {
      const err = await sendCode(state.guestEmail, t);
      setBusy(false);
      if (err) return setError(err);
      return nav.navigate("Code");
    }
    const err = await send();
    setBusy(false);
    if (err) setError(err);
  }

  const pickedStops = quote && stopsOn ? quote.stops.filter((s) => state.stopIds.includes(s.id)) : [];
  // The traveller's own stops: their names, the extra driving and the time there.
  const stopNames = [...pickedStops.map((s) => s.name), ...ownStops.map((s) => s.label)];
  const ownDrive = ownStops.reduce((n, s) => n + s.detourMin, 0);
  const ownWait = ownStops.reduce((n, s) => n + s.minutes, 0);
  const p = effectivePrefs;
  const { prefs } = state;
  const extras: string[] = [p.language === "spanish_ok" ? t("Spanish or basic English is fine", "Español o inglés básico está bien") : t("English-speaking driver", "Conductor que habla inglés")];
  if (state.driverNotes.trim()) extras.push(t("Message for your driver", "Mensaje para su conductor"));

  return (
    <Page
      footer={
        <BottomBar>
          <View style={{ gap: 10 }}>
            <Text style={[T.caption, { textAlign: "center" }]}>
              {detailsOk || !priced ? t("Our team confirms your driver and sends you a message.", "Nuestro equipo confirma su conductor y le envía un mensaje.") : t("Add your name and WhatsApp number above to send the request.", "Agregue arriba su nombre y su WhatsApp para enviar la solicitud.")}
            </Text>
            <Btn label={t("Request ride", "Solicitar traslado") + (priced ? " · " + cents(total) : "")} onPress={() => void start()} busy={busy || (Boolean(quote) && quoteBusy)} disabled={!detailsOk || !chosen} />
          </View>
        </BottomBar>
      }
    >
      <Bar style="dark" />

      <View style={[BOX, { paddingVertical: SP.lg, gap: 12 }]}>
        <View style={{ flexDirection: "row", gap: 12 }}>
          <RouteDots inset={6} />
          <View style={{ flex: 1, gap: 12, minWidth: 0 }}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t("Pickup: ", "Recogida: ") + (state.from?.label ?? "") + ", " + shortDate(state.date, lang) + ", " + time12(state.time) + ". " + t("Change the date or time", "Cambiar la fecha o la hora")}
              onPress={() => nav.navigate("BookWhen")}
              style={({ pressed }) => ({ gap: 2, minHeight: 44, opacity: pressed ? 0.6 : 1 })}
            >
              <Text style={{ fontSize: 16, lineHeight: 22, fontWeight: "700", color: C.text }}>{state.from?.label}</Text>
              <Text style={T.caption}>
                {state.whenSet ? shortDate(state.date, lang) + " · " + time12(state.time) + " · " : ""}
                <Text style={{ color: C.emerald, fontWeight: "700" }}>{state.whenSet ? t("Change", "Cambiar") : t("Choose date and time", "Elija fecha y hora")}</Text>
              </Text>
            </Pressable>
            <View style={{ gap: 2 }}>
              <Text style={{ fontSize: 16, lineHeight: 22, fontWeight: "700", color: C.text }}>{state.to?.label}</Text>
              {quote ? (
                <Text style={T.caption}>
                  {t("About " + driveTime(quote.minutes + ownDrive) + " drive", "Aprox. " + driveTime(quote.minutes + ownDrive) + " de viaje")}
                  {ownStops.length ? t(" + " + driveTime(ownWait) + " at your stops", " + " + driveTime(ownWait) + " en sus paradas") : ""}
                </Text>
              ) : null}
            </View>
          </View>
        </View>
        <View style={{ height: 1, backgroundColor: C.border }} />
        <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
          <View style={{ flex: 1, gap: 1 }}>
            {vehicle ? <Text style={T.smallStrong}>{vehicle.name}</Text> : <Skeleton height={18} width="60%" />}
            {vehicle && orSimilar(vehicle.exampleModels, lang) ? <Text style={T.caption}>{orSimilar(vehicle.exampleModels, lang)}</Text> : null}
            <Text style={T.caption}>{t("Fixed price for the whole vehicle", "Precio fijo por todo el vehículo")}</Text>
            {quote?.night?.applies ? (
              <View style={{ flexDirection: "row", paddingTop: 4 }}>
                <Badge text={nightLabel(quote.night, lang) + (vehicle?.nightCents ? " · " + cents(vehicle.nightCents) : "")} tone="gold" icon="moon-outline" />
              </View>
            ) : null}
          </View>
          {priced ? (
            <View style={{ alignItems: "flex-end" }}>
              {promo ? <Text style={[T.caption, { textDecorationLine: "line-through" }]}>{cents(listCents)}</Text> : null}
              <Text style={{ fontSize: 20, lineHeight: 26, fontWeight: "800", color: C.text }}>{cents(itemCents)}</Text>
            </View>
          ) : !quote && quoteBusy ? (
            <Skeleton height={24} width={64} />
          ) : (
            <Text style={T.h3}>—</Text>
          )}
        </View>
        {promo && priced ? (
          <Text style={[T.smallStrong, { color: C.emerald }]}>
            {t("Promo ", "Promoción ") + promo.code + " −" + cents(discountCents)}
          </Text>
        ) : null}
      </View>

      <QuoteProblem />
      {ownStopsError && stopsOn ? (
        <Text accessibilityRole="alert" style={S.error}>
          {ownStopsError}
        </Text>
      ) : null}
      {notesBlocked ? (
        <Text accessibilityRole="alert" style={S.error}>
          {t("Your message for the driver has a phone number, email or link. Please take it out under Driver's language and message.", "Su mensaje para el conductor tiene un teléfono, correo o enlace. Quítelo en Idioma del conductor y mensaje.")}
        </Text>
      ) : null}

      <View style={BOX}>
        <Counter label={t("Travellers", "Viajeros")} value={state.pax} min={1} max={10} onChange={(pax) => set({ pax })} less={t("One fewer traveller", "Un viajero menos")} more={t("One more traveller", "Un viajero más")} />
        <Counter label={t("Large suitcases", "Maletas grandes")} value={bags.large} min={0} max={20} onChange={(n) => set({ bags: n })} less={t("One large suitcase fewer", "Una maleta grande menos")} more={t("One more large suitcase", "Una maleta grande más")} />
        <Counter label={t("Carry-ons", "Maletas de mano")} value={bags.carryOns} min={0} max={20} onChange={(n) => set({ carryOns: n })} less={t("One carry-on fewer", "Una maleta de mano menos")} more={t("One more carry-on", "Una maleta de mano más")} last />
      </View>
      <BagNote />

      <View style={[BOX, { paddingBottom: 14 }]}>
        <View style={{ paddingTop: 14, gap: 2 }}>
          <Text accessibilityRole="header" style={{ fontSize: 16, lineHeight: 22, fontWeight: "800", color: C.text }}>{t("Extras", "Extras")}</Text>
          <Text style={T.caption}>{t("Free, subject to availability. Tell us what you need.", "Gratis, según disponibilidad. Díganos qué necesita.")}</Text>
        </View>
        <Counter label={t("Baby / child seats", "Sillas para bebé / niño")} value={prefs.childSeats} min={0} max={4} onChange={(childSeats) => set({ prefs: { ...prefs, childSeats } })} less={t("One fewer child seat", "Una silla menos")} more={t("One more child seat", "Una silla más")} />
        <Counter label={t("Booster seats", "Boosters (asiento elevador)")} value={prefs.boosters ?? 0} min={0} max={4} onChange={(boosters) => set({ prefs: { ...prefs, boosters } })} less={t("One fewer booster seat", "Un booster menos")} more={t("One more booster seat", "Un booster más")} />
        {prefs.childSeats + (prefs.boosters ?? 0) > 0 ? (
          <Text style={[T.small, { paddingTop: 10 }]}>{t("Add the children's ages under Driver's language and message, so the right seats come along.", "Escriba la edad de los niños en Idioma del conductor y mensaje, para llevar las sillas correctas.")}</Text>
        ) : null}
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8, paddingTop: 12 }}>
          <Toggle icon="wifi-outline" label={t("Wi-Fi on board", "Wi-Fi a bordo")} on={prefs.wifi} onPress={() => set({ prefs: { ...prefs, wifi: !prefs.wifi } })} />
          <Toggle icon="cart-outline" label={t("Stroller", "Coche de bebé")} on={prefs.stroller} onPress={() => set({ prefs: { ...prefs, stroller: !prefs.stroller } })} />
          <Toggle icon="paw-outline" label={t("Travelling with a pet", "Viajo con mascota")} on={prefs.pets} onPress={() => set({ prefs: { ...prefs, pets: !prefs.pets } })} />
          {/* A free request, never a guarantee and never a different price. */}
          <Toggle icon="flash-outline" label={t("Electric vehicle, if available", "Vehículo eléctrico, si hay disponible")} on={Boolean(prefs.electric)} onPress={() => set({ prefs: { ...prefs, electric: !prefs.electric } })} />
        </View>
      </View>

      <View style={BOX}>
        <ActionRow
          title={quote?.airportPickup ? t("Flight number", "Número de vuelo") : t("Flight number or hotel", "Número de vuelo u hotel")}
          detail={state.notes.trim() ? state.notes.trim() : quote?.airportPickup ? t("So we can follow your flight if it's delayed", "Para seguir su vuelo si se retrasa") : t("Optional", "Opcional")}
          action={flightOpen ? t("Close", "Cerrar") : state.notes.trim() ? t("Change", "Cambiar") : t("Add", "Agregar")}
          onPress={() => setFlightOpen((v) => !v)}
          last={flightOpen}
        />
        {flightOpen ? (
          <View style={{ paddingBottom: 14, borderBottomWidth: 1, borderBottomColor: C.border }}>
            <Input accessibilityLabel={t("Flight number or hotel", "Número de vuelo u hotel")} value={state.notes} onChangeText={(notes) => set({ notes })} maxLength={200} placeholder={t("e.g. AA 1234", "p. ej. AA 1234")} autoCapitalize="characters" autoCorrect={false} />
          </View>
        ) : null}
        {quote && (quote.stops.length > 0 || ownStopsOn) ? (
          <ActionRow
            title={t("Stops along the way", "Paradas en el camino")}
            detail={
              !stopsOn
                ? t("This vehicle is a direct ride", "Este vehículo es un traslado directo")
                : ownStopsError
                  ? t("Your own stops need a change", "Sus paradas propias necesitan un cambio")
                  : stopNames.length
                    ? stopNames.join(" · ")
                    : ownStopsOn
                      ? t("Add the catalog's stops or any place of your own", "Agregue paradas de la lista o cualquier lugar suyo")
                      : t("Your driver waits while you visit", "Su conductor espera mientras usted visita")
            }
            action={stopNames.length || ownStopsError ? t("Change", "Cambiar") : stopsOn ? t("Add", "Agregar") : t("See", "Ver")}
            onPress={() => nav.navigate("BookStops")}
          />
        ) : null}
        <ActionRow title={t("Driver's language and message", "Idioma del conductor y mensaje")} detail={extras.join(" · ")} action={t("Change", "Cambiar")} onPress={() => nav.navigate("BookExtras")} />
        <ActionRow
          title={state.payMode === "full_100" ? t("Pay by card", "Pagar con tarjeta") : t("Cash to the driver", "Efectivo al conductor")}
          detail={state.payMode === "cash_driver" && priced ? t("Includes the " + feeBps / 100 + "% cash booking fee", "Incluye el cargo del " + feeBps / 100 + "% por reserva en efectivo") : undefined}
          action={payOpen ? t("Close", "Cerrar") : t("Change", "Cambiar")}
          onPress={() => setPayOpen((v) => !v)}
          last
        />
        {payOpen ? (
          <View accessibilityRole="radiogroup" style={{ gap: 10, paddingBottom: 14 }}>
            <Choice icon="card-outline" title={t("Online in full", "En línea, pago total")} detail={t("Pay securely by card", "Pague de forma segura con tarjeta")} right={priced ? cents(itemCents) : undefined} on={state.payMode === "full_100"} onPress={() => set({ payMode: "full_100" })} />
            <Choice
              icon="cash-outline"
              title={t("Cash to the driver", "Efectivo al conductor")}
              detail={t("Includes the " + feeBps / 100 + "% cash booking fee", "Incluye el cargo del " + feeBps / 100 + "% por reserva en efectivo")}
              right={priced ? cents(itemCents + fee) : undefined}
              on={state.payMode === "cash_driver"}
              onPress={() => set({ payMode: "cash_driver" })}
            />
          </View>
        ) : null}
      </View>

      <View style={[BOX, { paddingVertical: 14 }]}>
        <PromoField ready={Boolean(chosen)} />
      </View>

      <Card>
        <Text style={T.h3}>{t("Your details", "Sus datos")}</Text>
        <FieldLabel>{t("Full name", "Nombre completo")}</FieldLabel>
        <Input accessibilityLabel={t("Full name", "Nombre completo")} value={state.name} onChangeText={(name) => set({ name })} autoComplete="name" textContentType="name" />
        <FieldLabel>{t("Name on the sign (optional)", "Nombre en el rótulo (opcional)")}</FieldLabel>
        <Input
          accessibilityLabel={t("Name on the sign", "Nombre en el rótulo")}
          value={state.signHideName ? "" : state.signText}
          onChangeText={(signText) => set({ signText })}
          editable={!state.signHideName}
          maxLength={SIGN_MAX}
          autoCorrect={false}
          placeholder={state.signHideName ? "Costa Rica Private Transfers" : t("e.g. The Smith Family", "p. ej. Familia Rodríguez")}
          style={state.signHideName ? { backgroundColor: C.bg, color: C.muted } : undefined}
        />
        <Text style={T.caption}>
          {state.signHideName
            ? t("Your driver waits with a sign. It will show “Costa Rica Private Transfers” instead of your name.", "Su conductor lo espera con un rótulo. Mostrará “Costa Rica Private Transfers” en lugar de su nombre.")
            : t("Your driver waits with a sign. Leave it empty and it will show your first name and last initial.", "Su conductor lo espera con un rótulo. Si lo deja vacío, mostrará su nombre y la inicial de su apellido.")}
        </Text>
        <View style={{ flexDirection: "row" }}>
          <Toggle icon="eye-off-outline" label={t("Don't show my name", "No mostrar mi nombre")} on={state.signHideName} onPress={() => set({ signHideName: !state.signHideName })} />
        </View>
        {signBlocked ? (
          <Text accessibilityRole="alert" style={S.error}>
            {t("Please keep phone numbers, emails and links off the name sign.", "Por favor, no ponga teléfonos, correos ni enlaces en el rótulo.")}
          </Text>
        ) : null}
        <FieldLabel>{t("Mobile / WhatsApp, with country code", "Celular / WhatsApp, con código de país")}</FieldLabel>
        <Input accessibilityLabel={t("Mobile number", "Número de celular")} value={state.phone} onChangeText={(phone) => set({ phone })} keyboardType="phone-pad" placeholder="+1 555 123 4567" autoComplete="tel" textContentType="telephoneNumber" />
        {guest ? (
          <>
            <FieldLabel>{t("Email", "Correo electrónico")}</FieldLabel>
            <Input
              accessibilityLabel={t("Email", "Correo electrónico")}
              value={state.guestEmail}
              onChangeText={(guestEmail) => set({ guestEmail })}
              placeholder={t("you@example.com", "usted@ejemplo.com")}
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="email-address"
              textContentType="emailAddress"
              autoComplete="email"
            />
            <IconLine small icon="mail-outline" text={t("Your confirmation and driver details go here. No account or password needed.", "Aquí le enviamos la confirmación y los datos de su conductor. No necesita cuenta ni contraseña.")} />
          </>
        ) : (
          <IconLine small icon="mail-outline" text={t("Confirmations go to " + email + ".", "Las confirmaciones se envían a " + email + ".")} />
        )}
        <NoSuggestions />
      </Card>

      {error ? (
        <Text accessibilityRole="alert" style={S.error}>
          {error}
        </Text>
      ) : null}

      <Card tone="flat">
        <Text style={T.label}>{t("Every ride includes", "Cada traslado incluye")}</Text>
        {quote?.airportPickup ? <IconLine small icon="airplane-outline" color={C.emerald} text={t("Flight tracking: we follow your flight, so a delay doesn't leave you stranded.", "Seguimiento del vuelo: seguimos su vuelo, así que un retraso no lo deja esperando.")} /> : null}
        {quote?.airportPickup ? <IconLine small icon="id-card-outline" color={C.emerald} text={t("Your driver waits at arrivals holding a sign with your name, or the text you choose.", "Su conductor lo espera en la salida de llegadas con un rótulo con su nombre, o con el texto que usted elija.")} /> : null}
        <IconLine small icon="time-outline" color={C.emerald} text={quote?.airportPickup ? t("60 min free waiting after your flight lands.", "60 min de espera gratis después de que aterrice su vuelo.") : t("15 min free waiting after your pickup time.", "15 min de espera gratis después de la hora de recogida.")} />
        <IconLine small icon="happy-outline" color={C.emerald} text={t("Child seats free on request.", "Sillas para niños gratis si las pide.")} />
        <IconLine small icon="shield-checkmark-outline" color={C.emerald} text={t("Cancel up to 24 hours before pickup for a refund (minus the card fee on card payments).", "Reembolso si cancela hasta 24 horas antes de la recogida (menos la comisión de la tarjeta si pagó con tarjeta).")} />
      </Card>
    </Page>
  );
}

/** A label and − n + on one line of the travellers / bags card. */
function Counter({ label, value, min, max, onChange, less, more, last }: { label: string; value: number; min: number; max: number; onChange: (n: number) => void; less: string; more: string; last?: boolean }) {
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 10, minHeight: 62, paddingVertical: 8, borderBottomWidth: last ? 0 : 1, borderBottomColor: C.border }}>
      <Text style={{ flex: 1, fontSize: 16, lineHeight: 22, fontWeight: "600", color: C.text }}>{label}</Text>
      <Stepper value={value} min={min} max={max} onChange={onChange} lessLabel={less} moreLabel={more} />
    </View>
  );
}
