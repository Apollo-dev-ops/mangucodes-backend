import { Feather } from "@expo/vector-icons";
import { CopilotIcon } from "@/components/copilot-icon";
import { usePathname, useRouter } from "expo-router";
import React, { useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Animated,
  Easing,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleProp,
  StyleSheet,
  Text,
  TextInput,
  TextInputProps,
  useWindowDimensions,
  TextProps,
  TextStyle,
  View,
  ViewStyle,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { avatarFor, F, RADIUS, SPACE, TYPE } from "@/constants/design";
import { timeAgo } from "@/lib/format";
import { useColors } from "@/hooks/use-colors";
import { useResponsive } from "@/hooks/use-responsive";
import { useAuth } from "@/hooks/use-auth";
import { trpc } from "@/lib/trpc";
import { useReducedMotion } from "@/hooks/use-reduced-motion";
import { BrandMark } from "@/components/brand-mark";

const VARIANTS = {
  display: { ...TYPE.display, fontFamily: F.display, letterSpacing: -0.6 },
  title: { ...TYPE.h1, fontFamily: F.display, letterSpacing: -0.4 },
  h1: { ...TYPE.h1, fontFamily: F.display, letterSpacing: -0.4 },
  h2: { ...TYPE.h2, fontFamily: F.display, letterSpacing: -0.3 },
  heading: { ...TYPE.h3, fontFamily: F.display, letterSpacing: -0.2 },
  h3: { ...TYPE.h3, fontFamily: F.display, letterSpacing: -0.2 },
  h4: { ...TYPE.h4, fontFamily: F.display },
  subhead: { fontSize: 16, lineHeight: 24, fontFamily: F.sansBold },
  bodyLarge: { ...TYPE.bodyLarge, fontFamily: F.sansRegular },
  body: { ...TYPE.body, fontFamily: F.sansRegular },
  bodyBold: { ...TYPE.body, fontFamily: F.sansBold },
  label: { ...TYPE.label, fontFamily: F.sansBold, letterSpacing: 0.8, textTransform: "uppercase" },
  caption: { ...TYPE.bodySmall, fontFamily: F.sansRegular },
  mono: { ...TYPE.code, fontFamily: F.mono },
  monoSm: { fontSize: 11, lineHeight: 16, fontFamily: F.mono },
  code: { ...TYPE.code, fontFamily: F.mono },
} satisfies Record<string, TextStyle>;

export type TextVariant = keyof typeof VARIANTS;

export type TxtProps = TextProps & {
  variant?: TextVariant;
  color?: string;
  center?: boolean;
  uppercase?: boolean;
  /** Set 1 on the one screen title so assistive tech can jump to it. */
  level?: 1 | 2 | 3;
};

export function Txt({ variant = "body", color, center, uppercase, level, style, ...rest }: TxtProps) {
  const colors = useColors();
  const heading =
    level === undefined
      ? null
      : ({ role: "heading", "aria-level": level } as unknown as TextProps);
  return (
    <Text
      {...rest}
      {...heading}
      style={[
        VARIANTS[variant],
        { color: color ?? colors.foreground },
        center && { textAlign: "center" },
        uppercase && { textTransform: "uppercase" },
        style,
      ]}
    />
  );
}

/** The exported build had no document title on any route. */
const ROUTE_TITLES: Record<string, string> = {
  "/": "Home",
  "/welcome": "Welcome",
  "/forgot-password": "Reset password",
  "/about": "About",
  "/legal": "Legal",
  "/support": "Support",
  "/discover": "Discover",
  "/library": "Library",
  "/courses": "Courses",
  "/events": "Events",
  "/contests": "Contests",
  "/learn": "Learn",
  "/practice": "Practise",
  "/community": "Connect",
  "/me": "Profile",
  "/search": "Search",
  "/messages": "Messages",
  "/notifications": "Notifications",
  "/settings": "Settings",
  "/projects": "Projects",
  "/submissions": "Submissions",
  "/study": "Study",
  "/council-review": "Council review",
  "/moderation": "Moderation",
  "/members": "Members",
  "/leaderboard": "Leaderboard",
  "/saved": "Saved",
  "/followers": "Followers",
  "/ai-assistant": "AI assistant",
  "/instructor": "Instructor",
  "/platform/analytics": "Platform analytics",
};

function humanise(segment: string): string {
  const words = segment.replace(/-/g, " ").trim();
  return words === "" ? "ManguCodes" : words.charAt(0).toUpperCase() + words.slice(1);
}

function screenTitle(pathname: string): string {
  const exact = ROUTE_TITLES[pathname];
  if (exact) return exact;
  const first = pathname.split("/").filter(Boolean)[0];
  // A group folder such as "(tabs)" is not part of the URL, so it gives no title.
  if (!first || first.startsWith("(")) return "ManguCodes";
  return ROUTE_TITLES[`/${first}`] ?? humanise(first);
}

export function Screen({
  children,
  style,
  edges = ["top"],
  responsive: responsiveProp,
}: {
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  edges?: ("top" | "bottom" | "left" | "right")[];
  responsive?: ReturnType<typeof useResponsive>;
}) {
  const colors = useColors();
  const defaultResponsive = useResponsive();
  const { contentMaxWidth, isDesktop } = responsiveProp ?? defaultResponsive;
  const maxWidth = typeof contentMaxWidth === "number" ? contentMaxWidth : 1120;
  const pathname = usePathname();
  const title = screenTitle(pathname);
  const reduceMotion = useReducedMotion();
  const [fade] = useState(() => new Animated.Value(reduceMotion ? 1 : 0));
  // Page entrance: 700 ms fade. Reduced motion shows the page at once.
  useEffect(() => {
    if (reduceMotion) {
      fade.setValue(1);
      return;
    }
    fade.setValue(0);
    Animated.timing(fade, { toValue: 1, duration: 700, easing: Easing.out(Easing.quad), useNativeDriver: false }).start();
  }, [fade, reduceMotion, pathname]);
  return (
    <>
      {/* React 19 moves a rendered <title> into the document head, and the static
          export writes it into the exported HTML. expo-router/head needs a
          provider, so it produced no title at all. */}
      {Platform.OS === "web" ? React.createElement("title", null, `${title} · ManguCodes`) : null}
    <SafeAreaView
      edges={edges}
      // The exported build had no landmark on any route, so a screen reader
      // could not jump to the main content. `role="main"` maps to <main> on
      // web and is ignored on native.
      role="main"
      style={[styles.screen, { backgroundColor: colors.background }, style]}
    >
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : "height"}
        style={{ flex: 1, width: "100%" }}
      >
        <Animated.View style={{ flex: 1, width: "100%", maxWidth: isDesktop ? Math.min(maxWidth, 1180) : maxWidth, alignSelf: "center", opacity: fade }}>
          {children}
          {!pathname.startsWith("/live") ? <Footer /> : null}
        </Animated.View>
      </KeyboardAvoidingView>
    </SafeAreaView>
    </>
  );
}

/** Copilot-style shortcut to the AI assistant. Sits in the header row so it never overlaps other buttons. */
export function AssistantButton() {
  const router = useRouter();
  const pathname = usePathname();
  const colors = useColors();
  if (pathname === "/ai-assistant") return null;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Open AI assistant"
      hitSlop={6}
      onPress={() => router.push("/ai-assistant")}
      style={({ pressed }) => [styles.assistantButton, { backgroundColor: colors.accentSurface, borderColor: colors.border }, pressed && styles.pressed]}
    >
      <CopilotIcon size={17} color={colors.primaryText} />
    </Pressable>
  );
}

export function Footer() {
  const colors = useColors();
  const router = useRouter();
  return (
    <View style={[styles.footer, { borderTopColor: colors.border }] }>
      <Text style={[styles.footerText, { color: colors.mutedText }]}>
        code is a team sport
      </Text>
      <View style={styles.footerLinks}>
        <Pressable onPress={() => router.push("/community")} hitSlop={6}>
          <Text style={[styles.footerLink, { color: colors.secondaryText }]}>Community rules</Text>
        </Pressable>
        <Pressable onPress={() => router.push("/settings")} hitSlop={6}>
          <Text style={[styles.footerLink, { color: colors.secondaryText }]}>Settings</Text>
        </Pressable>
        <Text style={[styles.footerLink, { color: colors.mutedText }]}>Est. 2024 · Thika, Kenya</Text>
      </View>
    </View>
  );
}

