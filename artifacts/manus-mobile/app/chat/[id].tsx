import { Feather } from "@expo/vector-icons";
import { fetch as expoFetch } from "expo/fetch";
import { useLocalSearchParams, useRouter } from "expo-router";
import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  ActionSheetIOS,
  ActivityIndicator,
  Alert,
  FlatList,
  Image,
  Platform,
  Pressable,
  Share,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import * as Haptics from "expo-haptics";
import * as ImagePicker from "expo-image-picker";
import * as Clipboard from "expo-clipboard";
import { KeyboardAvoidingView } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useQueryClient } from "@tanstack/react-query";
import Markdown from "react-native-markdown-display";

import {
  useGetOpenaiConversation,
  useCreateAgentTask,
} from "@workspace/api-client-react";
import { useAppContext, FONT_SIZES, MODELS } from "@/context/AppContext";
import { getStepColors, type StepType } from "@/constants/colors";
import { getRandomPrompts } from "@/constants/prompts";
import { setPreviewContent, extractHtml } from "@/store/preview";

type ChatMode = "chat" | "agent" | "build";

type Message = {
  id: string;
  role: "user" | "assistant";
  content: string;
  image?: string;
  htmlContent?: string;
  isStreaming?: boolean;
};

type AgentStep = {
  id: number;
  taskId: number;
  type: string;
  title: string;
  content: string;
  status: string;
};

type AgentState = {
  taskId: number | null;
  steps: AgentStep[];
  status: "idle" | "running" | "completed" | "failed";
  result: string | null;
};

const STEP_ICONS: Record<string, string> = {
  think: "cpu",
  search: "search",
  code: "code",
  write: "edit-3",
  analyze: "bar-chart-2",
  browse: "globe",
  done: "check-circle",
};

const BASE_URL = `https://${process.env.EXPO_PUBLIC_DOMAIN}`;

