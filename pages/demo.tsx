import { useState, useRef, useEffect } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { useRouter } from "next/router";
import Head from "next/head";

const ROLES = [
  { id: "Machine Learning", label: "Machine Learning" },
  { id: "Backend", label: "Backend" },
  { id: "Frontend", label: "Frontend" },
  { id: "AI", label: "Artificial Intelligence" },
  { id: "Behavioral", label: "Behavioral" },
];

const ease = [0.165, 0.84, 0.44, 1];
const TOTAL_STEPS = 4;

export default function Demo() {
  const router = useRouter();
  const [step, setStep] = useState(1);
  const [selectedRole, setSelectedRole] = useState("");

  // JD state
  const [jdMode, setJdMode] = useState<"paste" | "upload">("paste");
  const [jdText, setJdText] = useState("");
  const [jdFileName, setJdFileName] = useState("");
  const [isParsingJd, setIsParsingJd] = useState(false);
  const [jdError, setJdError] = useState("");

  // Resume state
  const [resumeText, setResumeText] = useState("");
  const [resumeFile, setResumeFile] = useState<File | null>(null);
  const [isUploading, setIsUploading] = useState(false);
  const [uploadSuccess, setUploadSuccess] = useState(false);
  const [resumeError, setResumeError] = useState("");

  // Coverage preview (computed when leaving the resume step)
  const [skillsPreview, setSkillsPreview] = useState<{
    matched: string[];
    gaps: string[];
  } | null>(null);

  // Camera + start
  const [cameraReady, setCameraReady] = useState(false);
  const [cameraError, setCameraError] = useState("");
  const [isStarting, setIsStarting] = useState(false);
  const [startError, setStartError] = useState("");

  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);

  useEffect(() => {
    return () => {
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((track) => track.stop());
      }
    };
  }, []);

  useEffect(() => {
    if (step === TOTAL_STEPS) startCamera();
  }, [step]);

  const startCamera = async () => {
    try {
      const stream = await navigator.mediaDevices
        .getUserMedia({ video: true, audio: true })
        .catch(() => navigator.mediaDevices.getUserMedia({ audio: true }));
      streamRef.current = stream;
      if (videoRef.current) videoRef.current.srcObject = stream;
      setCameraReady(true);
      setCameraError("");
    } catch (err: any) {
      setCameraError(
        "Could not access camera/microphone. You can still continue and type your answers."
      );
      setCameraReady(false);
    }
  };

  // ── JD handlers ──────────────────────────────────────────────────────
  const handleJdUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setIsParsingJd(true);
    setJdError("");
    try {
      const formData = new FormData();
      formData.append("file", file);
      const res = await fetch("/api/parse-jd", { method: "POST", body: formData });
      if (!res.ok) throw new Error("Failed to parse JD");
      const data = await res.json();
      setJdText(data.jd_text);
      setJdFileName(file.name);
    } catch (err) {
      console.error("JD upload error:", err);
      // Only plain text can be read in the browser; a PDF would load as garbage.
      if (file.name.toLowerCase().endsWith(".txt")) {
        setJdText(await file.text());
        setJdFileName(file.name);
      } else {
        setJdText("");
        setJdError("Could not read this file. Try another PDF or a TXT file.");
      }
    } finally {
      setIsParsingJd(false);
    }
  };

  // ── Resume handler (unchanged behavior) ──────────────────────────────
  const handleResumeUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setResumeFile(file);
    setIsUploading(true);
    setResumeError("");
    setUploadSuccess(false);

    try {
      const formData = new FormData();
      formData.append("file", file);
      const res = await fetch("/api/parse-resume", {
        method: "POST",
        body: formData,
      });
      if (!res.ok) throw new Error("Failed to parse resume");
      const data = await res.json();
      setResumeText(data.resume_text);
      setUploadSuccess(true);
    } catch (err) {
      console.error("Resume upload error:", err);
      // Only plain text can be read in the browser; a PDF would load as garbage.
      if (file.name.toLowerCase().endsWith(".txt")) {
        setResumeText(await file.text());
        setUploadSuccess(true);
      } else {
        setResumeText("");
        setResumeError("Could not read this file. Try another PDF or a TXT file.");
      }
    } finally {
      setIsUploading(false);
    }
  };

  // Leaving the resume step: build a quick matched/gaps preview.
  const goFromResumeToCamera = async (resume: string) => {
    setStep(TOTAL_STEPS);
    if (!jdText.trim() && !resume.trim()) return;
    try {
      const [jdRes, resumeRes] = await Promise.all([
        jdText.trim()
          ? fetch("/api/extract-entities", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ text: jdText }),
            }).then((r) => r.json())
          : Promise.resolve({ skills: [] }),
        resume.trim()
          ? fetch("/api/extract-entities", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ text: resume }),
            }).then((r) => r.json())
          : Promise.resolve({ skills: [] }),
      ]);
      const jdNames = new Set<string>(
        ((jdRes.skills || []) as { name: string }[]).map((s) => s.name)
      );
      const resumeNames = new Set<string>(
        ((resumeRes.skills || []) as { name: string }[]).map((s) => s.name)
      );
      // Array.from (not spread) — safe under the project's ES5 target.
      const matched = Array.from(jdNames).filter((n) => resumeNames.has(n));
      const gaps = Array.from(jdNames).filter((n) => !resumeNames.has(n));
      setSkillsPreview({
        matched: matched.slice(0, 10) as string[],
        gaps: gaps.slice(0, 10) as string[],
      });
    } catch (err) {
      console.error("Skills preview failed:", err);
    }
  };

  // ── Start: create the grounded session ───────────────────────────────
  const handleStartInterview = async () => {
    setIsStarting(true);
    setStartError("");
    try {
      const res = await fetch("/api/start-session", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          resume_text: resumeText,
          jd_text: jdText,
          job_role: selectedRole,
          num_questions: 5,
        }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.detail || "Could not start the interview session");
      }
      const data = await res.json();

      localStorage.setItem("novaSessionId", data.session_id);
      localStorage.setItem("novaJobRole", selectedRole);
      localStorage.setItem("novaResumeText", resumeText);
      localStorage.setItem("novaJdText", jdText);
      localStorage.setItem(
        "novaCoverageSummary",
        JSON.stringify(data.coverage_summary || {})
      );

      if (streamRef.current)
        streamRef.current.getTracks().forEach((t) => t.stop());
      router.push("/video_interview");
    } catch (err: any) {
      console.error("Start session error:", err);
      setStartError(
        err.message ||
          "Could not reach the Nova backend. Is it running on port 8000?"
      );
    } finally {
      setIsStarting(false);
    }
  };

  const canLeaveJd = jdText.trim().length > 40;

  return (
    <>
      <Head>
        <title>Nova — Setup Your Interview</title>
        <meta
          name="description"
          content="Set up your personalized AI mock interview with Nova."
        />
      </Head>

      <div className="min-h-screen bg-[#080C14] flex items-center justify-center px-4 py-8">
        {/* Background glows */}
        <div className="fixed inset-0 overflow-hidden pointer-events-none">
          <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[500px] h-[500px] rounded-full bg-[#6C63FF]/8 blur-[120px]" />
          <div className="absolute top-1/4 right-1/4 w-[300px] h-[300px] rounded-full bg-[#00D4FF]/5 blur-[80px]" />
        </div>

        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.6, ease }}
          className="w-full max-w-lg relative z-10"
        >
          {/* Step indicator */}
          <div className="flex items-center justify-center gap-2 mb-8">
            {[1, 2, 3, 4].map((n) => (
              <div key={n} className="flex items-center gap-2">
                <div
                  className={`w-8 h-8 rounded-full flex items-center justify-center text-sm font-semibold transition-all ${
                    step === n
                      ? "bg-[#6C63FF] text-white"
                      : step > n
                      ? "bg-[#10B981] text-white"
                      : "bg-[#1A2535] text-[#8B9BB4]"
                  }`}
                >
                  {step > n ? "✓" : n}
                </div>
                {n < TOTAL_STEPS && (
                  <div
                    className={`w-8 h-0.5 ${
                      step > n ? "bg-[#10B981]" : "bg-[#1A2535]"
                    }`}
                  />
                )}
              </div>
            ))}
          </div>

          {/* Card */}
          <div className="bg-[#0F1520] border border-[#1A2535] rounded-2xl p-8">
            <AnimatePresence mode="wait">
              {/* ── STEP 1: Role Selection ── */}
              {step === 1 && (
                <motion.div
                  key="step1"
                  initial={{ opacity: 0, x: 20 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, x: -20 }}
                  transition={{ duration: 0.3, ease }}
                >
                  <h1 className="text-2xl font-bold text-[#F0F4FF] mb-2">
                    What role are you practicing for?
                  </h1>
                  <p className="text-sm text-[#8B9BB4] mb-8">
                    Nova will ground every question in your documents
                  </p>

                  <div className="grid grid-cols-2 gap-3">
                    {ROLES.map((role, i) => (
                      <button
                        key={role.id}
                        onClick={() => setSelectedRole(role.id)}
                        className={`border rounded-xl p-4 cursor-pointer transition-all text-left ${
                          i === ROLES.length - 1 ? "col-span-2" : ""
                        } ${
                          selectedRole === role.id
                            ? "border-[#6C63FF] bg-[#6C63FF]/10 text-[#F0F4FF]"
                            : "border-[#1A2535] bg-[#080C14] text-[#8B9BB4] hover:border-[#6C63FF]/30 hover:bg-[#6C63FF]/5"
                        }`}
                      >
                        <span className="font-medium text-sm">{role.label}</span>
                      </button>
                    ))}
                  </div>

                  <button
                    onClick={() => setStep(2)}
                    disabled={!selectedRole}
                    className="w-full mt-6 bg-[#6C63FF] hover:bg-[#5B52EE] text-white font-semibold py-3 rounded-xl transition-all disabled:opacity-40 disabled:cursor-not-allowed"
                  >
                    Continue →
                  </button>
                </motion.div>
              )}

              {/* ── STEP 2: Job Description ── */}
              {step === 2 && (
                <motion.div
                  key="step2"
                  initial={{ opacity: 0, x: 20 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, x: -20 }}
                  transition={{ duration: 0.3, ease }}
                >
                  <h2 className="text-2xl font-bold text-[#F0F4FF] mb-2">
                    Paste the job description
                  </h2>
                  <p className="text-sm text-[#8B9BB4] mb-6">
                    Nova cross-references this against your resume to decide
                    what to probe — gaps first
                  </p>

                  {/* Mode toggle */}
                  <div className="flex gap-2 mb-4">
                    {(["paste", "upload"] as const).map((m) => (
                      <button
                        key={m}
                        onClick={() => setJdMode(m)}
                        className={`px-4 py-1.5 rounded-full text-xs font-medium transition-all cursor-pointer border ${
                          jdMode === m
                            ? "bg-[#6C63FF]/15 border-[#6C63FF]/50 text-[#F0F4FF]"
                            : "bg-transparent border-[#1A2535] text-[#8B9BB4] hover:border-[#6C63FF]/30"
                        }`}
                      >
                        {m === "paste" ? "Paste text" : "Upload file"}
                      </button>
                    ))}
                  </div>

                  {jdMode === "paste" ? (
                    <textarea
                      value={jdText}
                      onChange={(e) => setJdText(e.target.value)}
                      placeholder={
                        "Paste the full job description here…\n\ne.g. responsibilities, requirements, preferred qualifications…"
                      }
                      rows={9}
                      className="w-full bg-[#080C14] border border-[#1A2535] focus:border-[#6C63FF]/50 rounded-xl p-4 text-sm text-[#F0F4FF] placeholder-[#8B9BB4]/40 resize-y outline-none transition-colors"
                    />
                  ) : (
                    <div className="border-2 border-dashed border-[#1A2535] hover:border-[#6C63FF]/50 rounded-xl p-8 text-center transition-all">
                      <input
                        type="file"
                        accept=".pdf,.txt"
                        onChange={handleJdUpload}
                        className="hidden"
                        id="jd-upload"
                      />
                      <label htmlFor="jd-upload" className="cursor-pointer block">
                        {jdText ? (
                          <div className="text-[#10B981]">
                            <span className="text-3xl block mb-2">✓</span>
                            <p className="font-medium text-sm">{jdFileName}</p>
                          </div>
                        ) : (
                          <>
                            <p className="text-[#8B9BB4] mb-1 text-sm">
                              Click to choose the JD file
                            </p>
                            <p className="text-xs text-[#8B9BB4]/60">
                              PDF or TXT · Max 10MB
                            </p>
                          </>
                        )}
                      </label>
                    </div>
                  )}

                  {jdError && (
                    <p className="mt-3 text-sm text-[#EF4444]">{jdError}</p>
                  )}

                  {isParsingJd && (
                    <p className="mt-3 text-sm text-[#6C63FF]">Parsing JD…</p>
                  )}

                  <div className="flex gap-3 mt-6">
                    <button
                      onClick={() => setStep(1)}
                      className="px-5 py-3 rounded-xl font-semibold text-[#8B9BB4] bg-[#080C14] border border-[#1A2535] hover:border-[#6C63FF]/30 transition-all text-sm"
                    >
                      ← Back
                    </button>
                    <button
                      onClick={() => setStep(3)}
                      disabled={!canLeaveJd}
                      className="flex-1 py-3 rounded-xl font-semibold text-white bg-[#6C63FF] hover:bg-[#5B52EE] transition-all text-sm disabled:opacity-40 disabled:cursor-not-allowed"
                    >
                      Continue →
                    </button>
                  </div>
                </motion.div>
              )}

              {/* ── STEP 3: Resume Upload ── */}
              {step === 3 && (
                <motion.div
                  key="step3"
                  initial={{ opacity: 0, x: 20 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, x: -20 }}
                  transition={{ duration: 0.3, ease }}
                >
                  <h2 className="text-2xl font-bold text-[#F0F4FF] mb-2">
                    Upload your resume
                  </h2>
                  <p className="text-sm text-[#8B9BB4] mb-8">
                    Questions will cite exact sections of this resume
                  </p>

                  <div className="border-2 border-dashed border-[#1A2535] hover:border-[#6C63FF]/50 rounded-xl p-10 text-center cursor-pointer transition-all">
                    <input
                      type="file"
                      accept=".pdf,.txt"
                      onChange={handleResumeUpload}
                      className="hidden"
                      id="resume-upload"
                    />
                    <label htmlFor="resume-upload" className="cursor-pointer block">
                      {uploadSuccess ? (
                        <div className="text-[#10B981]">
                          <span className="text-4xl block mb-3">✓</span>
                          <p className="font-medium">{resumeFile?.name}</p>
                        </div>
                      ) : (
                        <>
                          <div className="text-4xl mb-3">📄</div>
                          <p className="text-[#8B9BB4] mb-1">
                            {resumeFile
                              ? resumeFile.name
                              : "Click to choose your resume"}
                          </p>
                          <p className="text-xs text-[#8B9BB4]/60">
                            PDF or TXT · Max 10MB
                          </p>
                        </>
                      )}
                    </label>
                  </div>

                  {resumeError && (
                    <p className="mt-3 text-sm text-[#EF4444]">{resumeError}</p>
                  )}

                  {isUploading && (
                    <div className="mt-4 flex items-center gap-3 text-[#6C63FF]">
                      <svg className="animate-spin w-5 h-5" fill="none" viewBox="0 0 24 24">
                        <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                        <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
                      </svg>
                      <span className="text-sm">Parsing resume...</span>
                    </div>
                  )}

                  <div className="flex gap-3 mt-6">
                    <button
                      onClick={() => setStep(2)}
                      className="px-5 py-3 rounded-xl font-semibold text-[#8B9BB4] bg-[#080C14] border border-[#1A2535] hover:border-[#6C63FF]/30 transition-all text-sm"
                    >
                      ← Back
                    </button>
                    <button
                      onClick={() => {
                        setResumeText("");
                        goFromResumeToCamera("");
                      }}
                      className="px-5 py-3 rounded-xl font-semibold text-[#8B9BB4] hover:text-[#F0F4FF] transition-all text-sm"
                    >
                      Skip for now
                    </button>
                    <button
                      onClick={() => goFromResumeToCamera(resumeText)}
                      className="flex-1 py-3 rounded-xl font-semibold text-white bg-[#6C63FF] hover:bg-[#5B52EE] transition-all text-sm"
                    >
                      Continue →
                    </button>
                  </div>
                </motion.div>
              )}

              {/* ── STEP 4: Camera Check + Coverage Preview ── */}
              {step === TOTAL_STEPS && (
                <motion.div
                  key="step4"
                  initial={{ opacity: 0, x: 20 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, x: -20 }}
                  transition={{ duration: 0.3, ease }}
                >
                  <h2 className="text-2xl font-bold text-[#F0F4FF] mb-2">
                    Ready to begin
                  </h2>
                  <p className="text-sm text-[#8B9BB4] mb-6">
                    Make sure your camera and mic are working
                  </p>

                  <div className="relative rounded-xl overflow-hidden border border-[#1A2535] bg-black aspect-video mb-4">
                    <video
                      ref={videoRef}
                      autoPlay
                      playsInline
                      muted
                      className="w-full h-full object-cover"
                    />
                    {!cameraReady && !cameraError && (
                      <div className="absolute inset-0 flex items-center justify-center bg-[#080C14]">
                        <div className="flex flex-col items-center gap-3 text-[#8B9BB4]">
                          <svg className="animate-spin w-8 h-8" fill="none" viewBox="0 0 24 24">
                            <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                            <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
                          </svg>
                          <span className="text-sm">Accessing camera...</span>
                        </div>
                      </div>
                    )}
                  </div>

                  {cameraError && (
                    <div className="p-4 rounded-xl bg-[#EF4444]/10 border border-[#EF4444]/20 text-[#EF4444] text-sm mb-4">
                      {cameraError}
                    </div>
                  )}

                  {/* Coverage preview */}
                  {skillsPreview &&
                    (skillsPreview.matched.length > 0 ||
                      skillsPreview.gaps.length > 0) && (
                      <div className="bg-[#080C14] border border-[#1A2535] rounded-xl p-4 mb-4">
                        <h3 className="text-[#F0F4FF] font-semibold text-sm mb-3">
                          Coverage Map Preview
                        </h3>
                        {skillsPreview.gaps.length > 0 && (
                          <div className="mb-3">
                            <p className="text-[#F59E0B] text-xs font-medium mb-1.5">
                              JD requirements NOT on your resume — probed first
                            </p>
                            <div className="flex flex-wrap gap-1.5">
                              {skillsPreview.gaps.map((s) => (
                                <span
                                  key={s}
                                  className="text-xs bg-[#F59E0B]/10 text-[#F59E0B] px-2 py-0.5 rounded-full border border-[#F59E0B]/20"
                                >
                                  {s}
                                </span>
                              ))}
                            </div>
                          </div>
                        )}
                        {skillsPreview.matched.length > 0 && (
                          <div>
                            <p className="text-[#10B981] text-xs font-medium mb-1.5">
                              Matched skills — probed for depth
                            </p>
                            <div className="flex flex-wrap gap-1.5">
                              {skillsPreview.matched.map((s) => (
                                <span
                                  key={s}
                                  className="text-xs bg-[#10B981]/10 text-[#10B981] px-2 py-0.5 rounded-full border border-[#10B981]/20"
                                >
                                  {s}
                                </span>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>
                    )}

                  {/* Interview summary */}
                  <div className="bg-[#080C14] border border-[#1A2535] rounded-xl p-4 mb-6">
                    <h3 className="text-[#F0F4FF] font-semibold text-sm mb-3">
                      Interview Details
                    </h3>
                    <div className="grid grid-cols-3 gap-3 text-xs">
                      <div>
                        <span className="text-[#8B9BB4] block">Role</span>
                        <span className="text-[#F0F4FF] font-medium">
                          {selectedRole}
                        </span>
                      </div>
                      <div>
                        <span className="text-[#8B9BB4] block">Resume</span>
                        <span className="text-[#F0F4FF] font-medium">
                          {resumeText ? "Uploaded ✓" : "Skipped"}
                        </span>
                      </div>
                      <div>
                        <span className="text-[#8B9BB4] block">JD</span>
                        <span className="text-[#F0F4FF] font-medium">
                          {jdText ? "Provided ✓" : "Missing"}
                        </span>
                      </div>
                    </div>
                  </div>

                  {startError && (
                    <div className="p-4 rounded-xl bg-[#EF4444]/10 border border-[#EF4444]/20 text-[#EF4444] text-sm mb-4">
                      {startError}
                    </div>
                  )}

                  <div className="flex gap-3">
                    <button
                      onClick={() => {
                        if (streamRef.current)
                          streamRef.current
                            .getTracks()
                            .forEach((t) => t.stop());
                        setStep(3);
                        setCameraReady(false);
                      }}
                      className="px-5 py-3 rounded-xl font-semibold text-[#8B9BB4] bg-[#080C14] border border-[#1A2535] hover:border-[#6C63FF]/30 transition-all text-sm"
                    >
                      ← Back
                    </button>
                    <button
                      onClick={handleStartInterview}
                      disabled={isStarting}
                      className="flex-1 py-3 rounded-xl font-semibold text-white bg-gradient-to-r from-[#6C63FF] to-[#5B52EE] hover:shadow-[0_0_20px_rgba(108,99,255,0.3)] transition-all disabled:opacity-50 flex items-center justify-center gap-2 text-sm"
                    >
                      {isStarting ? (
                        <>
                          <svg className="animate-spin w-4 h-4" fill="none" viewBox="0 0 24 24">
                            <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                            <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
                          </svg>
                          Building coverage map...
                        </>
                      ) : (
                        "Begin Interview with Nova →"
                      )}
                    </button>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          <p className="text-center text-[#8B9BB4]/40 text-xs mt-6">
            Powered by Nova AI · RAG-grounded questions · 100% Free
          </p>
        </motion.div>
      </div>
    </>
  );
}
