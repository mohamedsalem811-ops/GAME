import { useState } from "react";
import { RefreshControl, View } from "react-native";
import { router } from "expo-router";
import {
  CLAIM_REASON_LABEL,
  CLAIM_REASONS,
  CLAIM_STATUS_LABEL,
  ChatView,
  ClaimReason,
  errorMessage,
  lyd,
  OpenTicketInput,
  SUPPORT_CATEGORIES,
  SUPPORT_CATEGORY_LABEL,
  SupportCategory,
  TICKET_STATUS_LABEL,
  TicketSummary,
} from "@wasly/shared";
import { useAuth } from "./auth";
import { ChatScreen } from "./chat";
import {
  Button,
  Card,
  Chip,
  Field,
  Icon,
  Row,
  Screen,
  Section,
  StatusBadge,
  StatusTone,
  Toggle,
  TopBar,
  Txt,
  useTheme,
} from "./ds";
import { radii, space } from "./ds/tokens";
import { useL } from "./i18n";
import { dayTime } from "./money";
import { PhotoPicker, usePhotoUploads } from "./photos";
import { useLoad } from "./seller/data";
import { voiceForm } from "./voice";

type Me = "seller" | "driver";

const STATUS_TONE: Record<TicketSummary["status"], StatusTone> = {
  open: "waiting",
  waiting: "info",
  resolved: "done",
};

/** The person's requests to Wasly, newest activity first. */
export function SupportListScreen({ home, practice = false }: { home: string; /** The practice screen is on for this person. */ practice?: boolean }) {
  const { L, lang } = useL();
  const { colors } = useTheme();
  const { request } = useAuth();
  const list = useLoad(() =>
    request<{ tickets: TicketSummary[]; unread: number }>("/support/tickets"),
  );
  const tickets = list.data?.tickets;

  return (
    <Screen
      refreshControl={
        <RefreshControl
          refreshing={list.loading}
          onRefresh={list.reload}
          tintColor={colors.brand}
        />
      }
    >
      <TopBar title={L("المساعدة", "Help")} home={home} />
      <Txt tone="muted">
        {L(
          "اكتب لفريق وصّلي عن أي مشكلة، ويردّ عليك هنا. نرسل لك إشعارًا عند الرد.",
          "Write to the Wasly team about any problem; they reply here, and you get a notification.",
        )}
      </Txt>
      <Button
        variant="primary"
        icon="plus"
        title={L("طلب مساعدة جديد", "New request")}
        onPress={() => router.push("/support/new" as never)}
      />
      {practice ? (
        <Button
          variant="secondary"
          icon="play"
          title={L("التدريب، بلا طلب حقيقي", "Practice, with no real order")}
          onPress={() => router.push("/practice" as never)}
        />
      ) : null}
      {!tickets ? (
        list.error ? (
          <Txt tone="danger">{errorMessage(lang, list.error)}</Txt>
        ) : (
          <Txt tone="muted">{L("جارٍ التحميل…", "Loading…")}</Txt>
        )
      ) : tickets.length ? (
        <Section title={L("طلباتك", "Your requests")} count={tickets.length}>
          {tickets.map((t) => (
            <TicketCard key={t.id} t={t} />
          ))}
        </Section>
      ) : (
        <Txt tone="muted" style={{ textAlign: "center" }}>
          {L("لا طلبات مساعدة بعد.", "No requests yet.")}
        </Txt>
      )}
    </Screen>
  );
}

function TicketCard({ t }: { t: TicketSummary }) {
  const { L, lang } = useL();
  const { colors } = useTheme();
  const title = `${t.code} · ${L(...SUPPORT_CATEGORY_LABEL[t.category])}`;
  return (
    <Card
      onPress={() => router.push(`/support/${t.id}` as never)}
      label={`${title}. ${t.subject}`}
    >
      <Row style={{ justifyContent: "space-between" }}>
        <Txt variant="bodyStrong" style={{ flex: 1 }}>
          {title}
        </Txt>
        {t.unread ? (
          <View
            style={{
              backgroundColor: colors.accent,
              borderRadius: radii.pill,
              minWidth: 24,
              paddingHorizontal: space.xs,
              alignItems: "center",
            }}
            accessibilityLabel={L(
              `${t.unread} رسالة جديدة`,
              `${t.unread} new`,
            )}
          >
            <Txt variant="label" style={{ color: colors.onAccent }}>
              {t.unread}
            </Txt>
          </View>
        ) : null}
      </Row>
      <Txt numberOfLines={2}>{t.subject}</Txt>
      <Row style={{ flexWrap: "wrap" }}>
        <StatusBadge
          tone={STATUS_TONE[t.status]}
          label={L(...TICKET_STATUS_LABEL[t.status])}
        />
        {t.claim ? (
          <StatusBadge
            tone={
              t.claim.status === "approved"
                ? "done"
                : t.claim.status === "rejected"
                  ? "problem"
                  : "waiting"
            }
            label={L(
              `تعويض: ${L(...CLAIM_STATUS_LABEL[t.claim.status])}`,
              `Claim: ${L(...CLAIM_STATUS_LABEL[t.claim.status])}`,
            )}
          />
        ) : null}
      </Row>
      <Txt variant="small" tone="muted">
        {[
          t.order ? L(`الطلب ${t.order.code}`, `Order ${t.order.code}`) : null,
          dayTime(t.lastMessageAt, lang),
        ]
          .filter(Boolean)
          .join(" · ")}
      </Txt>
    </Card>
  );
}

/**
 * A new request: what it is about, what happened, a photo if it helps.
 * A seller asking about an order can also claim compensation.
 */
