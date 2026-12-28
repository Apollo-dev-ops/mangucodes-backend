import { Feather } from "@expo/vector-icons";
import { CopilotIcon } from "@/components/copilot-icon";
import { usePathname, useRouter } from "expo-router";
import React, { useEffect, useState } from "react";
import {
  ActivityIndicator,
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
  TextProps,
  TextStyle,
  View,
  ViewStyle,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { avatarFor, F, RADIUS, SPACE, TYPE } from "@/constants/design";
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
  const maxWidth = typeof contentMaxWidth === "number" ? contentMaxWidth : 1280;
  const pathname = usePathname();
  const title = screenTitle(pathname);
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
        <View style={{ flex: 1, width: "100%", maxWidth: isDesktop ? Math.min(maxWidth, 1180) : maxWidth, alignSelf: "center" }}>
          {children}
        </View>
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
      <CopilotIcon size={17} color={colors.primary} />
    </Pressable>
  );
}

export function BackBar({ right, onBack, transparent }: { right?: React.ReactNode; onBack?: () => void; transparent?: boolean }) {
  const router = useRouter();
  return (
    <View style={[styles.backBar, transparent && { backgroundColor: "transparent" }]}>
      <IconButton
        icon="arrow-left"
        accessibilityLabel="Go back"
        onPress={onBack ?? (() => (router.canGoBack() ? router.back() : router.replace("/(tabs)")))}
      />
      <View style={{ flex: 1 }} />
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>{right}<AssistantButton /></View>
    </View>
  );
}

/** Soft tile colours for the header shortcuts, so each button reads as its own chip. */
const NAV_TINTS = ["tealSurface", "warningSurface", "successSurface", "errorSurface", "surfaceSecondary", "accentSurface"] as const;

