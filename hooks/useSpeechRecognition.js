/**
 * useSpeechRecognition — Web Speech API wrapper for live STT.
 *
 * - Accumulates FINAL results into a growing transcript (ref + state).
 * - Exposes interim text separately so the UI can show in-flight words.
 * - Auto-restarts recognition when Chrome ends the session mid-answer
 *   (it does this after silence), until stop() is called.
 *
 * Returns:
 *   supported, listening, transcript, interim,
 *   start(), stop() -> final transcript string, reset()
 */

import { useCallback, useRef, useState } from "react";

export default function useSpeechRecognition() {
  const [supported] = useState(
    () =>
      typeof window !== "undefined" &&
      ("SpeechRecognition" in window || "webkitSpeechRecognition" in window)
  );
  const [listening, setListening] = useState(false);
  const [transcript, setTranscript] = useState("");
  const [interim, setInterim] = useState("");

  const recognitionRef = useRef(null);
  const listeningRef = useRef(false);
  const transcriptRef = useRef("");
  const interimRef = useRef("");

  const start = useCallback(() => {
    if (!supported || listeningRef.current) return false;

    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    const recognition = new SR();
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.lang = "en-US";

    recognition.onresult = (event) => {
      let interimText = "";
      let finalText = "";
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const result = event.results[i];
        if (result.isFinal) finalText += result[0].transcript;
        else interimText += result[0].transcript;
      }
      if (finalText.trim()) {
        transcriptRef.current =
          (transcriptRef.current ? transcriptRef.current + " " : "") +
          finalText.trim();
        setTranscript(transcriptRef.current);
      }
      interimRef.current = interimText;
      setInterim(interimText);
    };

    recognition.onerror = (event) => {
      // "no-speech" and "aborted" are normal lifecycle events; ignore them.
      if (event.error !== "no-speech" && event.error !== "aborted") {
        console.error("Speech recognition error:", event.error);
      }
    };

    // Chrome auto-stops after silence — restart while still listening.
    recognition.onend = () => {
      if (listeningRef.current) {
        try {
          recognition.start();
        } catch {
          /* already started race — harmless */
        }
      }
    };

    recognitionRef.current = recognition;
    listeningRef.current = true;
    setListening(true);
    try {
      recognition.start();
    } catch {
      /* start race — harmless */
    }
    return true;
  }, [supported]);

  const stop = useCallback(() => {
    listeningRef.current = false;
    setListening(false);
    if (recognitionRef.current) {
      recognitionRef.current.abort();
      recognitionRef.current = null;
    }
    const tail = interimRef.current.trim();
    if (tail) {
      transcriptRef.current = `${transcriptRef.current} ${tail}`.trim();
      setTranscript(transcriptRef.current);
      interimRef.current = "";
    }
    setInterim("");
    return transcriptRef.current;
  }, []);

  const reset = useCallback(() => {
    transcriptRef.current = "";
    interimRef.current = "";
    setTranscript("");
    setInterim("");
  }, []);

  return { supported, listening, transcript, interim, start, stop, reset };
}