export function BackBar({
  right,
  onBack,
  transparent,
  rightOnNarrow,
}: {
  right?: React.ReactNode;
  onBack?: () => void;
  transparent?: boolean;
  /** Show the right slot on phones too. The slot shrinks before it can overlap the header actions. */
  rightOnNarrow?: boolean;
}) {
  const router = useRouter();
  const { width } = useWindowDimensions();
  const wide = width >= 720;
  return (
    <View style={[styles.backBar, transparent && { backgroundColor: "transparent" }]}>
      <IconButton
        icon="arrow-left"
        accessibilityLabel="Go back"
        onPress={onBack ?? (() => (router.canGoBack() ? router.back() : router.replace("/(tabs)")))}
      />
      <BrandLockup size={22} />
      <View style={{ flex: 1, minWidth: 0 }} />
      {right && (wide || rightOnNarrow) ? (
        <View style={{ flexShrink: wide ? 0 : 1, minWidth: 0, alignItems: wide ? "flex-start" : "flex-end" }}>{right}</View>
      ) : null}
      <HeaderActions compact={width < 600} />
    </View>
  );
}

function notificationDot(kind: string, colors: ReturnType<typeof useColors>) {
  if (kind === "achievement" || kind === "course") return colors.success;
  if (kind === "event" || kind === "contest") return colors.warning;
  if (kind === "dm" || kind === "follow") return colors.accent;
  if (kind === "system") return colors.muted;
  return colors.primaryText;
}

/** Small anchored popover used by the top-bar notification and account menus. */
function HeaderPanel({ visible, label, onClose, children }: { visible: boolean; label: string; onClose: () => void; children: React.ReactNode }) {
  const colors = useColors();
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable accessible={false} onPress={onClose} style={{ flex: 1, backgroundColor: colors.scrimSoft }}>
        <View pointerEvents="box-none" style={{ flex: 1, alignItems: "flex-end", paddingTop: 64, paddingHorizontal: SPACE.sm }}>
          <View
            accessibilityViewIsModal
            accessibilityLabel={label}
            style={{
              width: 320,
              maxWidth: "100%",
              borderRadius: RADIUS.lg,
              borderWidth: 1,
              borderColor: colors.border,
              backgroundColor: colors.surface,
              padding: SPACE.xs,
              shadowColor: colors.codeBackground,
              shadowOpacity: 0.18,
              shadowRadius: 18,
              shadowOffset: { width: 0, height: 8 },
              elevation: 8,
            }}
          >
            {children}
          </View>
        </View>
      </Pressable>
    </Modal>
  );
}

function MenuRow({ icon, title, onPress, tone, label }: { icon: keyof typeof Feather.glyphMap; title: string; onPress: () => void; tone?: "danger" | "default"; label?: string }) {
  const colors = useColors();
  const fg = tone === "danger" ? colors.error : colors.foreground;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label ?? title}
      onPress={onPress}
      style={({ pressed }) => [
        { flexDirection: "row", alignItems: "center", gap: SPACE.sm, minHeight: 44, paddingHorizontal: SPACE.xs, borderRadius: RADIUS.md },
        pressed && { backgroundColor: colors.hover },
      ]}
    >
      <Feather name={icon} size={16} color={tone === "danger" ? colors.error : colors.secondaryText} />
      <Txt variant="bodyBold" color={fg} style={{ flex: 1 }}>
        {title}
      </Txt>
    </Pressable>
  );
}

export function HeaderActions({ compact }: { compact?: boolean }) {
  const colors = useColors();
  const router = useRouter();
  const { user, logout } = useAuth();
  const utils = trpc.useUtils();
  const authed = Boolean(user);
  const dashboard = trpc.home.dashboard.useQuery(undefined, { enabled: authed });
  const notifications = trpc.notifications.list.useQuery({ limit: 3 }, { enabled: authed });
  const unread = notifications.data?.unread ?? dashboard.data?.unread ?? 0;
  const profile = dashboard.data?.profile;
  const displayName = profile?.displayName ?? user?.name ?? "Member";
  const username = profile?.username ?? null;
  const firstName = displayName.split(" ")[0];
  const avatar = profile?.avatar;
  const size = 40;
  const [panel, setPanel] = useState<"none" | "notifications" | "account">("none");
  const close = () => setPanel("none");
  const go = (path: string) => {
    close();
    router.push(path as never);
  };
  const signOut = async () => {
    close();
    await logout();
    utils.invalidate();
    router.replace("/welcome");
  };
  const items = notifications.data?.items ?? [];
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 2 }}>
      {!compact ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Search practice problems"
          onPress={() => router.push("/practice")}
          style={({ pressed }) => [{ flexDirection: "row", alignItems: "center", gap: 6, minHeight: 40, paddingHorizontal: 10, borderRadius: RADIUS.sm, backgroundColor: colors.surfaceSecondary, borderWidth: 1, borderColor: colors.border }, pressed && { opacity: 0.8 }]}
        >
          <Feather name="search" size={14} color={colors.mutedText} />
          <Txt variant="caption" color={colors.mutedText}>Search…</Txt>
          <View style={{ paddingHorizontal: 6, paddingVertical: 1, borderRadius: 4, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border }}>
            <Txt variant="caption" color={colors.mutedText} style={{ fontFamily: F.mono, fontSize: 10 }}>/</Txt>
          </View>
        </Pressable>
      ) : null}
      <View>
        <IconButton
          icon="bell"
          accessibilityLabel={unread > 0 ? `Notifications, ${unread} unread` : "Notifications"}
          tone="ghost"
          size={size}
          selected={panel === "notifications"}
          onPress={() => setPanel((value) => (value === "notifications" ? "none" : "notifications"))}
        />
        {unread > 0 ? (
          <View pointerEvents="none" style={{ position: "absolute", top: 2, right: 2, minWidth: 14, height: 14, borderRadius: 7, backgroundColor: colors.primaryText, alignItems: "center", justifyContent: "center", paddingHorizontal: 3, borderWidth: 1.5, borderColor: colors.surface }}>
            <Txt style={{ fontFamily: F.sansBold, fontSize: 8, lineHeight: 10, color: colors.onPrimary }}>{unread > 9 ? "9+" : unread}</Txt>
          </View>
        ) : null}
      </View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={authed ? "Open account menu" : "Sign in"}
        accessibilityState={{ expanded: panel === "account" }}
        onPress={() => (authed ? setPanel((value) => (value === "account" ? "none" : "account")) : router.push("/welcome"))}
        hitSlop={4}
        style={{ width: size, height: size, alignItems: "center", justifyContent: "center" }}
      >
        <Avatar avatar={avatar} name={firstName} size={32} tone="accent" />
      </Pressable>
      {!compact ? <AssistantButton /> : null}

      <HeaderPanel visible={panel === "notifications"} label="Notifications" onClose={close}>
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: SPACE.xs, paddingBottom: SPACE.xxs }}>
          <Txt variant="label" color={colors.muted}>Notifications</Txt>
          <Pressable accessibilityRole="button" accessibilityLabel="View all notifications" onPress={() => go("/notifications")} style={{ minHeight: 44, justifyContent: "center", paddingHorizontal: SPACE.xs }}>
            <Txt variant="caption" color={colors.primaryText} style={{ fontFamily: F.sansBold }}>View all</Txt>
          </Pressable>
        </View>
        {!authed ? (
          <Txt variant="body" color={colors.secondaryText} style={{ padding: SPACE.sm }}>Sign in to see your notifications.</Txt>
        ) : notifications.isLoading ? (
          <Txt variant="body" color={colors.secondaryText} style={{ padding: SPACE.sm }}>Loading…</Txt>
        ) : items.length === 0 ? (
          <Txt variant="body" color={colors.secondaryText} style={{ padding: SPACE.sm }}>You are all caught up.</Txt>
        ) : (
          items.map((item) => (
            <Pressable
              key={item.id}
              accessibilityRole="button"
              accessibilityLabel={`${item.read ? "" : "Unread: "}${item.title}`}
              onPress={() => go(item.link ?? "/notifications")}
              style={({ pressed }) => [
                { flexDirection: "row", alignItems: "flex-start", gap: SPACE.xs, minHeight: 44, paddingHorizontal: SPACE.xs, paddingVertical: SPACE.xs, borderRadius: RADIUS.md },
                pressed && { backgroundColor: colors.hover },
              ]}
            >
              <View style={{ width: 8, height: 8, borderRadius: 4, marginTop: 6, backgroundColor: notificationDot(item.kind, colors) }} />
              <View style={{ flex: 1, minWidth: 0 }}>
                <Txt variant="bodyBold" numberOfLines={2}>{item.title}</Txt>
                {item.body ? (
                  <Txt variant="caption" color={colors.secondaryText} numberOfLines={1} style={{ marginTop: 1 }}>{item.body}</Txt>
                ) : null}
                <Txt variant="monoSm" color={colors.muted} style={{ fontSize: 10, marginTop: 2 }}>{timeAgo(item.createdAt)}</Txt>
              </View>
              {!item.read ? <View style={{ width: 6, height: 6, borderRadius: 3, marginTop: 6, backgroundColor: colors.primaryText }} /> : null}
            </Pressable>
          ))
        )}
      </HeaderPanel>

      <HeaderPanel visible={panel === "account"} label="Account menu" onClose={close}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.sm, paddingHorizontal: SPACE.xs, paddingVertical: SPACE.xs, borderBottomWidth: 1, borderBottomColor: colors.border, marginBottom: SPACE.xxs }}>
          <Avatar avatar={avatar} name={firstName} size={40} tone="accent" />
          <View style={{ flex: 1, minWidth: 0 }}>
            <Txt variant="bodyBold" numberOfLines={1}>{displayName}</Txt>
            {username ? <Txt variant="caption" color={colors.secondaryText} numberOfLines={1}>@{username}</Txt> : null}
            {profile?.form ? <Txt variant="monoSm" color={colors.muted} style={{ fontSize: 10 }}>{profile.form}</Txt> : null}
          </View>
        </View>
        <MenuRow icon="user" title="Profile" onPress={() => go("/(tabs)/me")} />
        <MenuRow icon="message-square" title="Messages" onPress={() => go("/messages")} />
        <MenuRow icon="search" title="Search" onPress={() => go("/search")} />
        <MenuRow icon="settings" title="Settings" onPress={() => go("/settings")} />
        {authed ? (
          <MenuRow icon="log-out" title="Sign out" tone="danger" onPress={() => void signOut()} />
        ) : (
          <MenuRow icon="log-in" title="Sign in" onPress={() => go("/welcome")} />
        )}
      </HeaderPanel>
    </View>
  );
}

