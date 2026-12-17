"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { getLlmCredentialsFromSettings } from "@/shared/lib/client-llm-credentials";
import { shouldExposeNineRouterInUi } from "@/shared/lib/ninerouter";

const SETTINGS_KEY = "omnisuite_settings";

export type OpenRouterModelMeta = {
  id: string;
  displayName: string;
  isFree: boolean;
  inputCostPer1M: number;
  outputCostPer1M: number;
  contextWindow: number;
  modality: string;
  category: "balanced" | "reasoning" | "coding" | "fast" | "general";
};

export const LOCAL_AI = "Ollama local";

export function contentCredentials(provider: string, settings: Record<string, string>) {
  if (provider === LOCAL_AI) {
    return { provider: "Ollama", apiKey: "ollama", customBaseUrl: "http://127.0.0.1:11434" };
  }
  return { provider, ...getLlmCredentialsFromSettings(provider, settings) };
}

export function useContentModels() {
  const [selectedProvider, setSelectedProvider] = useState("Gemini");
  const [availableModels, setAvailableModels] = useState<string[]>([]);
  const [modelName, setModelName] = useState("");
  const [modelSearch, setModelSearch] = useState("");
  const [isModelDropdownOpen, setIsModelDropdownOpen] = useState(false);
  const [openrouterCatalog, setOpenrouterCatalog] = useState<OpenRouterModelMeta[]>([]);
  const [isLoadingModels, setIsLoadingModels] = useState(false);
  const [connectedProviders, setConnectedProviders] = useState<string[]>([]);
  const [settings, setSettings] = useState<Record<string, string>>({});
  const modelDropdownRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let parsed: Record<string, string> = {};
    try {
      const saved = JSON.parse(localStorage.getItem(SETTINGS_KEY) || "{}");
      parsed = Object.fromEntries(Object.entries(saved).filter(([, value]) => typeof value === "string")) as Record<string, string>;
    } catch {
      // Local AI also works without browser storage.
    }
    setSettings(parsed);

    const connected: string[] = [];
    if (parsed.gemini_api_key) connected.push("Gemini");
    if (parsed.openai_api_key) connected.push("OpenAI");
    if (parsed.claude_api_key) connected.push("Claude");
    if (parsed.groq_api_key) connected.push("Groq");
    if (parsed.openrouter_api_key) connected.push("OpenRouter");
    if (parsed.deepseek_api_key) connected.push("DeepSeek");
    if (parsed.ollama_base_url?.trim() || parsed.ollama_api_key?.trim() || parsed.default_provider === "Ollama") {
      connected.push("Ollama");
    }
    if (shouldExposeNineRouterInUi(parsed)) {
      connected.push("9Router");
    }
    connected.push(LOCAL_AI);
    setConnectedProviders(connected);

    const defaultProvider = parsed.default_provider || "Gemini";
    const resolvedProvider = connected.includes(defaultProvider) ? defaultProvider : connected[0] || defaultProvider;
    setSelectedProvider(resolvedProvider);

    if (parsed.default_model && resolvedProvider === defaultProvider) {
      setModelName(parsed.default_model);
    } else {
      setModelName("");
    }
  }, []);

  const [modelError, setModelError] = useState("");
  const activeRequest = useRef<AbortController | null>(null);
  const fetchModels = useCallback(
    async (selection: string) => {
      activeRequest.current?.abort();
      const controller = new AbortController();
      activeRequest.current = controller;
      setAvailableModels([]);
      setOpenrouterCatalog([]);
      setModelError("");
      setIsLoadingModels(false);
      const { provider, apiKey, customBaseUrl } = contentCredentials(selection, settings);
      if (provider !== "Ollama" && provider !== "9Router" && !apiKey) return;

      setIsLoadingModels(true);
      try {
        const resp = await fetch("/api/list-models", {
          signal: controller.signal,
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            provider,
            apiKey: apiKey || (provider === "9Router" ? "9router" : "ollama"),
            ...(customBaseUrl ? { customBaseUrl } : {}),
          }),
        });
        const data = await resp.json();

        if (controller.signal.aborted) return;
        if (!resp.ok) {
          throw new Error(data.error || "Không thể tải danh sách model");
        }

        const models: string[] = Array.isArray(data.models) ? data.models : [];
        const choices = selection === LOCAL_AI
          ? models.filter(name => !/(:cloud$|-cloud$)/i.test(name))
          : models;
        if (!choices.length) {
          setModelName("");
          setModelError("Không tìm thấy model khả dụng trên máy chủ.");
          return;
        }
        setAvailableModels(choices);
        setOpenrouterCatalog(Array.isArray(data.openrouterCatalog) ? data.openrouterCatalog : []);
        setModelName(prev => choices.includes(prev) ? prev : choices[0]);
      } catch {
        if (controller.signal.aborted) return;
        setModelName("");
        setModelError(selection === LOCAL_AI
          ? "Không kết nối được Ollama tại 127.0.0.1:11434 trên máy chạy OmniSuite."
          : "Không thể lấy danh sách model. Kiểm tra cấu hình kết nối.");
      } finally {
        if (!controller.signal.aborted) setIsLoadingModels(false);
      }
    },
    [settings],
  );

  useEffect(() => {
    void fetchModels(selectedProvider);
    setIsModelDropdownOpen(false);
    setModelSearch("");
    return () => activeRequest.current?.abort();
  }, [selectedProvider, settings, fetchModels]);

  useEffect(() => {
    const onMouseDown = (event: MouseEvent) => {
      if (!modelDropdownRef.current) return;
      if (!modelDropdownRef.current.contains(event.target as Node)) {
        setIsModelDropdownOpen(false);
      }
    };
    document.addEventListener("mousedown", onMouseDown);
    return () => document.removeEventListener("mousedown", onMouseDown);
  }, []);

  return {
    settings,
    setSettings,
    selectedProvider,
    setSelectedProvider,
    availableModels,
    modelName,
    setModelName,
    modelSearch,
    setModelSearch,
    isModelDropdownOpen,
    setIsModelDropdownOpen,
    openrouterCatalog,
    isLoadingModels,
    connectedProviders,
    modelDropdownRef,
    modelError,
    fetchModels,
  };
}
