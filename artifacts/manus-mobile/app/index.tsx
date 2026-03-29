import { Feather } from "@expo/vector-icons";
import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import React, { useMemo, useState } from "react";
import {
  Alert,
  FlatList,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import {
  useCreateOpenaiConversation,
  useDeleteOpenaiConversation,
  useListOpenaiConversations,
} from "@workspace/api-client-react";
import { useAppContext } from "@/context/AppContext";
import { PROMPT_CATEGORIES } from "@/constants/prompts";

export default function HomeScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const queryClient = useQueryClient();
  const { colors } = useAppContext();
  const [search, setSearch] = useState("");

  const { data: conversations = [], isLoading, refetch } = useListOpenaiConversations();
  const createConversation = useCreateOpenaiConversation();
  const deleteConversation = useDeleteOpenaiConversation();

  const filtered = useMemo(
    () =>
      search.trim()
        ? conversations.filter((c) => c.title.includes(search.trim()))
        : conversations,
    [conversations, search]
  );

  const handleNewChat = async (prompt?: string) => {
    try {
      const conv = await createConversation.mutateAsync({ data: { title: "محادثة جديدة" } });
      queryClient.invalidateQueries({ queryKey: ["/api/openai/conversations"] });
      if (prompt) {
        router.push(`/chat/${conv.id}?prompt=${encodeURIComponent(prompt)}`);
      } else {
        router.push(`/chat/${conv.id}`);
      }
    } catch {
      Alert.alert("خطأ", "فشل إنشاء المحادثة");
    }
  };

  const handleDelete = (id: number) => {
    Alert.alert("حذف المحادثة", "هل تريد حذف هذه المحادثة؟", [
      { text: "إلغاء", style: "cancel" },
      {
        text: "حذف",
        style: "destructive",
        onPress: async () => {
          await deleteConversation.mutateAsync({ id });
          queryClient.invalidateQueries({ queryKey: ["/api/openai/conversations"] });
        },
      },
    ]);
  };

  const topPad = Platform.OS === "web" ? 67 : insets.top;
  const bottomPad = Platform.OS === "web" ? 34 : insets.bottom;
  const s = makeStyles(colors);

  return (
    <View style={[s.container, { paddingTop: topPad, paddingBottom: bottomPad }]}>
      {/* Header */}
      <View style={s.header}>
        <TouchableOpacity style={s.settingsBtn} onPress={() => router.push("/settings" as any)}>
          <Feather name="settings" size={18} color={colors.textSecondary} />
        </TouchableOpacity>
        <View style={s.headerCenter}>
          <View style={s.logoCircle}>
            <Feather name="zap" size={16} color={colors.primary} />
          </View>
          <Text style={s.headerTitle}>تطبيق ذكاء الاصطناعي</Text>
        </View>
        <TouchableOpacity style={s.newChatBtn} onPress={() => handleNewChat()} activeOpacity={0.7}>
          <Feather name="edit-2" size={16} color={colors.primary} />
        </TouchableOpacity>
      </View>

      {/* Search bar */}
      <View style={s.searchRow}>
        <Feather name="search" size={15} color={colors.textMuted} style={s.searchIcon} />
        <TextInput
          style={s.searchInput}
          placeholder="ابحث في المحادثات..."
          placeholderTextColor={colors.textMuted}
          value={search}
          onChangeText={setSearch}
          textAlign="right"
        />
        {!!search && (
          <TouchableOpacity onPress={() => setSearch("")} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
            <Feather name="x" size={15} color={colors.textMuted} />
          </TouchableOpacity>
        )}
      </View>

      {conversations.length === 0 && !isLoading ? (
        /* Empty state with prompt categories */
        <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={s.emptyScroll}>
          <View style={s.emptyIcon}>
            <Feather name="zap" size={36} color={colors.primary} />
          </View>
          <Text style={s.emptyTitle}>مرحباً بك في تطبيق ذكاء الاصطناعي</Text>
          <Text style={s.emptySubtitle}>ماذا تريد أن أساعدك اليوم؟</Text>

          <TouchableOpacity style={s.emptyBtn} onPress={() => handleNewChat()} activeOpacity={0.8}>
            <Feather name="plus" size={16} color="#fff" />
            <Text style={s.emptyBtnText}>محادثة جديدة</Text>
          </TouchableOpacity>

          <Text style={s.categoryHeader}>اقتراحات سريعة</Text>
          {PROMPT_CATEGORIES.map((cat) => (
            <View key={cat.label} style={s.categorySection}>
              <View style={s.categoryTitleRow}>
                <View style={[s.categoryDot, { backgroundColor: cat.color }]} />
                <Text style={s.categoryTitle}>{cat.label}</Text>
                <Feather name={cat.icon as any} size={14} color={cat.color} />
              </View>
              <View style={s.promptsGrid}>
                {cat.prompts.slice(0, 2).map((prompt) => (
                  <Pressable
                    key={prompt}
                    style={({ pressed }) => [s.promptCard, pressed && { opacity: 0.7 }]}
                    onPress={() => handleNewChat(prompt)}
                  >
                    <Text style={s.promptText} numberOfLines={2}>{prompt}</Text>
                  </Pressable>
                ))}
              </View>
            </View>
          ))}
        </ScrollView>
      ) : (
        <FlatList
          data={[...filtered].reverse()}
          keyExtractor={(item) => String(item.id)}
          contentContainerStyle={s.listContent}
          refreshing={isLoading}
          onRefresh={refetch}
          ListEmptyComponent={
            <View style={s.noResult}>
              <Feather name="search" size={28} color={colors.textMuted} />
              <Text style={s.noResultText}>لا توجد نتائج لـ "{search}"</Text>
            </View>
          }
          renderItem={({ item }) => (
            <Pressable
              style={({ pressed }) => [s.convItem, pressed && s.convItemPressed]}
              onPress={() => router.push(`/chat/${item.id}`)}
            >
              <TouchableOpacity
                onPress={() => handleDelete(item.id)}
                style={s.deleteBtn}
                hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
              >
                <Feather name="trash-2" size={14} color={colors.textMuted} />
              </TouchableOpacity>
              <View style={s.convContent}>
                <Text style={s.convTitle} numberOfLines={1}>{item.title}</Text>
                <Text style={s.convDate}>
                  {new Date(item.createdAt).toLocaleDateString("ar-SA", {
                    month: "short",
                    day: "numeric",
                  })}
                </Text>
              </View>
              <View style={s.convIcon}>
                <Feather name="message-square" size={15} color={colors.primary} />
              </View>
            </Pressable>
          )}
        />
      )}
    </View>
  );
}

