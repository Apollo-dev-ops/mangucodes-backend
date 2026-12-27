import { Feather } from "@expo/vector-icons";
import { getUserMessage } from "@/lib/userError";
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as DocumentPicker from "expo-document-picker";
import { useRouter } from "expo-router";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  TextInput,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { CopilotIcon } from "@/components/copilot-icon";
import { BackBar, Button, Dialog, EmptyState, IconButton, Screen, Txt } from "@/components/kit";
import { Markdown } from "@/components/markdown";
import { MikoActivityPanel, storedActivityEvents } from "@/components/miko-activity";
import { F, RADIUS } from "@/constants/design";
import { useAuth } from "@/hooks/use-auth";
import { useDesignColors } from "@/hooks/use-design-colors";
import { useReducedMotion } from "@/hooks/use-reduced-motion";
import { useResponsive } from "@/hooks/use-responsive";
import { copyText } from "@/lib/clipboard";
import {
  streamMiko,
  type MikoActivityEvent,
  type MikoDoneEvent,
  type MikoStreamMode,
  type MikoStoredMessage,
} from "@/lib/miko-stream";
import { trpc } from "@/lib/trpc";

type ConversationRow = {
  id: number;
  title: string;
  pinned: boolean;
  lastMessageAt: Date | string;
  messageCount: number;
  preview: string | null;
};

type MessageRow = {
  id: number;
  role: "user" | "assistant";
  content: string;
  model: string | null;
  activity: string[] | null;
  error: string | null;
  createdAt: Date | string;
};

type SelectedFile = {
  id: number;
  fileName: string;
  contentType: string;
  byteSize: number;
  status: string;
};

const PENDING_ACTIVITY_ID = "local-start";

const FILE_TYPE_HINT =
  "PDF, Word, Excel, CSV, text, markdown, JSON, ZIP or an image.";

const SIDEBAR_KEY = "miko:sidebarCollapsed:v1";
const CONVERSATION_COLUMN = 768;
const COMPOSER_MAX_WIDTH = CONVERSATION_COLUMN;
const INPUT_MIN_HEIGHT = 44;
const INPUT_MAX_HEIGHT = 200;
/** A pasted block longer than this becomes one removable "Pasted text" chip. */
const PASTE_INLINE_LIMIT = 1000;
const PASTE_LINE_LIMIT = 10;
/** The server accepts a message of this many characters. */
const MESSAGE_MAX_CHARS = 4000;

type PastedBlock = { id: number; text: string };

/** True on a phone or tablet, where the on-screen keyboard should make a new line. */
function touchFirst(): boolean {
  if (Platform.OS !== "web") return true;
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return false;
  return !window.matchMedia("(pointer: fine)").matches;
}

/** A paste of this size is easier to send as a chip than as lines in the box. */
function pasteIsLong(text: string): boolean {
  if (text.trim().length === 0) return false;
  return text.length > PASTE_INLINE_LIMIT || text.split(/\r?\n/).length > PASTE_LINE_LIMIT;
}

function groupLabel(value: Date | string): string {
  const date = new Date(value);
  const today = new Date();
  const startOfToday = new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime();
  const time = date.getTime();
  if (time >= startOfToday) return "Today";
  if (time >= startOfToday - 86_400_000) return "Yesterday";
  if (time >= startOfToday - 7 * 86_400_000) return "Previous 7 days";
  return "Earlier";
}

function timeLabel(value: Date | string): string {
  return new Date(value).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });
}

/** A stable type when the picker does not report one. */
function guessContentType(fileName: string, reported: string): string {
  if (reported && reported !== "application/octet-stream") return reported;
  const ext = fileName.toLowerCase().split(".").pop() ?? "";
  const map: Record<string, string> = {
    pdf: "application/pdf",
    txt: "text/plain",
    md: "text/markdown",
    markdown: "text/markdown",
    json: "application/json",
    csv: "text/csv",
    docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    doc: "application/msword",
    xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    xls: "application/vnd.ms-excel",
    png: "image/png",
    jpg: "image/jpeg",
    jpeg: "image/jpeg",
    webp: "image/webp",
    gif: "image/gif",
    zip: "application/zip",
  };
  return map[ext] ?? "application/octet-stream";
}

async function readBase64(uri: string): Promise<string> {
  const response = await fetch(uri);
  const blob = await response.blob();
  return await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = reader.result as string;
      resolve(result.split(",")[1] ?? "");
    };
    reader.onerror = () => reject(new Error("The file could not be read."));
    reader.readAsDataURL(blob);
  });
}

