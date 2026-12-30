/**
 * useInterviewAudio — Nova's browser audio engine.
 *
 * Owns three jobs over one getUserMedia stream:
 *
 *  1. LIVE WAVEFORM  — Web Audio AnalyserNode computes RMS amplitude each
 *     frame while an answer is being recorded; exposed as `liveLevels`
 *     (throttled to ~12fps to keep re-renders cheap).
 *
 *  2. PAUSE / HESITATION TIMELINE — while tracking an answer, continuous
 *     silence below SILENCE_RMS opens a "pause"; when speech resumes the
 *     pause is committed with its offset from answer start. Pauses >=
 *     HESITATION_THRESHOLD_SEC raise a live `hesitationFlag`.
 *     The browser owns sample-accurate timing — far more reliable than
 *     decoding compressed audio server-side.
 *
 *  3. RAW RECORDING  — MediaRecorder captures the audio track separately
 *     from the transcript (pause timing lives in the waveform, not words),
 *     producing a playback URL per answer.
 *
 * Returns:
 *   streamReady, error, liveLevels, hesitationFlag,
 *   startStream(), stopStream(),
 *   startAnswer(), stopAnswer() -> Promise<{pauses, durationSec, recordingUrl}>
 */

import { useCallback, useEffect, useRef, useState } from "react";
import {
  PAUSE_THRESHOLD_SEC,
  HESITATION_THRESHOLD_SEC,
  SILENCE_RMS,
} from "../lib/constants";

const LEVEL_BARS = 24;
const LEVEL_UPDATE_MS = 80;

