import { Ionicons } from "@expo/vector-icons";
import * as Linking from "expo-linking";
import { useState } from "react";
import { Modal, Pressable, Text, TextInput, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { CHAT_RULES_TEXT, REPORT_NOTE_MAX, REPORT_REASONS, REPORT_REASON_LABELS, chatTermsUrl, type ReportReason } from "../chatSafety";
import { useT } from "../i18n";
import { C, R, S } from "../theme";
import { Btn } from "../ui";

/**
 * Reportar y bloquear en el chat del viaje (regla de Google Play para chats 1 a 1, 2026-12-29).
 * The "⋯" button sits in the chat card's title row; its steps open in a panel inside the app
 * (no system dialogs). The server checks who is asking and stores everything
 * (POST /api/v1/chat/<booking>/safety). Spanish first, as everywhere in the driver app.
 */
export type SafetyStep = "menu" | "report" | "block";

export function ChatMenuButton({ onPress }: { onPress: () => void }) {
  const { t } = useT();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={t("Opciones del chat: reportar o bloquear", "Chat options: report or block")}
      onPress={onPress}
      hitSlop={8}
      style={({ pressed }) => ({ width: 44, height: 44, alignItems: "center", justifyContent: "center", borderRadius: 22, backgroundColor: pressed ? C.emeraldTint : "transparent" })}
    >
      <Ionicons name="ellipsis-horizontal" size={22} color={C.text} />
    </Pressable>
  );
}

export function ChatSafetySheet({
  step,
  canBlock,
  busy,
  error,
  onStep,
  onClose,
  onReport,
  onBlock,
}: {
  step: SafetyStep | null;
  canBlock: boolean;
  busy: boolean;
  error: string;
  onStep: (s: SafetyStep) => void;
  onClose: () => void;
  onReport: (reason: ReportReason, note: string) => void;
  onBlock: () => void;
}) {
  const { t, lang } = useT();
  const insets = useSafeAreaInsets();
  const [reason, setReason] = useState<ReportReason | null>(null);
  const [note, setNote] = useState("");
  const title = { fontSize: 18, fontWeight: "800" as const, color: C.text };
  return (
    <Modal visible={step !== null} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable accessibilityLabel={t("Cerrar", "Close")} onPress={onClose} style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.35)" }} />
      <View style={{ backgroundColor: C.card, borderTopLeftRadius: 22, borderTopRightRadius: 22, padding: 18, paddingBottom: Math.max(insets.bottom, 14) + 8, gap: 10 }}>
        {step === "menu" ? (
          <>
            <Text style={title}>{t("Opciones del chat", "Chat options")}</Text>
            <SheetRow icon="flag-outline" label={t("Reportar", "Report")} hint={t("Avise a nuestro equipo de un problema en este chat.", "Tell our team about a problem in this chat.")} onPress={() => onStep("report")} />
            {canBlock ? (
              <SheetRow
                danger
                icon="ban-outline"
                label={t("Bloquear", "Block")}
                hint={t("Detenga los mensajes entre usted y el cliente.", "Stop messages between you and the traveller.")}
                onPress={() => onStep("block")}
              />
            ) : null}
            <Btn alt label={t("Cancelar", "Cancel")} onPress={onClose} />
          </>
        ) : step === "report" ? (
          <>
            <Text style={title}>{t("¿Por qué reporta este chat?", "Why are you reporting this chat?")}</Text>
            {REPORT_REASONS.map((r) => (
              <Pressable
                key={r}
                accessibilityRole="radio"
                accessibilityState={{ checked: reason === r }}
                onPress={() => setReason(r)}
                style={{ flexDirection: "row", alignItems: "center", gap: 10, minHeight: 44 }}
              >
                <Ionicons name={reason === r ? "radio-button-on" : "radio-button-off"} size={22} color={reason === r ? C.emerald : C.faint} />
                <Text style={{ flex: 1, fontSize: 15, color: C.text }}>{REPORT_REASON_LABELS[r][lang]}</Text>
              </Pressable>
            ))}
            <TextInput
              accessibilityLabel={t("Nota (opcional)", "Note (optional)")}
              value={note}
              onChangeText={setNote}
              placeholder={t("Nota (opcional)", "Note (optional)")}
              placeholderTextColor={C.faint}
              multiline
              maxLength={REPORT_NOTE_MAX}
              style={[S.input, { minHeight: 70, maxHeight: 120 }]}
            />
            <Text style={S.muted}>{t("Solo nuestro equipo ve su reporte.", "Only our team sees your report.")}</Text>
            {error ? <Text style={S.error}>{error}</Text> : null}
            <Btn label={t("Enviar reporte", "Send report")} icon="flag-outline" busy={busy} disabled={!reason} onPress={() => reason && onReport(reason, note.trim())} />
            <Btn alt label={t("Cancelar", "Cancel")} onPress={onClose} />
          </>
        ) : step === "block" ? (
          <>
            <Text style={title}>{t("¿Bloquear este chat?", "Block this chat?")}</Text>
            <Text style={{ fontSize: 15, lineHeight: 21, color: C.text }}>
              {t(
                "Ni usted ni el cliente podrán escribir aquí. Para cualquier cosa sobre este viaje, nuestro equipo le ayuda por WhatsApp o por teléfono.",
                "Neither you nor the traveller will be able to write here. For anything about this trip, our team helps you on WhatsApp or by phone.",
              )}
            </Text>
            {error ? <Text style={S.error}>{error}</Text> : null}
            <Btn label={t("Sí, bloquear", "Yes, block")} icon="ban-outline" color={C.red} busy={busy} onPress={onBlock} />
            <Btn alt label={t("Cancelar", "Cancel")} onPress={onClose} />
          </>
        ) : null}
      </View>
    </Modal>
  );
}