function makeStyles(colors: ReturnType<typeof import("@/context/AppContext").useAppContext>["colors"]) {
  return StyleSheet.create({
    container: { flex: 1, backgroundColor: colors.background },
    header: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      paddingHorizontal: 16,
      paddingVertical: 12,
      borderBottomWidth: 1,
      borderBottomColor: colors.border,
    },
    headerCenter: { flexDirection: "row", alignItems: "center", gap: 8 },
    settingsBtn: {
      width: 36, height: 36, borderRadius: 10,
      backgroundColor: colors.surface,
      alignItems: "center", justifyContent: "center",
    },
    logoCircle: {
      width: 30, height: 30, borderRadius: 9,
      backgroundColor: colors.primaryDim,
      alignItems: "center", justifyContent: "center",
    },
    headerTitle: {
      fontSize: 17, fontFamily: "IBMPlexSansArabic_600SemiBold",
      color: colors.text,
    },
    newChatBtn: {
      width: 36, height: 36, borderRadius: 10,
      backgroundColor: colors.primaryDim,
      alignItems: "center", justifyContent: "center",
    },
    searchRow: {
      flexDirection: "row",
      alignItems: "center",
      marginHorizontal: 14,
      marginTop: 10,
      marginBottom: 4,
      backgroundColor: colors.surface,
      borderRadius: 12,
      borderWidth: 1,
      borderColor: colors.border,
      paddingHorizontal: 12,
      gap: 8,
    },
    searchIcon: { marginLeft: 2 },
    searchInput: {
      flex: 1,
      paddingVertical: 10,
      fontSize: 14,
      fontFamily: "IBMPlexSansArabic_400Regular",
      color: colors.text,
    },
    listContent: { paddingVertical: 8, paddingHorizontal: 12 },
    convItem: {
      flexDirection: "row",
      alignItems: "center",
      paddingVertical: 12,
      paddingHorizontal: 12,
      borderRadius: 14,
      marginBottom: 4,
      gap: 12,
    },
    convItemPressed: { backgroundColor: colors.surface },
    convIcon: {
      width: 34, height: 34, borderRadius: 10,
      backgroundColor: colors.primaryDim,
      alignItems: "center", justifyContent: "center",
    },
    convContent: { flex: 1, alignItems: "flex-end" },
    convTitle: {
      fontSize: 15, fontFamily: "IBMPlexSansArabic_500Medium",
      color: colors.text, textAlign: "right",
    },
    convDate: {
      fontSize: 12, fontFamily: "IBMPlexSansArabic_400Regular",
      color: colors.textMuted, marginTop: 2, textAlign: "right",
    },
    deleteBtn: { padding: 6 },
    noResult: {
      alignItems: "center", paddingTop: 60, gap: 12,
    },
    noResultText: {
      fontSize: 15, fontFamily: "IBMPlexSansArabic_400Regular",
      color: colors.textMuted, textAlign: "center",
    },
    emptyScroll: {
      alignItems: "center",
      paddingHorizontal: 16,
      paddingTop: 30,
      paddingBottom: 30,
    },
    emptyIcon: {
      width: 70, height: 70, borderRadius: 22,
      backgroundColor: colors.primaryDim,
      alignItems: "center", justifyContent: "center",
      marginBottom: 14,
    },
    emptyTitle: {
      fontSize: 22, fontFamily: "IBMPlexSansArabic_700Bold",
      color: colors.text, textAlign: "center",
    },
    emptySubtitle: {
      fontSize: 14, fontFamily: "IBMPlexSansArabic_400Regular",
      color: colors.textSecondary, textAlign: "center",
      marginTop: 6, marginBottom: 20,
    },
    emptyBtn: {
      flexDirection: "row", alignItems: "center",
      backgroundColor: colors.primary,
      borderRadius: 14, paddingHorizontal: 24, paddingVertical: 13,
      gap: 8, marginBottom: 28,
    },
    emptyBtnText: {
      fontSize: 15, fontFamily: "IBMPlexSansArabic_600SemiBold", color: "#fff",
    },
    categoryHeader: {
      fontSize: 13, fontFamily: "IBMPlexSansArabic_600SemiBold",
      color: colors.textMuted, alignSelf: "flex-end",
      marginBottom: 12, textTransform: "uppercase",
    },
    categorySection: { width: "100%", marginBottom: 16 },
    categoryTitleRow: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "flex-end",
      gap: 6,
      marginBottom: 8,
    },
    categoryDot: { width: 6, height: 6, borderRadius: 3 },
    categoryTitle: {
      fontSize: 13, fontFamily: "IBMPlexSansArabic_600SemiBold",
      color: colors.textSecondary,
    },
    promptsGrid: { flexDirection: "row", gap: 10 },
    promptCard: {
      flex: 1,
      backgroundColor: colors.surface,
      borderRadius: 14,
      borderWidth: 1,
      borderColor: colors.border,
      padding: 12,
      minHeight: 68,
      justifyContent: "center",
    },
    promptText: {
      fontSize: 13, fontFamily: "IBMPlexSansArabic_400Regular",
      color: colors.text, textAlign: "right", lineHeight: 20,
    },
  });
}
