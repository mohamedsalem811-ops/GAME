import { ComponentRef, useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Linking,
  Platform,
  Pressable,
  ScrollView,
  TextInput,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Image } from "expo-image";
import * as ImagePicker from "expo-image-picker";
import * as Location from "expo-location";
import {
  CHAT_POLL_MS,
  CHAT_TEXT_MAX,
  ChatMessage,
  ChatRole,
  ChatThread,
  ChatView,
  errorMessage,
  PhotoView,
  QUICK_REPLIES,
  SendMessageInput,
} from "@wasly/shared";
import { Icon, IconButton, Row, TopBar, Txt, useTheme } from "./ds";
import { radii, space, touch } from "./ds/tokens";
import { useL } from "./i18n";
import { PhotoViewer, usePhotoUploads } from "./photos";
import { RecordingBar, useVoiceRecorder, VoicePlayer } from "./voice";

export interface ChatApi {
  /** The conversation, or only messages after `after`. */
  load: (after?: string) => Promise<ChatView>;
  send: (input: SendMessageInput) => Promise<ChatView>;
  /** Uploads a recording from this phone as a voice message. */
  sendVoice: (uri: string) => Promise<ChatView>;
}

const ROLE_NAME: Record<ChatRole, [string, string]> = {
  seller: ["التاجر", "The seller"],
  driver: ["السائق", "The driver"],
  recipient: ["الزبون", "The customer"],
  staff: ["وصّلي", "Wasly"],
};

const mapsLink = (lat: number, lng: number) =>
  `https://www.google.com/maps/search/?api=1&query=${lat},${lng}`;

/**
 * One conversation about an order. It checks for new messages every few
 * seconds while open; quick replies, a photo and the current location are one tap away.
 */
