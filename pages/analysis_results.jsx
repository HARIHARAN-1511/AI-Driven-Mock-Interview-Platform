import { useState, useEffect } from "react";
import { motion } from "framer-motion";
import { useRouter } from "next/router";
import Head from "next/head";

import HesitationTimeline from "../components/report/HesitationTimeline";
import SourceChunks from "../components/report/SourceChunks";

const ease = [0.165, 0.84, 0.44, 1];

export default function AnalysisResults() {
  const router = useRouter();
  const [feedback, setFeedback] = useState(null);
  const [analysis, setAnalysis] = useState(null);
  const [jobRole, setJobRole] = useState("");
  const [loading, setLoading] = useState(true);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    try {
      const fb = localStorage.getItem("novaFeedback");
      const an = localStorage.getItem("novaAnalysis");
      const role = localStorage.getItem("novaJobRole");
      if (fb) setFeedback(JSON.parse(fb));
      if (an) setAnalysis(JSON.parse(an));
      if (role) setJobRole(role);
    } catch (e) {
      console.error("Error loading results:", e);
    }
    setLoading(false);
  }, []);

  const handlePracticeAgain = () => {
    localStorage.removeItem("novaQuestions");
    localStorage.removeItem("novaAnswers");
    localStorage.removeItem("novaFeedback");
    localStorage.removeItem("novaAnalysis");
    router.push("/demo");
  };

  const handleShare = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      /* noop */
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-[#080C14] flex items-center justify-center">
        <div className="flex items-center gap-3 text-[#8B9BB4]">
          <svg
            className="animate-spin w-5 h-5"
            fill="none"
            viewBox="0 0 24 24"
          >
            <circle
              className="opacity-25"
              cx="12"
              cy="12"
              r="10"
              stroke="currentColor"
              strokeWidth="4"
            />
            <path
              className="opacity-75"
              fill="currentColor"
              d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z"
            />
          </svg>
          Loading results...
        </div>
      </div>
    );
  }

  if (!feedback) {
    return (
      <div className="min-h-screen bg-[#080C14] flex items-center justify-center">
        <div className="text-center">
          <p className="text-[#8B9BB4] mb-4">
            No interview data found. Complete an interview first.
          </p>
          <button
            onClick={() => router.push("/demo")}
            className="px-6 py-3 rounded-xl bg-[#6C63FF] text-white font-semibold hover:bg-[#5B52EE] transition-all"
          >
            Start Interview
          </button>
        </div>
      </div>
    );
  }

  const textAnalysis = analysis?.text_analysis || {};
  const grammarAnalysis = analysis?.grammar_analysis || {};
  const overallAnalysis = textAnalysis.overall_analysis || {};
  const fillerWords = textAnalysis.filler_words || {};

  const gradeColors = {
    A: { bg: "bg-[#10B981]/20", text: "text-[#10B981]", border: "border-[#10B981]/30" },
    B: { bg: "bg-[#6C63FF]/20", text: "text-[#6C63FF]", border: "border-[#6C63FF]/30" },
    C: { bg: "bg-[#F59E0B]/20", text: "text-[#F59E0B]", border: "border-[#F59E0B]/30" },
    D: { bg: "bg-[#EF4444]/20", text: "text-[#EF4444]", border: "border-[#EF4444]/30" },
    F: { bg: "bg-[#EF4444]/20", text: "text-[#EF4444]", border: "border-[#EF4444]/30" },
  };
  const gc = gradeColors[feedback.grade] || gradeColors.C;

  return (
    <>
      <Head>
        <title>Interview Results — Nova AI</title>
        <meta
          name="description"
          content="Your AI mock interview results and detailed feedback."
        />
      </Head>

      <div className="min-h-screen bg-[#080C14] py-12 px-4">
        <div className="max-w-4xl mx-auto">
          {/* ── Header ── */}
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.7, ease }}
            className="text-center mb-12"
          >
            <div className="w-16 h-16 rounded-full bg-gradient-to-br from-[#6C63FF] to-[#00D4FF] flex items-center justify-center text-white text-2xl font-bold mx-auto mb-4 animate-glow">
              N
            </div>
            <h1 className="text-3xl font-bold text-[#F0F4FF] mb-2">
              Interview Complete
            </h1>
            <p className="text-[#8B9BB4]">
              {jobRole} · {new Date().toLocaleDateString()}
            </p>
          </motion.div>

          {/* ── Score Hero ── */}
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.1, duration: 0.7, ease }}
            className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-8"
          >
            {/* Overall score (center, larger) */}
            <div className="bg-[#0F1520] border border-[#6C63FF]/30 rounded-2xl p-8 text-center md:col-span-1">
              {/* Conic gradient circle */}
              <div
                style={{
                  width: 120,
                  height: 120,
                  borderRadius: "50%",
                  background: `conic-gradient(#6C63FF ${
                    (feedback.overall_score || 0) * 3.6
                  }deg, #1A2535 0deg)`,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  margin: "0 auto 16px",
                }}
              >
                <div
                  style={{
                    width: 96,
                    height: 96,
                    borderRadius: "50%",
                    background: "#0F1520",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                  }}
                >
                  <span className="text-3xl font-black text-[#F0F4FF]">
                    {feedback.overall_score || 0}
                  </span>
                </div>
              </div>
              <div
                className={`inline-block px-4 py-1 rounded-full font-bold text-lg mb-3 ${gc.bg} ${gc.text} border ${gc.border}`}
              >
                Grade: {feedback.grade || "C"}
              </div>
              <p className="text-[#8B9BB4] text-sm leading-relaxed">
                {feedback.summary || "No summary available."}
              </p>
            </div>

            {/* Communication score */}
            <div className="bg-[#0F1520] border border-[#1A2535] rounded-2xl p-6 text-center flex flex-col justify-center">
              <p className="text-[#8B9BB4] text-sm mb-3">Communication</p>
              <p className="text-4xl font-black text-[#00D4FF]">
                {feedback.communication_score || 0}
              </p>
              <p className="text-[#8B9BB4] text-xs mt-1">out of 100</p>
              <div className="w-full bg-[#1A2535] rounded-full h-1.5 mt-4">
                <motion.div
                  initial={{ width: 0 }}
                  animate={{
                    width: `${feedback.communication_score || 0}%`,
                  }}
                  transition={{ duration: 1, ease }}
                  className="h-1.5 rounded-full bg-gradient-to-r from-[#00D4FF] to-[#00A3CC]"
                />
              </div>
            </div>

            {/* Technical score */}
            <div className="bg-[#0F1520] border border-[#1A2535] rounded-2xl p-6 text-center flex flex-col justify-center">
              <p className="text-[#8B9BB4] text-sm mb-3">Technical</p>
              <p className="text-4xl font-black text-[#6C63FF]">
                {feedback.technical_score || 0}
              </p>
              <p className="text-[#8B9BB4] text-xs mt-1">out of 100</p>
              <div className="w-full bg-[#1A2535] rounded-full h-1.5 mt-4">
                <motion.div
                  initial={{ width: 0 }}
                  animate={{ width: `${feedback.technical_score || 0}%` }}
                  transition={{ duration: 1, ease }}
                  className="h-1.5 rounded-full bg-gradient-to-r from-[#6C63FF] to-[#5B52EE]"
                />
              </div>
            </div>
          </motion.div>

          {/* ── Strengths & Improvements ── */}
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.2, duration: 0.7, ease }}
            className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-8"
          >
            {/* Strengths */}
            <div className="bg-[#0F1520] border border-[#10B981]/30 rounded-2xl p-6">
              <h3 className="text-[#F0F4FF] font-semibold mb-4 flex items-center gap-2">
                <span className="w-6 h-6 rounded-full bg-[#10B981]/20 flex items-center justify-center text-[#10B981] text-xs">
                  ✓
                </span>
                Strengths
              </h3>
              <ul className="space-y-3">
                {(feedback.strengths || []).map((s, i) => (
                  <li key={i} className="flex items-start gap-3">
                    <span className="text-[#10B981] mt-0.5 flex-shrink-0 text-sm">
                      ✓
                    </span>
                    <span className="text-[#8B9BB4] text-sm leading-relaxed">
                      {s}
                    </span>
                  </li>
                ))}
              </ul>
            </div>

            {/* Improvements */}
            <div className="bg-[#0F1520] border border-[#F59E0B]/30 rounded-2xl p-6">
              <h3 className="text-[#F0F4FF] font-semibold mb-4 flex items-center gap-2">
                <span className="w-6 h-6 rounded-full bg-[#F59E0B]/20 flex items-center justify-center text-[#F59E0B] text-xs">
                  !
                </span>
                Areas for Improvement
              </h3>
              <ul className="space-y-3">
                {(feedback.improvements || []).map((s, i) => (
                  <li key={i} className="flex items-start gap-3">
                    <span className="text-[#F59E0B] mt-0.5 flex-shrink-0 text-sm">
                      →
                    </span>
                    <span className="text-[#8B9BB4] text-sm leading-relaxed">
                      {s}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          </motion.div>

          {feedback.ai_feedback === false && (
            <p className="mb-8 p-3 rounded-xl bg-[#F59E0B]/10 border border-[#F59E0B]/20 text-[#F59E0B] text-sm">
              AI feedback was unavailable, so the summary and tips above are
              standard text. Check the API key in your .env file.
            </p>
          )}

          <div className="mb-8">
            <HesitationTimeline timeline={feedback.hesitation_timeline} />
          </div>

          {/* ── Per-Question Breakdown ── */}
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.3, duration: 0.7, ease }}
            className="mb-8"
          >
            <h3 className="text-[#F0F4FF] font-semibold mb-4">
              Per-Question Breakdown
            </h3>
            <div className="space-y-3">
              {(feedback.questions || []).map((qs, i) => (
                <div
                  key={i}
                  className="bg-[#0F1520] border border-[#1A2535] rounded-xl p-5"
                >
                  <p className="text-[#F0F4FF] text-sm font-medium mb-3">
                    Q{i + 1}{qs.type === "followup" ? " (follow-up)" : ""}: {qs.question}
                  </p>
                  <div className="flex items-center gap-3">
                    <div className="flex-1 bg-[#1A2535] rounded-full h-2">
                      <motion.div
                        initial={{ width: 0 }}
                        animate={{
                          width: `${qs.score || 0}%`,
                        }}
                        transition={{ duration: 0.8, ease }}
                        className="h-2 rounded-full bg-gradient-to-r from-[#6C63FF] to-[#00D4FF]"
                      />
                    </div>
                    <span className="text-[#F0F4FF] text-sm font-semibold w-16 text-right">
                      {qs.score}/100
                    </span>
                  </div>
                  <p className="text-[#8B9BB4] text-xs mt-2">
                    Depth {qs.depth?.depth_score ?? 0}/100 ·{" "}
                    {qs.delivery?.word_count ?? 0} words ·{" "}
                    {qs.filler_words?.total ?? 0} filler words
                    {qs.delivery?.words_per_minute
                      ? ` · ${qs.delivery.words_per_minute} wpm`
                      : ""}
                  </p>
                  <p className="text-[#8B9BB4]/80 text-xs mt-2 whitespace-pre-wrap">
                    Your answer: {qs.answer}
                  </p>
                  <SourceChunks
                    sources={qs.sources}
                    groundingQuality={qs.grounding_quality}
                  />
                </div>
              ))}
            </div>
          </motion.div>

          {/* ── Communication Metrics ── */}
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.4, duration: 0.7, ease }}
            className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-8"
          >
            {/* Filler words */}
            <div className="bg-[#0F1520] border border-[#1A2535] rounded-xl p-5">
              <p className="text-[#8B9BB4] text-xs uppercase tracking-wider mb-2">
                Filler Words
              </p>
              <p className="text-2xl font-bold text-[#F0F4FF] mb-1">
                {fillerWords.total || 0}
              </p>
              {fillerWords.summary &&
                Object.keys(fillerWords.summary).length > 0 && (
                  <div className="flex flex-wrap gap-1 mt-2">
                    {Object.entries(fillerWords.summary).map(
                      ([word, count]) => (
                        <span
                          key={word}
                          className="text-xs bg-[#F59E0B]/10 text-[#F59E0B] px-2 py-0.5 rounded-full border border-[#F59E0B]/20"
                        >
                          {word} ×{String(count)}
                        </span>
                      )
                    )}
                  </div>
                )}
            </div>

            {/* Grammar errors */}
            <div className="bg-[#0F1520] border border-[#1A2535] rounded-xl p-5">
              <p className="text-[#8B9BB4] text-xs uppercase tracking-wider mb-2">
                Grammar Errors
              </p>
              {grammarAnalysis.checked === false ? (
                <>
                  <p className="text-2xl font-bold mb-1 text-[#8B9BB4]">—</p>
                  <p className="text-[#8B9BB4] text-xs">Not checked</p>
                </>
              ) : (
                <>
              <p
                className={`text-2xl font-bold mb-1 ${
                  (grammarAnalysis.total_errors || 0) === 0
                    ? "text-[#10B981]"
                    : "text-[#EF4444]"
                }`}
              >
                {grammarAnalysis.total_errors || 0}
              </p>
              <p className="text-[#8B9BB4] text-xs">
                {(grammarAnalysis.total_errors || 0) === 0
                  ? "No grammar issues detected"
                  : `${grammarAnalysis.total_errors} issue(s) found`}
              </p>
                </>
              )}
            </div>

            {/* Sentiment */}
            <div className="bg-[#0F1520] border border-[#1A2535] rounded-xl p-5">
              <p className="text-[#8B9BB4] text-xs uppercase tracking-wider mb-2">
                Overall Sentiment
              </p>
              <p className="text-2xl font-bold text-[#F0F4FF] mb-1">
                {(() => {
                  const s = overallAnalysis.overall_sentiment || "";
                  if (s.includes("Positive")) return "😊 Positive";
                  if (s.includes("Negative")) return "😟 Negative";
                  return "😐 Neutral";
                })()}
              </p>
              <p className="text-[#8B9BB4] text-xs">
                Polarity:{" "}
                {overallAnalysis.average_polarity
                  ? overallAnalysis.average_polarity.toFixed(2)
                  : "N/A"}
              </p>
            </div>
          </motion.div>

          {/* ── Recommended Resources ── */}
          {feedback.recommended_resources &&
            feedback.recommended_resources.length > 0 && (
              <motion.div
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.5, duration: 0.7, ease }}
                className="bg-[#0F1520] border border-[#1A2535] rounded-2xl p-6 mb-8"
              >
                <h3 className="text-[#F0F4FF] font-semibold mb-4">
                  Recommended Resources
                </h3>
                {feedback.recommended_resources.map((r, i) => (
                  <div
                    key={i}
                    className={`text-[#6C63FF] hover:text-[#00D4FF] text-sm flex items-center gap-2 py-2.5 transition-colors ${
                      i < feedback.recommended_resources.length - 1
                        ? "border-b border-[#1A2535]"
                        : ""
                    }`}
                  >
                    <span>→</span>
                    {r}
                  </div>
                ))}
              </motion.div>
            )}

          {/* ── Action Buttons ── */}
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.6, duration: 0.7, ease }}
            className="flex flex-col sm:flex-row gap-3 no-print"
          >
            <button
              onClick={handlePracticeAgain}
              className="flex-1 py-3.5 rounded-xl font-semibold text-white bg-gradient-to-r from-[#6C63FF] to-[#5B52EE] hover:shadow-[0_0_20px_rgba(108,99,255,0.3)] transition-all"
            >
              Practice Again
            </button>
            <button
              onClick={() => window.print()}
              className="flex-1 py-3.5 rounded-xl font-semibold text-[#8B9BB4] bg-[#0F1520] border border-[#1A2535] hover:border-[#6C63FF]/30 hover:text-[#F0F4FF] transition-all"
            >
              Download Report (PDF)
            </button>
            <button
              onClick={handleShare}
              className="flex-1 py-3.5 rounded-xl font-semibold text-[#8B9BB4] bg-[#0F1520] border border-[#1A2535] hover:border-[#6C63FF]/30 hover:text-[#F0F4FF] transition-all"
            >
              {copied ? "✓ Copied!" : "Share Results"}
            </button>
          </motion.div>

          {/* Footer */}
          <p className="text-center text-[#8B9BB4]/30 text-xs mt-10 no-print">
            Powered by Nova AI · 100% Free
          </p>
        </div>
      </div>
    </>
  );
}