export function BrandHeader({ right }: { right?: React.ReactNode }) {
  const colors = useColors();
  const router = useRouter();
  const pathname = usePathname();
  const { isMobile } = useResponsive();
  const { user } = useAuth();
  const authed = Boolean(user);
  const dashboard = trpc.home.dashboard.useQuery(undefined, { enabled: authed });
  const unread = dashboard.data?.unread ?? 0;
  const firstName = (dashboard.data?.profile?.displayName ?? user?.name ?? "friend").split(" ")[0];
  const avatar = dashboard.data?.profile?.avatar;
  const [menuPath, setMenuPath] = useState<string | null>(null);
  const menuOpen = isMobile && menuPath === pathname;

  // A screen may pass one button or a fragment of buttons. Flatten it, then put
  // each button on its own colour tile like the account and Copilot buttons.
  const headerItems = React.Children.toArray(right).flatMap((child) => {
    if (React.isValidElement(child) && child.type === React.Fragment) {
      return React.Children.toArray((child.props as { children?: React.ReactNode }).children);
    }
    return [child];
  });

  // Standard right-hand contents, identical on every page (home baseline).
  const standardItems: React.ReactNode[] = [
    <IconButton key="search" icon="search" accessibilityLabel="Search" tone="ghost" onPress={() => router.push("/search")} />,
    <IconButton key="messages" icon="message-square" accessibilityLabel="Messages" tone="ghost" onPress={() => router.push("/messages")} />,
    <View key="notifications">
      <IconButton icon="bell" accessibilityLabel={unread > 0 ? `Notifications, ${unread} unread` : "Notifications"} tone="ghost" onPress={() => router.push("/notifications")} />
      {unread > 0 ? (
        <View style={{ position: "absolute", top: 6, right: 6, minWidth: 14, height: 14, borderRadius: 7, backgroundColor: colors.primary, alignItems: "center", justifyContent: "center", paddingHorizontal: 3, borderWidth: 1.5, borderColor: colors.surface }}>
          <Txt style={{ fontFamily: F.sansBold, fontSize: 8, lineHeight: 10, color: colors.onPrimary }}>{unread > 9 ? "9+" : unread}</Txt>
        </View>
      ) : null}
    </View>,
  ];

  const avatarItem = (
    <Pressable
      key="account"
      accessibilityRole="button"
      accessibilityLabel={authed ? "Open profile" : "Sign in"}
      onPress={() => router.push(authed ? "/(tabs)/me" : "/welcome")}
      style={{ marginLeft: 4 }}
    >
      <Avatar avatar={avatar} name={firstName} size={36} />
    </Pressable>
  );

  const items = [...headerItems, ...standardItems, avatarItem];

  const tintedItems = items.map((item, index) => (
    <View key={index} style={{ borderRadius: 22, backgroundColor: colors[NAV_TINTS[index % NAV_TINTS.length]] }}>
      {React.isValidElement(item)
        ? React.cloneElement(item as React.ReactElement<{ style?: StyleProp<ViewStyle> }>, {
            style: { backgroundColor: "transparent", borderWidth: 0 },
          })
        : item}
    </View>
  ));

  useEffect(() => {
    if (!menuOpen || Platform.OS !== "web") return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMenuPath(null);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [menuOpen]);

  return (
    <View style={[styles.brandHeader, { zIndex: 20 }]}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
        <BrandMark size={26} />
        <Txt variant="label" color={colors.foreground} style={{ fontFamily: F.display, fontSize: 13, lineHeight: 18, letterSpacing: 1.2 }}>
          MANGUCODES
        </Txt>
      </View>
      {isMobile ? (
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          <IconButton
            icon={menuOpen ? "x" : "menu"}
            accessibilityLabel={menuOpen ? "Close navigation menu" : "Open navigation menu"}
            tone="ghost"
            onPress={() => setMenuPath(menuOpen ? null : pathname)}
            style={{ zIndex: 3 }}
          />
          {menuOpen ? (
            <>
              <Pressable accessibilityLabel="Close navigation menu" style={styles.navBackdrop} onPress={() => setMenuPath(null)} />
              <View accessibilityLabel="Navigation menu" style={[styles.navMenu, { backgroundColor: colors.surface, borderColor: colors.border }]}>
                {tintedItems}
                <AssistantButton />
              </View>
            </>
          ) : null}
        </View>
      ) : (
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>{tintedItems}<AssistantButton /></View>
      )}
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

type ButtonVariant = "primary" | "secondary" | "tertiary" | "outline" | "ghost" | "destructive" | "lime" | "cobalt";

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
  const primary = variant === "primary" || variant === "lime" || variant === "cobalt";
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
      : colors.primary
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
  const fg = tone === "danger" ? colors.error : tone === "accent" || selected ? colors.primary : colors.foreground;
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
        { width: size, height: size, borderRadius: size / 2, backgroundColor: bg, borderColor: focused ? colors.primary : tone === "ghost" ? "transparent" : colors.border, borderWidth: focused ? 2 : tone === "ghost" ? 0 : 1 },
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
  tone?: "paper" | "cream" | "ink" | "lime" | "cobalt" | "glass" | "none" | "subtle";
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
          : tone === "lime" || tone === "cobalt"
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

export function Avatar({ avatar, size = 40, name, style }: { avatar?: string | null; size?: number; name?: string; style?: StyleProp<ViewStyle> }) {
  const colors = useColors();
  const spec = avatarFor(avatar);
  const content = avatar ? spec.emoji : (name?.slice(0, 1).toUpperCase() ?? "?");
  return (
    <View
      accessibilityElementsHidden
      style={[
        { width: size, height: size, borderRadius: size / 2, backgroundColor: spec.bg, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: colors.border },
        style,
      ]}
    >
      <Text style={{ fontSize: size * 0.46, lineHeight: size * 0.62 }}>{content}</Text>
    </View>
  );
}

export type BadgeTone = "default" | "accent" | "success" | "warning" | "danger" | "info";

export function Badge({ label, tone = "default", dot, style }: { label: string; tone?: BadgeTone; dot?: boolean; style?: StyleProp<ViewStyle> }) {
  const colors = useColors();
  const tones: Record<BadgeTone, { bg: string; fg: string; dot: string }> = {
    default: { bg: colors.surfaceSecondary, fg: colors.secondaryText, dot: colors.muted },
    accent: { bg: colors.accentSurface, fg: colors.primary, dot: colors.primary },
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
  tone?: "default" | "lime" | "cobalt" | "danger" | "success" | "warning";
  style?: StyleProp<ViewStyle>;
}) {
  const colors = useColors();
  const reduceMotion = useReducedMotion();
  const { focused, focusProps } = useFocusState();
  const tones = {
    default: { bg: colors.surface, fg: colors.secondaryText },
    lime: { bg: colors.accentSurface, fg: colors.primary },
    cobalt: { bg: colors.accentSurface, fg: colors.primary },
    danger: { bg: colors.errorSurface, fg: colors.error },
    success: { bg: colors.successSurface, fg: colors.success },
    warning: { bg: colors.warningSurface, fg: colors.warning },
  }[tone];
  const chipStyle = [
    styles.chip,
    {
      backgroundColor: active ? colors.accentSurface : tones.bg,
      borderColor: active || focused ? colors.primary : colors.border,
      borderWidth: active || focused ? 1.5 : 1,
    },
    style,
  ];
  const textStyle = [styles.chipText, { color: active ? colors.primary : tones.fg }];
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

export function ProgressBar({ value, color, height = 6, track }: { value: number; color?: string; height?: number; track?: string }) {
  const colors = useColors();
  const safeValue = Math.max(0, Math.min(100, value));
  return (
    <View
      accessible
      accessibilityRole="progressbar"
      accessibilityValue={{ min: 0, max: 100, now: Math.round(safeValue) }}
      accessibilityLabel="Progress"
      style={{ height, backgroundColor: track ?? colors.surfaceSecondary, borderRadius: height / 2, overflow: "hidden" }}
    >
      <View style={{ height, width: `${safeValue}%`, backgroundColor: color ?? colors.primary, borderRadius: height / 2 }} />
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
          <Txt variant="label" color={colors.primary} style={{ marginBottom: 4 }}>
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
          <Txt variant="caption" color={colors.primary} style={{ fontFamily: F.sansBold }}>
            {action}
          </Txt>
          <Feather name="arrow-right" size={14} color={colors.primary} />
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
              borderColor: error ? colors.error : focused ? colors.primary : colors.border,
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
        { backgroundColor: colors.surface, borderColor: focused ? colors.primary : colors.border, borderWidth: focused ? 1.5 : 1 },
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
    <View accessibilityRole="radiogroup" style={[styles.segmented, { backgroundColor: colors.surfaceSecondary, borderColor: colors.border }, style]}>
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
              styles.segment,
              active && { backgroundColor: colors.primary },
              focused && !active && { borderColor: colors.primary, borderWidth: 1 },
              pressed && !reduceMotion && styles.pressed,
            ]}
          >
            <Text style={[styles.segmentText, { color: active ? colors.onPrimary : colors.secondaryText }]} numberOfLines={1}>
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
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={[styles.tabsRow, { borderBottomColor: colors.border }, style as never]}
    >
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
              active && { borderBottomColor: colors.primary },
              focused && { borderBottomColor: colors.primary },
              pressed && !reduceMotion && { opacity: 0.7 },
            ]}
          >
            <Text style={[styles.tabText, { color: active ? colors.primary : colors.secondaryText }]} numberOfLines={1}>
              {tab.label}
            </Text>
            {tab.count !== undefined ? (
              <View style={[styles.tabCount, { backgroundColor: active ? colors.accentSurface : colors.surfaceSecondary }]}>
                <Text style={{ fontFamily: F.monoMedium, fontSize: 10, lineHeight: 14, color: active ? colors.primary : colors.muted }}>{tab.count}</Text>
              </View>
            ) : null}
          </Pressable>
        );
      })}
    </ScrollView>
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
    focused && { borderColor: colors.primary, borderWidth: 1.5 },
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
          pressed && { borderColor: colors.primary },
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
                right={selected ? <Feather name="check" size={16} color={colors.primary} /> : null}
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
        <Feather name={icon} size={20} color={colors.primary} />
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
      <ActivityIndicator color={colors.primary} />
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