export function NewSupportScreen({
  me,
  home,
  orderId,
  orderCode,
}: {
  me: Me;
  home: string;
  orderId?: string;
  orderCode?: string;
}) {
  const { L, lang } = useL();
  const { colors } = useTheme();
  const { request } = useAuth();
  const [category, setCategory] = useState<SupportCategory | null>(
    orderId ? "order" : null,
  );
  const [text, setText] = useState("");
  const [claiming, setClaiming] = useState(false);
  const [reason, setReason] = useState<ClaimReason | null>(null);
  const [amount, setAmount] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const photos = usePhotoUploads("chat", 1);

  const canClaim = me === "seller" && !!orderId;
  const amountLyd = Number(amount.replace(",", "."));
  const claimOk =
    !claiming || (!!reason && Number.isFinite(amountLyd) && amountLyd > 0);
  const ready =
    !!category && text.trim().length >= 3 && claimOk && !photos.uploading;

  async function submit() {
    if (!category) return;
    setBusy(true);
    setError(null);
    try {
      const body: OpenTicketInput = {
        category,
        text: text.trim(),
        ...(orderId ? { orderId } : {}),
        ...(photos.ids[0] ? { photoId: photos.ids[0] } : {}),
        ...(claiming && reason
          ? { claim: { reason, amount: lyd(amountLyd) } }
          : {}),
      };
      const t = await request<TicketSummary>("/support/tickets", {
        method: "POST",
        body: JSON.stringify(body),
      });
      router.replace(`/support/${t.id}` as never);
    } catch (e) {
      setError((e as { code?: string }).code ?? "network");
      setBusy(false);
    }
  }

  return (
    <Screen>
      <TopBar title={L("طلب مساعدة", "Ask for help")} home={home} />
      {orderCode ? (
        <Row>
          <Icon name="parcel" color={colors.brand} />
          <Txt variant="bodyStrong">
            {L(`عن الطلب ${orderCode}`, `About order ${orderCode}`)}
          </Txt>
        </Row>
      ) : null}

      <Section title={L("عن ماذا؟", "What is it about?")}>
        <Row style={{ flexWrap: "wrap" }} accessibilityRole="radiogroup">
          {SUPPORT_CATEGORIES.filter((c) => c !== "order" || orderId).map(
            (c) => (
              <Chip
                key={c}
                label={L(...SUPPORT_CATEGORY_LABEL[c])}
                selected={category === c}
                onPress={() => setCategory(c)}
              />
            ),
          )}
        </Row>
      </Section>

      <Field
        label={L("ماذا حدث؟", "What happened?")}
        value={text}
        onChangeText={setText}
        multiline
        maxLength={1000}
        style={{ minHeight: 120, textAlignVertical: "top", paddingTop: space.sm }}
        placeholder={L(
          "اكتب التفاصيل: ماذا حدث ومتى.",
          "Give the details: what happened, and when.",
        )}
      />

      <PhotoPicker
        uploads={photos}
        hint={L(
          "صورة تساعدنا على الفهم، مثل الطرد أو لقطة الشاشة. اختيارية.",
          "A photo helps, like the parcel or a screenshot. Optional.",
        )}
      />

      {canClaim ? (
        <Card>
          <Toggle
            label={L("أطلب تعويضًا", "I want compensation")}
            detail={L(
              "إذا تضرّر الطرد أو ضاع أو نقص مبلغ التحصيل. يراجعه الفريق ويخبرك بالقرار هنا.",
              "If the parcel was damaged or lost, or collected cash is short. The team reviews it and tells you here.",
            )}
            value={claiming}
            onChange={setClaiming}
          />
          {claiming ? (
            <>
              <Row style={{ flexWrap: "wrap" }} accessibilityRole="radiogroup">
                {CLAIM_REASONS.map((r) => (
                  <Chip
                    key={r}
                    label={L(...CLAIM_REASON_LABEL[r])}
                    selected={reason === r}
                    onPress={() => setReason(r)}
                  />
                ))}
              </Row>
              <Field
                label={L("المبلغ المطلوب (د.ل)", "Amount you ask for (LYD)")}
                value={amount}
                onChangeText={setAmount}
                keyboardType="decimal-pad"
                ltr
              />
            </>
          ) : null}
        </Card>
      ) : null}

      {error ? <Txt tone="danger">{errorMessage(lang, error)}</Txt> : null}
      <Button
        variant="primary"
        icon="forward"
        title={L("أرسل", "Send")}
        onPress={submit}
        busy={busy}
        disabled={!ready}
      />
    </Screen>
  );
}

/** One request's conversation with the Wasly team. */
export function SupportChatScreen({
  id,
  me,
  home,
}: {
  id: string;
  me: Me;
  home: string;
}) {
  const { request } = useAuth();
  const base = `/support/tickets/${id}`;
  return (
    <ChatScreen
      me={me}
      thread="support"
      home={home}
      api={{
        load: (after) =>
          request<ChatView>(
            `${base}/messages${after ? `?after=${encodeURIComponent(after)}` : ""}`,
          ),
        send: (body) =>
          request<ChatView>(`${base}/messages`, {
            method: "POST",
            body: JSON.stringify(body),
          }),
        sendVoice: async (uri) =>
          request<ChatView>(`${base}/voice`, {
            method: "POST",
            body: await voiceForm(uri),
          }),
      }}
    />
  );
}

/** How many replies from the team are unread, for a dot on the help button. */
export function useSupportUnread() {
  const { request } = useAuth();
  const r = useLoad(() =>
    request<{ unread: number }>("/support/tickets").catch(() => ({
      unread: 0,
    })),
  );
  return r.data?.unread ?? 0;
}