export default function useInterviewAudio() {
  const [streamReady, setStreamReady] = useState(false);
  const [stream, setStream] = useState(null);
  const [error, setError] = useState("");
  const [liveLevels, setLiveLevels] = useState(() => Array(LEVEL_BARS).fill(3));
  const [hesitationFlag, setHesitationFlag] = useState(false);

  const streamRef = useRef(null);
  const pendingRef = useRef(null);
  const mountedRef = useRef(true);
  const audioCtxRef = useRef(null);
  const analyserRef = useRef(null);
  const timeBufRef = useRef(null);

  const trackingRef = useRef(false);
  const rafRef = useRef(null);
  const answerStartRef = useRef(0);
  const pauseStartRef = useRef(null);
  const pausesRef = useRef([]);
  const levelHistoryRef = useRef(Array(LEVEL_BARS).fill(0));
  const lastLevelUpdateRef = useRef(0);

  const recorderRef = useRef(null);
  const recorderChunksRef = useRef([]);

  // ------------------------------------------------------------------
  // STREAM MANAGEMENT
  // ------------------------------------------------------------------

  const openStream = useCallback(async () => {
    try {
      let stream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: true,
          audio: true,
        });
      } catch {
        // No camera (or camera blocked): a microphone alone is enough.
        stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      }
      // The page may have been left while the permission prompt was open.
      if (!mountedRef.current) {
        stream.getTracks().forEach((t) => t.stop());
        return false;
      }
      streamRef.current = stream;

      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      const ctx = new AudioCtx();
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 512;
      source.connect(analyser); // analysis only — no output, no feedback

      audioCtxRef.current = ctx;
      analyserRef.current = analyser;
      timeBufRef.current = new Uint8Array(analyser.fftSize);

      setStream(stream);
      setStreamReady(true);
      setError("");
      return true;
    } catch (err) {
      console.error("Audio stream error:", err);
      setError("Could not access microphone/camera. Please grant permission.");
      return false;
    }
  }, []);

  const startStream = useCallback(() => {
    if (streamRef.current) return Promise.resolve(true);
    if (!pendingRef.current) {
      pendingRef.current = openStream().finally(() => {
        pendingRef.current = null;
      });
    }
    return pendingRef.current;
  }, [openStream]);

  const stopStream = useCallback(() => {
    trackingRef.current = false;
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    if (recorderRef.current && recorderRef.current.state !== "inactive") {
      try {
        recorderRef.current.stop();
      } catch {
        /* already stopped */
      }
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (audioCtxRef.current) {
      audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    analyserRef.current = null;
    setStream(null);
    setStreamReady(false);
  }, []);

  // ------------------------------------------------------------------
  // RMS + PAUSE TRACKING LOOP
  // ------------------------------------------------------------------

  const _loop = useCallback(() => {
    if (!trackingRef.current || !analyserRef.current) return;
    rafRef.current = requestAnimationFrame(_loop);

    const analyser = analyserRef.current;
    analyser.getByteTimeDomainData(timeBufRef.current);

    let sum = 0;
    for (let i = 0; i < timeBufRef.current.length; i++) {
      const v = (timeBufRef.current[i] - 128) / 128;
      sum += v * v;
    }
    const rms = Math.sqrt(sum / timeBufRef.current.length);
    const now = performance.now();

    // --- Waveform history (throttled) ---
    levelHistoryRef.current.push(Math.min(1, rms * 6));
    if (levelHistoryRef.current.length > LEVEL_BARS) {
      levelHistoryRef.current.shift();
    }
    if (now - lastLevelUpdateRef.current >= LEVEL_UPDATE_MS) {
      lastLevelUpdateRef.current = now;
      setLiveLevels(
        levelHistoryRef.current.map((v) => Math.max(3, Math.round(v * 40)))
      );
    }

    // --- Silence state machine ---
    if (rms < SILENCE_RMS) {
      if (pauseStartRef.current === null) {
        pauseStartRef.current = now;
      } else if (
        (now - pauseStartRef.current) / 1000 >= HESITATION_THRESHOLD_SEC
      ) {
        setHesitationFlag(true);
      }
    } else if (pauseStartRef.current !== null) {
      const durationSec = (now - pauseStartRef.current) / 1000;
      if (durationSec >= PAUSE_THRESHOLD_SEC) {
        pausesRef.current.push({
          offset_sec:
            Math.round((pauseStartRef.current - answerStartRef.current) / 100) / 10,
          duration_sec: Math.round(durationSec * 10) / 10,
        });
      }
      pauseStartRef.current = null;
      setHesitationFlag(false);
    }
  }, []);

  // ------------------------------------------------------------------
  // ANSWER TRACKING + RECORDING
  // ------------------------------------------------------------------

  const startAnswer = useCallback(() => {
    if (!streamRef.current) return false;

    pausesRef.current = [];
    pauseStartRef.current = null;
    levelHistoryRef.current = Array(LEVEL_BARS).fill(0);
    answerStartRef.current = performance.now();
    setHesitationFlag(false);
    trackingRef.current = true;
    rafRef.current = requestAnimationFrame(_loop);

    // Raw audio recording, separate from the transcript.
    recorderChunksRef.current = [];
    if (typeof MediaRecorder !== "undefined") {
      try {
        const audioTrack = streamRef.current.getAudioTracks()[0];
        const audioOnly = new MediaStream(audioTrack ? [audioTrack] : []);
        const recorder = new MediaRecorder(audioOnly);
        recorder.ondataavailable = (e) => {
          if (e.data.size > 0) recorderChunksRef.current.push(e.data);
        };
        recorder.start(250);
        recorderRef.current = recorder;
      } catch (err) {
        console.warn("MediaRecorder unavailable — pauses still tracked:", err);
        recorderRef.current = null;
      }
    }
    return true;
  }, [_loop]);

  const stopAnswer = useCallback(() => {
    return new Promise((resolve) => {
      // Nothing was being recorded (typed answer).
      if (!trackingRef.current) {
        resolve({ pauses: [], durationSec: null, recordingUrl: null });
        return;
      }
      // Close any open pause before stopping.
      if (pauseStartRef.current !== null) {
        const durationSec = (performance.now() - pauseStartRef.current) / 1000;
        if (durationSec >= PAUSE_THRESHOLD_SEC) {
          pausesRef.current.push({
            offset_sec:
              Math.round(
                (pauseStartRef.current - answerStartRef.current) / 100
              ) / 10,
            duration_sec: Math.round(durationSec * 10) / 10,
          });
        }
        pauseStartRef.current = null;
      }
      setHesitationFlag(false);
      trackingRef.current = false;
      if (rafRef.current) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      const durationSec = (performance.now() - answerStartRef.current) / 1000;

      const finish = (recordingUrl) => {
        resolve({
          pauses: pausesRef.current.slice(),
          durationSec: Math.round(durationSec * 10) / 10,
          recordingUrl,
        });
      };

      const recorder = recorderRef.current;
      if (recorder && recorder.state !== "inactive") {
        recorder.onstop = () => {
          try {
            const blob = new Blob(recorderChunksRef.current, {
              type: recorder.mimeType || "audio/webm",
            });
            finish(URL.createObjectURL(blob));
          } catch {
            finish(null);
          }
          recorderRef.current = null;
        };
        try {
          recorder.stop();
        } catch {
          finish(null);
        }
      } else {
        finish(null);
      }
    });
  }, []);

  // Cleanup on unmount
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      stopStream();
    };
  }, [stopStream]);

  return {
    stream,
    streamReady,
    error,
    liveLevels,
    hesitationFlag,
    startStream,
    stopStream,
    startAnswer,
    stopAnswer,
  };
}