export default function ChatScreen() {
  const { id, prompt: initialPrompt } = useLocalSearchParams<{ id: string; prompt?: string }>();
  const convId = Number(id);
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const queryClient = useQueryClient();
  const flatListRef = useRef<FlatList>(null);
  const { colors, model, fontSize, incrementMessageCount } = useAppContext();
  const stepColors = getStepColors(colors);
  const fs = FONT_SIZES[fontSize];
  const [localMessages, setLocalMessages] = useState<Message[]>([]);
  const [conversationTitle, setConversationTitle] = useState<string | null>(null);
  const [input, setInput] = useState("");
  const [chatMode, setChatMode] = useState<ChatMode>("chat");
  const autoTitleGeneratedRef = useRef(false);
  const [isSending, setIsSending] = useState(false);
  const [streamingContent, setStreamingContent] = useState("");
  const [selectedImage, setSelectedImage] = useState<string | null>(null);
  const [showSuggestedPrompts, setShowSuggestedPrompts] = useState(true);
  const suggestedPrompts = useRef(getRandomPrompts(4)).current;
  const [agentState, setAgentState] = useState<AgentState>({
    taskId: null,
    steps: [],
    status: "idle",
    result: null,
  });

  const { data: conversation, isLoading } = useGetOpenaiConversation(convId);

  useEffect(() => {
    if (!conversation) return;
    const fetched: Message[] = (conversation as any).messages?.map((m: any) => ({
      id: String(m.id),
      role: m.role as "user" | "assistant",
      content: m.content,
    })) ?? [];
    setLocalMessages(fetched);
    if (fetched.length > 0) {
      setShowSuggestedPrompts(false);
      autoTitleGeneratedRef.current = true;
    }
    if (conversation.title && conversation.title !== "محادثة جديدة") {
      setConversationTitle(conversation.title);
    }
  }, [conversation]);

  useEffect(() => {
    if (initialPrompt && localMessages.length === 0 && !isSending) {
      const decoded = decodeURIComponent(initialPrompt);
      setTimeout(() => handleSend(decoded), 300);
    }
  }, [initialPrompt]);

  const autoGenerateTitle = useCallback(async (firstMessage: string) => {
    if (autoTitleGeneratedRef.current) return;
    autoTitleGeneratedRef.current = true;
    try {
      const res = await fetch(`${BASE_URL}/api/openai/conversations/${convId}/generate-title`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ content: firstMessage }),
      });
      const { title } = await res.json();
      if (title) {
        setConversationTitle(title);
        queryClient.invalidateQueries({ queryKey: ["/api/openai/conversations"] });
      }
    } catch {}
  }, [convId, queryClient]);

  const createAgentTask = useCreateAgentTask();

  const allMessages: Message[] = [
    ...localMessages,
    ...(streamingContent
      ? [{ id: "streaming", role: "assistant" as const, content: streamingContent, isStreaming: true }]
      : []),
  ];

  const handlePickImage = async () => {
    const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (status !== "granted") {
      Alert.alert("صلاحيات مطلوبة", "يرجى السماح للتطبيق بالوصول إلى الصور");
      return;
    }
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ["images"],
      base64: true,
      quality: 0.7,
    });
    if (!result.canceled && result.assets[0]?.base64) {
      setSelectedImage(result.assets[0].base64);
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    }
  };

  const sendChatMessage = useCallback(
    async (text: string, image?: string | null, mode?: ChatMode) => {
      const activeMode = mode ?? chatMode;
      const isFirstEver = localMessages.length === 0;
      const userMsg: Message = {
        id: Date.now().toString(),
        role: "user",
        content: text,
        image: image ?? undefined,
      };
      setLocalMessages((prev) => [...prev, userMsg]);
      setShowSuggestedPrompts(false);
      setIsSending(true);
      setStreamingContent("");
      incrementMessageCount();

      const bodyMode = activeMode === "build" ? "web_builder" : undefined;

      try {
        const response = await expoFetch(`${BASE_URL}/api/openai/conversations/${convId}/messages`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ content: text, model, image: image ?? undefined, mode: bodyMode }),
        });

        const reader = response.body!.getReader();
        const decoder = new TextDecoder();
        let fullContent = "";
        let buffer = "";

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split("\n");
          buffer = lines.pop() ?? "";
          for (const line of lines) {
            if (!line.startsWith("data: ")) continue;
            try {
              const parsed = JSON.parse(line.slice(6));
              if (parsed.done) {
                const htmlContent = extractHtml(fullContent) ?? undefined;
                setLocalMessages((prev) => [
                  ...prev,
                  { id: (Date.now() + 1).toString(), role: "assistant", content: fullContent, htmlContent },
                ]);
                setStreamingContent("");
                queryClient.invalidateQueries({ queryKey: [`/api/openai/conversations/${convId}`] });
                if (isFirstEver) autoGenerateTitle(text);
              } else if (parsed.content) {
                fullContent += parsed.content;
                setStreamingContent(fullContent);
              }
            } catch {}
          }
        }
      } catch {
        setStreamingContent("");
      } finally {
        setIsSending(false);
        setSelectedImage(null);
      }
    },
    [convId, model, chatMode, localMessages.length, autoGenerateTitle, queryClient, incrementMessageCount]
  );

  const sendAgentMessage = useCallback(
    async (text: string) => {
      const userMsg: Message = { id: Date.now().toString(), role: "user", content: text };
      setLocalMessages((prev) => [...prev, userMsg]);
      setShowSuggestedPrompts(false);
      setIsSending(true);
      incrementMessageCount();
      setAgentState({ taskId: null, steps: [], status: "running", result: null });

      try {
        const task = await createAgentTask.mutateAsync({ conversationId: convId, goal: text });
        setAgentState((prev) => ({ ...prev, taskId: task.id }));

        const response = await expoFetch(`${BASE_URL}/api/agent/tasks/${task.id}/stream`, {
          method: "GET",
          headers: { Accept: "text/event-stream" },
        });

        const reader = response.body!.getReader();
        const decoder = new TextDecoder();
        let buffer = "";

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split("\n");
          buffer = lines.pop() ?? "";
          for (const line of lines) {
            if (!line.startsWith("data: ")) continue;
            try {
              const event = JSON.parse(line.slice(6));
              if (event.type === "step_start") {
                setAgentState((prev) => ({ ...prev, steps: [...prev.steps, event.step] }));
              } else if (event.type === "step_update" || event.type === "step_complete") {
                setAgentState((prev) => ({
                  ...prev,
                  steps: prev.steps.map((s) => (s.id === event.step.id ? event.step : s)),
                }));
              } else if (event.type === "task_complete") {
                setLocalMessages((prev) => [
                  ...prev,
                  { id: (Date.now() + 1).toString(), role: "assistant", content: event.result },
                ]);
                setAgentState((prev) => ({ ...prev, status: "completed", result: event.result }));
                queryClient.invalidateQueries({ queryKey: [`/api/openai/conversations/${convId}`] });
              } else if (event.type === "error") {
                setAgentState((prev) => ({ ...prev, status: "failed" }));
              }
            } catch {}
          }
        }
      } catch {
        setAgentState((prev) => ({ ...prev, status: "failed" }));
      } finally {
        setIsSending(false);
      }
    },
    [convId, createAgentTask, queryClient, incrementMessageCount]
  );

  const handleSend = (text?: string) => {
    const t = (text ?? input).trim();
    if (!t || isSending) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    if (!text) setInput("");
    if (chatMode === "agent") {
      setAgentState({ taskId: null, steps: [], status: "idle", result: null });
      sendAgentMessage(t);
    } else {
      sendChatMessage(t, selectedImage, chatMode);
    }
  };

  const handleOpenPreview = (htmlContent: string, title?: string) => {
    setPreviewContent(htmlContent, title ?? conversation?.title);
    router.push("/preview" as any);
  };

  const handleRegenerate = () => {
    const lastUser = [...localMessages].reverse().find((m) => m.role === "user");
    if (!lastUser) return;
    setLocalMessages((prev) => prev.filter((m) => m.id !== lastUser.id).filter(
      (_, i, arr) => i < arr.length - (arr[arr.length - 1]?.role === "assistant" ? 1 : 0)
    ));
    sendChatMessage(lastUser.content);
  };

  const handleCopyMessage = (content: string) => {
    Clipboard.setStringAsync(content);
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    Alert.alert("تم النسخ ✓", "تم نسخ الرسالة");
  };

  const handleExport = async () => {
    const lines = allMessages.map(
      (m) => `${m.role === "user" ? "👤 أنت" : "🤖 ذكاء الاصطناعي"}:\n${m.content}`
    );
    const displayTitle = conversationTitle ?? conversation?.title ?? "محادثة";
    const text = `${displayTitle}\n${"─".repeat(30)}\n\n${lines.join("\n\n")}`;
    await Share.share({ message: text, title: displayTitle });
  };

  const handleSummarize = () => {
    sendChatMessage("لخّص المحادثة السابقة في نقاط مختصرة");
  };

  const handleHeaderMenu = () => {
    const options = ["تلخيص المحادثة", "تصدير المحادثة", "إلغاء"];
    if (Platform.OS === "ios") {
      ActionSheetIOS.showActionSheetWithOptions(
        { options, cancelButtonIndex: 2 },
        (idx) => {
          if (idx === 0) handleSummarize();
          if (idx === 1) handleExport();
        }
      );
    } else {
      Alert.alert("خيارات", "", [
        { text: "تلخيص المحادثة", onPress: handleSummarize },
        { text: "تصدير المحادثة", onPress: handleExport },
        { text: "إلغاء", style: "cancel" },
      ]);
    }
  };

  const topPad = Platform.OS === "web" ? 67 : insets.top;
  const bottomPad = Platform.OS === "web" ? 34 : insets.bottom;
  const showAgentPanel = agentState.status !== "idle" && agentState.steps.length > 0;
  const s = makeStyles(colors);
  const currentModel = MODELS.find((m) => m.id === model);

  const markdownStyles = {
    body: {
      color: colors.aiText,
      fontFamily: "IBMPlexSansArabic_400Regular",
      fontSize: fs.base,
      lineHeight: fs.line,
      writingDirection: "rtl" as const,
    },
    strong: { fontFamily: "IBMPlexSansArabic_600SemiBold", color: colors.text },
    em: { fontStyle: "italic" as const, color: colors.textSecondary },
    heading1: { fontFamily: "IBMPlexSansArabic_700Bold", fontSize: fs.base + 6, color: colors.text, marginBottom: 6 },
    heading2: { fontFamily: "IBMPlexSansArabic_700Bold", fontSize: fs.base + 3, color: colors.text, marginBottom: 4 },
    heading3: { fontFamily: "IBMPlexSansArabic_600SemiBold", fontSize: fs.base + 1, color: colors.text },
    code_inline: {
      backgroundColor: colors.codeBg,
      color: colors.codeText,
      fontFamily: "IBMPlexSansArabic_400Regular",
      fontSize: fs.sm,
      paddingHorizontal: 5,
      paddingVertical: 1,
      borderRadius: 4,
    },
    fence: {
      backgroundColor: colors.codeBg,
      borderRadius: 10,
      padding: 12,
      marginVertical: 8,
    },
    code_block: {
      color: colors.codeText,
      fontFamily: "IBMPlexSansArabic_400Regular",
      fontSize: fs.sm,
    },
    bullet_list_icon: { color: colors.primary, marginTop: 4 },
    ordered_list_icon: { color: colors.primary },
    blockquote: {
      backgroundColor: colors.surfaceElevated,
      borderRightWidth: 3,
      borderRightColor: colors.primary,
      paddingHorizontal: 12,
      paddingVertical: 4,
      borderRadius: 4,
    },
    hr: { backgroundColor: colors.border, height: 1 },
    link: { color: colors.primary },
  };

  return (
    <View style={[s.screen, { paddingTop: topPad }]}>
      {/* Header */}
      <View style={s.header}>
        <TouchableOpacity onPress={handleHeaderMenu} style={s.menuBtn}>
          <Feather name="more-horizontal" size={20} color={colors.textSecondary} />
        </TouchableOpacity>
        <View style={s.headerCenter}>
          <Text style={s.headerTitle} numberOfLines={1}>
            {conversationTitle ?? conversation?.title ?? "محادثة جديدة"}
          </Text>
          <View style={s.modelBadge}>
            <Text style={s.modelBadgeText}>{currentModel?.label ?? model}</Text>
          </View>
        </View>
        <TouchableOpacity onPress={() => router.back()} style={s.backBtn}>
          <Feather name="arrow-right" size={20} color={colors.text} />
        </TouchableOpacity>
      </View>

      <KeyboardAvoidingView style={s.flex} behavior="padding" keyboardVerticalOffset={0}>
        {isLoading ? (
          <View style={s.centerLoad}>
            <ActivityIndicator color={colors.primary} size="large" />
          </View>
        ) : (
          <FlatList
            ref={flatListRef}
            data={allMessages}
            keyExtractor={(item) => item.id}
            contentContainerStyle={s.messageList}
            onContentSizeChange={() => flatListRef.current?.scrollToEnd({ animated: true })}
            ListHeaderComponent={
              showSuggestedPrompts && allMessages.length === 0 ? (
                <View style={s.suggestionsContainer}>
                  <View style={s.aiWelcome}>
                    <View style={s.aiWelcomeIcon}>
                      <Feather name="zap" size={24} color={colors.primary} />
                    </View>
                    <Text style={s.aiWelcomeText}>كيف يمكنني مساعدتك؟</Text>
                  </View>
                  <View style={s.suggestionsGrid}>
                    {suggestedPrompts.map((prompt, idx) => (
                      <Pressable
                        key={idx}
                        style={({ pressed }) => [s.suggestionCard, pressed && { opacity: 0.7 }]}
                        onPress={() => handleSend(prompt)}
                      >
                        <Text style={s.suggestionText} numberOfLines={3}>{prompt}</Text>
                        <Feather name="arrow-up-left" size={13} color={colors.primary} style={{ marginTop: 6 }} />
                      </Pressable>
                    ))}
                  </View>
                </View>
              ) : null
            }
            renderItem={({ item, index }) => (
              <MessageBubble
                message={item}
                colors={colors}
                fontSize={fs}
                markdownStyles={markdownStyles}
                onCopy={handleCopyMessage}
                onRegenerate={
                  item.role === "assistant" && index === allMessages.length - 1 && !isSending
                    ? handleRegenerate
                    : undefined
                }
              />
            )}
            ListFooterComponent={
              showAgentPanel ? (
                <AgentPanel agentState={agentState} colors={colors} stepColors={stepColors} fs={fs} />
              ) : null
            }
          />
        )}

        {/* Input area */}
        <View style={[s.inputArea, { paddingBottom: Math.max(bottomPad, 12) }]}>
          {/* Image preview */}
          {!!selectedImage && (
            <View style={s.imagePreview}>
              <Image
                source={{ uri: `data:image/jpeg;base64,${selectedImage}` }}
                style={s.imageThumb}
              />
              <TouchableOpacity style={s.removeImage} onPress={() => setSelectedImage(null)}>
                <Feather name="x" size={12} color="#fff" />
              </TouchableOpacity>
            </View>
          )}

          {/* Mode toggle */}
          <View style={s.modeToggle}>
            {(["chat", "agent", "build"] as ChatMode[]).map((m) => {
              const labels: Record<ChatMode, string> = { chat: "دردشة", agent: "وكيل", build: "بناء" };
              const icons: Record<ChatMode, string> = { chat: "message-square", agent: "cpu", build: "layout" };
              const active = chatMode === m;
              return (
                <Pressable key={m} onPress={() => setChatMode(m)} style={[s.modeBtn, active && s.modeBtnActive]}>
                  <Feather name={icons[m] as any} size={12} color={active ? colors.primary : colors.textMuted} />
                  <Text style={[s.modeBtnText, active && s.modeBtnTextActive]}>{labels[m]}</Text>
                </Pressable>
              );
            })}
          </View>

          {/* Text input row */}
          <View style={s.inputRow}>
            <TouchableOpacity
              style={[s.sendBtn, (!input.trim() && !selectedImage || isSending) && s.sendBtnDisabled]}
              onPress={() => handleSend()}
              disabled={(!input.trim() && !selectedImage) || isSending}
              activeOpacity={0.8}
            >
              {isSending
                ? <ActivityIndicator size="small" color="#fff" />
                : <Feather name="send" size={16} color="#fff" />
              }
            </TouchableOpacity>
            <TextInput
              style={[s.textInput, { fontSize: fs.base, lineHeight: fs.line }]}
              placeholder={chatMode === "agent" ? "أعطِ الذكاء الاصطناعي مهمة..." : chatMode === "build" ? "صف التطبيق الذي تريد بناءه..." : "اكتب رسالتك..."}
              placeholderTextColor={colors.textMuted}
              value={input}
              onChangeText={setInput}
              multiline
              maxLength={4000}
              editable={!isSending}
              returnKeyType="default"
              textAlign="right"
            />
            {chatMode === "chat" && (
              <TouchableOpacity style={s.imageBtn} onPress={handlePickImage} activeOpacity={0.7}>
                <Feather name="image" size={18} color={selectedImage ? colors.primary : colors.textMuted} />
              </TouchableOpacity>
            )}
          </View>
        </View>
      </KeyboardAvoidingView>
    </View>
  );
}