/** The brand block: the same mark and wordmark on every page. The wordmark
 *  stays visible on phones; it only drops below 360px so it never overlaps
 *  the header controls. */
export function BrandLockup({ size = 30 }: { size?: number }) {
  const colors = useColors();
  const { width } = useWindowDimensions();
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 7, flexShrink: 1, minWidth: 0 }}>
      <BrandMark size={size} />
      {width >= 360 ? (
        <Txt
          variant="label"
          color={colors.foreground}
          numberOfLines={1}
          style={{ fontFamily: F.display, fontSize: 14, lineHeight: 18, letterSpacing: 0.6, flexShrink: 1 }}
        >
          ManguCodes
        </Txt>
      ) : null}
    </View>
  );
}

export function BrandHeader() {
  const colors = useColors();
  const router = useRouter();
  const { width } = useWindowDimensions();
  const rooms = trpc.live.list.useQuery(undefined, { refetchInterval: 60000 });
  const liveCount = (rooms.data ?? []).filter((room) => room.status === "open").length;
  const isLive = liveCount > 0;
  const chipBg = isLive ? colors.accentSoft : colors.surfaceSecondary;
  const chipFg = isLive ? colors.accent : colors.secondaryText;
  const chipDot = isLive ? colors.accent : colors.muted;
  return (
    <View style={[styles.brandHeader, { zIndex: 20, position: "sticky" as any, top: 0, backgroundColor: colors.surface }] }>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8, flexShrink: 1, minWidth: 0 }}>
        <BrandLockup size={width < 600 ? 28 : 30} />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={isLive ? `Live rooms, ${liveCount} live` : "Live rooms"}
          onPress={() => router.push("/live")}
          style={({ pressed }) => [{ flexDirection: "row", alignItems: "center", gap: 6, minHeight: 36, paddingHorizontal: 10, borderRadius: 999, backgroundColor: chipBg, borderWidth: 1, borderColor: isLive ? colors.accent : colors.border }, pressed && { opacity: 0.8 }]}
        >
          <View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: chipDot }} />
          <Txt variant="caption" color={chipFg} style={{ fontFamily: F.sansBold }}>Live rooms</Txt>
        </Pressable>
      </View>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 2, flexShrink: 0 }}>
        <HeaderActions compact={width < 600} />
      </View>
    </View>
  );
}

export function useFocusState() {
  const [focused, setFocused] = useState(false);
  return {
    focused,
    focusProps: {
      onFocus: () => setFocused(true),
      onBlur: () => setFocused(false),
    },
  };
}

type ButtonVariant = "primary" | "secondary" | "tertiary" | "outline" | "ghost" | "destructive";

type ButtonProps = {
  title: string;
  onPress?: () => void;
  variant?: ButtonVariant;
  icon?: keyof typeof Feather.glyphMap;
  iconRight?: keyof typeof Feather.glyphMap;
  loading?: boolean;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
  small?: boolean;
  fullWidth?: boolean;
  accessibilityLabel?: string;
  accessibilityHint?: string;
};

export function Button({
  title,
  onPress,
  variant = "primary",
  icon,
  iconRight,
  loading,
  disabled,
  style,
  small,
  fullWidth,
  accessibilityLabel,
  accessibilityHint,
}: ButtonProps) {
  const colors = useColors();
  const reduceMotion = useReducedMotion();
  const { focused, focusProps } = useFocusState();
  const primary = variant === "primary";
  const destructive = variant === "destructive";
  const bg = primary
    ? colors.primary
    : destructive
      ? colors.error
      : variant === "secondary"
        ? colors.surfaceSecondary
        : variant === "outline"
          ? colors.surface
          : "transparent";
  const fg = primary
    ? colors.onPrimary
    : destructive
      ? colors.onPrimary
      : variant === "secondary" || variant === "tertiary"
        ? colors.foreground
        : colors.foreground;
  const borderColor = focused
    ? primary
      ? colors.onPrimary
      : colors.primaryText
    : variant === "outline"
      ? colors.border
      : destructive
        ? colors.error
        : "transparent";
  const borderWidth = focused || variant === "outline" || destructive ? (focused ? 2 : 1) : 0;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? title}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled: Boolean(disabled || loading), busy: Boolean(loading) }}
      onPress={onPress}
      disabled={disabled || loading}
      hitSlop={small ? { top: 4, bottom: 4, left: 4, right: 4 } : undefined}
      {...focusProps}
      style={({ pressed }) => [
        styles.button,
        small && styles.buttonSmall,
        fullWidth && { alignSelf: "stretch" },
        { backgroundColor: bg, borderColor, borderWidth },
        (disabled || loading) && { opacity: 0.45 },
        pressed &&
          !disabled &&
          !loading && {
            backgroundColor: primary
              ? colors.primaryHover
              : variant === "outline"
                ? colors.hover
                : variant === "secondary"
                  ? colors.hover
                  : colors.hover,
          },
        pressed && !disabled && !loading && !reduceMotion && styles.pressed,
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator color={fg} size="small" />
      ) : (
        <>
          {icon ? <Feather name={icon} size={small ? 15 : 16} color={fg} /> : null}
          <Text style={[styles.buttonText, { color: fg }, small && { fontSize: 13, lineHeight: 18 }]} numberOfLines={1}>
            {title}
          </Text>
          {iconRight ? <Feather name={iconRight} size={small ? 15 : 16} color={fg} /> : null}
        </>
      )}
    </Pressable>
  );
}

