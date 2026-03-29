import { Feather } from "@expo/vector-icons";
import { useLocalSearchParams, useRouter } from "expo-router";
import React, { useRef, useState } from "react";
import {
  ActivityIndicator,
  Platform,
  Share,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { WebView } from "react-native-webview";
import { useAppContext } from "@/context/AppContext";

export default function PreviewScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { colors } = useAppContext();
  const { html, title } = useLocalSearchParams<{ html: string; title?: string }>();
  const webViewRef = useRef<WebView>(null);
  const [loading, setLoading] = useState(true);
  const [canGoBack, setCanGoBack] = useState(false);
  const [canGoForward, setCanGoForward] = useState(false);
  const [currentTitle, setCurrentTitle] = useState(title ?? "معاينة التطبيق");

  const topPad = Platform.OS === "web" ? 67 : insets.top;
  const s = makeStyles(colors);

  const htmlContent = decodeURIComponent(html ?? "");

  const handleShare = async () => {
    await Share.share({
      message: htmlContent,
      title: currentTitle,
    });
  };

  return (
    <View style={[s.screen, { paddingTop: topPad }]}>
      <View style={s.header}>
        <TouchableOpacity style={s.iconBtn} onPress={handleShare}>
          <Feather name="share" size={18} color={colors.textSecondary} />
        </TouchableOpacity>
        <View style={s.headerCenter}>
          <View style={[s.dot, loading ? s.dotLoading : s.dotLive]} />
          <Text style={s.headerTitle} numberOfLines={1}>{currentTitle}</Text>
        </View>
        <TouchableOpacity style={s.iconBtn} onPress={() => router.back()}>
          <Feather name="x" size={18} color={colors.text} />
        </TouchableOpacity>
      </View>

      {/* Nav bar */}
      <View style={s.navBar}>
        <TouchableOpacity
          style={[s.navBtn, !canGoBack && s.navBtnDisabled]}
          onPress={() => webViewRef.current?.goBack()}
          disabled={!canGoBack}
        >
          <Feather name="arrow-right" size={16} color={canGoBack ? colors.text : colors.textMuted} />
        </TouchableOpacity>
        <TouchableOpacity
          style={[s.navBtn, !canGoForward && s.navBtnDisabled]}
          onPress={() => webViewRef.current?.goForward()}
          disabled={!canGoForward}
        >
          <Feather name="arrow-left" size={16} color={canGoForward ? colors.text : colors.textMuted} />
        </TouchableOpacity>
        <TouchableOpacity style={s.navBtn} onPress={() => webViewRef.current?.reload()}>
          <Feather name="refresh-cw" size={15} color={colors.text} />
        </TouchableOpacity>
        <View style={s.urlBar}>
          <Feather name="globe" size={13} color={colors.textMuted} />
          <Text style={s.urlText} numberOfLines={1}>{currentTitle}</Text>
        </View>
      </View>

      {loading && (
        <View style={s.loadingBar}>
          <ActivityIndicator size="small" color={colors.primary} />
          <Text style={s.loadingText}>جارٍ التحميل...</Text>
        </View>
      )}

      {Platform.OS === "web" ? (
        <View style={s.webFallback}>
          <Feather name="monitor" size={40} color={colors.textMuted} />
          <Text style={s.webFallbackText}>المعاينة متاحة على الجهاز فقط</Text>
        </View>
      ) : (
        <WebView
          ref={webViewRef}
          source={{ html: htmlContent, baseUrl: "" }}
          style={s.webView}
          onLoadStart={() => setLoading(true)}
          onLoadEnd={() => setLoading(false)}
          onNavigationStateChange={(state) => {
            setCanGoBack(state.canGoBack);
            setCanGoForward(state.canGoForward);
            if (state.title && state.title !== "about:blank") {
              setCurrentTitle(state.title);
            }
          }}
          javaScriptEnabled
          domStorageEnabled
          allowFileAccess
          originWhitelist={["*"]}
          mixedContentMode="always"
        />
      )}
    </View>
  );
}

function makeStyles(colors: any) {
  return StyleSheet.create({
    screen: { flex: 1, backgroundColor: colors.background },
    header: {
      flexDirection: "row",
      alignItems: "center",
      paddingHorizontal: 14,
      paddingVertical: 10,
      borderBottomWidth: 1,
      borderBottomColor: colors.border,
      gap: 10,
    },
    iconBtn: {
      width: 34, height: 34, borderRadius: 10,
      backgroundColor: colors.surface,
      alignItems: "center", justifyContent: "center",
    },
    headerCenter: {
      flex: 1, flexDirection: "row",
      alignItems: "center", justifyContent: "center", gap: 6,
    },
    dot: { width: 7, height: 7, borderRadius: 4 },
    dotLoading: { backgroundColor: colors.warning },
    dotLive: { backgroundColor: colors.success },
    headerTitle: {
      fontSize: 14, fontFamily: "IBMPlexSansArabic_600SemiBold",
      color: colors.text,
    },
    navBar: {
      flexDirection: "row",
      alignItems: "center",
      paddingHorizontal: 12,
      paddingVertical: 8,
      backgroundColor: colors.surface,
      borderBottomWidth: 1,
      borderBottomColor: colors.border,
      gap: 6,
    },
    navBtn: {
      width: 30, height: 30, borderRadius: 8,
      alignItems: "center", justifyContent: "center",
    },
    navBtnDisabled: { opacity: 0.35 },
    urlBar: {
      flex: 1,
      flexDirection: "row",
      alignItems: "center",
      backgroundColor: colors.surfaceElevated,
      borderRadius: 8,
      paddingHorizontal: 10,
      paddingVertical: 6,
      gap: 6,
    },
    urlText: {
      flex: 1,
      fontSize: 12,
      fontFamily: "IBMPlexSansArabic_400Regular",
      color: colors.textSecondary,
      textAlign: "right",
    },
    loadingBar: {
      flexDirection: "row",
      alignItems: "center",
      paddingHorizontal: 14,
      paddingVertical: 8,
      gap: 8,
    },
    loadingText: {
      fontSize: 12,
      fontFamily: "IBMPlexSansArabic_400Regular",
      color: colors.textMuted,
    },
    webView: { flex: 1 },
    webFallback: {
      flex: 1, alignItems: "center", justifyContent: "center", gap: 12,
    },
    webFallbackText: {
      fontSize: 14,
      fontFamily: "IBMPlexSansArabic_400Regular",
      color: colors.textMuted,
    },
  });
}
