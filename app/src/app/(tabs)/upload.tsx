import { useEffect, useState } from "react";
import { Alert, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import * as ImagePicker from "expo-image-picker";
import { router } from "expo-router";
import { Button } from "@/components/Button";
import { Chips } from "@/components/Chips";
import { fetchTopics, Tone, Topic, uploadVideo } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useTheme } from "@/lib/theme";

const MAX_BYTES = 100 * 1024 * 1024; // matches the storage bucket limit
const ALLOWED_TYPES = ["video/mp4", "video/quicktime", "video/webm"];
const TONES: { value: Tone; label: string }[] = [
  { value: "calm", label: "Calm" },
  { value: "neutral", label: "Neutral" },
  { value: "intense", label: "Intense" },
];

type Picked = { uri: string; mimeType: string; fileName: string; sizeMb: number };
type Errors = Partial<Record<"video" | "title" | "topic" | "sources" | "credit", string>>;

export default function Upload() {
  const t = useTheme();
  const { session } = useAuth();
  const [topics, setTopics] = useState<Topic[]>([]);
  const [video, setVideo] = useState<Picked | null>(null);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [topic, setTopic] = useState<string | null>(null);
  const [tone, setTone] = useState<Tone>("neutral");
  const [sources, setSources] = useState("");
  const [notMine, setNotMine] = useState(false); // posting someone else's video
  const [creditName, setCreditName] = useState("");
  const [creditUrl, setCreditUrl] = useState("");
  const [hasPermission, setHasPermission] = useState(false);
  const [errors, setErrors] = useState<Errors>({});
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    fetchTopics().then(setTopics).catch(() => {});
  }, []);

  const clearError = (k: keyof Errors) => setErrors((e) => ({ ...e, [k]: undefined }));

  const pick = async () => {
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) {
      Alert.alert("Permission needed", "Allow access to your videos to upload one.");
      return;
    }
    const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ["videos"], quality: 1 });
    if (res.canceled) return;
    const a = res.assets[0];
    const mimeType = a.mimeType ?? "video/mp4";
    if (!ALLOWED_TYPES.includes(mimeType)) {
      setErrors((e) => ({ ...e, video: "Use an MP4, MOV or WebM video." }));
      return;
    }
    if (a.fileSize && a.fileSize > MAX_BYTES) {
      setErrors((e) => ({ ...e, video: "Videos must be 100 MB or smaller." }));
      return;
    }
    clearError("video");
    setVideo({
      uri: a.uri,
      mimeType,
      fileName: a.fileName ?? `video.${mimeType.split("/")[1]}`,
      sizeMb: a.fileSize ? a.fileSize / 1024 / 1024 : 0,
    });
  };

  const sourceList = () =>
    sources
      .split(/\s+/)
      .map((s) => s.trim())
      .filter(Boolean);

  const validate = (): boolean => {
    const e: Errors = {};
    if (!video) e.video = "Choose a video first.";
    if (title.trim().length < 3) e.title = "Give it a title of at least 3 characters.";
    if (!topic) e.topic = "Pick a topic.";
    const links = sourceList();
    if (links.length > 5) e.sources = "Add up to 5 links.";
    else if (links.some((l) => !/^https?:\/\/\S+\.\S+/.test(l))) e.sources = "Each source must be a full link starting with https://";
    if (notMine) {
      if (!creditName.trim()) e.credit = "Add the original creator’s name.";
      else if (creditUrl.trim() && !/^https?:\/\/\S+\.\S+/.test(creditUrl.trim()))
        e.credit = "The link must start with https://";
      else if (!hasPermission) e.credit = "Confirm you have the creator’s permission to post this.";
    }
    setErrors(e);
    return Object.keys(e).length === 0;
  };

  const submit = async () => {
    if (!validate() || !video || !topic || !session) return;
    setBusy(true);
    try {
      await uploadVideo(session.user.id, {
        uri: video.uri,
        mimeType: video.mimeType,
        fileName: video.fileName,
        title: title.trim(),
        description: description.trim(),
        topic,
        tone,
        sources: sourceList(),
        credit: notMine ? { name: creditName.trim(), url: creditUrl.trim() || null } : null,
      });
      Alert.alert("Published", "Your video is now in the feed.", [
        { text: "Stay here", style: "cancel" },
        { text: "Go to feed", onPress: () => router.navigate("/") },
      ]);
      setVideo(null);
      setTitle("");
      setDescription("");
      setTopic(null);
      setTone("neutral");
      setSources("");
      setNotMine(false);
      setCreditName("");
      setCreditUrl("");
      setHasPermission(false);
    } catch (e: any) {
      Alert.alert("Upload failed", e.message ?? "Please try again.");
    } finally {
      setBusy(false);
    }
  };

  const input = [styles.input, { backgroundColor: t.card, borderColor: t.border, color: t.text }];
  const label = [styles.label, { color: t.text }];
  const err = (k: keyof Errors) => errors[k] && <Text style={{ color: t.danger, fontSize: 13 }}>{errors[k]}</Text>;

  return (
    <SafeAreaView edges={["top"]} style={{ flex: 1, backgroundColor: t.bg }}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <ScrollView contentContainerStyle={styles.wrap} keyboardShouldPersistTaps="handled">
          <Text style={[styles.h1, { color: t.text }]}>Share a video</Text>
          <Text style={{ color: t.muted, fontSize: 15, lineHeight: 21 }}>
            Videos are ranked by whether they improve people’s day, not by how long people watch.
          </Text>

          <View style={styles.field}>
            <Button title={video ? "Choose a different video" : "Choose video"} variant="secondary" onPress={pick} />
            {video && (
              <Text style={{ color: t.muted, fontSize: 13 }}>
                {video.fileName}
                {video.sizeMb ? ` · ${video.sizeMb.toFixed(1)} MB` : ""}
              </Text>
            )}
            {err("video")}
          </View>

          <View style={styles.field}>
            <Text style={label}>Title</Text>
            <TextInput
              style={input}
              value={title}
              maxLength={120}
              placeholder="What is it about?"
              placeholderTextColor={t.muted}
              onChangeText={(v) => {
                setTitle(v);
                clearError("title");
              }}
            />
            {err("title")}
          </View>

          <View style={styles.field}>
            <Text style={label}>Description (optional)</Text>
            <TextInput
              style={[input, { minHeight: 80, textAlignVertical: "top" }]}
              value={description}
              maxLength={2000}
              multiline
              placeholder="A sentence or two helps the right people find it."
              placeholderTextColor={t.muted}
              onChangeText={setDescription}
            />
          </View>

          <View style={styles.field}>
            <Text style={label}>Topic</Text>
            <Chips
              options={topics.map((x) => ({ value: x.slug, label: x.label }))}
              selected={topic ? [topic] : []}
              onToggle={(v) => {
                setTopic(v === topic ? null : v);
                clearError("topic");
              }}
            />
            {err("topic")}
          </View>

          <View style={styles.field}>
            <Text style={label}>Tone</Text>
            <Chips options={TONES} selected={[tone]} onToggle={(v) => setTone(v as Tone)} />
          </View>

          <View style={styles.field}>
            <Text style={label}>Sources {topic === "news" ? "(recommended for news)" : "(optional)"}</Text>
            <TextInput
              style={[input, { minHeight: 60, textAlignVertical: "top" }]}
              value={sources}
              multiline
              autoCapitalize="none"
              keyboardType="url"
              placeholder="Links that back up any facts, one per line"
              placeholderTextColor={t.muted}
              onChangeText={(v) => {
                setSources(v);
                clearError("sources");
              }}
            />
            {err("sources")}
            {topic === "news" && sourceList().length === 0 && (
              <Text style={{ color: t.muted, fontSize: 13 }}>
                News without sources starts with lower credibility and is shown less.
              </Text>
            )}
          </View>

          <View style={styles.field}>
            <Text style={label}>Who made this video?</Text>
            <Chips
              options={[
                { value: "mine", label: "I did" },
                { value: "other", label: "Someone else" },
              ]}
              selected={[notMine ? "other" : "mine"]}
              onToggle={(v) => {
                setNotMine(v === "other");
                clearError("credit");
              }}
            />
            {notMine && (
              <>
                <TextInput
                  style={input}
                  value={creditName}
                  maxLength={80}
                  placeholder="Original creator, e.g. @their_handle"
                  placeholderTextColor={t.muted}
                  onChangeText={(v) => {
                    setCreditName(v);
                    clearError("credit");
                  }}
                />
                <TextInput
                  style={input}
                  value={creditUrl}
                  autoCapitalize="none"
                  keyboardType="url"
                  placeholder="Link to the original post (optional)"
                  placeholderTextColor={t.muted}
                  onChangeText={(v) => {
                    setCreditUrl(v);
                    clearError("credit");
                  }}
                />
                <Pressable
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: hasPermission }}
                  onPress={() => {
                    setHasPermission((x) => !x);
                    clearError("credit");
                  }}
                  style={styles.check}
                >
                  <View
                    style={[
                      styles.box,
                      { borderColor: hasPermission ? t.accent : t.border, backgroundColor: hasPermission ? t.accent : t.card },
                    ]}
                  >
                    {hasPermission && <Text style={{ color: t.accentText, fontSize: 13, fontWeight: "700" }}>✓</Text>}
                  </View>
                  <Text style={{ color: t.text, flex: 1, lineHeight: 20 }}>
                    I have the creator’s permission to post this video here.
                  </Text>
                </Pressable>
              </>
            )}
            {err("credit")}
          </View>

          <Button title="Publish" onPress={submit} loading={busy} />
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  wrap: { padding: 20, gap: 18, paddingBottom: 40 },
  h1: { fontSize: 26, fontWeight: "700" },
  field: { gap: 8 },
  label: { fontSize: 15, fontWeight: "600" },
  input: { borderWidth: 1, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 12, fontSize: 16 },
  check: { flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 4 },
  box: { width: 22, height: 22, borderRadius: 6, borderWidth: 1.5, alignItems: "center", justifyContent: "center" },
});