export function IconButton({
  icon,
  accessibilityLabel,
  onPress,
  selected,
  disabled,
  tone = "default",
  size = 44,
  style,
}: {
  icon: keyof typeof Feather.glyphMap;
  accessibilityLabel: string;
  onPress?: () => void;
  selected?: boolean;
  disabled?: boolean;
  tone?: "default" | "ghost" | "accent" | "danger";
  size?: number;
  style?: StyleProp<ViewStyle>;
}) {
  const colors = useColors();
  const reduceMotion = useReducedMotion();
  const { focused, focusProps } = useFocusState();
  const bg = tone === "accent" || selected ? colors.accentSurface : tone === "ghost" ? "transparent" : colors.surface;
  const fg = tone === "danger" ? colors.error : tone === "accent" || selected ? colors.primaryText : colors.foreground;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ selected: Boolean(selected), disabled: Boolean(disabled) }}
      onPress={onPress}
      disabled={disabled}
      hitSlop={6}
      {...focusProps}
      style={({ pressed }) => [
        styles.iconButton,
        { width: size, height: size, borderRadius: size / 2, backgroundColor: bg, borderColor: focused ? colors.primaryText : tone === "ghost" ? "transparent" : colors.border, borderWidth: focused ? 2 : tone === "ghost" ? 0 : 1 },
        (disabled) && { opacity: 0.45 },
        pressed && !disabled && { backgroundColor: colors.hover },
        pressed && !disabled && !reduceMotion && styles.pressed,
        style,
      ]}
    >
      <Feather name={icon} size={18} color={fg} />
    </Pressable>
  );
}

type CardProps = {
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  tone?: "paper" | "cream" | "ink" | "accent" | "glass" | "none" | "subtle";
  bordered?: boolean;
  padded?: boolean;
};

export function Card({ children, style, tone = "cream", bordered = true, padded = true }: CardProps) {
  const colors = useColors();
  const bg =
    tone === "paper" || tone === "cream"
      ? colors.surface
      : tone === "subtle"
        ? colors.surfaceSecondary
        : tone === "ink"
          ? colors.foreground
          : tone === "accent"
            ? colors.accentSurface
            : tone === "glass"
              ? colors.surface
              : "transparent";
  return (
    <View
      style={[
        styles.card,
        padded && { padding: SPACE.md },
        {
          backgroundColor: bg,
          borderWidth: bordered && tone !== "ink" && tone !== "none" && tone !== "glass" ? 1 : 0,
          borderColor: colors.border,
        },
        style,
      ]}
    >
      {children}
    </View>
  );
}

export function Avatar({ avatar, size = 40, name, style, tone = "default" }: { avatar?: string | null; size?: number; name?: string; style?: StyleProp<ViewStyle>; tone?: "default" | "accent" }) {
  const colors = useColors();
  const spec = avatarFor(avatar);
  const content = avatar ? spec.emoji : (name?.slice(0, 1).toUpperCase() ?? "?");
  const accentBg = (colors as any)["accent-400"] ?? colors.accent;
  const bg = !avatar && tone === "accent" ? accentBg : spec.bg;
  const fg = !avatar && tone === "accent" ? colors.foreground : undefined;
  return (
    <View
      accessibilityElementsHidden
      style={[
        { width: size, height: size, borderRadius: size / 2, backgroundColor: bg, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: colors.border },
        style,
      ]}
    >
      <Text style={{ fontSize: size * 0.46, lineHeight: size * 0.62, color: fg }}>{content}</Text>
    </View>
  );
}

export type BadgeTone = "default" | "accent" | "success" | "warning" | "danger" | "info";

export function Badge({ label, tone = "default", dot, style }: { label: string; tone?: BadgeTone; dot?: boolean; style?: StyleProp<ViewStyle> }) {
  const colors = useColors();
  const tones: Record<BadgeTone, { bg: string; fg: string; dot: string }> = {
    default: { bg: colors.surfaceSecondary, fg: colors.secondaryText, dot: colors.muted },
    accent: { bg: colors.accentSurface, fg: colors.primaryText, dot: colors.primaryText },
    success: { bg: colors.successSurface, fg: colors.success, dot: colors.success },
    warning: { bg: colors.warningSurface, fg: colors.warning, dot: colors.warning },
    danger: { bg: colors.errorSurface, fg: colors.error, dot: colors.error },
    info: { bg: colors.infoSurface, fg: colors.info, dot: colors.info },
  };
  const t = tones[tone];
  return (
    <View style={[styles.badge, { backgroundColor: t.bg }, style]}>
      {dot ? <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: t.dot }} /> : null}
      <Text style={[styles.badgeText, { color: t.fg }]}>{label}</Text>
    </View>
  );
}

export function Chip({
  label,
  active,
  onPress,
  tone = "default",
  style,
}: {
  label: string;
  active?: boolean;
  onPress?: () => void;
  tone?: "default" | "primary" | "danger" | "success" | "warning";
  style?: StyleProp<ViewStyle>;
}) {
  const colors = useColors();
  const reduceMotion = useReducedMotion();
  const { focused, focusProps } = useFocusState();
  const tones = {
    default: { bg: colors.surface, fg: colors.secondaryText },
    primary: { bg: colors.accentSurface, fg: colors.primaryText },
    danger: { bg: colors.errorSurface, fg: colors.error },
    success: { bg: colors.successSurface, fg: colors.success },
    warning: { bg: colors.warningSurface, fg: colors.warning },
  }[tone];
  const chipStyle = [
    styles.chip,
    {
      backgroundColor: active ? colors.accentSurface : tones.bg,
      borderColor: active || focused ? colors.primaryText : colors.border,
      borderWidth: active || focused ? 1.5 : 1,
    },
    style,
  ];
  const textStyle = [styles.chipText, { color: active ? colors.primaryText : tones.fg }];
  if (!onPress) {
    return (
      <View style={chipStyle}>
        <Text style={textStyle}>{label}</Text>
      </View>
    );
  }
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected: Boolean(active) }}
      onPress={onPress}
      {...focusProps}
      style={({ pressed }) => [chipStyle, pressed && !reduceMotion && styles.pressed]}
    >
      <Text style={textStyle}>{label}</Text>
    </Pressable>
  );
}

export type ProgressBarTone = "primary" | "accent" | "onDark";

export function ProgressBar({ value, color, height = 3, track, tone = "primary" }: { value: number; color?: string; height?: number; track?: string; tone?: ProgressBarTone }) {
  const colors = useColors();
  const reduceMotion = useReducedMotion();
  const safeValue = Math.max(0, Math.min(100, value));
  const toneColor =
    color ??
    (tone === "accent" ? colors.accent : tone === "onDark" ? colors.background : colors.primaryText);
  // Resolve the role colours when available.
  const fill =
    tone === "primary" ? colors.primaryText ?? toneColor :
    tone === "accent" ? (colors as any)["accent-500"] ?? toneColor :
    tone === "onDark" ? (colors as any)["background-50"] ?? toneColor :
    toneColor;
  const trackColor = track ?? (tone === "onDark" ? "rgba(255,255,255,0.18)" : colors.surfaceSecondary);
  return (
    <View
      accessible
      accessibilityRole="progressbar"
      accessibilityValue={{ min: 0, max: 100, now: Math.round(safeValue) }}
      accessibilityLabel="Progress"
      style={{ height, backgroundColor: trackColor, borderRadius: height / 2, overflow: "hidden" }}
    >
      <View
        style={{
          height,
          width: `${safeValue}%`,
          backgroundColor: fill,
          borderRadius: height / 2,
          // 700ms width transition when motion is allowed.
          transitionProperty: reduceMotion ? "none" : "width",
          transitionDuration: reduceMotion ? "0ms" : "700ms",
        } as never}
      />
    </View>
  );
}