export default function MikoScreen() {
  const C = useDesignColors();
  const responsive = useResponsive();
  const router = useRouter();
  const { user } = useAuth();
  const reduceMotion = useReducedMotion();
  const insets = useSafeAreaInsets();

  const [activeId, setActiveId] = useState<number | null>(null);
  const [search, setSearch] = useState("");
  const [input, setInput] = useState("");
  const [inputHeight, setInputHeight] = useState(24);
  const [focused, setFocused] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [renaming, setRenaming] = useState<ConversationRow | null>(null);
  const [renameText, setRenameText] = useState("");
  const [deleting, setDeleting] = useState<ConversationRow | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const [feedback, setFeedback] = useState<Record<number, "helpful" | "unhelpful">>({});
  const [olderMessages, setOlderMessages] = useState<MessageRow[]>([]);
  const [olderHasMore, setOlderHasMore] = useState<boolean | null>(null);
  const [loadingEarlier, setLoadingEarlier] = useState(false);
  const [editing, setEditing] = useState<{ id: number; content: string } | null>(null);
  const [files, setFiles] = useState<SelectedFile[]>([]);
  const [pasted, setPasted] = useState<PastedBlock[]>([]);
  const [uploading, setUploading] = useState(0);
  const [fileError, setFileError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [streamText, setStreamText] = useState("");
  const [streamEvents, setStreamEvents] = useState<MikoActivityEvent[]>([]);
  const [streamError, setStreamError] = useState<string | null>(null);
  const [pendingUser, setPendingUser] = useState<string | null>(null);
  const [pendingUserId, setPendingUserId] = useState<number | null>(null);
  const [settledId, setSettledId] = useState<number | null>(null);
  const [uploadingFiles, setUploadingFiles] = useState<string[]>([]);
  const [selectedModel, setSelectedModel] = useState<string | undefined>(undefined);
  const [modelDialog, setModelDialog] = useState(false);
  const [memoryDialog, setMemoryDialog] = useState(false);
  const [memoryText, setMemoryText] = useState("");

  const scrollRef = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const inputRef = useRef<React.ComponentRef<typeof TextInput>>(null);
  const pasteSeq = useRef(0);
  const controllerRef = useRef<AbortController | null>(null);
  const conversationRef = useRef<number | null>(null);
  const pendingTextRef = useRef<string | null>(null);
  const idempotencyKeyRef = useRef<string | null>(null);
  const idempotencyMessageRef = useRef<string | null>(null);
  const deltaTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const deltaValue = useRef("");

  const utils = trpc.useUtils();
  const listQuery = trpc.miko.conversations.list.useQuery(
    { search: search.trim() || undefined },
    { enabled: Boolean(user) },
  );
  const conversationQuery = trpc.miko.conversations.get.useQuery(
    { id: activeId ?? 0, limit: 60 },
    { enabled: Boolean(user) && activeId !== null },
  );
  const usageQuery = trpc.miko.usage.useQuery(undefined, { enabled: Boolean(user) });
  const modelsQuery = trpc.miko.models.useQuery(undefined, { enabled: Boolean(user) });
  const memoryQuery = trpc.miko.memory.list.useQuery(undefined, { enabled: Boolean(user) });
  const filesQuery = trpc.attachments.list.useQuery(
    { targetType: "miko", targetId: activeId ?? 0 },
    { enabled: Boolean(user) && activeId !== null },
  );
  const attachmentsConfig = trpc.attachments.config.useQuery();
  const uploadFile = trpc.attachments.upload.useMutation();
  const submitFeedback = trpc.aiFeedback.submit.useMutation();
  const addMemory = trpc.miko.memory.add.useMutation({
    onSuccess: () => {
      setMemoryText("");
      void utils.miko.memory.list.invalidate();
    },
  });
  const removeMemory = trpc.miko.memory.remove.useMutation({
    onSuccess: () => void utils.miko.memory.list.invalidate(),
  });
  const clearMemory = trpc.miko.memory.clear.useMutation({
    onSuccess: () => void utils.miko.memory.list.invalidate(),
  });
  const setMemoryEnabled = trpc.miko.memory.setEnabled.useMutation({
    onSuccess: () => void utils.miko.memory.list.invalidate(),
  });
  const rename = trpc.miko.conversations.rename.useMutation({
    onSuccess: () => {
      setRenaming(null);
      void utils.miko.conversations.list.invalidate();
      if (activeId) void utils.miko.conversations.get.invalidate({ id: activeId });
    },
  });
  const pin = trpc.miko.conversations.pin.useMutation({
    onSuccess: () => void utils.miko.conversations.list.invalidate(),
  });
  const remove = trpc.miko.conversations.remove.useMutation({
    onSuccess: () => {
      setDeleting(null);
      setActiveId(null);
      void utils.miko.conversations.list.invalidate();
      void utils.miko.conversations.get.invalidate();
    },
  });
  const clearAll = trpc.miko.conversations.clearAll.useMutation({
    onSuccess: () => {
      setConfirmClear(false);
      setActiveId(null);
      void utils.miko.conversations.list.invalidate();
    },
  });

  const models = modelsQuery.data ?? [];
  const activeModel = models.find((model) => model.id === selectedModel) ?? models.find((model) => model.default) ?? null;
  const modelName = activeModel?.label ?? "not reported";
  const configured = models.some((model) => model.available);

  const messages = useMemo(() => {
    const page = (conversationQuery.data?.messages ?? []) as MessageRow[];
    const seen = new Set<number>();
    return [...olderMessages, ...page].filter((row) => {
      if (seen.has(row.id)) return false;
      seen.add(row.id);
      return true;
    });
  }, [conversationQuery.data?.messages, olderMessages]);
  const hasMore = olderHasMore ?? Boolean(conversationQuery.data?.hasMore);

  useEffect(() => {
    AsyncStorage.getItem(SIDEBAR_KEY)
      .then((value) => setSidebarCollapsed(value === "true"))
      .catch(() => {});
  }, []);

  // A long paste becomes a chip, the way a chat app keeps the box readable.
  // React Native Web does not pass the paste event through the TextInput props,
  // so the listener goes on the element itself.
  useEffect(() => {
    if (Platform.OS !== "web" || !user) return;
    const target = inputRef.current as unknown as
      | (HTMLElement & { getScrollableNode?: () => HTMLElement | null })
      | null;
    const node = typeof target?.addEventListener === "function" ? target : target?.getScrollableNode?.() ?? null;
    if (!node) return;
    const onPaste = (event: Event) => {
      const text = (event as ClipboardEvent).clipboardData?.getData("text/plain") ?? "";
      if (!pasteIsLong(text)) return;
      event.preventDefault();
      pasteSeq.current += 1;
      const id = pasteSeq.current;
      setPasted((current) => [...current, { id, text }]);
      setFocused(true);
    };
    node.addEventListener("paste", onPaste);
    return () => node.removeEventListener("paste", onPaste);
  }, [user]);

  useEffect(() => {
    conversationRef.current = activeId;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setOlderMessages([]);
    setOlderHasMore(null);
    setStreamError(null);
    setEditing(null);
  }, [activeId]);

  useEffect(() => {
    if (messages.length === 0 && !streamText && !pendingUser) return;
    const timer = setTimeout(() => scrollRef.current?.scrollToEnd({ animated: !reduceMotion }), 60);
    return () => clearTimeout(timer);
  }, [messages.length, streamText, pendingUser, busy, reduceMotion]);

  useEffect(() => {
    if (activeModel?.id && !selectedModel) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setSelectedModel(activeModel.id);
    }
  }, [activeModel?.id, selectedModel]);

  useEffect(() => () => {
    controllerRef.current?.abort();
    if (deltaTimer.current) clearTimeout(deltaTimer.current);
  }, []);

  const invalidateConversation = useCallback(
    (conversationId: number) => {
      void utils.miko.conversations.get.invalidate({ id: conversationId });
      void utils.miko.conversations.list.invalidate();
      void utils.miko.usage.invalidate();
      void utils.attachments.list.invalidate();
    },
    [utils],
  );

  const pushDelta = useCallback((content: string) => {
    deltaValue.current = content;
    if (deltaTimer.current) return;
    deltaTimer.current = setTimeout(() => {
      deltaTimer.current = null;
      setStreamText(deltaValue.current);
    }, 40);
  }, []);

  const mergeActivity = useCallback((event: MikoActivityEvent) => {
    setStreamEvents((current) => {
      const base = current.filter((row) => row.id !== PENDING_ACTIVITY_ID);
      const index = base.findIndex((row) => row.id === event.id);
      if (index < 0) return [...base, event];
      const next = [...base];
      next[index] = event;
      return next;
    });
  }, []);

  /**
   * Put the stored turn into the cache before the background refresh lands, so
   * the streamed answer never disappears while the new page loads.
   */
  const primeConversation = useCallback(
    (event: MikoDoneEvent, userText: string | null) => {
      const id = event.conversationId;
      void utils.miko.conversations.get.setData({ id, limit: 60 }, (old) => {
        if (!old) return old;
        const page = [...(old.messages as MessageRow[])];
        if (event.userMessageId && userText && !page.some((row) => row.id === event.userMessageId)) {
          page.push({
            id: event.userMessageId,
            role: "user",
            content: userText,
            model: null,
            activity: null,
            error: null,
            createdAt: new Date().toISOString(),
          });
        }
        if (event.message && !page.some((row) => row.id === event.message.id)) {
          page.push(event.message as MessageRow);
        }
        return {
          ...old,
          conversation: { ...old.conversation, title: event.title },
          messages: page as typeof old.messages,
        };
      });
    },
    [utils],
  );

  // The pending user bubble goes away as soon as the stored row is in the list.
  useEffect(() => {
    if (pendingUserId === null) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (messages.some((row) => row.id === pendingUserId)) setPendingUser(null);
  }, [messages, pendingUserId]);

  // The streamed copy stays on screen until the stored message is in the list.
  useEffect(() => {
    if (!settledId) return;
    if (!messages.some((row) => row.id === settledId)) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setStreamText("");
    setStreamEvents([]);
    setPendingUser(null);
    setPendingUserId(null);
    setSettledId(null);
  }, [messages, settledId]);

  const runStream = useCallback(
    async (request: { mode: MikoStreamMode; message?: string; editMessageId?: number; attachmentIds?: number[]; conversationId?: number }) => {
      controllerRef.current?.abort();
      const controller = new AbortController();
      controllerRef.current = controller;
      setBusy(true);
      setStreamError(null);
      setStreamText("");
      setSettledId(null);
      setPendingUserId(null);
      setStreamEvents([
        {
          id: PENDING_ACTIVITY_ID,
          description: request.mode === "chat" ? "Reviewing your question" : "Preparing your request",
          status: "running",
          category: "understand",
          at: Date.now(),
        },
      ]);
      const text = request.mode === "chat" ? request.message ?? "" : null;
      pendingTextRef.current = text;
      if (!idempotencyKeyRef.current || idempotencyMessageRef.current !== text) {
        idempotencyKeyRef.current = Math.random().toString(36).slice(2) + Date.now().toString(36);
        idempotencyMessageRef.current = text;
      }
      setPendingUser(text);
      if (request.mode === "chat") {
        setInput("");
        setInputHeight(INPUT_MIN_HEIGHT);
      }
      try {
        await streamMiko(
          {
            conversationId: request.conversationId ?? activeId ?? undefined,
            mode: request.mode,
            message: request.message,
            editMessageId: request.editMessageId,
            attachmentIds: request.attachmentIds,
            currentRoute: "/ai-assistant",
            model: activeModel?.id,
            idempotencyKey: idempotencyKeyRef.current ?? undefined,
          },
          {
            onStart: (event) => {
              conversationRef.current = event.conversationId;
              setActiveId(event.conversationId);
              if (event.activity.length > 0) {
                setStreamEvents((current) =>
                  current.map((row) =>
                    row.id === PENDING_ACTIVITY_ID
                      ? { ...row, description: event.activity[event.activity.length - 1] }
                      : row,
                  ),
                );
              }
            },
            onUser: (message: MikoStoredMessage) => {
              setPendingUserId(message.id);
              setPasted([]);
              setFiles([]);
              setEditing(null);
            },
            onActivity: mergeActivity,
            onDelta: (content) => {
              setStreamEvents((current) => {
                const base = current.filter((row) => row.id !== PENDING_ACTIVITY_ID);
                const running = base.some((row) => row.status === "running");
                if (running) return base;
                return [
                  ...base,
                  {
                    id: "local-writing",
                    description: "Writing the answer",
                    status: "running",
                    category: "generate",
                    at: Date.now(),
                  },
                ];
              });
              pushDelta(content);
            },
            onDone: (event) => {
              if (deltaTimer.current) {
                clearTimeout(deltaTimer.current);
                deltaTimer.current = null;
              }
              if (deltaValue.current) setStreamText(deltaValue.current);
              if (event.activityEvents.length > 0) setStreamEvents(event.activityEvents);
              if (event.error) setStreamError(event.error);
              primeConversation(event, pendingTextRef.current);
              if (event.message?.id) {
                setSettledId(event.message.id);
              } else {
                setStreamText("");
                setPendingUser(null);
                setStreamEvents([]);
              }
              setPendingUserId(event.userMessageId ?? null);
              idempotencyKeyRef.current = null;
              idempotencyMessageRef.current = null;
              void utils.miko.conversations.get.invalidate({ id: event.conversationId });
              void utils.miko.conversations.list.invalidate();
              void utils.miko.usage.invalidate();
              void utils.attachments.list.invalidate();
            },
            onError: (message) => {
              // Keep any text that already arrived; the server may have stored it.
              setStreamError(message);
              if (conversationRef.current) invalidateConversation(conversationRef.current);
              setTimeout(() => {
                setStreamText("");
                setStreamEvents([]);
                setPendingUser(null);
                setPendingUserId(null);
              }, 2500);
            },
          },
          controller.signal,
        );
      } catch (error) {
        if (!controller.signal.aborted) {
          setStreamError(getUserMessage(error, "Miko could not send the message."));
        }
      } finally {
        if (deltaTimer.current) {
          clearTimeout(deltaTimer.current);
          deltaTimer.current = null;
        }
        if (deltaValue.current) setStreamText(deltaValue.current);
        const stopped = controller.signal.aborted;
        setBusy(false);
        const openedId = conversationRef.current;
        if (openedId) {
          invalidateConversation(openedId);
          if (stopped) {
            // The server stores the partial turn; swap in the stored copy once
            // it exists, and never leave a stale duplicate on screen.
            setTimeout(() => invalidateConversation(openedId), 1200);
            setTimeout(() => {
              setStreamText("");
              setStreamEvents([]);
              setPendingUser(null);
              setPendingUserId(null);
            }, 2600);
          }
        }
        controllerRef.current = null;
      }
    },
    [activeId, activeModel, invalidateConversation, mergeActivity, primeConversation, pushDelta, utils.attachments.list, utils.miko.conversations.get, utils.miko.conversations.list, utils.miko.usage],
  );

  const send = useCallback(() => {
    const text = input.trim();
    if (busy) return;
    // A message must never leave without its files.
    if (uploading > 0) {
      setFileError("Wait for the file to finish uploading.");
      return;
    }
    const blocks = pasted.map((block) => block.text.trim()).filter(Boolean);
    if (!text && blocks.length === 0 && files.length === 0) return;
    const body =
      [...blocks, text].filter(Boolean).join("\n\n") ||
      "I attached a file. What should I check first?";
    if (body.length > MESSAGE_MAX_CHARS) {
      setStreamError(`The message is too long. Keep it under ${MESSAGE_MAX_CHARS.toLocaleString()} characters.`);
      return;
    }
    if (editing) {
      void runStream({ mode: "edit", message: body, editMessageId: editing.id });
    setEditing(null);
      setInput("");
      setInputHeight(INPUT_MIN_HEIGHT);
      setPasted([]);
      return;
    }
    setPasted([]);
    void runStream({ mode: "chat", message: body, attachmentIds: files.map((file) => file.id) });
  }, [busy, editing, files, input, pasted, runStream, uploading]);

  const stop = useCallback(() => {
    controllerRef.current?.abort();
  }, []);

  const startNewChat = () => {
    controllerRef.current?.abort();
    setStreamText("");
    setStreamEvents([]);
    setSettledId(null);
    setPendingUser(null);
    setPendingUserId(null);
    setActiveId(null);
    setInput("");
    setInputHeight(INPUT_MIN_HEIGHT);
    setEditing(null);
    setFiles([]);
    setPasted([]);
    setStreamError(null);
    setDrawerOpen(false);
  };

  const openConversation = (id: number) => {
    setActiveId(id);
    setDrawerOpen(false);
  };

  const pickFile = useCallback(async () => {
    setFileError(null);
    try {
      const result = await DocumentPicker.getDocumentAsync({ copyToCacheDirectory: true, multiple: true });
      if (result.canceled) return;
      const assets = result.assets ?? [];
      if (assets.length === 0) return;
      const room = Math.max(0, 5 - files.length);
      if (room === 0) {
        setFileError("You can attach up to 5 files to one message.");
        return;
      }
      const allowed = attachmentsConfig.data?.contentTypes ?? [];
      const maxBytes = attachmentsConfig.data?.maxBytes ?? 20 * 1024 * 1024;
      for (const asset of assets.slice(0, room)) {
        const contentType = guessContentType(asset.name, asset.mimeType ?? "");
        if (allowed.length > 0 && !allowed.includes(contentType)) {
          setFileError(`That file type is not accepted. Use ${FILE_TYPE_HINT}`);
          continue;
        }
        if (typeof asset.size === "number" && asset.size > maxBytes) {
          setFileError(`The file is larger than ${Math.round(maxBytes / (1024 * 1024))} MB.`);
          continue;
        }
        setUploading((count) => count + 1);
        setUploadingFiles((current) => [...current, asset.name]);
        try {
          const dataBase64 = await readBase64(asset.uri);
          const stored = await uploadFile.mutateAsync({
            targetType: "miko",
            targetId: activeId ?? undefined,
            fileName: asset.name,
            contentType,
            dataBase64,
          });
          setFiles((current) => [
            ...current,
            {
              id: stored.id,
              fileName: asset.name,
              contentType,
              byteSize: asset.size ?? 0,
              status: stored.status,
            },
          ]);
          if (activeId) void utils.attachments.list.invalidate();
        } catch (error) {
          setFileError(getUserMessage(error, `The file ${asset.name} could not be uploaded.`));
        } finally {
          setUploading((count) => Math.max(0, count - 1));
          setUploadingFiles((current) => current.filter((name) => name !== asset.name));
        }
      }
    } catch {
      setFileError("The file picker could not open.");
    }
  }, [activeId, attachmentsConfig.data, files.length, uploadFile, utils.attachments.list]);

  const loadEarlier = useCallback(async () => {
    if (!activeId || messages.length === 0 || loadingEarlier) return;
    setLoadingEarlier(true);
    try {
      const page = await utils.miko.conversations.get.fetch({
        id: activeId,
        beforeId: messages[0].id,
        limit: 40,
      });
      setOlderMessages((current) => [...(page.messages as MessageRow[]), ...current]);
      setOlderHasMore(page.hasMore);
    } catch {
      setStreamError("Older messages could not be loaded.");
    } finally {
      setLoadingEarlier(false);
    }
  }, [activeId, loadingEarlier, messages, utils.miko.conversations.get]);

  const grouped = useMemo(() => {
    const rows = (listQuery.data ?? []) as ConversationRow[];
    const groups: { label: string; rows: ConversationRow[] }[] = [];
    for (const row of rows) {
      const label = groupLabel(row.lastMessageAt);
      const found = groups.find((group) => group.label === label);
      if (found) found.rows.push(row);
      else groups.push({ label, rows: [row] });
    }
    return groups;
  }, [listQuery.data]);

  const lastAssistant = [...messages].reverse().find((message) => message.role === "assistant");
  const lastMessage = messages[messages.length - 1];
  const canRegenerate = Boolean(activeId) && Boolean(lastMessage?.role === "user" || lastAssistant) && !busy;
  const chatFiles = filesQuery.data ?? [];
  const showPendingUser =
    Boolean(pendingUser) && !(pendingUserId !== null && messages.some((row) => row.id === pendingUserId));

  const toggleSidebar = () => {
    setSidebarCollapsed((current) => {
      const next = !current;
      AsyncStorage.setItem(SIDEBAR_KEY, String(next)).catch(() => {});
      return next;
    });
  };

  if (!user) {
    return (
      <Screen responsive={responsive}>
        <BackBar />
        <View style={{ padding: 24, alignItems: "center" }}>
          <Feather name="message-circle" size={24} color={C.faint} />
          <Txt variant="heading" style={{ marginTop: 10 }}>
            Sign in to talk to Miko
          </Txt>
          <Txt variant="body" color={C.muted} style={{ marginTop: 6, textAlign: "center" }}>
            Miko keeps your conversations in your account.
          </Txt>
          <Button title="Sign in" onPress={() => router.push("/welcome")} style={{ marginTop: 16 }} />
        </View>
      </Screen>
    );
  }

  const memoryEnabled = memoryQuery.data?.enabled ?? true;
  const memories = memoryQuery.data?.memories ?? [];

  const sidebar = (
    <View style={{ flex: 1, gap: 10 }}>
      <Button title="New chat" icon="plus" onPress={startNewChat} fullWidth />
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          gap: 8,
          borderWidth: 1,
          borderColor: C.line,
          borderRadius: RADIUS.md,
          paddingHorizontal: 10,
          backgroundColor: C.surface,
        }}
      >
        <Feather name="search" size={15} color={C.faint} />
        <TextInput
          value={search}
          onChangeText={setSearch}
          placeholder="Search chats"
          placeholderTextColor={C.faint}
          accessibilityLabel="Search conversations"
          style={{ flex: 1, paddingVertical: 10, color: C.ink, fontFamily: F.sansRegular, fontSize: 14 }}
        />
      </View>

      <ScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingBottom: 12, gap: 14 }}>
        {listQuery.isLoading ? (
          <Txt variant="caption" color={C.muted}>
            Loading chats…
          </Txt>
        ) : null}
        {!listQuery.isLoading && grouped.length === 0 ? (
          <Txt variant="caption" color={C.muted}>
            {search.trim() ? "No chat matches this search." : "No chats yet. Start one above."}
          </Txt>
        ) : null}
        {grouped.map((group) => (
          <View key={group.label} style={{ gap: 4 }}>
            <Txt variant="label" color={C.muted}>
              {group.label}
            </Txt>
            {group.rows.map((row) => {
              const selected = row.id === activeId;
              return (
                <View
                  key={row.id}
                  style={{
                    borderRadius: RADIUS.md,
                    backgroundColor: selected ? C.accentSurface : "transparent",
                    flexDirection: "row",
                    alignItems: "center",
                  }}
                >
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`Open chat ${row.title}`}
                    accessibilityState={{ selected }}
                    onPress={() => openConversation(row.id)}
                    style={{ flex: 1, flexDirection: "row", alignItems: "center", gap: 8, paddingVertical: 9, paddingLeft: 10, minHeight: 44 }}
                  >
                    <Feather name={row.pinned ? "bookmark" : "message-square"} size={14} color={selected ? C.cobalt : C.faint} />
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Txt variant="body" color={C.ink} numberOfLines={1}>
                        {row.title}
                      </Txt>
                      {row.preview ? (
                        <Txt variant="caption" color={C.muted} numberOfLines={1}>
                          {row.preview}
                        </Txt>
                      ) : null}
                    </View>
                  </Pressable>
                  <IconButton
                    icon="more-horizontal"
                    accessibilityLabel={`Actions for ${row.title}`}
                    size={32}
                    tone="ghost"
                    onPress={() => {
                      setRenaming(row);
                      setRenameText(row.title);
                    }}
                  />
                </View>
              );
            })}
          </View>
        ))}
      </ScrollView>

      <View style={{ gap: 6, borderTopWidth: 1, borderTopColor: C.line, paddingTop: 10 }}>
        <Txt variant="caption" color={C.muted}>
          {usageQuery.data
            ? `${usageQuery.data.tokens.toLocaleString()} of ${usageQuery.data.allowance.dailyTokens.toLocaleString()} tokens used today`
            : "Usage loads with your account."}
        </Txt>
        <View style={{ flexDirection: "row", gap: 8, flexWrap: "wrap" }}>
          <Button title="Memory" variant="ghost" small icon="bookmark" onPress={() => setMemoryDialog(true)} />
          <Button title="Settings" variant="ghost" small onPress={() => router.push("/settings")} />
          <Button
            title="Clear all"
            variant="ghost"
            small
            onPress={() => setConfirmClear(true)}
            disabled={(listQuery.data ?? []).length === 0}
          />
        </View>
      </View>
    </View>
  );

  const showSidebar = responsive.isDesktop && !sidebarCollapsed;

  const composer = (
    <View
      testID="miko-composer"
      style={{
        width: "100%",
        maxWidth: COMPOSER_MAX_WIDTH,
        alignSelf: "center",
        backgroundColor: C.surface,
        borderWidth: 1,
        borderColor: focused ? C.cobalt : C.line,
        borderRadius: 26,
        paddingHorizontal: 10,
        paddingVertical: 6,
        shadowColor: "#101014",
        shadowOpacity: focused ? 0.1 : 0.05,
        shadowRadius: focused ? 18 : 10,
        shadowOffset: { width: 0, height: 4 },
        elevation: focused ? 3 : 1,
      }}
    >
      {pasted.length > 0 ? (
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6, paddingTop: 4 }}>
          {pasted.map((block) => (
            <View
              key={block.id}
              style={{
                flexDirection: "row",
                alignItems: "center",
                gap: 6,
                borderWidth: 1,
                borderColor: C.line,
                borderRadius: RADIUS.pill,
                paddingLeft: 10,
                paddingRight: 4,
                paddingVertical: 4,
                backgroundColor: C.subtle,
                maxWidth: "100%",
              }}
            >
              <Feather name="clipboard" size={12} color={C.muted} />
              <Txt variant="caption" color={C.ink} numberOfLines={1} style={{ flexShrink: 1 }}>
                Pasted text · {block.text.length.toLocaleString()} characters
              </Txt>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Remove pasted text"
                onPress={() => setPasted((current) => current.filter((row) => row.id !== block.id))}
                hitSlop={6}
                style={{ padding: 4 }}
              >
                <Feather name="x" size={12} color={C.muted} />
              </Pressable>
            </View>
          ))}
        </View>
      ) : null}
      {uploadingFiles.length > 0 ? (
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6, marginBottom: 8 }}>
          {uploadingFiles.map((name) => (
            <View
              key={name}
              style={{
                flexDirection: "row",
                alignItems: "center",
                gap: 6,
                borderWidth: 1,
                borderColor: C.line,
                borderRadius: RADIUS.pill,
                paddingHorizontal: 10,
                paddingVertical: 5,
                backgroundColor: C.subtle,
              }}
            >
              <ActivityIndicator size="small" color={C.cobalt} />
              <Txt variant="caption" color={C.muted} numberOfLines={1} style={{ maxWidth: 180 }}>
                Uploading {name}
              </Txt>
            </View>
          ))}
        </View>
      ) : null}
      {files.length > 0 ? (
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6, marginBottom: 8 }}>
          {files.map((file) => (
            <View
              key={file.id}
              style={{
                flexDirection: "row",
                alignItems: "center",
                gap: 6,
                borderWidth: 1,
                borderColor: C.line,
                borderRadius: RADIUS.pill,
                paddingLeft: 10,
                paddingRight: 4,
                paddingVertical: 4,
                backgroundColor: C.subtle,
              }}
            >
              <Feather name="file-text" size={12} color={C.muted} />
              <Txt variant="caption" color={C.ink} numberOfLines={1} style={{ maxWidth: 180 }}>
                {file.fileName}
              </Txt>
              <Txt variant="monoSm" color={C.green}>
                READY
              </Txt>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Remove ${file.fileName}`}
                onPress={() => setFiles((current) => current.filter((row) => row.id !== file.id))}
                hitSlop={6}
                style={{ padding: 4 }}
              >
                <Feather name="x" size={12} color={C.muted} />
              </Pressable>
            </View>
          ))}
        </View>
      ) : null}

      {editing ? (
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8, marginBottom: 6 }}>
          <Feather name="edit-2" size={12} color={C.cobalt} />
          <Txt variant="caption" color={C.cobalt} style={{ flex: 1 }}>
            Editing an earlier message. Send to replace it and the answer.
          </Txt>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Cancel edit"
            onPress={() => {
    setEditing(null);
              setInput("");
              setInputHeight(INPUT_MIN_HEIGHT);
              setPasted([]);
            }}
            style={{ padding: 4 }}
          >
            <Txt variant="caption" color={C.muted}>Cancel</Txt>
          </Pressable>
        </View>
      ) : null}

      <View style={{ flexDirection: "row", alignItems: "flex-end", gap: 6 }}>
        <IconButton
          icon="paperclip"
          accessibilityLabel="Attach a file"
          size={38}
          tone="ghost"
          disabled={uploading > 0}
          onPress={() => void pickFile()}
          style={{ marginBottom: 1 }}
        />
        <TextInput
          ref={inputRef}
          testID="miko-input"
          value={input}
          onChangeText={setInput}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          onContentSizeChange={(event) => {
            const next = Math.min(
              INPUT_MAX_HEIGHT,
              Math.max(INPUT_MIN_HEIGHT, Math.ceil(event.nativeEvent.contentSize.height)),
            );
            setInputHeight(next);
          }}
          onKeyPress={(event) => {
            const native = event.nativeEvent as { key?: string; shiftKey?: boolean; isComposing?: boolean; keyCode?: number };
            if (Platform.OS !== "web") return;
            if (native.key !== "Enter" || native.shiftKey) return;
            // A phone keyboard, or an input method that is still composing,
            // must be able to start a new line.
            if (native.isComposing || native.keyCode === 229) return;
            if (touchFirst()) return;
            event.preventDefault?.();
            send();
          }}
          placeholder={configured ? "Message Miko" : "Miko is not configured yet"}
          placeholderTextColor={C.faint}
          accessibilityLabel="Message Miko"
          multiline
          maxLength={MESSAGE_MAX_CHARS}
          style={{
            flex: 1,
            minHeight: INPUT_MIN_HEIGHT,
            height: inputHeight,
            maxHeight: INPUT_MAX_HEIGHT,
            paddingTop: 12,
            paddingBottom: 12,
            paddingHorizontal: 4,
            color: C.ink,
            backgroundColor: "transparent",
            fontFamily: F.sansRegular,
            fontSize: 16,
            lineHeight: 22,
            textAlignVertical: "top",
            // The composer border already shows focus, so the web input has no
            // second box drawn around it.
            outlineStyle: "solid",
            outlineWidth: 0,
          }}
        />
        {busy ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Stop generating"
            onPress={stop}
            style={{
              width: 40,
              height: 40,
              borderRadius: 20,
              alignItems: "center",
              justifyContent: "center",
              backgroundColor: C.ink,
            }}
          >
            <Feather name="square" size={14} color={C.surface} />
          </Pressable>
        ) : (
          <Pressable
            testID="miko-send"
            accessibilityRole="button"
            accessibilityLabel="Send message"
            accessibilityState={{ disabled: (!input.trim() && files.length === 0 && pasted.length === 0) || busy, busy }}
            onPress={send}
            disabled={(!input.trim() && files.length === 0 && pasted.length === 0) || busy}
            style={{
              width: 40,
              height: 40,
              borderRadius: 20,
              alignItems: "center",
              justifyContent: "center",
              backgroundColor: (!input.trim() && files.length === 0 && pasted.length === 0) || busy ? C.line : C.cobalt,
            }}
          >
            {uploading > 0 ? (
              <ActivityIndicator size="small" color={C.onAccent} />
            ) : (
              <Feather name="arrow-up" size={18} color={(!input.trim() && files.length === 0 && pasted.length === 0) || busy ? C.muted : C.onAccent} />
            )}
          </Pressable>
        )}
      </View>
    </View>
  );

  return (
    <Screen responsive={responsive}>
      <BackBar
        right={
          <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={configured ? `Model ${modelName}` : "Model status"}
              onPress={() => setModelDialog(true)}
              style={{
                flexDirection: "row",
                alignItems: "center",
                gap: 6,
                borderWidth: 1,
                borderColor: C.line,
                borderRadius: RADIUS.pill,
                paddingHorizontal: 10,
                paddingVertical: 6,
                backgroundColor: C.surface,
                maxWidth: responsive.isMobile ? 130 : 260,
              }}
            >
              <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: configured ? C.green : C.amber }} />
              <Txt variant="monoSm" color={C.muted} numberOfLines={1} style={{ flexShrink: 1 }}>
                {modelName}
              </Txt>
            </Pressable>
            {responsive.isDesktop ? (
              <IconButton
                icon={sidebarCollapsed ? "chevron-right" : "chevron-left"}
                accessibilityLabel={sidebarCollapsed ? "Expand conversation list" : "Collapse conversation list"}
                size={36}
                tone="ghost"
                onPress={toggleSidebar}
              />
            ) : (
              <IconButton icon="menu" accessibilityLabel="Open conversation list" size={36} onPress={() => setDrawerOpen(true)} />
            )}
          </View>
        }
      />

      <View style={{ flex: 1, flexDirection: "row", paddingHorizontal: responsive.isDesktop ? 20 : 0 }}>
        {showSidebar ? (
          <View
            style={{
              width: 288,
              borderRightWidth: 1,
              borderRightColor: C.line,
              paddingRight: 14,
              paddingTop: 8,
              paddingBottom: 10,
            }}
          >
            {sidebar}
          </View>
        ) : null}

        <KeyboardAvoidingView
          style={{ flex: 1, paddingLeft: showSidebar ? 18 : 0 }}
          behavior={Platform.OS === "ios" ? "padding" : undefined}
        >
          <View style={{ paddingHorizontal: responsive.isDesktop ? 0 : 16, paddingTop: 4 }}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
              <View
                style={{
                  width: 26,
                  height: 26,
                  borderRadius: 13,
                  backgroundColor: C.cobaltSoft,
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                <CopilotIcon size={14} color={C.cobalt} />
              </View>
              <Txt variant="label" color={C.cobalt}>
                MIKO
              </Txt>
              <View style={{ flex: 1 }} />
              <Txt variant="monoSm" color={configured ? C.green : C.amber}>
                {configured ? "ONLINE" : "NOT CONFIGURED"}
              </Txt>
            </View>
            <Txt variant="heading" style={{ marginTop: 4 }} numberOfLines={1} level={1}>
              {activeId ? conversationQuery.data?.conversation.title ?? "Chat" : "How can I help?"}
            </Txt>
          </View>

          <ScrollView
            ref={scrollRef}
            style={{ flex: 1, marginTop: 8 }}
            contentContainerStyle={{
              gap: 18,
              paddingHorizontal: responsive.isDesktop ? 0 : 16,
              paddingBottom: 18,
              paddingTop: 4,
              maxWidth: CONVERSATION_COLUMN,
              width: "100%",
              alignSelf: "center",
            }}
            showsVerticalScrollIndicator={false}
          >
            {hasMore ? (
              <View style={{ alignItems: "center" }}>
                <Button
                  title={loadingEarlier ? "Loading…" : "Load earlier messages"}
                  variant="ghost"
                  small
                  loading={loadingEarlier}
                  onPress={() => void loadEarlier()}
                />
              </View>
            ) : null}

            {messages.length === 0 && !busy && !pendingUser ? (
              <EmptyState
                icon="message-circle"
                title="Ask Miko about code, lessons or practice"
                body="Miko reads approved knowledge and your practice context. It never sees private chats or account data."
              />
            ) : null}

            {messages.map((message) => {
              const isUser = message.role === "user";
              return (
                <View
                  key={message.id}
                  style={{
                    alignSelf: isUser ? "flex-end" : "flex-start",
                    width: isUser ? undefined : "100%",
                    maxWidth: isUser ? "86%" : "100%",
                    gap: 6,
                  }}
                >
                  {isUser ? (
                    <View
                      style={{
                        backgroundColor: C.accentSurface,
                        borderRadius: RADIUS.lg,
                        paddingHorizontal: 16,
                        paddingVertical: 12,
                      }}
                    >
                      <Txt variant="body" color={C.ink} style={{ fontSize: 15.5, lineHeight: 24 }}>
                        {message.content}
                      </Txt>
                    </View>
                  ) : (
                    <View style={{ paddingVertical: 2 }}>
                      <Markdown content={message.content} />
                    </View>
                  )}

                  {message.error && message.error !== message.content ? (
                    <Txt variant="caption" color={C.error}>
                      {message.error}
                    </Txt>
                  ) : null}

                  <View style={{ flexDirection: "row", alignItems: "center", gap: 2, flexWrap: "wrap" }}>
                    <Txt variant="caption" color={C.faint}>
                      {timeLabel(message.createdAt)}
                    </Txt>
                    {!isUser && message.model ? (
                      <Txt variant="monoSm" color={C.faint}>
                        {message.model}
                      </Txt>
                    ) : null}
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel="Copy message"
                      onPress={() => void copyText(message.content)}
                      style={{ padding: 7, minHeight: 34 }}
                    >
                      <Feather name="copy" size={13} color={C.faint} />
                    </Pressable>
                    {!isUser ? (
                      <>
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel="Mark answer helpful"
                          accessibilityState={{ selected: feedback[message.id] === "helpful" }}
                          onPress={() => {
                            setFeedback((prev) => ({ ...prev, [message.id]: "helpful" }));
                            submitFeedback.mutate({ rating: "helpful", messageId: message.id, model: message.model ?? undefined });
                          }}
                          style={{ padding: 7, minHeight: 34 }}
                        >
                          <Feather name="thumbs-up" size={13} color={feedback[message.id] === "helpful" ? C.green : C.faint} />
                        </Pressable>
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel="Mark answer unhelpful"
                          accessibilityState={{ selected: feedback[message.id] === "unhelpful" }}
                          onPress={() => {
                            setFeedback((prev) => ({ ...prev, [message.id]: "unhelpful" }));
                            submitFeedback.mutate({ rating: "unhelpful", messageId: message.id, model: message.model ?? undefined });
                          }}
                          style={{ padding: 7, minHeight: 34 }}
                        >
                          <Feather name="thumbs-down" size={13} color={feedback[message.id] === "unhelpful" ? C.error : C.faint} />
                        </Pressable>
                      </>
                    ) : (
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel="Edit this message"
                        onPress={() => {
                          setEditing({ id: message.id, content: message.content });
                          setInput(message.content);
                        }}
                        style={{ padding: 7, minHeight: 34 }}
                      >
                        <Feather name="edit-2" size={13} color={C.faint} />
                      </Pressable>
                    )}
                  </View>

                  {!isUser && message.activity && message.activity.length > 0 ? (
                    <MikoActivityPanel
                      events={storedActivityEvents(message.activity)}
                      running={false}
                    />
                  ) : null}
                </View>
              );
            })}

            {showPendingUser ? (
              <View style={{ alignSelf: "flex-end", maxWidth: "86%" }}>
                <View style={{ backgroundColor: C.accentSurface, borderRadius: RADIUS.lg, paddingHorizontal: 16, paddingVertical: 12 }}>
                  <Txt variant="body" color={C.ink} style={{ fontSize: 15.5, lineHeight: 24 }}>
                    {pendingUser}
                  </Txt>
                </View>
              </View>
            ) : null}

            {busy || streamText || streamEvents.length > 0 ? (
              <View style={{ width: "100%", gap: 10 }}>
                {busy || streamEvents.length > 0 ? (
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                    <View style={{ flex: 1 }}>
                      <MikoActivityPanel
                        events={streamEvents}
                        running={busy}
                        label="Miko is working…"
                        testID="miko-activity"
                      />
                    </View>
                    {busy ? (
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel="Stop generating"
                        onPress={stop}
                        style={{ paddingHorizontal: 10, paddingVertical: 6, borderRadius: RADIUS.pill, backgroundColor: C.line, minHeight: 36 }}
                      >
                        <Txt variant="caption" color={C.ink}>Stop</Txt>
                      </Pressable>
                    ) : null}
                  </View>
                ) : null}
                {streamText ? <Markdown content={streamText} /> : null}
              </View>
            ) : null}

            {streamError && !busy ? (
              <View style={{ backgroundColor: C.errorSurface, borderRadius: RADIUS.md, padding: 12, gap: 8 }}>
                <Txt variant="body" color={C.error}>{streamError}</Txt>
                <View style={{ flexDirection: "row", gap: 8, flexWrap: "wrap" }}>
                  {activeId ? (
                    <Button title="Try again" small variant="ghost" onPress={() => void runStream({ mode: "regenerate" })} />
                  ) : null}
                  <Button title="Dismiss" small variant="ghost" onPress={() => setStreamError(null)} />
                </View>
              </View>
            ) : null}

            {canRegenerate && !busy ? (
              <View style={{ flexDirection: "row", gap: 4 }}>
                <Button
                  title="Regenerate"
                  icon="refresh-cw"
                  small
                  variant="ghost"
                  onPress={() => void runStream({ mode: "regenerate" })}
                />
              </View>
            ) : null}
          </ScrollView>

          <View
            style={{
              paddingHorizontal: responsive.isDesktop ? 0 : 16,
              paddingTop: 6,
              paddingBottom: (responsive.isMobile ? Math.max(insets.bottom, 8) : 10) + (Platform.OS === "ios" ? 4 : 0),
              gap: 6,
            }}
          >
            {chatFiles.length > 0 ? (
              <View style={{ width: "100%", maxWidth: COMPOSER_MAX_WIDTH, alignSelf: "center", flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
                <Txt variant="caption" color={C.muted} style={{ width: "100%" }}>
                  Files in this chat
                </Txt>
                {chatFiles.map((file) => (
                  <View
                    key={file.id}
                    style={{
                      flexDirection: "row",
                      alignItems: "center",
                      gap: 6,
                      borderRadius: RADIUS.pill,
                      borderWidth: 1,
                      borderColor: C.line,
                      paddingHorizontal: 10,
                      paddingVertical: 4,
                      backgroundColor: C.subtle,
                    }}
                  >
                    <Feather name="file" size={11} color={C.muted} />
                    <Txt variant="caption" color={C.ink} numberOfLines={1} style={{ maxWidth: 150 }}>
                      {file.fileName}
                    </Txt>
                    <Txt variant="monoSm" color={file.status === "blocked" ? C.error : C.green}>
                      {file.status === "blocked" ? "BLOCKED" : "READY"}
                    </Txt>
                  </View>
                ))}
              </View>
            ) : null}

            {composer}

            <View style={{ width: "100%", maxWidth: COMPOSER_MAX_WIDTH, alignSelf: "center", gap: 2 }}>
              {fileError ? (
                <Txt variant="caption" color={C.error}>
                  {fileError}
                </Txt>
              ) : null}
              <Txt variant="caption" color={C.faint} numberOfLines={2}>
                {Platform.OS === "web" && !touchFirst()
                  ? `Press Enter to send, Shift+Enter for a new line. A long paste becomes a removable chip. Miko reads ${FILE_TYPE_HINT}`
                  : `Tap send when you are ready. The return key starts a new line. Miko reads ${FILE_TYPE_HINT}`}
              </Txt>
            </View>
          </View>
        </KeyboardAvoidingView>
      </View>

      <Modal visible={drawerOpen} transparent animationType="slide" onRequestClose={() => setDrawerOpen(false)}>
        <View style={{ flex: 1, backgroundColor: "rgba(8,8,11,0.35)", flexDirection: "row" }}>
          <View style={{ width: 300, maxWidth: "86%", backgroundColor: C.paper, padding: 14, paddingTop: 20 }}>
            <View style={{ flexDirection: "row", alignItems: "center", marginBottom: 10 }}>
              <Txt variant="heading">Chats</Txt>
              <View style={{ flex: 1 }} />
              <IconButton icon="x" accessibilityLabel="Close conversation list" onPress={() => setDrawerOpen(false)} />
            </View>
            {sidebar}
          </View>
          <Pressable accessibilityRole="button" accessibilityLabel="Close conversation list" style={{ flex: 1 }} onPress={() => setDrawerOpen(false)} />
        </View>
      </Modal>

      <Dialog
        visible={modelDialog}
        title="Model"
        onClose={() => setModelDialog(false)}
        footer={
          <Button
            title="Close"
            small
            variant="ghost"
            onPress={() => {
              setModelDialog(false);
            }}
          />
        }
      >
        <View style={{ gap: 10 }}>
          {models.length === 0 ? (
            <Txt variant="body" color={C.muted}>
              No model is registered for Miko. Ask an administrator to check the model registry.
            </Txt>
          ) : null}
          {models.map((model) => {
            const chosen = model.id === activeModel?.id;
            return (
              <Pressable
                key={model.id}
                accessibilityRole="button"
                accessibilityLabel={`Use model ${model.label}`}
                accessibilityState={{ selected: chosen, disabled: !model.available }}
                onPress={() => {
                  setSelectedModel(model.id);
                  setModelDialog(false);
                }}
                style={{
                  borderWidth: 1,
                  borderColor: chosen ? C.cobalt : C.line,
                  borderRadius: RADIUS.md,
                  padding: 12,
                  gap: 4,
                  backgroundColor: chosen ? C.cobaltSoft : C.surface,
                }}
              >
                <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                  <Txt variant="bodyBold" color={C.ink} style={{ flex: 1 }} numberOfLines={1}>
                    {model.label}
                  </Txt>
                  <Txt variant="monoSm" color={model.available ? C.green : C.amber}>
                    {model.available ? "AVAILABLE" : "NOT CONFIGURED"}
                  </Txt>
                </View>
                <Txt variant="caption" color={C.muted}>
                  {model.description} Provider: Miko. Context {model.contextWindow.toLocaleString()} tokens.
                  {model.default ? " Default model." : ""}
                </Txt>
              </Pressable>
            );
          })}
          <Txt variant="caption" color={C.muted}>
            {models.length <= 1
              ? "Only one model is configured for Miko. The list shows the real model, not a choice of models that cannot answer."
              : "The server checks every model choice before it sends a request."}
          </Txt>
        </View>
      </Dialog>

      <Dialog
        visible={memoryDialog}
        title="Memory"
        onClose={() => setMemoryDialog(false)}
        footer={
          <Button title="Close" small variant="ghost" onPress={() => setMemoryDialog(false)} />
        }
      >
        <View style={{ gap: 12 }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
            <View style={{ flex: 1 }}>
              <Txt variant="bodyBold">Use saved memories</Txt>
              <Txt variant="caption" color={C.muted}>
                When this is off, saved memories are not sent to the model.
              </Txt>
            </View>
            <Button
              title={memoryEnabled ? "On" : "Off"}
              small
              variant={memoryEnabled ? "primary" : "ghost"}
              loading={setMemoryEnabled.isPending}
              onPress={() => setMemoryEnabled.mutate({ enabled: !memoryEnabled })}
            />
          </View>

          <View style={{ flexDirection: "row", gap: 8, alignItems: "flex-end" }}>
            <TextInput
              value={memoryText}
              onChangeText={setMemoryText}
              placeholder="A fact Miko should remember"
              placeholderTextColor={C.faint}
              accessibilityLabel="New memory"
              maxLength={500}
              style={{
                flex: 1,
                borderWidth: 1,
                borderColor: C.line,
                borderRadius: RADIUS.md,
                paddingHorizontal: 12,
                paddingVertical: 10,
                color: C.ink,
                backgroundColor: C.surface,
                fontFamily: F.sansRegular,
              }}
            />
            <Button
              title="Save"
              small
              loading={addMemory.isPending}
              disabled={memoryText.trim().length < 3}
              onPress={() => addMemory.mutate({ content: memoryText.trim() })}
            />
          </View>
          {addMemory.error ? (
            <Txt variant="caption" color={C.error}>{getUserMessage(addMemory.error)}</Txt>
          ) : null}

          <ScrollView style={{ maxHeight: 240 }} contentContainerStyle={{ gap: 8 }}>
            {memories.length === 0 ? (
              <Txt variant="caption" color={C.muted}>
                No memories saved. Miko starts each chat with the conversation history only.
              </Txt>
            ) : null}
            {memories.map((memory) => (
              <View
                key={memory.id}
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 8,
                  borderWidth: 1,
                  borderColor: C.line,
                  borderRadius: RADIUS.md,
                  padding: 10,
                }}
              >
                <Txt variant="body" color={C.ink} style={{ flex: 1 }}>
                  {memory.content}
                </Txt>
                <IconButton
                  icon="trash-2"
                  accessibilityLabel="Delete this memory"
                  size={32}
                  tone="danger"
                  onPress={() => removeMemory.mutate({ id: memory.id })}
                />
              </View>
            ))}
          </ScrollView>

          {memories.length > 0 ? (
            <Button
              title="Delete all memories"
              small
              variant="destructive"
              loading={clearMemory.isPending}
              onPress={() => clearMemory.mutate()}
            />
          ) : null}
          <Txt variant="caption" color={C.muted}>
            Memories stay until you delete them. Deleting a chat never deletes a memory.
          </Txt>
        </View>
      </Dialog>

      <Dialog
        visible={Boolean(renaming)}
        title="Rename chat"
        onClose={() => setRenaming(null)}
        footer={
          <View style={{ flexDirection: "row", gap: 8, justifyContent: "flex-end", flexWrap: "wrap" }}>
            <Button
              title="Delete"
              variant="destructive"
              small
              onPress={() => {
                setDeleting(renaming);
                setRenaming(null);
              }}
            />
            <Button
              title={renaming?.pinned ? "Unpin" : "Pin"}
              variant="ghost"
              small
              onPress={() => {
                if (!renaming) return;
                pin.mutate({ id: renaming.id, pinned: !renaming.pinned });
                setRenaming(null);
              }}
            />
            <Button
              title="Save"
              small
              loading={rename.isPending}
              disabled={!renameText.trim()}
              onPress={() => renaming && rename.mutate({ id: renaming.id, title: renameText.trim() })}
            />
          </View>
        }
      >
        <TextInput
          value={renameText}
          onChangeText={setRenameText}
          maxLength={120}
          accessibilityLabel="Chat title"
          style={{
            borderWidth: 1,
            borderColor: C.line,
            borderRadius: RADIUS.md,
            paddingHorizontal: 12,
            paddingVertical: 10,
            color: C.ink,
            backgroundColor: C.surface,
            fontFamily: F.sansRegular,
          }}
        />
        <Txt variant="caption" color={C.muted} style={{ marginTop: 8 }}>
          The title is only a label. It does not change what Miko remembers.
        </Txt>
      </Dialog>

      <Dialog
        visible={Boolean(deleting)}
        title="Delete chat?"
        onClose={() => setDeleting(null)}
        footer={
          <View style={{ flexDirection: "row", gap: 8, justifyContent: "flex-end" }}>
            <Button title="Keep" variant="ghost" small onPress={() => setDeleting(null)} />
            <Button
              title="Delete"
              variant="destructive"
              small
              loading={remove.isPending}
              onPress={() => deleting && remove.mutate({ id: deleting.id })}
            />
          </View>
        }
      >
        <Txt variant="body" color={C.muted}>
          This removes the chat and its messages from your account. Saved memories are separate and stay. It cannot be undone.
        </Txt>
      </Dialog>

      <Dialog
        visible={confirmClear}
        title="Delete all chats?"
        onClose={() => setConfirmClear(false)}
        footer={
          <View style={{ flexDirection: "row", gap: 8, justifyContent: "flex-end" }}>
            <Button title="Keep" variant="ghost" small onPress={() => setConfirmClear(false)} />
            <Button title="Delete all" variant="destructive" small loading={clearAll.isPending} onPress={() => clearAll.mutate()} />
          </View>
        }
      >
        <Txt variant="body" color={C.muted}>
          Every chat in your account is removed. Saved memories and your daily token usage are not changed.
        </Txt>
      </Dialog>
    </Screen>
  );
}
