"use client";

import { useRef, useState } from "react";
import { applyDictationTranscript, dictationCopy, dictationLocale, type DictationLanguage } from "@semse/shared/prometeo-dictation";

type RecognitionResult = { transcript?: string; isFinal?: boolean };
type RecognitionEvent = { results: ArrayLike<ArrayLike<RecognitionResult> & { isFinal?: boolean }> };

type BrowserRecognition = {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onresult: ((event: RecognitionEvent) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
};

function recognitionConstructor(): (new () => BrowserRecognition) | null {
  if (typeof window === "undefined") return null;
  const host = window as Window & {
    SpeechRecognition?: new () => BrowserRecognition;
    webkitSpeechRecognition?: new () => BrowserRecognition;
  };
  return host.SpeechRecognition ?? host.webkitSpeechRecognition ?? null;
}

/** Web Speech API. El callback recibe el borrador completo; quien llama no debe enviarlo. */
export function usePrometeoDictation(language: DictationLanguage, onDraft: (draft: string) => void) {
  const copy = dictationCopy(language);
  const [listening, setListening] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const recognitionRef = useRef<BrowserRecognition | null>(null);
  const baseRef = useRef("");

  function stop() {
    recognitionRef.current?.stop();
    recognitionRef.current = null;
    setListening(false);
  }

  function start(currentDraft: string) {
    const Ctor = recognitionConstructor();
    if (!Ctor) {
      setNotice(copy.unavailable);
      setListening(false);
      return;
    }
    stop();
    const recognition = new Ctor();
    recognition.lang = dictationLocale(language);
    recognition.interimResults = true;
    recognition.continuous = false;
    baseRef.current = currentDraft;
    recognition.onresult = (event) => {
      let transcript = "";
      for (let index = 0; index < event.results.length; index += 1) {
        const result = event.results[index];
        transcript = result?.[0]?.transcript ?? transcript;
      }
      onDraft(applyDictationTranscript(baseRef.current, transcript));
    };
    recognition.onerror = () => {
      setNotice(copy.unavailable);
      setListening(false);
    };
    recognition.onend = () => setListening(false);
    recognitionRef.current = recognition;
    setNotice(copy.listening);
    setListening(true);
    try {
      recognition.start();
    } catch {
      setNotice(copy.unavailable);
      setListening(false);
    }
  }

  return { listening, notice, start, stop, supported: recognitionConstructor() !== null };
}