export function SectionHeader({
  label,
  title,
  action,
  onAction,
  style,
}: {
  label?: string;
  title: string;
  action?: string;
  onAction?: () => void;
  style?: StyleProp<ViewStyle>;
}) {
  const colors = useColors();
  const reduceMotion = useReducedMotion();
  return (
    <View style={[styles.sectionHeader, style]}>
      <View style={{ flex: 1, minWidth: 0 }}>
        {label ? (
          <Txt variant="label" color={colors.primaryText} style={{ marginBottom: 4 }}>
            {label}
          </Txt>
        ) : null}
        <Txt variant={label ? "heading" : "h4"}>{title}</Txt>
      </View>
      {action && onAction ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={action}
          onPress={onAction}
          hitSlop={4}
          style={({ pressed }) => [styles.sectionAction, pressed && !reduceMotion && styles.pressed]}
        >
          <Txt variant="caption" color={colors.primaryText} style={{ fontFamily: F.sansBold }}>
            {action}
          </Txt>
          <Feather name="arrow-right" size={14} color={colors.primaryText} />
        </Pressable>
      ) : null}
    </View>
  );
}

export function Field({
  label,
  hint,
  error,
  style,
  secureTextEntry,
  ...props
}: TextInputProps & { label?: string; hint?: string; error?: string; style?: StyleProp<TextStyle>; secureTextEntry?: boolean }) {
  const colors = useColors();
  const [focused, setFocused] = useState(false);
  const [revealed, setRevealed] = useState(false);
  const isSecure = Boolean(secureTextEntry) && !revealed;
  return (
    <View style={{ gap: 6 }}>
      {label ? (
        <Txt variant="label" color={colors.secondaryText}>
          {label}
        </Txt>
      ) : null}
      <View style={{ position: "relative" }}>
        <TextInput
          {...props}
          secureTextEntry={isSecure}
          accessibilityLabel={props.accessibilityLabel ?? label}
          accessibilityHint={props.accessibilityHint ?? error ?? hint}
          accessibilityState={{ disabled: Boolean(props.editable === false) }}
          placeholderTextColor={colors.muted}
          onFocus={(event) => {
            setFocused(true);
            props.onFocus?.(event);
          }}
          onBlur={(event) => {
            setFocused(false);
            props.onBlur?.(event);
          }}
          style={[
            styles.field,
            {
              backgroundColor: colors.surface,
              borderColor: error ? colors.error : focused ? colors.primaryText : colors.border,
              borderWidth: focused || error ? 1.5 : 1,
              color: colors.foreground,
              opacity: props.editable === false ? 0.55 : 1,
              paddingRight: secureTextEntry ? 54 : 14,
            },
            props.multiline && { height: 110, textAlignVertical: "top", paddingTop: 12 },
            style,
          ]}
        />
        {secureTextEntry ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={revealed ? "Hide password" : "Show password"}
            onPress={() => setRevealed((value) => !value)}
            hitSlop={4}
            style={{ position: "absolute", right: 6, top: 0, bottom: 0, width: 44, alignItems: "center", justifyContent: "center" }}
          >
            <Feather name={revealed ? "eye-off" : "eye"} size={18} color={colors.muted} />
          </Pressable>
        ) : null}
      </View>
      {error ? (
        <Txt accessibilityLiveRegion="polite" variant="caption" color={colors.error}>
          {error}
        </Txt>
      ) : hint ? (
        <Txt variant="caption" color={colors.muted}>
          {hint}
        </Txt>
      ) : null}
    </View>
  );
}

export function SearchField({
  value,
  onChangeText,
  placeholder = "Search",
  onSubmit,
  autoFocus,
  style,
  accessibilityLabel,
  inputRef,
}: {
  value: string;
  onChangeText: (value: string) => void;
  placeholder?: string;
  onSubmit?: () => void;
  autoFocus?: boolean;
  style?: StyleProp<ViewStyle>;
  accessibilityLabel?: string;
  inputRef?: React.ComponentProps<typeof TextInput>["ref"];
}) {
  const colors = useColors();
  const [focused, setFocused] = useState(false);
  return (
    <View
      style={[
        styles.searchField,
        { backgroundColor: colors.surface, borderColor: focused ? colors.primaryText : colors.border, borderWidth: focused ? 1.5 : 1 },
        style,
      ]}
    >
      <Feather name="search" size={17} color={colors.muted} />
      <TextInput
        ref={inputRef}
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={colors.muted}
        accessibilityLabel={accessibilityLabel ?? placeholder}
        returnKeyType="search"
        onSubmitEditing={onSubmit}
        autoFocus={autoFocus}
        autoCapitalize="none"
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        style={[styles.searchInput, { color: colors.foreground, outlineStyle: "none" } as never]}
      />
      {value ? (
        <Pressable accessibilityRole="button" accessibilityLabel="Clear search" onPress={() => onChangeText("")} hitSlop={10}>
          <Feather name="x" size={16} color={colors.muted} />
        </Pressable>
      ) : null}
    </View>
  );
}

export function Divider({ style }: { style?: StyleProp<ViewStyle> }) {
  const colors = useColors();
  return <View style={[{ height: StyleSheet.hairlineWidth, backgroundColor: colors.border }, style]} />;
}

export function Stat({ label, value, color, hint }: { label: string; value: string | number; color?: string; hint?: string }) {
  const colors = useColors();
  return (
    <View style={{ flex: 1, minWidth: 80 }}>
      <Txt variant="h2" color={color ?? colors.foreground}>
        {value}
      </Txt>
      <Txt variant="label" color={colors.muted} style={{ marginTop: 2 }}>
        {label}
      </Txt>
      {hint ? (
        <Txt variant="caption" color={colors.muted} style={{ marginTop: 2 }}>
          {hint}
        </Txt>
      ) : null}
    </View>
  );
}

