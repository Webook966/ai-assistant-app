import { Feather } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import React, { useState } from "react";
import {
  Alert,
  Platform,
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  Switch,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useQueryClient } from "@tanstack/react-query";
import AsyncStorage from "@react-native-async-storage/async-storage";

import { useAppContext, MODELS, FONT_SIZES, type FontSize } from "@/context/AppContext";
import { useListOpenaiConversations, useDeleteOpenaiConversation } from "@workspace/api-client-react";

export default function SettingsScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { theme, toggleTheme, colors, model, setModel, fontSize, setFontSize, messageCount } = useAppContext();
  const queryClient = useQueryClient();
  const { data: conversations = [] } = useListOpenaiConversations();
  const deleteConversation = useDeleteOpenaiConversation();
  const [deletingAll, setDeletingAll] = useState(false);

  const topPad = Platform.OS === "web" ? 67 : insets.top;
  const bottomPad = Platform.OS === "web" ? 34 : insets.bottom;

  const handleClearAll = () => {
    Alert.alert(
      "حذف كل البيانات",
      "سيتم حذف جميع المحادثات والمهام نهائياً. هل أنت متأكد؟",
      [
        { text: "إلغاء", style: "cancel" },
        {
          text: "حذف الكل",
          style: "destructive",
          onPress: async () => {
            setDeletingAll(true);
            try {
              for (const conv of conversations) {
                await deleteConversation.mutateAsync({ id: conv.id });
              }
              queryClient.invalidateQueries();
              Alert.alert("تم", "تم حذف جميع البيانات");
            } catch {
              Alert.alert("خطأ", "فشل حذف بعض البيانات");
            } finally {
              setDeletingAll(false);
            }
          },
        },
      ]
    );
  };

  const handleExportAll = async () => {
    const lines = conversations.map(
      (c) => `📌 ${c.title} — ${new Date(c.createdAt).toLocaleDateString("ar-SA")}`
    );
    const text = `تطبيق ذكاء الاصطناعي — تاريخ المحادثات\n\n${lines.join("\n")}`;
    await Share.share({ message: text, title: "تصدير المحادثات" });
  };

  const s = makeStyles(colors);

  return (
    <View style={[s.screen, { paddingTop: topPad }]}>
      <View style={s.header}>
        <TouchableOpacity onPress={() => router.back()} style={s.backBtn}>
          <Feather name="arrow-right" size={20} color={colors.text} />
        </TouchableOpacity>
        <Text style={s.headerTitle}>الإعدادات</Text>
        <View style={{ width: 36 }} />
      </View>

      <ScrollView
        contentContainerStyle={[s.content, { paddingBottom: bottomPad + 20 }]}
        showsVerticalScrollIndicator={false}
      >
        {/* المظهر */}
        <Text style={s.sectionTitle}>المظهر</Text>
        <View style={s.card}>
          <View style={s.row}>
            <View style={s.rowLeft}>
              <View style={[s.iconBox, { backgroundColor: colors.primaryDim }]}>
                <Feather name={theme === "dark" ? "moon" : "sun"} size={16} color={colors.primary} />
              </View>
              <View>
                <Text style={s.rowLabel}>الوضع الليلي</Text>
                <Text style={s.rowSub}>{theme === "dark" ? "مفعّل" : "معطّل"}</Text>
              </View>
            </View>
            <Switch
              value={theme === "dark"}
              onValueChange={toggleTheme}
              trackColor={{ false: colors.border, true: colors.primaryDim }}
              thumbColor={theme === "dark" ? colors.primary : colors.textMuted}
            />
          </View>
        </View>

        {/* حجم الخط */}
        <Text style={s.sectionTitle}>حجم الخط</Text>
        <View style={s.card}>
          <View style={s.fontSizeRow}>
            {(["small", "medium", "large"] as FontSize[]).map((size) => {
              const labels: Record<FontSize, string> = { small: "صغير", medium: "متوسط", large: "كبير" };
              const active = fontSize === size;
              return (
                <Pressable
                  key={size}
                  style={[s.fontSizeBtn, active && { backgroundColor: colors.primaryDim, borderColor: colors.primary }]}
                  onPress={() => setFontSize(size)}
                >
                  <Text style={[s.fontSizeBtnText, { fontSize: FONT_SIZES[size].base }, active && { color: colors.primary }]}>
                    أ
                  </Text>
                  <Text style={[s.fontSizeLabel, active && { color: colors.primary }]}>{labels[size]}</Text>
                </Pressable>
              );
            })}
          </View>
        </View>

        {/* النموذج */}
        <Text style={s.sectionTitle}>نموذج الذكاء الاصطناعي</Text>
        <View style={s.card}>
          {MODELS.map((m, idx) => {
            const active = model === m.id;
            return (
              <Pressable
                key={m.id}
                style={[
                  s.modelRow,
                  idx < MODELS.length - 1 && s.modelRowBorder,
                  active && s.modelRowActive,
                ]}
                onPress={() => setModel(m.id)}
              >
                <View style={s.modelInfo}>
                  <Text style={[s.modelName, active && { color: colors.primary }]}>{m.label}</Text>
                  <Text style={s.modelDesc}>{m.desc}</Text>
                </View>
                {active && (
                  <View style={s.modelCheck}>
                    <Feather name="check" size={14} color={colors.primary} />
                  </View>
                )}
              </Pressable>
            );
          })}
        </View>

        {/* الإحصائيات */}
        <Text style={s.sectionTitle}>الإحصائيات</Text>
        <View style={s.card}>
          <View style={s.statsGrid}>
            <View style={s.statItem}>
              <Text style={s.statNum}>{conversations.length}</Text>
              <Text style={s.statLabel}>محادثة</Text>
            </View>
            <View style={[s.statItem, s.statBorder]}>
              <Text style={s.statNum}>{messageCount}</Text>
              <Text style={s.statLabel}>رسالة</Text>
            </View>
            <View style={[s.statItem, s.statBorder]}>
              <Text style={s.statNum}>{MODELS.find((m) => m.id === model)?.label.split(" ")[0]}</Text>
              <Text style={s.statLabel}>النموذج</Text>
            </View>
          </View>
        </View>

        {/* تصدير وحذف */}
        <Text style={s.sectionTitle}>البيانات</Text>
        <View style={s.card}>
          <TouchableOpacity style={s.actionRow} onPress={handleExportAll}>
            <View style={[s.iconBox, { backgroundColor: colors.browse + "20" }]}>
              <Feather name="share" size={16} color={colors.browse} />
            </View>
            <Text style={s.actionLabel}>تصدير كل المحادثات</Text>
            <Feather name="chevron-left" size={16} color={colors.textMuted} />
          </TouchableOpacity>
          <View style={s.divider} />
          <TouchableOpacity style={s.actionRow} onPress={handleClearAll} disabled={deletingAll}>
            <View style={[s.iconBox, { backgroundColor: colors.errorDim }]}>
              <Feather name="trash-2" size={16} color={colors.error} />
            </View>
            <Text style={[s.actionLabel, { color: colors.error }]}>
              {deletingAll ? "جارٍ الحذف..." : "حذف كل البيانات"}
            </Text>
            <Feather name="chevron-left" size={16} color={colors.error} />
          </TouchableOpacity>
        </View>

        {/* عن التطبيق */}
        <Text style={s.sectionTitle}>عن التطبيق</Text>
        <View style={s.card}>
          <View style={s.aboutRow}>
            <View style={[s.iconBox, { backgroundColor: colors.primaryDim }]}>
              <Feather name="zap" size={16} color={colors.primary} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={s.rowLabel}>تطبيق ذكاء الاصطناعي</Text>
              <Text style={s.rowSub}>الإصدار 1.0.0 — مدعوم بـ OpenAI</Text>
            </View>
          </View>
        </View>
      </ScrollView>
    </View>
  );
}