/* ─── Sub-components ─── */

function MessageBubble({
  message, colors, fontSize: fs, markdownStyles, onCopy, onRegenerate,
}: {
  message: Message;
  colors: any;
  fontSize: any;
  markdownStyles: any;
  onCopy: (c: string) => void;
  onRegenerate?: () => void;
}) {
  const isUser = message.role === "user";
  const s = makeBubbleStyles(colors);
  return (
    <View style={[s.msgRow, isUser && s.msgRowUser]}>
      {!isUser && (
        <View style={s.aiBadge}>
          <Feather name="zap" size={12} color={colors.primary} />
        </View>
      )}
      <View style={s.bubbleWrap}>
        <Pressable
          onLongPress={() => onCopy(message.content)}
          style={[s.bubble, isUser ? s.userBubble : s.aiBubble]}
        >
          {!!message.image && (
            <Image
              source={{ uri: `data:image/jpeg;base64,${message.image}` }}
              style={s.bubbleImage}
            />
          )}
          {isUser ? (
            <Text style={[s.userText, { fontSize: fs.base, lineHeight: fs.line }]}>
              {message.content}
              {message.isStreaming && <Text style={s.cursor}>▌</Text>}
            </Text>
          ) : (
            message.isStreaming ? (
              <Text style={[s.aiTextPlain, { fontSize: fs.base, lineHeight: fs.line }]}>
                {message.content}<Text style={s.cursor}>▌</Text>
              </Text>
            ) : (
              <Markdown style={markdownStyles}>{message.content}</Markdown>
            )
          )}
        </Pressable>
        {!isUser && !message.isStreaming && (
          <View style={s.msgActions}>
            {onRegenerate && (
              <TouchableOpacity style={s.msgActionBtn} onPress={onRegenerate}>
                <Feather name="refresh-cw" size={13} color={colors.textMuted} />
                <Text style={s.msgActionText}>إعادة توليد</Text>
              </TouchableOpacity>
            )}
            <TouchableOpacity style={s.msgActionBtn} onPress={() => onCopy(message.content)}>
              <Feather name="copy" size={13} color={colors.textMuted} />
              <Text style={s.msgActionText}>نسخ</Text>
            </TouchableOpacity>
          </View>
        )}
      </View>
    </View>
  );
}