export function Segmented({
  options,
  value,
  onChange,
  style,
}: {
  options: { value: string; label: string }[];
  value: string;
  onChange: (value: string) => void;
  style?: StyleProp<ViewStyle>;
}) {
  const colors = useColors();
  const reduceMotion = useReducedMotion();
  const { focused, focusProps } = useFocusState();
  return (
    <View accessibilityRole="radiogroup" style={[{ flexDirection: "row", flexWrap: "wrap", borderRadius: RADIUS.pill, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface, padding: 3, alignSelf: "flex-start", maxWidth: "100%", gap: 2 }, style]}>
      {options.map((option) => {
        const active = option.value === value;
        return (
          <Pressable
            key={option.value}
            accessibilityRole="radio"
            accessibilityLabel={option.label}
            accessibilityState={{ selected: active }}
            onPress={() => onChange(option.value)}
            {...focusProps}
            style={({ pressed }) => [
              { minHeight: 44, paddingHorizontal: 14, paddingVertical: 6, borderRadius: RADIUS.pill, justifyContent: "center", alignItems: "center" },
              active && { backgroundColor: colors.foreground },
              pressed && !reduceMotion && styles.pressed,
            ]}
          >
            <Text style={[{ fontFamily: F.sansBold, fontSize: 12, lineHeight: 18 }, { color: active ? colors.background : colors.secondaryText }]} numberOfLines={1}>
              {option.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

export function Tabs({
  tabs,
  value,
  onChange,
  style,
}: {
  tabs: { value: string; label: string; count?: number }[];
  value: string;
  onChange: (value: string) => void;
  style?: StyleProp<ViewStyle>;
}) {
  const colors = useColors();
  const reduceMotion = useReducedMotion();
  const { focused, focusProps } = useFocusState();
  return (
    <View style={[styles.tabsRow, { borderBottomColor: colors.border }, style]}>
      {tabs.map((tab) => {
        const active = tab.value === value;
        return (
          <Pressable
            key={tab.value}
            accessibilityRole="tab"
            accessibilityLabel={tab.label}
            accessibilityState={{ selected: active }}
            onPress={() => onChange(tab.value)}
            {...focusProps}
            style={({ pressed }) => [
              styles.tab,
              active && { borderBottomColor: colors.primaryText },
              focused && { borderBottomColor: colors.primaryText },
              pressed && !reduceMotion && { opacity: 0.7 },
            ]}
          >
            <Text style={[styles.tabText, { color: active ? colors.primaryText : colors.secondaryText }]} numberOfLines={1}>
              {tab.label}
            </Text>
            {tab.count !== undefined ? (
              <View style={[styles.tabCount, { backgroundColor: active ? colors.accentSurface : colors.surfaceSecondary }]}>
                <Text style={{ fontFamily: F.monoMedium, fontSize: 10, lineHeight: 14, color: active ? colors.primaryText : colors.muted }}>{tab.count}</Text>
              </View>
            ) : null}
          </Pressable>
        );
      })}
    </View>
  );
}

export function ListRow({
  title,
  subtitle,
  meta,
  icon,
  leading,
  right,
  onPress,
  showChevron = true,
  selected,
  disabled,
  style,
  accessibilityLabel,
}: {
  title: string;
  subtitle?: string;
  meta?: string;
  icon?: keyof typeof Feather.glyphMap;
  leading?: React.ReactNode;
  right?: React.ReactNode;
  onPress?: () => void;
  showChevron?: boolean;
  selected?: boolean;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
  accessibilityLabel?: string;
}) {
  const colors = useColors();
  const reduceMotion = useReducedMotion();
  const { focused, focusProps } = useFocusState();
  const content = (
    <>
      {leading ??
        (icon ? (
          <View style={[styles.rowIcon, { backgroundColor: selected ? colors.primary : colors.surfaceSecondary }]}>
            <Feather name={icon} size={16} color={selected ? colors.onPrimary : colors.secondaryText} />
          </View>
        ) : null)}
      <View style={{ flex: 1, minWidth: 0 }}>
        <Txt variant="bodyBold" numberOfLines={1}>
          {title}
        </Txt>
        {subtitle ? (
          <Txt variant="caption" color={colors.muted} numberOfLines={2} style={{ marginTop: 2 }}>
            {subtitle}
          </Txt>
        ) : null}
        {meta ? (
          <Txt variant="monoSm" color={colors.muted} numberOfLines={1} style={{ marginTop: 4 }}>
            {meta}
          </Txt>
        ) : null}
      </View>
      {right}
      {onPress && showChevron ? <Feather name="chevron-right" size={16} color={colors.muted} /> : null}
    </>
  );
  const rowStyle = [
    styles.listRow,
    selected && { backgroundColor: colors.accentSurface },
    focused && { borderColor: colors.primaryText, borderWidth: 1.5 },
    disabled && { opacity: 0.45 },
    style,
  ];
  if (!onPress) return <View style={rowStyle}>{content}</View>;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? title}
      accessibilityState={{ selected: Boolean(selected), disabled: Boolean(disabled) }}
      onPress={onPress}
      disabled={disabled}
      {...focusProps}
      style={({ pressed }) => [rowStyle, pressed && !disabled && { backgroundColor: colors.hover }, pressed && !disabled && !reduceMotion && styles.pressed]}
    >
      {content}
    </Pressable>
  );
}

export function Pagination({ page, pages, onChange }: { page: number; pages: number; onChange: (page: number) => void }) {
  const colors = useColors();
  if (pages <= 1) return null;
  return (
    <View style={styles.pagination} accessibilityRole="toolbar" accessibilityLabel="Pagination">
      <Button title="Previous" variant="outline" small icon="chevron-left" disabled={page <= 1} onPress={() => onChange(Math.max(1, page - 1))} />
      <Txt variant="monoSm" color={colors.secondaryText} accessibilityLabel={`Page ${page} of ${pages}`}>
        {page} / {pages}
      </Txt>
      <Button title="Next" variant="outline" small iconRight="chevron-right" disabled={page >= pages} onPress={() => onChange(Math.min(pages, page + 1))} />
    </View>
  );
}

export function Dialog({
  visible,
  title,
  children,
  onClose,
  footer,
}: {
  visible: boolean;
  title: string;
  children?: React.ReactNode;
  onClose: () => void;
  footer?: React.ReactNode;
}) {
  const colors = useColors();
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={[styles.overlay, { backgroundColor: colors.codeBackground }]}>
        <Pressable accessibilityLabel="Close dialog" style={StyleSheet.absoluteFill} onPress={onClose} />
        <View accessibilityViewIsModal style={[styles.dialog, { backgroundColor: colors.surface, borderColor: colors.border }]}>
          <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
            <Txt variant="h4" style={{ flex: 1 }}>
              {title}
            </Txt>
            <IconButton icon="x" accessibilityLabel="Close" tone="ghost" size={36} onPress={onClose} />
          </View>
          {children ? <View style={{ marginTop: 12 }}>{children}</View> : null}
          {footer ? <View style={{ flexDirection: "row", justifyContent: "flex-end", gap: 8, marginTop: 20 }}>{footer}</View> : null}
        </View>
      </View>
    </Modal>
  );
}

export function BottomSheet({
  visible,
  title,
  children,
  onClose,
}: {
  visible: boolean;
  title: string;
  children?: React.ReactNode;
  onClose: () => void;
}) {
  const colors = useColors();
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={[styles.overlayBottom, { backgroundColor: colors.codeBackground }]}>
        <Pressable accessibilityLabel="Close sheet" style={StyleSheet.absoluteFill} onPress={onClose} />
        <View accessibilityViewIsModal style={[styles.sheet, { backgroundColor: colors.surface, borderColor: colors.border }]}>
          <View style={styles.sheetHandle}>
            <View style={[styles.sheetHandleBar, { backgroundColor: colors.border }]} />
          </View>
          <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: SPACE.md, paddingBottom: SPACE.sm }}>
            <Txt variant="h4">{title}</Txt>
            <IconButton icon="x" accessibilityLabel="Close" tone="ghost" size={36} onPress={onClose} />
          </View>
          <ScrollView contentContainerStyle={{ paddingHorizontal: SPACE.md, paddingBottom: SPACE.xl }}>{children}</ScrollView>
        </View>
      </View>
    </Modal>
  );
}

export function Select({
  label,
  value,
  options,
  onChange,
  placeholder = "Select",
  hint,
  error,
}: {
  label?: string;
  value: string;
  options: { value: string; label: string }[];
  onChange: (value: string) => void;
  placeholder?: string;
  hint?: string;
  error?: string;
}) {
  const colors = useColors();
  const [open, setOpen] = useState(false);
  const current = options.find((option) => option.value === value);
  return (
    <View style={{ gap: 6 }}>
      {label ? (
        <Txt variant="label" color={colors.secondaryText}>
          {label}
        </Txt>
      ) : null}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label ?? placeholder}
        accessibilityValue={{ text: current?.label ?? placeholder }}
        onPress={() => setOpen(true)}
        style={({ pressed }) => [
          styles.selectTrigger,
          { backgroundColor: colors.surface, borderColor: error ? colors.error : colors.border },
          pressed && { borderColor: colors.primaryText },
        ]}
      >
        <Text style={{ ...TYPE.body, fontFamily: current ? F.sansMedium : F.sansRegular, color: current ? colors.foreground : colors.muted, flex: 1 }} numberOfLines={1}>
          {current?.label ?? placeholder}
        </Text>
        <Feather name="chevron-down" size={16} color={colors.muted} />
      </Pressable>
      {error ? (
        <Txt variant="caption" color={colors.error}>
          {error}
        </Txt>
      ) : hint ? (
        <Txt variant="caption" color={colors.muted}>
          {hint}
        </Txt>
      ) : null}
      <BottomSheet visible={open} title={label ?? placeholder} onClose={() => setOpen(false)}>
        <View style={{ gap: 4 }}>
          {options.map((option) => {
            const selected = option.value === value;
            return (
              <ListRow
                key={option.value}
                title={option.label}
                selected={selected}
                showChevron={false}
                right={selected ? <Feather name="check" size={16} color={colors.primaryText} /> : null}
                onPress={() => {
                  onChange(option.value);
                  setOpen(false);
                }}
                style={{ borderRadius: RADIUS.md }}
              />
            );
          })}
        </View>
      </BottomSheet>
    </View>
  );
}

