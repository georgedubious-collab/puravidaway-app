import { Ionicons } from "@expo/vector-icons";
import * as Linking from "expo-linking";
import { useState } from "react";
import { Modal, Platform, Pressable, TextInput, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { CHAT_RULES_TEXT, REPORT_NOTE_MAX, REPORT_REASONS, REPORT_REASON_LABELS, chatTermsUrl, type ReportReason } from "../chatSafety";
import { useT } from "../i18n";
import { C, R, S, fontFor } from "../theme";
import { Btn, Text } from "../ui";

/**
 * Report and block in the trip chat (Google Play rule for 1:1 chat, 2026-12-29). The "⋯" button
 * sits in the chat's header; its steps open in a panel inside the app (no system dialogs). The
 * server checks who is asking and stores everything (POST /api/v1/chat/<booking>/safety).
 */
export type SafetyStep = "menu" | "report" | "block";

export function ChatMenuButton({ onPress }: { onPress: () => void }) {
  const { t } = useT();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={t("Chat options: report or block", "Opciones del chat: reportar o bloquear")}
      onPress={onPress}
      hitSlop={8}
      style={({ pressed }) => ({ width: 44, height: 44, alignItems: "center", justifyContent: "center", borderRadius: 22, opacity: pressed ? 0.6 : 1, marginRight: Platform.OS === "web" ? 4 : 0 })}
    >
      <Ionicons name="ellipsis-horizontal" size={24} color={C.text} />
    </Pressable>
  );
}