function AgentPanel({
  agentState, colors, stepColors, fs,
}: {
  agentState: AgentState;
  colors: any;
  stepColors: any;
  fs: any;
}) {
  const s = makeAgentStyles(colors);
  return (
    <View style={s.agentPanel}>
      <View style={s.agentPanelHeader}>
        {agentState.status === "running" && (
          <ActivityIndicator size="small" color={colors.primary} style={{ marginRight: "auto" }} />
        )}
        {agentState.status === "completed" && (
          <View style={[s.doneBadge, { marginRight: "auto" }]}>
            <Text style={s.doneBadgeText}>تم ✓</Text>
          </View>
        )}
        <Text style={s.agentPanelTitle}>
          {agentState.status === "running" ? "الوكيل يعمل..." : "اكتمل الوكيل"}
        </Text>
        <Feather name="cpu" size={14} color={colors.primary} />
      </View>
      {agentState.steps.map((step) => {
        const stepType = (step.type as StepType) || "think";
        const sc = stepColors[stepType] ?? stepColors.think;
        const icon = STEP_ICONS[step.type] ?? "cpu";
        return (
          <View key={step.id} style={[s.stepCard, { borderRightColor: sc.color }]}>
            <View style={s.stepHeader}>
              {step.status === "running" && (
                <ActivityIndicator size="small" color={sc.color} style={{ marginRight: "auto" }} />
              )}
              {step.status === "completed" && (
                <Feather name="check" size={13} color={sc.color} style={{ marginRight: "auto" }} />
              )}
              <Text style={[s.stepTitle, { color: sc.color, fontSize: fs.sm }]}>{step.title}</Text>
              <View style={[s.stepIconBg, { backgroundColor: sc.dim }]}>
                <Feather name={icon as any} size={12} color={sc.color} />
              </View>
            </View>
            {!!step.content && (
              <Text
                style={[s.stepContent, { fontSize: fs.xs, lineHeight: fs.xs + 8 }]}
                numberOfLines={step.status === "completed" ? 4 : undefined}
              >
                {step.content}
              </Text>
            )}
          </View>
        );
      })}
    </View>
  );
}