export function Toast({ message, tone = "default", visible = true }: { message: string; tone?: BadgeTone; visible?: boolean }) {
  const colors = useColors();
  if (!visible) return null;
  const bg = tone === "danger" ? colors.errorSurface : tone === "success" ? colors.successSurface : colors.surface;
  const fg = tone === "danger" ? colors.error : tone === "success" ? colors.success : colors.foreground;
  return (
    <View
      accessibilityRole="alert"
      accessibilityLiveRegion="polite"
      style={[styles.toast, { backgroundColor: bg, borderColor: colors.border }]}
    >
      <Feather name={tone === "danger" ? "alert-circle" : tone === "success" ? "check-circle" : "info"} size={16} color={fg} />
      <Txt variant="body" color={fg} style={{ flex: 1 }}>
        {message}
      </Txt>
    </View>
  );
}

export function EmptyState({
  icon = "compass",
  title,
  body,
  action,
  onAction,
  level,
}: {
  icon?: keyof typeof Feather.glyphMap;
  title: string;
  body?: string;
  action?: string;
  onAction?: () => void;
  /** Set 1 when this state is the only heading on the page, for example a sign-in gate. */
  level?: 1 | 2 | 3;
}) {
  const colors = useColors();
  return (
    <View accessibilityRole="summary" style={styles.state}>
      <View style={[styles.stateIcon, { backgroundColor: colors.accentSurface }]}>
        <Feather name={icon} size={20} color={colors.primaryText} />
      </View>
      <Txt variant="h4" level={level} center>
        {title}
      </Txt>
      {body ? (
        <Txt variant="body" color={colors.muted} center style={{ marginTop: 6, maxWidth: 340 }}>
          {body}
        </Txt>
      ) : null}
      {action && onAction ? <Button title={action} onPress={onAction} variant="outline" small style={{ marginTop: 16 }} /> : null}
    </View>
  );
}

function safeDisplayMessage(message?: string): string {
  if (!message) return "Check your connection, then try again.";
  const lower = message.toLowerCase();
  const technical = ["sql", "drizzle", "postgres", "node_modules", "stack", "undefined", "null", "exception", "traceback", "typeerror", "/server/", "process.env"];
  if (technical.some((m) => lower.includes(m)) || message.length > 240) {
    return "Check your connection, then try again.";
  }
  return message;
}

export function ErrorView({ message, onRetry, title = "That didn't work", reference }: { message?: string; onRetry?: () => void; title?: string; reference?: string | null }) {
  const colors = useColors();
  return (
    <View accessibilityRole="alert" accessibilityLiveRegion="polite" style={styles.state}>
      <View style={[styles.stateIcon, { backgroundColor: colors.errorSurface }]}>
        <Feather name="alert-circle" size={20} color={colors.error} />
      </View>
      <Txt variant="h4" center>
        {title}
      </Txt>
      <Txt variant="body" color={colors.muted} center style={{ marginTop: 6, maxWidth: 340 }}>
        {safeDisplayMessage(message)}
      </Txt>
      {onRetry ? <Button title="Try again" onPress={onRetry} variant="outline" small icon="refresh-cw" style={{ marginTop: 16 }} /> : null}
      {reference ? (
        <Txt variant="monoSm" color={colors.muted} center selectable style={{ marginTop: 12, maxWidth: 340 }}>
          {reference}
        </Txt>
      ) : null}
    </View>
  );
}

export function LoadingView({ label = "Loading" }: { label?: string }) {
  const colors = useColors();
  return (
    <View accessibilityRole="progressbar" accessibilityLabel={label} accessibilityLiveRegion="polite" style={styles.state}>
      <ActivityIndicator color={colors.primaryText} />
      <Txt variant="caption" color={colors.muted} style={{ marginTop: 12 }}>
        {label}
      </Txt>
    </View>
  );
}

export function Skeleton({ height = 16, width = "100%", style }: { height?: number; width?: number | `${number}%`; style?: StyleProp<ViewStyle> }) {
  const colors = useColors();
  return <View accessibilityElementsHidden style={[{ height, width, backgroundColor: colors.surfaceSecondary, borderRadius: RADIUS.sm }, style]} />;
}



export type PageIntroProps = {
  eyebrow?: string;
  title: string;
  emphasis?: string;
  description?: string;
  meta?: string;
  actions?: React.ReactNode;
};

export function PageIntro({ eyebrow, title, emphasis, description, meta, actions }: PageIntroProps) {
  const colors = useColors();
  return (
    <View style={{ gap: SPACE.xs, marginBottom: SPACE.lg }}>
      {eyebrow ? (
        <Txt variant="label" color={colors.primaryText}>
          {eyebrow}
        </Txt>
      ) : null}
      <Txt variant="display" level={1}>
        {title}
        {emphasis ? <Text style={{ color: colors.accent }}> {emphasis}</Text> : null}
      </Txt>
      {description ? (
        <Txt variant="body" color={colors.secondaryText} style={{ maxWidth: 560 }}>
          {description}
        </Txt>
      ) : null}
      {meta ? (
        <Txt variant="monoSm" color={colors.muted} style={{ marginTop: 2 }}>
          {meta}
        </Txt>
      ) : null}
      {actions ? (
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: SPACE.sm, marginTop: SPACE.sm }}>
          {actions}
        </View>
      ) : null}
    </View>
  );
}

export type SectionHeadingProps = {
  eyebrow?: string;
  title: string;
  meta?: string;
  action?: string;
  onAction?: () => void;
  style?: StyleProp<ViewStyle>;
};

export function SectionHeading({ eyebrow, title, meta, action, onAction, style }: SectionHeadingProps) {
  const colors = useColors();
  const reduceMotion = useReducedMotion();
  return (
    <View style={[styles.sectionHeader, style]}>
      <View style={{ flex: 1, minWidth: 0 }}>
        {eyebrow ? (
          <View style={{ flexDirection: "row", alignItems: "center", gap: 6, marginBottom: 4 }}>
            <View style={{ width: 12, height: 1, backgroundColor: colors.primaryText }} />
            <Txt variant="label" color={colors.primaryText}>
              {eyebrow}
            </Txt>
          </View>
        ) : null}
        <Txt variant={eyebrow ? "heading" : "h4"}>{title}</Txt>
        {meta ? (
          <Txt variant="monoSm" color={colors.muted} style={{ marginTop: 2 }}>
            {meta}
          </Txt>
        ) : null}
      </View>
      {action && onAction ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={action}
          onPress={onAction}
          hitSlop={4}
          style={({ pressed }) => [styles.sectionAction, pressed && !reduceMotion && styles.pressed]}
        >
          <Txt variant="caption" color={colors.primaryText} style={{ fontFamily: F.sansBold }}>
            {action}
          </Txt>
          <Feather name="arrow-right" size={14} color={colors.primaryText} />
        </Pressable>
      ) : null}
    </View>
  );
}

export type LevelPillProps = {
  level: string;
  style?: StyleProp<ViewStyle>;
};

const LEVEL_TONE: Record<string, { bg: string; fg: string }> = {
  easy: { bg: "primary", fg: "onPrimary" },
  beginner: { bg: "primary", fg: "onPrimary" },
  medium: { bg: "accent", fg: "onAccent" },
  intermediate: { bg: "accent", fg: "onAccent" },
  hard: { bg: "foreground", fg: "background" },
  advanced: { bg: "foreground", fg: "background" },
};

