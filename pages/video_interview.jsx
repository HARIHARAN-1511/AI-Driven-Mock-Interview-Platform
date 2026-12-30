import { useState, useEffect, useRef, useCallback } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { useRouter } from "next/router";
import Head from "next/head";

import useSpeechRecognition from "../hooks/useSpeechRecognition";
import useInterviewAudio from "../hooks/useInterviewAudio";
import Waveform from "../components/interview/Waveform";
import LiveSidebar from "../components/interview/LiveSidebar";
import { SENTIMENT_SAMPLE_MS } from "../lib/constants";

const ease = [0.165, 0.84, 0.44, 1];

export default function VideoInterview() {
  const router = useRouter();

  // ── Session state ────────────────────────────────────────────────────
  const [sessionId, setSessionId] = useState("");
  const [jobRole, setJobRole] = useState("");
  const [currentQ, setCurrentQ] = useState(null); // {id,type,entity,question,sources,...}
  const [phase, setPhase] = useState("loading"); // loading|question|listening|processing|finishing|done
  const [mainsTotal, setMainsTotal] = useState(0);
  const [mainsDone, setMainsDone] = useState(0);

  // ── Display state ────────────────────────────────────────────────────
  const [displayedMessage, setDisplayedMessage] = useState("");
  const [typedMode, setTypedMode] = useState(false);
  const [typedText, setTypedText] = useState("");
  const [sentimentPoints, setSentimentPoints] = useState([]);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [lastRecordingUrl, setLastRecordingUrl] = useState(null);
  const [showEndConfirm, setShowEndConfirm] = useState(false);
  const [errorBanner, setErrorBanner] = useState("");

  // ── Hooks ────────────────────────────────────────────────────────────
  const speech = useSpeechRecognition();
  const audio = useInterviewAudio();

  const videoRef = useRef(null);
  const bootedRef = useRef(false);
  const submittingRef = useRef(false);

  // ── Boot: load session, open camera, ask first question ─────────────
  useEffect(() => {
    const sid = localStorage.getItem("novaSessionId");
    const role = localStorage.getItem("novaJobRole") || "";
    if (!sid) {
      router.push("/demo");
      return;
    }
    setSessionId(sid);
    setJobRole(role);
    if (!speech.supported) setTypedMode(true);
    audio.startStream().then((ok) => {
      if (!ok) setTypedMode(true);
    });
    // Effects run twice under React Strict Mode; ask for one question only.
    if (!bootedRef.current) {
      bootedRef.current = true;
      fetchNextQuestion(sid);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Attach the live stream to the video element once ready.
  useEffect(() => {
    if (videoRef.current) videoRef.current.srcObject = audio.stream;
  }, [audio.stream]);

  // ── Typewriter effect ────────────────────────────────────────────────
  useEffect(() => {
    if (!currentQ?.question) return;
    let i = 0;
    setDisplayedMessage("");
    const interval = setInterval(() => {
      if (i < currentQ.question.length) {
        setDisplayedMessage(currentQ.question.substring(0, i + 1));
        i++;
      } else {
        clearInterval(interval);
      }
    }, 28);
    return () => clearInterval(interval);
  }, [currentQ]);

  // ── Answer timer ─────────────────────────────────────────────────────
  useEffect(() => {
    if (phase !== "listening") return;
    setElapsedSec(0);
    const t = setInterval(() => setElapsedSec((s) => s + 1), 1000);
    return () => clearInterval(t);
  }, [phase]);

  // ── Sentiment sampling (debounced VADER calls while speaking) ────────
  useEffect(() => {
    if (phase !== "listening") return;
    const timer = setInterval(async () => {
      const tail = (speech.transcript || "").slice(-600);
      if (!tail.trim()) return;
      try {
        const res = await fetch("/api/analyze-text", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ text: tail, include_grammar: false }),
        });
        const data = await res.json();
        const compound =
          data?.text_analysis?.overall_analysis?.average_polarity;
        if (typeof compound === "number") {
          setSentimentPoints((p) => [...p.slice(-11), compound]);
        }
      } catch {
        /* sampling is best-effort */
      }
    }, SENTIMENT_SAMPLE_MS);
    return () => clearInterval(timer);
  }, [phase, speech.transcript]);

  // ── API helpers ──────────────────────────────────────────────────────
  const fetchNextQuestion = useCallback(async (sid) => {
    setPhase("loading");
    try {
      const res = await fetch("/api/next-question", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ session_id: sid }),
      });
      if (!res.ok) throw new Error(`Backend ${res.status}`);
      const data = await res.json();
      if (data.done || !data.question) {
        await finishInterview(sid);
        return;
      }
      if (data.question.type === "main") {
        setMainsTotal((t) => t + 1);
      }
      setCurrentQ(data.question);
      setPhase("question");
    } catch (err) {
      console.error(err);
      setCurrentQ(null);
      setErrorBanner(
        "Lost contact with the Nova backend. Check that it's running on port 8000."
      );
      setPhase("error");
    }
  }, []);

  const finishInterview = useCallback(async (sid) => {
    setPhase("finishing");
    speech.stop();
    audio.stopStream();
    try {
      const res = await fetch("/api/finish-session", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ session_id: sid }),
      });
      if (!res.ok) throw new Error(`Report failed (${res.status})`);
      const report = await res.json();
      localStorage.setItem("novaFeedback", JSON.stringify(report));
      // analysis_results.jsx also reads novaAnalysis for text/grammar metrics.
      // Synthesize a compatible shape from the report's aggregate_metrics.
      const agg = report.aggregate_metrics || {};
      const trend = report.sentiment_trend || [];
      const averagePolarity =
        trend.reduce((sum, pt) => sum + (pt.compound || 0), 0) /
        Math.max(trend.length, 1);
      const analysisCompat = {
        text_analysis: {
          overall_analysis: {
            average_polarity: averagePolarity,
            overall_sentiment:
              averagePolarity > 0.05
                ? "Positive"
                : averagePolarity < -0.05
                ? "Negative"
                : "Neutral",
          },
          filler_words: {
            total: agg.total_fillers || 0,
            summary: agg.filler_summary || {},
          },
        },
        grammar_analysis: {
          total_errors: agg.total_grammar_issues || 0,
          checked: agg.grammar_checked !== false,
          errors: [],
        },
      };
      localStorage.setItem("novaAnalysis", JSON.stringify(analysisCompat));
      // Keep legacy key for any tooling that still reads it.
      localStorage.setItem("novaReport", JSON.stringify(report));
      setPhase("done");
      setTimeout(() => router.push("/analysis_results"), 1500);
    } catch (err) {
      console.error(err);
      setErrorBanner("Could not generate the report. Please try again.");
      setPhase("report_error");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ── Answer submission ────────────────────────────────────────────────
  const submitCurrentAnswer = useCallback(async () => {
    if (!currentQ || submittingRef.current) return;
    submittingRef.current = true;

    // Stop capture first: pauses finalize, recorder flushes.
    const spoken = speech.stop();
    const { pauses, durationSec, recordingUrl } = await audio.stopAnswer();
    if (recordingUrl) setLastRecordingUrl(recordingUrl);

    const answer = (typedMode ? typedText : spoken).trim();
    if (!answer) {
      submittingRef.current = false;
      setPhase("question");
      setErrorBanner("I didn't catch an answer — speak or type one, then submit.");
      return;
    }

    setPhase("processing");
    setErrorBanner("");

    try {
      const res = await fetch("/api/submit-answer", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          session_id: sessionId,
          question_id: currentQ.id,
          answer,
          pauses: typedMode ? [] : pauses,
          duration_sec: typedMode ? null : durationSec,
        }),
      });
      if (!res.ok) throw new Error(`Submit failed (${res.status})`);
      const data = await res.json();

      if (currentQ.type === "main") setMainsDone((d) => d + 1);
      setTypedText("");

      submittingRef.current = false;
      if (data.followup) {
        setCurrentQ(data.followup);
        setPhase("question");
        return;
      }
      if (data.done) {
        await finishInterview(sessionId);
        return;
      }
      await fetchNextQuestion(sessionId);
    } catch (err) {
      console.error(err);
      setErrorBanner("Something went wrong submitting your answer. Try again.");
      setPhase("question");
    } finally {
      submittingRef.current = false;
    }
  }, [
    currentQ, sessionId, typedMode, typedText,
    speech, audio, fetchNextQuestion, finishInterview,
  ]);

  const startListening = useCallback(() => {
    setErrorBanner("");
    speech.reset();
    setLastRecordingUrl(null);
    if (typedMode) {
      setPhase("listening");
      return;
    }
    if (!audio.startAnswer()) {
      setErrorBanner("Microphone unavailable — switch to Type mode below.");
      setTypedMode(true);
      return;
    }
    speech.start();
    setPhase("listening");
  }, [audio, speech, typedMode]);

  // Changing mode mid-answer stops the capture; the answer is then restarted.
  const switchMode = (typed) => {
    if (typed === typedMode) return;
    if (phase === "listening") {
      speech.stop();
      audio.stopAnswer();
      setPhase("question");
    }
    setTypedMode(typed);
  };

  const formatTime = (s) =>
    `${Math.floor(s / 60)}:${(s % 60).toString().padStart(2, "0")}`;

  // ── Status pill ──────────────────────────────────────────────────────
  const getStatusPill = () => {
    switch (phase) {
      case "loading":
        return (
          <span className="inline-flex items-center gap-1.5 text-xs font-medium px-3 py-1 rounded-full bg-[#6C63FF]/10 text-[#6C63FF] border border-[#6C63FF]/20">
            <span className="w-1.5 h-1.5 rounded-full bg-[#6C63FF] animate-pulse" />
            Preparing…
          </span>
        );
      case "question":
        return (
          <span className="inline-flex items-center gap-1.5 text-xs font-medium px-3 py-1 rounded-full bg-[#F59E0B]/10 text-[#F59E0B] border border-[#F59E0B]/20">
            <span className="w-1.5 h-1.5 rounded-full bg-[#F59E0B]" />
            Asking
          </span>
        );
      case "listening":
        return (
          <span className="inline-flex items-center gap-1.5 text-xs font-medium px-3 py-1 rounded-full bg-[#10B981]/10 text-[#10B981] border border-[#10B981]/20">
            <span className="w-1.5 h-1.5 rounded-full bg-[#10B981] animate-pulse" />
            Listening…
          </span>
        );
      case "processing":
      case "finishing":
        return (
          <span className="inline-flex items-center gap-1.5 text-xs font-medium px-3 py-1 rounded-full bg-[#6C63FF]/10 text-[#6C63FF] border border-[#6C63FF]/20">
            <svg className="animate-spin w-3 h-3" fill="none" viewBox="0 0 24 24">
              <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
              <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
            </svg>
            Thinking…
          </span>
        );
      default:
        return null;
    }
  };

  if (phase === "done") {
    return (
      <div className="min-h-screen bg-[#080C14] flex items-center justify-center">
        <div className="text-center">
          <div className="w-16 h-16 rounded-full bg-gradient-to-br from-[#6C63FF] to-[#00D4FF] mx-auto mb-4 animate-glow" />
          <p className="text-[#F0F4FF] font-semibold">Your report is ready!</p>
          <p className="text-[#8B9BB4] text-sm mt-1">Redirecting…</p>
        </div>
      </div>
    );
  }

  return (
    <>
      <Head>
        <title>Nova Interview{jobRole ? ` — ${jobRole}` : ""}</title>
        <meta name="description" content="Live AI mock interview session with Nova" />
      </Head>

      <div className="min-h-screen bg-[#080C14] flex flex-col">
        {/* Top bar */}
        <div className="flex items-center justify-between px-6 py-3 border-b border-[#1A2535]">
          <div className="flex items-center gap-2.5">
            <div className="w-7 h-7 rounded-full bg-gradient-to-br from-[#6C63FF] to-[#00D4FF]" />
            <span className="text-[#F0F4FF] font-semibold text-sm">Nova Interview</span>
          </div>
          <div className="flex items-center gap-4">
            <span className="text-[#8B9BB4] text-xs hidden sm:block">{jobRole}</span>
            <span className="text-[#8B9BB4] text-sm">
              {Math.max(mainsDone, 0)} / {Math.max(mainsTotal, 0)} answered
            </span>
            <button
              onClick={() => setShowEndConfirm(true)}
              className="text-[#8B9BB4] hover:text-[#EF4444] text-sm transition-colors bg-transparent border-none cursor-pointer"
            >
              ✕ End
            </button>
          </div>
        </div>

        {/* End confirmation */}
        <AnimatePresence>
          {showEndConfirm && (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm"
            >
              <motion.div
                initial={{ scale: 0.95, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                exit={{ scale: 0.95, opacity: 0 }}
                className="bg-[#0F1520] border border-[#1A2535] rounded-2xl p-6 max-w-sm w-full mx-4"
              >
                <h3 className="text-[#F0F4FF] font-semibold text-lg mb-2">End interview?</h3>
                <p className="text-[#8B9BB4] text-sm mb-6">
                  Your progress will be lost. Are you sure?
                </p>
                <div className="flex gap-3">
                  <button
                    onClick={() => setShowEndConfirm(false)}
                    className="flex-1 py-2.5 rounded-xl text-[#8B9BB4] bg-[#080C14] border border-[#1A2535] text-sm font-medium hover:border-[#6C63FF]/30 transition-all"
                  >
                    Continue Interview
                  </button>
                  <button
                    onClick={() => {
                      audio.stopStream();
                      speech.stop();
                      router.push("/demo");
                    }}
                    className="flex-1 py-2.5 rounded-xl text-white bg-[#EF4444] hover:bg-[#DC2626] text-sm font-medium transition-all"
                  >
                    End Interview
                  </button>
                </div>
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Main layout */}
        <div className="flex-1 flex flex-col xl:flex-row">
          {/* ── Left: Nova ── */}
          <div className="xl:w-[34%] bg-gradient-to-b from-[#0F1520] to-[#080C14] border-b xl:border-b-0 xl:border-r border-[#1A2535] p-6 flex flex-col items-center">
            <div className="relative mt-6 mb-4">
              {phase === "listening" && (
                <div className="absolute inset-[-12px] rounded-full bg-[#6C63FF]/20 animate-ping" />
              )}
              <div className="w-24 h-24 rounded-full bg-gradient-to-br from-[#6C63FF] to-[#00D4FF] flex items-center justify-center text-white text-3xl font-bold shadow-[0_0_60px_rgba(108,99,255,0.4)] relative z-10">
                N
              </div>
            </div>

            <h2 className="text-lg font-bold text-[#F0F4FF] mb-2">Nova</h2>
            {getStatusPill()}

            {/* Speech bubble */}
            <div className="bg-[#0F1520] border border-[#1A2535] rounded-2xl rounded-tl-none p-5 mt-5 max-w-sm w-full min-h-[110px]">
              {phase === "loading" || phase === "processing" || phase === "finishing" ? (
                <div className="flex items-center gap-2 text-[#8B9BB4]">
                  <div className="flex gap-1">
                    {[0, 150, 300].map((d) => (
                      <div key={d} className="w-2 h-2 rounded-full bg-[#6C63FF] animate-bounce" style={{ animationDelay: `${d}ms` }} />
                    ))}
                  </div>
                  <span className="text-xs">Thinking…</span>
                </div>
              ) : (
                <p className="text-[#F0F4FF] text-sm leading-relaxed">
                  {displayedMessage}
                  <span className="inline-block w-0.5 h-4 bg-[#6C63FF] ml-1 animate-pulse" />
                </p>
              )}
            </div>

            {/* Webcam preview */}
            <div className="mt-5 w-full max-w-sm rounded-xl overflow-hidden border border-[#1A2535] relative">
              {/* eslint-disable-next-line jsx-a11y/media-has-caption */}
              <video
                ref={videoRef}
                autoPlay
                playsInline
                muted
                className="w-full aspect-video object-cover"
              />
              {(!audio.streamReady || !audio.stream?.getVideoTracks().length) && (
                <div className="absolute inset-0 flex items-center justify-center bg-[#080C14] text-[#8B9BB4] text-xs">
                  {audio.error
                    ? "Camera and microphone unavailable. Type your answers."
                    : audio.streamReady
                    ? "No camera detected"
                    : "Camera starting…"}
                </div>
              )}
              {phase === "listening" && (
                <div className="absolute top-2 left-2 bg-[#EF4444]/80 backdrop-blur px-2 py-0.5 rounded-full flex items-center gap-1.5">
                  <div className="w-1.5 h-1.5 rounded-full bg-white animate-pulse" />
                  <span className="text-white text-[10px] font-medium">{formatTime(elapsedSec)}</span>
                </div>
              )}
            </div>

            {/* Progress */}
            <div className="flex gap-2 mt-auto pt-6 w-full max-w-sm">
              {Array.from({ length: Math.max(mainsTotal, 1) }).map((_, i) => (
                <div
                  key={i}
                  className={`h-1 flex-1 rounded-full transition-all ${
                    i < mainsDone ? "bg-[#10B981]" : i === mainsDone ? "bg-[#6C63FF]" : "bg-[#1A2535]"
                  }`}
                />
              ))}
            </div>
          </div>

          {/* ── Center: workspace ── */}
          <div className="xl:w-[44%] p-6 flex flex-col">
            {errorBanner && (
              <div className="mb-4 p-3 rounded-xl bg-[#EF4444]/10 border border-[#EF4444]/20 text-[#EF4444] text-sm">
                {errorBanner}
              </div>
            )}

            {/* Transcript area */}
            <div className="bg-[#0F1520] border border-[#1A2535] rounded-2xl p-5 flex-1 min-h-[220px] flex flex-col mb-4">
              <div className="flex items-center justify-between mb-3">
                <div className="flex items-center gap-2">
                  <div className={`w-2 h-2 rounded-full ${phase === "listening" ? "bg-[#10B981] animate-pulse" : "bg-[#1A2535]"}`} />
                  <span className="text-xs text-[#8B9BB4] font-medium uppercase tracking-wider">
                    Your Answer
                  </span>
                </div>
                {/* Mode toggle */}
                <div className="flex gap-1.5">
                  <button
                    onClick={() => switchMode(false)}
                    disabled={!speech.supported}
                    className={`px-3 py-1 rounded-full text-xs transition-all cursor-pointer border ${
                      !typedMode
                        ? "bg-[#6C63FF]/15 border-[#6C63FF]/50 text-[#F0F4FF]"
                        : "border-[#1A2535] text-[#8B9BB4]"
                    }`}
                  >
                    🎙 Voice
                  </button>
                  <button
                    onClick={() => switchMode(true)}
                    className={`px-3 py-1 rounded-full text-xs transition-all cursor-pointer border ${
                      typedMode
                        ? "bg-[#6C63FF]/15 border-[#6C63FF]/50 text-[#F0F4FF]"
                        : "border-[#1A2535] text-[#8B9BB4]"
                    }`}
                  >
                    ⌨ Type
                  </button>
                </div>
              </div>

              {typedMode ? (
                <textarea
                  value={typedText}
                  onChange={(e) => setTypedText(e.target.value)}
                  placeholder="Type your answer here…"
                  disabled={phase !== "listening"}
                  className="flex-1 w-full bg-transparent text-[#F0F4FF] text-sm leading-relaxed resize-none outline-none placeholder-[#8B9BB4]/40"
                />
              ) : (
                <div className="flex-1 overflow-y-auto">
                  {speech.transcript || speech.interim ? (
                    <p className="text-[#F0F4FF] text-sm leading-relaxed whitespace-pre-wrap">
                      {speech.transcript}{" "}
                      <span className="text-[#8B9BB4]/60 italic">{speech.interim}</span>
                    </p>
                  ) : (
                    <p className="text-[#8B9BB4]/50 text-sm italic">
                      {phase === "listening"
                        ? "Start speaking… your words appear here."
                        : "Your answer will appear here as you speak."}
                    </p>
                  )}
                </div>
              )}

              {/* Recording playback of the previous answer */}
              {lastRecordingUrl && phase !== "listening" && (
                <div className="mt-3 pt-3 border-t border-[#1A2535]">
                  <p className="text-[#8B9BB4]/60 text-[10px] uppercase tracking-wider mb-1">
                    Your last answer (raw audio)
                  </p>
                  <audio src={lastRecordingUrl} controls className="w-full h-8" />
                </div>
              )}
            </div>

            {/* Real waveform */}
            {(phase === "listening" || phase === "question") && (
              <Waveform levels={audio.liveLevels} active={phase === "listening"} />
            )}

            {/* Controls */}
            <div className="mt-4">
              {phase === "question" && currentQ && (
                <button
                  onClick={startListening}
                  className={`w-full py-4 rounded-xl font-semibold text-white transition-all flex items-center justify-center gap-3 ${
                    currentQ.type === "followup"
                      ? "bg-gradient-to-r from-[#00D4FF] to-[#00A3CC] hover:shadow-[0_0_20px_rgba(0,212,255,0.3)]"
                      : "bg-gradient-to-r from-[#6C63FF] to-[#5B52EE] hover:shadow-[0_0_20px_rgba(108,99,255,0.3)]"
                  }`}
                >
                  <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 11a7 7 0 01-7 7m0 0a7 7 0 01-7-7m7 7v4m0 0H8m4 0h4m-4-8a3 3 0 01-3-3V5a3 3 0 116 0v6a3 3 0 01-3 3z" />
                  </svg>
                  {currentQ.type === "followup" ? "Answer Follow-up" : "Start Answering"}
                </button>
              )}

              {(phase === "error" || phase === "report_error") && (
                <button
                  onClick={() => {
                    setErrorBanner("");
                    if (phase === "error") fetchNextQuestion(sessionId);
                    else finishInterview(sessionId);
                  }}
                  className="w-full py-4 rounded-xl font-semibold text-white bg-[#6C63FF] hover:bg-[#5B52EE] transition-all"
                >
                  Retry
                </button>
              )}

              {phase === "listening" && (
                <div className="flex gap-3">
                  <button
                    onClick={submitCurrentAnswer}
                    className="flex-1 py-4 rounded-xl font-semibold text-white bg-[#10B981] hover:bg-[#059669] transition-all flex items-center justify-center gap-2"
                  >
                    ✓ Done Answering
                  </button>
                </div>
              )}

              {(phase === "processing" || phase === "finishing") && (
                <div className="flex items-center justify-center gap-3 py-4 text-[#8B9BB4]">
                  <svg className="animate-spin w-5 h-5" fill="none" viewBox="0 0 24 24">
                    <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                    <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
                  </svg>
                  <span className="text-sm">
                    {phase === "finishing" ? "Building your report…" : "Analyzing your response…"}
                  </span>
                </div>
              )}
            </div>
          </div>

          {/* ── Right: live sidebar ── */}
          <div className="xl:w-[22%] p-4 border-t xl:border-t-0 xl:border-l border-[#1A2535]">
            <LiveSidebar
              transcript={speech.transcript}
              interim={speech.interim}
              listening={phase === "listening"}
              hesitationFlag={audio.hesitationFlag}
              entity={currentQ?.entity}
              sentimentPoints={sentimentPoints}
              elapsedSec={elapsedSec}
            />
          </div>
        </div>
      </div>
    </>
  );
}