export function ChatSafetySheet({
  step,
  canBlock,
  busy,
  error,
  driverName,
  onStep,
  onClose,
  onReport,
  onBlock,
}: {
  step: SafetyStep | null;
  canBlock: boolean;
  busy: boolean;
  error: string;
  driverName?: string;
  onStep: (s: SafetyStep) => void;
  onClose: () => void;
  onReport: (reason: ReportReason, note: string) => void;
  onBlock: () => void;
}) {
  const { t, lang } = useT();
  const insets = useSafeAreaInsets();
  const [reason, setReason] = useState<ReportReason | null>(null);
  const [note, setNote] = useState("");
  const driver = driverName ?? t("your driver", "su conductor");
  return (
    <Modal visible={step !== null} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable accessibilityLabel={t("Close", "Cerrar")} onPress={onClose} style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.35)" }} />
      <View style={{ backgroundColor: C.card, borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 20, paddingBottom: Math.max(insets.bottom, 16) + 8, gap: 12 }}>
        {step === "menu" ? (
          <>
            <Text style={{ fontSize: 20, fontWeight: "700", color: C.text }}>{t("Chat options", "Opciones del chat")}</Text>
            <SheetRow icon="flag-outline" label={t("Report", "Reportar")} hint={t("Tell our team about a problem in this chat.", "Avise a nuestro equipo de un problema en este chat.")} onPress={() => onStep("report")} />
            {canBlock ? (
              <SheetRow
                icon="ban-outline"
                danger
                label={t("Block", "Bloquear")}
                hint={t("Stop messages between you and " + driver + ".", "Detenga los mensajes entre usted y " + driver + ".")}
                onPress={() => onStep("block")}
              />
            ) : null}
            <Btn alt label={t("Cancel", "Cancelar")} onPress={onClose} />
          </>
        ) : step === "report" ? (
          <>
            <Text style={{ fontSize: 20, fontWeight: "700", color: C.text }}>{t("Why are you reporting this chat?", "¿Por qué reporta este chat?")}</Text>
            {REPORT_REASONS.map((r) => (
              <Pressable
                key={r}
                accessibilityRole="radio"
                accessibilityState={{ checked: reason === r }}
                onPress={() => setReason(r)}
                style={{ flexDirection: "row", alignItems: "center", gap: 10, minHeight: 44 }}
              >
                <Ionicons name={reason === r ? "radio-button-on" : "radio-button-off"} size={22} color={reason === r ? C.emerald : C.faint} />
                <Text style={{ flex: 1, fontSize: 16, color: C.text }}>{REPORT_REASON_LABELS[r][lang]}</Text>
              </Pressable>
            ))}
            <TextInput
              accessibilityLabel={t("Note (optional)", "Nota (opcional)")}
              value={note}
              onChangeText={setNote}
              placeholder={t("Note (optional)", "Nota (opcional)")}
              placeholderTextColor={C.faint}
              multiline
              maxLength={REPORT_NOTE_MAX}
              style={{ minHeight: 70, maxHeight: 120, backgroundColor: C.surface, borderRadius: R.control, padding: 12, fontSize: 16, color: C.text, fontFamily: fontFor("400") }}
            />
            <Text style={{ fontSize: 13, color: C.muted }}>{t("Only our team sees your report.", "Solo nuestro equipo ve su reporte.")}</Text>
            {error ? <Text style={S.error}>{error}</Text> : null}
            <Btn label={t("Send report", "Enviar reporte")} icon="flag-outline" busy={busy} disabled={!reason} onPress={() => reason && onReport(reason, note.trim())} />
            <Btn alt label={t("Cancel", "Cancelar")} onPress={onClose} />
          </>
        ) : step === "block" ? (
          <>
            <Text style={{ fontSize: 20, fontWeight: "700", color: C.text }}>{t("Block this chat?", "¿Bloquear este chat?")}</Text>
            <Text style={{ fontSize: 16, lineHeight: 23, color: C.body }}>
              {t(
                "Neither you nor " + driver + " will be able to write here. For anything about this trip, our team helps you on WhatsApp or by phone.",
                "Ni usted ni " + driver + " podrán escribir aquí. Para cualquier cosa sobre este viaje, nuestro equipo le ayuda por WhatsApp o por teléfono.",
              )}
            </Text>
            {error ? <Text style={S.error}>{error}</Text> : null}
            <Btn label={t("Yes, block", "Sí, bloquear")} icon="ban-outline" color={C.red} busy={busy} onPress={onBlock} />
            <Btn alt label={t("Cancel", "Cancelar")} onPress={onClose} />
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
      style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", gap: 12, minHeight: 56, paddingVertical: 6, opacity: pressed ? 0.6 : 1 })}
    >
      <Ionicons name={icon} size={24} color={danger ? C.red : C.text} />
      <View style={{ flex: 1 }}>
        <Text style={{ fontSize: 17, fontWeight: "700", color: danger ? C.red : C.text }}>{label}</Text>
        <Text style={{ fontSize: 14, color: C.muted }}>{hint}</Text>
      </View>
    </Pressable>
  );
}

/** Before the first message: the short chat rules, a link to the Terms and "I agree". */
export function RulesCard({ busy, onAccept }: { busy: boolean; onAccept: () => void }) {
  const { t, lang } = useT();
  return (
    <View style={{ gap: 8 }}>
      <Text style={{ fontSize: 17, fontWeight: "700", color: C.text }}>{t("Chat rules", "Reglas del chat")}</Text>
      <Text style={{ fontSize: 15, lineHeight: 21, color: C.body }}>{CHAT_RULES_TEXT[lang]}</Text>
      <Pressable accessibilityRole="link" onPress={() => void Linking.openURL(chatTermsUrl(lang))} style={{ minHeight: 32, justifyContent: "center" }}>
        <Text style={{ fontSize: 15, fontWeight: "700", color: C.emerald, textDecorationLine: "underline" }}>{t("Terms of Service, section 11", "Términos del servicio, sección 11")}</Text>
      </Pressable>
      <Btn label={t("I agree to the rules", "Acepto las reglas")} icon="checkmark" busy={busy} onPress={onAccept} />
    </View>
  );
}

/** Shown at the top of a blocked chat. */
export function BlockedBanner() {
  const { t } = useT();
  return (
    <View accessibilityRole="alert" style={{ flexDirection: "row", gap: 8, backgroundColor: C.redSoft, borderRadius: R.control, padding: 12, alignItems: "flex-start" }}>
      <Ionicons name="ban-outline" size={18} color={C.red} />
      <Text style={{ flex: 1, fontSize: 15, lineHeight: 21, color: C.red, fontWeight: "600" }}>
        {t(
          "This chat is blocked. If you need anything about this trip, contact our team on WhatsApp or by phone.",
          "Este chat está bloqueado. Si necesita algo sobre este viaje, contacte a nuestro equipo por WhatsApp o por teléfono.",
        )}
      </Text>
    </View>
  );
}