/* ─── Styles ─── */

function makeStyles(colors: any) {
  return StyleSheet.create({
    screen: { flex: 1, backgroundColor: colors.background },
    flex: { flex: 1 },
    header: {
      flexDirection: "row",
      alignItems: "center",
      paddingHorizontal: 14,
      paddingVertical: 10,
      borderBottomWidth: 1,
      borderBottomColor: colors.border,
      gap: 10,
    },
    backBtn: {
      width: 36, height: 36, borderRadius: 10,
      backgroundColor: colors.surface,
      alignItems: "center", justifyContent: "center",
    },
    menuBtn: {
      width: 36, height: 36, borderRadius: 10,
      backgroundColor: colors.surface,
      alignItems: "center", justifyContent: "center",
    },
    headerCenter: { flex: 1, alignItems: "center", gap: 3 },
    headerTitle: {
      fontSize: 15, fontFamily: "IBMPlexSansArabic_600SemiBold",
      color: colors.text, textAlign: "center",
    },
    modelBadge: {
      backgroundColor: colors.primaryDim,
      borderRadius: 6,
      paddingHorizontal: 8,
      paddingVertical: 2,
    },
    modelBadgeText: {
      fontSize: 10, fontFamily: "IBMPlexSansArabic_500Medium",
      color: colors.primary,
    },
    centerLoad: { flex: 1, alignItems: "center", justifyContent: "center" },
    messageList: { paddingHorizontal: 14, paddingTop: 12, paddingBottom: 8, gap: 10 },
    suggestionsContainer: { marginBottom: 20 },
    aiWelcome: { alignItems: "center", paddingVertical: 28, gap: 10 },
    aiWelcomeIcon: {
      width: 60, height: 60, borderRadius: 18,
      backgroundColor: colors.primaryDim,
      alignItems: "center", justifyContent: "center",
    },
    aiWelcomeText: {
      fontSize: 18, fontFamily: "IBMPlexSansArabic_600SemiBold",
      color: colors.text,
    },
    suggestionsGrid: {
      flexDirection: "row", flexWrap: "wrap", gap: 10,
    },
    suggestionCard: {
      width: "47%",
      backgroundColor: colors.surface,
      borderRadius: 14,
      borderWidth: 1,
      borderColor: colors.border,
      padding: 13,
    },
    suggestionText: {
      fontSize: 13, fontFamily: "IBMPlexSansArabic_400Regular",
      color: colors.text, textAlign: "right", lineHeight: 20,
    },
    imagePreview: {
      marginBottom: 8,
      alignSelf: "flex-end",
      position: "relative",
    },
    imageThumb: { width: 80, height: 80, borderRadius: 12 },
    removeImage: {
      position: "absolute", top: -6, left: -6,
      width: 20, height: 20, borderRadius: 10,
      backgroundColor: "#333",
      alignItems: "center", justifyContent: "center",
    },
    modeToggle: {
      flexDirection: "row",
      backgroundColor: colors.surface,
      borderRadius: 10,
      padding: 3,
      alignSelf: "flex-end",
      gap: 2,
      marginBottom: 6,
    },
    modeBtn: {
      flexDirection: "row", alignItems: "center",
      paddingHorizontal: 12, paddingVertical: 6,
      borderRadius: 8, gap: 5,
    },
    modeBtnActive: { backgroundColor: colors.primaryDim },
    modeBtnText: {
      fontSize: 12, fontFamily: "IBMPlexSansArabic_500Medium",
      color: colors.textMuted,
    },
    modeBtnTextActive: { color: colors.primary },
    inputArea: {
      borderTopWidth: 1,
      borderTopColor: colors.border,
      paddingHorizontal: 12,
      paddingTop: 10,
      backgroundColor: colors.background,
    },
    inputRow: {
      flexDirection: "row",
      alignItems: "flex-end",
      gap: 8,
    },
    imageBtn: {
      width: 44, height: 44,
      alignItems: "center", justifyContent: "center",
    },
    textInput: {
      flex: 1,
      backgroundColor: colors.surface,
      borderRadius: 16,
      paddingHorizontal: 14,
      paddingVertical: 11,
      fontFamily: "IBMPlexSansArabic_400Regular",
      color: colors.text,
      maxHeight: 120,
      borderWidth: 1,
      borderColor: colors.border,
      textAlign: "right",
    },
    sendBtn: {
      width: 44, height: 44, borderRadius: 14,
      backgroundColor: colors.primary,
      alignItems: "center", justifyContent: "center",
    },
    sendBtnDisabled: { opacity: 0.4 },
  });
}