const styles = StyleSheet.create({
  screen: { flex: 1, width: "100%" },
  backBar: { flexDirection: "row", alignItems: "center", paddingHorizontal: SPACE.md, paddingTop: SPACE.xs, paddingBottom: SPACE.xs, gap: SPACE.xs, minHeight: 52 },
  brandHeader: { position: "relative", flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: SPACE.md, paddingTop: SPACE.xs, paddingBottom: SPACE.xs, minHeight: 56 },
  navBackdrop: { position: "absolute", top: -100, left: -2000, right: -2000, bottom: -2000, zIndex: 1 },
  navMenu: { position: "absolute", top: 52, right: 0, zIndex: 2, width: 260, flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 4, padding: 8, borderWidth: 1, borderRadius: RADIUS.lg, elevation: 6 },
  iconButton: { alignItems: "center", justifyContent: "center" },
  assistantButton: { width: 44, height: 44, borderRadius: 22, borderWidth: 1, alignItems: "center", justifyContent: "center" },
  button: { minHeight: 44, borderRadius: RADIUS.md, paddingHorizontal: SPACE.md, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8 },
  buttonSmall: { minHeight: 44, paddingHorizontal: SPACE.sm, borderRadius: RADIUS.sm },
  buttonText: { fontFamily: F.sansBold, fontSize: 14, lineHeight: 20 },
  card: { borderRadius: RADIUS.lg, overflow: "hidden" as const },
  badge: { flexDirection: "row", alignItems: "center", gap: 5, borderRadius: RADIUS.sm, paddingHorizontal: 8, paddingVertical: 3, alignSelf: "flex-start" },
  badgeText: { fontFamily: F.sansBold, fontSize: 10, lineHeight: 14, letterSpacing: 0.6, textTransform: "uppercase" },
  chip: { minHeight: 44, paddingHorizontal: SPACE.sm, paddingVertical: 6, borderRadius: RADIUS.pill, justifyContent: "center" },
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
  tabsRow: { flexDirection: "row", gap: SPACE.md, borderBottomWidth: 1 },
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