function makeStyles(colors: ReturnType<typeof import("@/context/AppContext").useAppContext>["colors"]) {
  return StyleSheet.create({
    screen: { flex: 1, backgroundColor: colors.background },
    header: {
      flexDirection: "row",
      alignItems: "center",
      paddingHorizontal: 16,
      paddingVertical: 12,
      borderBottomWidth: 1,
      borderBottomColor: colors.border,
      gap: 12,
    },
    backBtn: {
      width: 36, height: 36, borderRadius: 10,
      backgroundColor: colors.surface,
      alignItems: "center", justifyContent: "center",
    },
    headerTitle: {
      flex: 1, textAlign: "center",
      fontSize: 17, fontFamily: "IBMPlexSansArabic_600SemiBold",
      color: colors.text,
    },
    content: { padding: 16, gap: 8 },
    sectionTitle: {
      fontSize: 12, fontFamily: "IBMPlexSansArabic_600SemiBold",
      color: colors.textMuted, textAlign: "right",
      marginTop: 16, marginBottom: 6, marginRight: 4,
      textTransform: "uppercase", letterSpacing: 0.5,
    },
    card: {
      backgroundColor: colors.surface,
      borderRadius: 16,
      borderWidth: 1,
      borderColor: colors.border,
      overflow: "hidden",
    },
    row: {
      flexDirection: "row", alignItems: "center",
      justifyContent: "space-between",
      paddingHorizontal: 16, paddingVertical: 14,
    },
    rowLeft: { flexDirection: "row", alignItems: "center", gap: 12 },
    iconBox: {
      width: 36, height: 36, borderRadius: 10,
      alignItems: "center", justifyContent: "center",
    },
    rowLabel: {
      fontSize: 15, fontFamily: "IBMPlexSansArabic_500Medium",
      color: colors.text, textAlign: "right",
    },
    rowSub: {
      fontSize: 12, fontFamily: "IBMPlexSansArabic_400Regular",
      color: colors.textMuted, textAlign: "right",
    },
    fontSizeRow: {
      flexDirection: "row", padding: 12, gap: 10,
    },
    fontSizeBtn: {
      flex: 1, alignItems: "center", justifyContent: "center",
      paddingVertical: 14, borderRadius: 12,
      borderWidth: 1.5, borderColor: colors.border,
      gap: 4,
    },
    fontSizeBtnText: {
      fontFamily: "IBMPlexSansArabic_600SemiBold",
      color: colors.textSecondary,
    },
    fontSizeLabel: {
      fontSize: 11, fontFamily: "IBMPlexSansArabic_400Regular",
      color: colors.textMuted,
    },
    modelRow: {
      flexDirection: "row", alignItems: "center",
      paddingHorizontal: 16, paddingVertical: 14, gap: 12,
    },
    modelRowBorder: { borderBottomWidth: 1, borderBottomColor: colors.border },
    modelRowActive: { backgroundColor: colors.primaryDim },
    modelInfo: { flex: 1, alignItems: "flex-end" },
    modelName: {
      fontSize: 15, fontFamily: "IBMPlexSansArabic_500Medium",
      color: colors.text,
    },
    modelDesc: {
      fontSize: 12, fontFamily: "IBMPlexSansArabic_400Regular",
      color: colors.textMuted,
    },
    modelCheck: {
      width: 26, height: 26, borderRadius: 8,
      backgroundColor: colors.primaryDim,
      alignItems: "center", justifyContent: "center",
    },
    statsGrid: { flexDirection: "row" },
    statItem: {
      flex: 1, alignItems: "center", justifyContent: "center",
      paddingVertical: 20,
    },
    statBorder: { borderRightWidth: 1, borderRightColor: colors.border },
    statNum: {
      fontSize: 22, fontFamily: "IBMPlexSansArabic_700Bold",
      color: colors.primary,
    },
    statLabel: {
      fontSize: 12, fontFamily: "IBMPlexSansArabic_400Regular",
      color: colors.textMuted, marginTop: 2,
    },
    actionRow: {
      flexDirection: "row", alignItems: "center",
      paddingHorizontal: 16, paddingVertical: 14, gap: 12,
    },
    actionLabel: {
      flex: 1, fontSize: 15,
      fontFamily: "IBMPlexSansArabic_500Medium",
      color: colors.text, textAlign: "right",
    },
    divider: { height: 1, backgroundColor: colors.border, marginHorizontal: 16 },
    aboutRow: {
      flexDirection: "row", alignItems: "center",
      paddingHorizontal: 16, paddingVertical: 14, gap: 12,
    },
  });
}