function makeBubbleStyles(colors: any) {
  return StyleSheet.create({
    msgRow: {
      flexDirection: "row",
      alignItems: "flex-end",
      gap: 8, marginBottom: 4,
    },
    msgRowUser: { flexDirection: "row-reverse" },
    aiBadge: {
      width: 26, height: 26, borderRadius: 8,
      backgroundColor: colors.primaryDim,
      alignItems: "center", justifyContent: "center",
      marginBottom: 24,
    },
    bubbleWrap: { maxWidth: "82%", gap: 4 },
    bubble: {
      borderRadius: 18,
      paddingHorizontal: 14,
      paddingVertical: 10,
    },
    userBubble: {
      backgroundColor: colors.userBubble,
      borderBottomRightRadius: 4,
    },
    aiBubble: {
      backgroundColor: colors.aiBubble,
      borderBottomLeftRadius: 4,
    },
    userText: {
      color: colors.userBubbleText,
      fontFamily: "IBMPlexSansArabic_400Regular",
      textAlign: "right",
    },
    aiTextPlain: {
      color: colors.aiText,
      fontFamily: "IBMPlexSansArabic_400Regular",
      textAlign: "right",
    },
    cursor: { color: colors.primary },
    bubbleImage: {
      width: 200, height: 160,
      borderRadius: 10, marginBottom: 8,
    },
    msgActions: {
      flexDirection: "row",
      gap: 8,
      justifyContent: "flex-start",
      paddingHorizontal: 4,
    },
    msgActionBtn: {
      flexDirection: "row",
      alignItems: "center",
      gap: 4,
      paddingHorizontal: 8,
      paddingVertical: 4,
      borderRadius: 8,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
    },
    msgActionText: {
      fontSize: 11,
      fontFamily: "IBMPlexSansArabic_400Regular",
      color: colors.textMuted,
    },
  });
}

