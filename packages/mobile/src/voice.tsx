import { useCallback, useEffect, useRef, useState } from "react";
import { Platform, Pressable, View } from "react-native";
import {
  AudioModule,
  RecordingOptions,
  RecordingPresets,
  setAudioModeAsync,
  useAudioPlayer,
  useAudioPlayerStatus,
  useAudioRecorder,
  useAudioRecorderState,
} from "expo-audio";
import { VOICE_MAX_SECONDS, VOICE_MIN_SECONDS, VoiceView } from "@wasly/shared";
import { Icon, Txt, useTheme } from "./ds";
import { radii, space, touch } from "./ds/tokens";
import { useL } from "./i18n";

/** Speech, not music: mono at a modest bitrate keeps 30 seconds small on a slow network. */
const VOICE_OPTIONS: RecordingOptions = {
  ...RecordingPresets.HIGH_QUALITY,
  numberOfChannels: 1,
  bitRate: 48000,
};

export const clock = (s: number) =>
  `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

/** A recording, ready to upload in the field "audio". */
export async function voiceForm(uri: string): Promise<FormData> {
  const form = new FormData();
  if (Platform.OS === "web") {
    const blob = await (await fetch(uri)).blob();
    form.append(
      "audio",
      blob,
      blob.type.includes("mp4") ? "voice.m4a" : "voice.webm",
    );
  } else {
    form.append("audio", {
      uri,
      name: "voice.m4a",
      type: "audio/m4a",
    } as unknown as Blob);
  }
  return form;
}

export type VoiceDenied = "mic_denied" | "mic_failed";

/**
 * Tap to record, then send or cancel. Recording stops and is handed over by
 * itself at the time limit, so nobody has to watch the clock.
 */
export function useVoiceRecorder(
  onDone: (uri: string, seconds: number) => void,
  max: number = VOICE_MAX_SECONDS,
) {
  const recorder = useAudioRecorder(VOICE_OPTIONS);
  const state = useAudioRecorderState(recorder, 250);
  const [error, setError] = useState<VoiceDenied | null>(null);
  const finishing = useRef(false);
  const seconds = (state.durationMillis ?? 0) / 1000;

  const start = useCallback(async () => {
    setError(null);
    try {
      const perm = await AudioModule.requestRecordingPermissionsAsync();
      if (!perm.granted) return setError("mic_denied");
      await setAudioModeAsync({
        allowsRecording: true,
        playsInSilentMode: true,
      });
      await recorder.prepareToRecordAsync();
      finishing.current = false;
      recorder.record();
    } catch {
      setError("mic_failed");
    }
  }, [recorder]);

  const end = useCallback(
    async (send: boolean) => {
      if (finishing.current) return;
      finishing.current = true;
      const length = (recorder.currentTime ?? 0) || seconds;
      try {
        await recorder.stop();
      } catch {
        /* already stopped */
      }
      // Back to normal playback, so voice notes play through the speaker, not the earpiece.
      await setAudioModeAsync({
        allowsRecording: false,
        playsInSilentMode: true,
      }).catch(() => undefined);
      if (send && recorder.uri && length >= VOICE_MIN_SECONDS)
        onDone(recorder.uri, Math.min(length, max));
    },
    [recorder, seconds, onDone, max],
  );

  useEffect(() => {
    if (state.isRecording && seconds >= max) end(true);
  }, [state.isRecording, seconds, end, max]);

  return {
    recording: state.isRecording,
    seconds: Math.min(seconds, max),
    error,
    start,
    send: () => end(true),
    cancel: () => end(false),
  };
}

/** The bar that replaces the text box while recording. */
export function RecordingBar({
  seconds,
  onCancel,
  onSend,
  max = VOICE_MAX_SECONDS,
}: {
  seconds: number;
  onCancel: () => void;
  onSend: () => void;
  max?: number;
}) {
  const { L } = useL();
  const { colors } = useTheme();
  const tooShort = seconds < VOICE_MIN_SECONDS;
  return (
    <View
      style={{
        flex: 1,
        flexDirection: "row",
        alignItems: "center",
        gap: space.sm,
        minHeight: touch.min,
      }}
    >
      <Pressable
        onPress={onCancel}
        accessibilityRole="button"
        accessibilityLabel={L("ألغِ التسجيل", "Cancel the recording")}
        style={{
          width: touch.min,
          height: touch.min,
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        <Icon name="close" color={colors.danger} />
      </Pressable>
      <View
        style={{
          flex: 1,
          flexDirection: "row",
          alignItems: "center",
          gap: space.sm,
        }}
        accessibilityLiveRegion="polite"
      >
        <View
          style={{
            width: 10,
            height: 10,
            borderRadius: 5,
            backgroundColor: colors.danger,
          }}
        />
        <Txt variant="bodyStrong" style={{ fontVariant: ["tabular-nums"] }}>
          {clock(seconds)} / {clock(max)}
        </Txt>
        <View
          style={{
            flex: 1,
            height: 4,
            borderRadius: 2,
            backgroundColor: colors.surfaceMuted,
            overflow: "hidden",
          }}
        >
          <View
            style={{
              width: `${(seconds / max) * 100}%`,
              height: 4,
              backgroundColor: colors.danger,
            }}
          />
        </View>
      </View>
      <Pressable
        onPress={onSend}
        disabled={tooShort}
        accessibilityRole="button"
        accessibilityLabel={L("أرسل التسجيل", "Send the recording")}
        style={{
          width: touch.min,
          height: touch.min,
          borderRadius: touch.min / 2,
          backgroundColor: tooShort ? colors.surfaceMuted : colors.accent,
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        <Icon name="forward" color={colors.onAccent} />
      </Pressable>
    </View>
  );
}

/** Play and pause, with how far along it is. */
export function VoicePlayer({ voice }: { voice: VoiceView }) {
  const { L } = useL();
  const { colors } = useTheme();
  const player = useAudioPlayer(voice.url, { updateInterval: 250 });
  const status = useAudioPlayerStatus(player);
  const total = status.duration || voice.seconds;
  const at = status.currentTime ?? 0;
  const done = status.didJustFinish || (total > 0 && at >= total - 0.05);
  // Before the first play some players report a stray position; only trust it once it is really under way.
  const started = status.playing || (at > 0.2 && !done);

  function toggle() {
    if (status.playing) return player.pause();
    if (done) player.seekTo(0);
    player.play();
  }

  return (
    <View
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: space.sm,
        minWidth: 200,
      }}
    >
      <Pressable
        onPress={toggle}
        accessibilityRole="button"
        accessibilityLabel={
          status.playing
            ? L("أوقف الرسالة الصوتية", "Pause the voice message")
            : L(
                `شغّل الرسالة الصوتية، ${Math.round(voice.seconds)} ثانية`,
                `Play the voice message, ${Math.round(voice.seconds)} seconds`,
              )
        }
        style={{
          width: touch.min,
          height: touch.min,
          borderRadius: radii.pill,
          backgroundColor: colors.brand,
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        <Icon name={status.playing ? "pause" : "play"} color={colors.onBrand} />
      </Pressable>
      <View style={{ flex: 1, gap: 4 }}>
        <View
          style={{
            height: 4,
            borderRadius: 2,
            backgroundColor: colors.border,
            overflow: "hidden",
          }}
        >
          <View
            style={{
              width: `${started && total ? Math.min(100, (at / total) * 100) : 0}%`,
              height: 4,
              backgroundColor: colors.brand,
            }}
          />
        </View>
        <Txt
          variant="small"
          tone="muted"
          style={{ fontVariant: ["tabular-nums"] }}
        >
          {started ? clock(at) : clock(voice.seconds)}
        </Txt>
      </View>
    </View>
  );
}