function SheetRow({ icon, label, hint, onPress, danger }: { icon: React.ComponentProps<typeof Ionicons>["name"]; label: string; hint: string; onPress: () => void; danger?: boolean }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", gap: 12, minHeight: 54, paddingVertical: 6, opacity: pressed ? 0.6 : 1 })}
    >
      <Ionicons name={icon} size={22} color={danger ? C.red : C.text} />
      <View style={{ flex: 1 }}>
        <Text style={{ fontSize: 16, fontWeight: "800", color: danger ? C.red : C.text }}>{label}</Text>
        <Text style={S.muted}>{hint}</Text>
      </View>
    </Pressable>
  );
}

/** Before the first message: the short chat rules, a link to the Terms and "Acepto". */
export function RulesCard({ busy, onAccept }: { busy: boolean; onAccept: () => void }) {
  const { t, lang } = useT();
  return (
    <View style={{ gap: 8, backgroundColor: C.emeraldTint, borderRadius: R.control, padding: 12 }}>
      <Text style={{ fontSize: 15, fontWeight: "800", color: C.text }}>{t("Reglas del chat", "Chat rules")}</Text>
      <Text style={{ fontSize: 14, lineHeight: 20, color: C.text }}>{CHAT_RULES_TEXT[lang]}</Text>
      <Pressable accessibilityRole="link" onPress={() => void Linking.openURL(chatTermsUrl(lang))} style={{ minHeight: 32, justifyContent: "center" }}>
        <Text style={{ fontSize: 14, fontWeight: "800", color: C.emerald, textDecorationLine: "underline" }}>{t("Términos del servicio, sección 11", "Terms of Service, section 11")}</Text>
      </Pressable>
      <Btn label={t("Acepto las reglas", "I agree to the rules")} icon="checkmark" busy={busy} onPress={onAccept} color={C.emerald} />
    </View>
  );
}

/** Shown at the top of a blocked chat. */
export function BlockedBanner() {
  const { t } = useT();
  return (
    <View accessibilityRole="alert" style={{ flexDirection: "row", gap: 8, backgroundColor: C.redSoft, borderRadius: R.control, padding: 10, alignItems: "flex-start" }}>
      <Ionicons name="ban-outline" size={18} color={C.red} />
      <Text style={{ flex: 1, fontSize: 13.5, lineHeight: 19, color: C.red, fontWeight: "700" }}>
        {t(
          "Este chat está bloqueado. Si necesita algo sobre este viaje, contacte a nuestro equipo por WhatsApp o por teléfono.",
          "This chat is blocked. If you need anything about this trip, contact our team on WhatsApp or by phone.",
        )}
      </Text>
    </View>
  );
}