function makeAgentStyles(colors: any) {
  return StyleSheet.create({
    agentPanel: {
      marginTop: 8,
      backgroundColor: colors.surface,
      borderRadius: 16,
      padding: 14,
      borderWidth: 1,
      borderColor: colors.border,
      gap: 10,
    },
    agentPanelHeader: {
      flexDirection: "row", alignItems: "center",
      gap: 8, marginBottom: 4,
    },
    agentPanelTitle: {
      fontSize: 13, fontFamily: "IBMPlexSansArabic_600SemiBold",
      color: colors.primary,
    },
    doneBadge: {
      backgroundColor: colors.successDim,
      borderRadius: 6,
      paddingHorizontal: 8, paddingVertical: 2,
    },
    doneBadgeText: {
      fontSize: 11, fontFamily: "IBMPlexSansArabic_600SemiBold",
      color: colors.success,
    },
    stepCard: {
      backgroundColor: colors.surfaceElevated,
      borderRadius: 10, padding: 12,
      borderRightWidth: 3, gap: 6,
    },
    stepHeader: {
      flexDirection: "row", alignItems: "center", gap: 8,
    },
    stepIconBg: {
      width: 22, height: 22, borderRadius: 6,
      alignItems: "center", justifyContent: "center",
    },
    stepTitle: {
      flex: 1, fontFamily: "IBMPlexSansArabic_600SemiBold",
      textAlign: "right",
    },
    stepContent: {
      fontFamily: "IBMPlexSansArabic_400Regular",
      color: colors.textSecondary,
      paddingRight: 30, textAlign: "right",
    },
  });
}