export function LevelPill({ level, style }: LevelPillProps) {
  const colors = useColors();
  const key = (level || "").toLowerCase();
  const tone = LEVEL_TONE[key] ?? { bg: "surfaceSecondary", fg: "secondaryText" };
  const bg = (colors as any)[tone.bg] ?? colors.surfaceSecondary;
  const fg = (colors as any)[tone.fg] ?? colors.foreground;
  return (
    <View style={[styles.badge, { backgroundColor: bg }, style]}>
      <Text style={[styles.badgeText, { color: fg }]}>{level}</Text>
    </View>
  );
}

export function Pill({ label, tone = "default", style }: { label: string; tone?: BadgeTone; style?: StyleProp<ViewStyle> }) {
  return <Badge label={label} tone={tone} style={style} />;
}

export type FilterChipProps = {
  label: string;
  active?: boolean;
  count?: number;
  onPress?: () => void;
  style?: StyleProp<ViewStyle>;
};

export function FilterChip({ label, active, count, onPress, style }: FilterChipProps) {
  const colors = useColors();
  const reduceMotion = useReducedMotion();
  const { focused, focusProps } = useFocusState();
  const chipStyle = [
    styles.chip,
    {
      backgroundColor: active ? colors.foreground : colors.surface,
      borderColor: active || focused ? colors.foreground : colors.border,
      borderWidth: active || focused ? 1.5 : 1,
    },
    style,
  ];
  const textStyle = [styles.chipText, { color: active ? colors.background : colors.secondaryText }];
  const content = (
    <>
      <Text style={textStyle}>{label}</Text>
      {typeof count === "number" ? (
        <View style={{ marginLeft: 6, paddingHorizontal: 6, paddingVertical: 1, borderRadius: RADIUS.sm, backgroundColor: active ? colors.accent : colors.surfaceSecondary }}>
          <Text style={{ fontFamily: F.monoMedium, fontSize: 10, lineHeight: 14, color: active ? colors.onAccent : colors.muted }}>{count}</Text>
        </View>
      ) : null}
    </>
  );
  if (!onPress) {
    return <View style={chipStyle}>{content}</View>;
  }
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected: Boolean(active) }}
      onPress={onPress}
      {...focusProps}
      style={({ pressed }) => [chipStyle, pressed && !reduceMotion && styles.pressed]}
    >
      {content}
    </Pressable>
  );
}


const styles = StyleSheet.create({
  screen: { flex: 1, width: "100%" },
  backBar: { flexDirection: "row", alignItems: "center", paddingHorizontal: SPACE.sm, paddingTop: SPACE.xs, paddingBottom: SPACE.xs, gap: 4, minHeight: 52 },
  brandHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: SPACE.xs, paddingHorizontal: SPACE.md, paddingTop: SPACE.xs, paddingBottom: SPACE.xs, minHeight: 60 },
  footer: { marginTop: 32, paddingTop: 16, paddingBottom: 88, borderTopWidth: 1, flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: SPACE.sm },
  footerText: { fontFamily: F.serif, fontSize: 14, fontStyle: "italic" },
  footerLinks: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: SPACE.md },
  footerLink: { fontFamily: F.sansRegular, fontSize: 12 },
  iconButton: { alignItems: "center", justifyContent: "center" },
  assistantButton: { width: 44, height: 44, borderRadius: 22, borderWidth: 1, alignItems: "center", justifyContent: "center" },
  button: { minHeight: 44, borderRadius: RADIUS.md, paddingHorizontal: SPACE.md, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8 },
  buttonSmall: { minHeight: 44, paddingHorizontal: SPACE.sm, borderRadius: RADIUS.sm },
  buttonText: { fontFamily: F.sansBold, fontSize: 14, lineHeight: 20 },
  card: { borderRadius: RADIUS.lg, overflow: "hidden" as const },
  badge: { flexDirection: "row", alignItems: "center", gap: 5, borderRadius: RADIUS.sm, paddingHorizontal: 8, paddingVertical: 3, alignSelf: "flex-start" },
  badgeText: { fontFamily: F.sansBold, fontSize: 10, lineHeight: 14, letterSpacing: 0.6, textTransform: "uppercase" },
  chip: { minHeight: 44, paddingHorizontal: SPACE.sm, paddingVertical: 6, borderRadius: RADIUS.pill, justifyContent: "center", flexShrink: 0 },
  chipText: { fontFamily: F.sansMedium, fontSize: 12, lineHeight: 18 },
  sectionHeader: { flexDirection: "row", alignItems: "flex-end", justifyContent: "space-between", marginBottom: SPACE.sm, marginTop: SPACE.lg, gap: SPACE.sm, flexWrap: "wrap" },
  sectionAction: { minHeight: 44, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 4, paddingHorizontal: 4 },
  field: { borderRadius: RADIUS.md, paddingHorizontal: 14, paddingVertical: 10, fontFamily: F.sansRegular, fontSize: 14, lineHeight: 22, minHeight: 44 },
  selectTrigger: { flexDirection: "row", alignItems: "center", gap: 8, borderWidth: 1, borderRadius: RADIUS.md, paddingHorizontal: 14, minHeight: 44 },
  searchField: { flexDirection: "row", alignItems: "center", gap: 8, borderRadius: RADIUS.md, paddingHorizontal: 12, height: 44 },
  searchInput: { flex: 1, fontFamily: F.sansRegular, fontSize: 14, lineHeight: 22, paddingVertical: 0, minHeight: 40 },
  segmented: { flexDirection: "row", flexWrap: "wrap", borderRadius: RADIUS.md, borderWidth: 1, padding: 3, alignSelf: "flex-start", maxWidth: "100%", gap: 2 },
  segment: { minHeight: 44, paddingHorizontal: 12, paddingVertical: 6, borderRadius: RADIUS.sm, justifyContent: "center", alignItems: "center" },
  segmentText: { fontFamily: F.sansBold, fontSize: 12, lineHeight: 18 },
  tabsRow: { flexDirection: "row", flexWrap: "wrap", columnGap: SPACE.md, rowGap: 0, borderBottomWidth: 1 },
  tab: { minHeight: 44, flexDirection: "row", alignItems: "center", gap: 6, paddingBottom: 8, paddingTop: 4, borderBottomWidth: 2, borderBottomColor: "transparent" },
  tabText: { fontFamily: F.sansBold, fontSize: 13, lineHeight: 20 },
  tabCount: { borderRadius: RADIUS.sm, paddingHorizontal: 5, paddingVertical: 1 },
  listRow: { flexDirection: "row", alignItems: "center", gap: SPACE.sm, paddingHorizontal: SPACE.md, paddingVertical: 12, minHeight: 56, borderRadius: RADIUS.md },
  rowIcon: { width: 44, height: 44, borderRadius: RADIUS.md, alignItems: "center", justifyContent: "center" },
  pagination: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: SPACE.md, marginTop: SPACE.lg },
  overlay: { flex: 1, alignItems: "center", justifyContent: "center", padding: SPACE.md, opacity: 0.99 },
  dialog: { width: "100%", maxWidth: 440, borderRadius: RADIUS.xl, borderWidth: 1, padding: SPACE.lg },
  overlayBottom: { flex: 1, justifyContent: "flex-end" },
  sheet: { width: "100%", maxWidth: 640, alignSelf: "center", borderTopLeftRadius: RADIUS.xl, borderTopRightRadius: RADIUS.xl, borderWidth: 1, maxHeight: "78%" },
  sheetHandle: { alignItems: "center", paddingTop: 10, paddingBottom: 8 },
  sheetHandleBar: { width: 36, height: 4, borderRadius: 2 },
  state: { alignItems: "center", justifyContent: "center", padding: SPACE.xl, gap: 4 },
  stateIcon: { width: 44, height: 44, borderRadius: 12, alignItems: "center", justifyContent: "center", marginBottom: 10 },
  toast: { flexDirection: "row", alignItems: "center", gap: 8, borderRadius: RADIUS.md, borderWidth: 1, paddingHorizontal: SPACE.md, paddingVertical: SPACE.sm },
  pressed: { opacity: 0.86, transform: [{ scale: 0.985 }] },
});