export function ChatScreen({
  api,
  me,
  thread,
  home,
}: {
  api: ChatApi;
  me: "seller" | "driver";
  thread: ChatThread | "support";
  home: string;
}) {
  const { L, lang } = useL();
  const { colors } = useTheme();
  const [chat, setChat] = useState<ChatView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [locating, setLocating] = useState(false);
  const [viewing, setViewing] = useState<PhotoView | null>(null);
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const photos = usePhotoUploads("chat", 1);

  /** Adds new messages, never twice. */
  const merge = useCallback((next: ChatView, replace = false) => {
    setChat((prev) => {
      if (!prev || replace) return next;
      const seen = new Set(prev.messages.map((m) => m.id));
      const fresh = next.messages.filter((m) => !seen.has(m.id));
      return {
        ...next,
        messages: fresh.length ? [...prev.messages, ...fresh] : prev.messages,
      };
    });
  }, []);

  const lastAt = chat?.messages[chat.messages.length - 1]?.at;
  const lastRef = useRef(lastAt);
  lastRef.current = lastAt;

  useEffect(() => {
    let stop = false;
    api
      .load()
      .then((c) => !stop && merge(c, true))
      .catch((e) => !stop && setError(e?.code ?? "network"));
    const timer = setInterval(() => {
      api
        .load(lastRef.current)
        .then((c) => !stop && merge(c))
        .catch(() => undefined);
    }, CHAT_POLL_MS);
    return () => {
      stop = true;
      clearInterval(timer);
    };
    // The api object is rebuilt on every render; the conversation it points at is not.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [thread, merge]);

  async function send(input: SendMessageInput) {
    setSending(true);
    setError(null);
    try {
      merge(await api.send(input));
      return true;
    } catch (e) {
      setError((e as { code?: string }).code ?? "network");
      return false;
    } finally {
      setSending(false);
    }
  }

  // A photo is sent as soon as it has uploaded.
  const uploaded = photos.items.find((i) => i.state === "done");
  useEffect(() => {
    if (!uploaded?.photo) return;
    const id = uploaded.photo.id;
    photos.clear();
    send({ kind: "photo", photoId: id });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [uploaded?.photo?.id]);
  const failedUpload = photos.items.find((i) => i.state === "failed");

  const voice = useVoiceRecorder(
    useCallback(
      async (uri: string) => {
        setSending(true);
        setError(null);
        try {
          merge(await api.sendVoice(uri));
        } catch (e) {
          setError((e as { code?: string }).code ?? "network");
        } finally {
          setSending(false);
        }
      },
      // eslint-disable-next-line react-hooks/exhaustive-deps
      [thread, merge],
    ),
  );

  async function sendText(t: string) {
    if (!t.trim()) return;
    if (await send({ kind: "text", text: t.trim() })) setText("");
  }

  async function pickPhoto(camera: boolean) {
    const options: ImagePicker.ImagePickerOptions = {
      mediaTypes: ["images"],
      quality: 0.8,
    };
    if (camera) {
      const perm = await ImagePicker.requestCameraPermissionsAsync();
      if (!perm.granted) return setError("camera_denied");
    }
    const result = camera
      ? await ImagePicker.launchCameraAsync(options)
      : await ImagePicker.launchImageLibraryAsync(options);
    if (!result.canceled && result.assets[0])
      await photos.add(result.assets[0]);
  }

  async function sendLocation() {
    setLocating(true);
    setError(null);
    try {
      const perm = await Location.requestForegroundPermissionsAsync();
      if (!perm.granted) return setError("location_denied");
      const p = await Location.getCurrentPositionAsync({
        accuracy: Location.Accuracy.High,
      });
      await send({
        kind: "location",
        lat: p.coords.latitude,
        lng: p.coords.longitude,
      });
    } catch {
      setError("location_failed");
    } finally {
      setLocating(false);
    }
  }

  const other = chat
    ? chat.other.name
      ? `${chat.other.name} · ${L(...ROLE_NAME[chat.other.role])}`
      : L(...ROLE_NAME[chat.other.role])
    : "";
  const quick = thread === "support" ? [] : (QUICK_REPLIES[me][thread] ?? []);
  const busy = sending || photos.uploading || locating;
  const errorText =
    voice.error === "mic_denied"
      ? L(
          "اسمح لوصّلي بالميكروفون لتسجّل رسالة صوتية.",
          "Allow Wasly to use the microphone to record a voice message.",
        )
      : voice.error === "mic_failed"
        ? L("تعذّر التسجيل. جرّب مرة أخرى.", "Couldn’t record. Try again.")
        : error === "location_denied"
          ? L(
              "اسمح لوصّلي بموقعك لترسله.",
              "Allow Wasly to use your location to send it.",
            )
          : error === "location_failed"
            ? L(
                "تعذّر تحديد موقعك. جرّب مرة أخرى.",
                "Couldn’t find your location. Try again.",
              )
            : error === "camera_denied"
              ? L(
                  "اسمح لوصّلي بالكاميرا لترسل صورة.",
                  "Allow Wasly to use the camera to send a photo.",
                )
              : error
                ? errorMessage(lang, error)
                : failedUpload
                  ? errorMessage(lang, failedUpload.error ?? "network")
                  : null;

  return (
    <SafeAreaView
      style={{ flex: 1, backgroundColor: colors.background }}
      edges={["top", "left", "right", "bottom"]}
    >
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        <View
          style={{ paddingHorizontal: space.lg, paddingTop: space.sm, gap: 2 }}
        >
          <TopBar title={other || L("المحادثة", "Conversation")} home={home} />
          {chat ? (
            <Txt variant="small" tone="muted">
              {chat.title
                ? chat.orderCode
                  ? `${chat.title} · ${L(`الطلب ${chat.orderCode}`, `Order ${chat.orderCode}`)}`
                  : chat.title
                : L(`الطلب ${chat.orderCode}`, `Order ${chat.orderCode}`)}
            </Txt>
          ) : null}
        </View>

        <ScrollView
          ref={scroll}
          style={{ flex: 1 }}
          contentContainerStyle={{
            padding: space.lg,
            gap: space.sm,
            flexGrow: 1,
            justifyContent: "flex-end",
          }}
          onContentSizeChange={() =>
            scroll.current?.scrollToEnd({ animated: false })
          }
          keyboardShouldPersistTaps="handled"
          accessibilityLiveRegion="polite"
        >
          {!chat ? (
            error ? null : (
              <ActivityIndicator color={colors.brand} />
            )
          ) : chat.messages.length === 0 ? (
            <Txt tone="muted" style={{ textAlign: "center" }}>
              {thread === "support"
                ? L(
                    "اكتب لنا ما حدث، ويردّ عليك فريق وصّلي هنا.",
                    "Tell us what happened; the Wasly team replies here.",
                  )
                : chat.open
                ? L(
                    "لا رسائل بعد. اكتب أو اختر ردًا سريعًا.",
                    "No messages yet. Type, or pick a quick reply.",
                  )
                : L("لا رسائل في هذا الطلب.", "No messages on this order.")}
            </Txt>
          ) : (
            chat.messages.map((m) => (
              <Bubble key={m.id} m={m} onPhoto={setViewing} />
            ))
          )}
        </ScrollView>
        <PhotoViewer photo={viewing} onClose={() => setViewing(null)} />

        {errorText ? (
          <Txt
            tone="danger"
            style={{ paddingHorizontal: space.lg }}
            accessibilityRole="alert"
          >
            {errorText}
          </Txt>
        ) : null}

        {chat && !chat.open ? (
          <View
            style={{
              padding: space.lg,
              borderTopWidth: 1,
              borderColor: colors.border,
              backgroundColor: colors.surface,
            }}
          >
            <Txt tone="muted" style={{ textAlign: "center" }}>
              {L(
                "انتهى الطلب، والمحادثة للقراءة فقط.",
                "The order is finished; this conversation is read-only.",
              )}
            </Txt>
          </View>
        ) : chat ? (
          <View
            style={{
              borderTopWidth: 1,
              borderColor: colors.border,
              backgroundColor: colors.surface,
              paddingVertical: space.sm,
              gap: space.sm,
            }}
          >
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={{
                paddingHorizontal: space.lg,
                gap: space.sm,
              }}
              keyboardShouldPersistTaps="handled"
            >
              {quick.map(([ar, en]) => (
                <Pressable
                  key={en}
                  disabled={busy}
                  onPress={() => sendText(L(ar, en))}
                  accessibilityRole="button"
                  style={{
                    minHeight: 40,
                    paddingHorizontal: space.md,
                    borderRadius: radii.pill,
                    borderWidth: 1,
                    borderColor: colors.border,
                    backgroundColor: colors.background,
                    justifyContent: "center",
                  }}
                >
                  <Txt variant="small">{L(ar, en)}</Txt>
                </Pressable>
              ))}
            </ScrollView>
            <Row
              gap={space.xs}
              style={{ paddingHorizontal: space.sm, alignItems: "flex-end" }}
            >
              {voice.recording ? (
                <RecordingBar
                  seconds={voice.seconds}
                  onCancel={voice.cancel}
                  onSend={voice.send}
                />
              ) : (
                <>
                  <IconButton
                    icon="camera"
                    label={L("صوّر وأرسل", "Take and send a photo")}
                    onPress={() => pickPhoto(true)}
                  />
                  <IconButton
                    icon="image"
                    label={L(
                      "أرسل صورة من الألبوم",
                      "Send a photo from the gallery",
                    )}
                    onPress={() => pickPhoto(false)}
                  />
                  <IconButton
                    icon="pin"
                    label={L("أرسل موقعي", "Send my location")}
                    onPress={sendLocation}
                  />
                  <TextInput
                    value={text}
                    onChangeText={setText}
                    placeholder={L("اكتب رسالة…", "Type a message…")}
                    placeholderTextColor={colors.textMuted}
                    multiline
                    maxLength={CHAT_TEXT_MAX}
                    accessibilityLabel={L("الرسالة", "Message")}
                    style={{
                      flex: 1,
                      minHeight: touch.min,
                      maxHeight: 120,
                      borderRadius: radii.md,
                      borderWidth: 1,
                      borderColor: colors.border,
                      paddingHorizontal: space.md,
                      paddingVertical: space.sm,
                      color: colors.text,
                      backgroundColor: colors.background,
                      fontSize: 16,
                      textAlign: lang === "ar" ? "right" : "left",
                    }}
                  />
                  {busy ? (
                    <View
                      style={{
                        width: touch.min,
                        height: touch.min,
                        alignItems: "center",
                        justifyContent: "center",
                      }}
                    >
                      <ActivityIndicator color={colors.brand} />
                    </View>
                  ) : text.trim() ? (
                    <Pressable
                      onPress={() => sendText(text)}
                      accessibilityRole="button"
                      accessibilityLabel={L("أرسل", "Send")}
                      style={{
                        width: touch.min,
                        height: touch.min,
                        borderRadius: touch.min / 2,
                        backgroundColor: colors.accent,
                        alignItems: "center",
                        justifyContent: "center",
                      }}
                    >
                      <Icon name="forward" color={colors.onAccent} />
                    </Pressable>
                  ) : (
                    <Pressable
                      onPress={voice.start}
                      accessibilityRole="button"
                      accessibilityLabel={L(
                        "سجّل رسالة صوتية",
                        "Record a voice message",
                      )}
                      style={{
                        width: touch.min,
                        height: touch.min,
                        borderRadius: touch.min / 2,
                        backgroundColor: colors.accent,
                        alignItems: "center",
                        justifyContent: "center",
                      }}
                    >
                      <Icon name="mic" color={colors.onAccent} />
                    </Pressable>
                  )}
                </>
              )}
            </Row>
          </View>
        ) : null}
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

function Bubble({
  m,
  onPhoto,
}: {
  m: ChatMessage;
  onPhoto: (p: PhotoView) => void;
}) {
  const { L, lang } = useL();
  const { colors } = useTheme();
  const time = new Date(m.at).toLocaleTimeString(
    lang === "ar" ? "ar-LY" : "en-GB",
    { hour: "numeric", minute: "2-digit" },
  );
  const who = m.mine
    ? null
    : m.fromName
      ? `${m.fromName} · ${L(...ROLE_NAME[m.from])}`
      : L(...ROLE_NAME[m.from]);
  return (
    <View
      style={{
        alignSelf: m.mine ? "flex-end" : "flex-start",
        maxWidth: "82%",
        backgroundColor: m.mine ? colors.brandSoft : colors.surface,
        borderWidth: m.mine ? 0 : 1,
        borderColor: colors.border,
        borderRadius: radii.lg,
        padding: space.sm,
        gap: 4,
      }}
    >
      {who ? (
        <Txt variant="small" tone="muted">
          {who}
        </Txt>
      ) : null}
      {m.photo ? (
        <Pressable
          onPress={() => onPhoto(m.photo!)}
          accessibilityRole="imagebutton"
          accessibilityLabel={L("افتح الصورة", "Open the photo")}
        >
          <Image
            source={{ uri: m.photo.url, cacheKey: m.photo.id }}
            style={{
              width: 220,
              height: 220 * (m.photo.height / m.photo.width),
              maxHeight: 300,
              borderRadius: radii.md,
            }}
            contentFit="cover"
          />
        </Pressable>
      ) : null}
      {m.location ? (
        <Pressable
          onPress={() =>
            Linking.openURL(mapsLink(m.location!.lat, m.location!.lng)).catch(
              () => undefined,
            )
          }
          accessibilityRole="link"
          style={{
            flexDirection: "row",
            alignItems: "center",
            gap: space.xs,
            minHeight: 40,
          }}
        >
          <Icon name="pin" color={colors.brand} />
          <Txt variant="bodyStrong" tone="brand">
            {m.mine
              ? L(
                  "أرسلتَ موقعك. افتحه في الخريطة",
                  "You sent your location. Open in maps",
                )
              : L(
                  "أرسل موقعه. افتحه في الخريطة",
                  "Sent their location. Open in maps",
                )}
          </Txt>
        </Pressable>
      ) : null}
      {m.voice ? <VoicePlayer voice={m.voice} /> : null}
      {m.text ? <Txt selectable>{m.text}</Txt> : null}
      <Txt variant="small" tone="muted" style={{ alignSelf: "flex-end" }}>
        {time}
      </Txt>
    </View>
  );
}
