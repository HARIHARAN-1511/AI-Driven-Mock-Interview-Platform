"use client";

import Link from "next/link";
import { motion } from "framer-motion";

const ease = [0.165, 0.84, 0.44, 1];

export default function Home() {
  const scrollToHowItWorks = (e: React.MouseEvent) => {
    e.preventDefault();
    document.getElementById("how-it-works")?.scrollIntoView({ behavior: "smooth" });
  };

  return (
    <div className="min-h-screen bg-[#080C14] font-inter overflow-x-hidden">
      {/* ── Navbar ── */}
      <nav className="fixed top-0 w-full z-50 bg-[#080C14]/80 backdrop-blur-md border-b border-[#1A2535]">
        <div className="max-w-6xl mx-auto px-6 h-14 flex items-center justify-between">
          <Link href="/" className="flex items-center gap-2.5 no-underline">
            <div className="w-7 h-7 rounded-full bg-gradient-to-br from-[#6C63FF] to-[#00D4FF]" />
            <span className="font-bold text-[#F0F4FF] text-base">Nova</span>
          </Link>
          <div className="flex items-center gap-6">
            <button
              onClick={scrollToHowItWorks}
              className="text-[#8B9BB4] hover:text-[#F0F4FF] text-sm transition-colors hidden sm:block bg-transparent border-none cursor-pointer"
            >
              How it works
            </button>
            <Link
              href="https://github.com/MohamedArafath205/mock-interviewer"
              target="_blank"
              className="text-[#8B9BB4] hover:text-[#F0F4FF] text-sm transition-colors no-underline hidden sm:block"
            >
              GitHub
            </Link>
            <Link
              href="/demo"
              className="bg-[#6C63FF] hover:bg-[#5B52EE] text-white text-sm font-semibold px-4 py-2 rounded-full transition-all no-underline"
            >
              Start Interview
            </Link>
          </div>
        </div>
      </nav>

      {/* ── Hero Section ── */}
      <section className="relative min-h-screen flex items-center justify-center pt-14">
        {/* Background glow */}
        <div className="absolute inset-0 overflow-hidden pointer-events-none">
          <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[600px] h-[600px] rounded-full bg-[#6C63FF]/10 blur-[120px]" />
          <div className="absolute top-1/3 left-1/3 w-[300px] h-[300px] rounded-full bg-[#00D4FF]/5 blur-[80px]" />
        </div>

        <div className="relative z-10 text-center max-w-4xl mx-auto px-6">
          {/* Badge pill */}
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.1, duration: 0.8, ease }}
          >
            <div className="inline-flex items-center gap-2 bg-[#6C63FF]/10 border border-[#6C63FF]/30 rounded-full px-4 py-1.5 text-sm text-[#6C63FF] font-medium mb-8">
              <span className="w-2 h-2 rounded-full bg-[#6C63FF] animate-pulse" />
              AI-Powered Mock Interviews — Free Forever
            </div>
          </motion.div>

          {/* Heading */}
          <motion.h1
            initial={{ opacity: 0, y: 40 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.2, duration: 0.95, ease }}
            className="text-5xl sm:text-6xl md:text-8xl font-extrabold leading-[0.9] tracking-[-3px] text-[#F0F4FF] mb-0"
          >
            Practice smarter.
            <br />
            Land your{" "}
            <span className="bg-gradient-to-r from-[#6C63FF] to-[#00D4FF] bg-clip-text text-transparent">
              dream
            </span>{" "}
            job.
          </motion.h1>

          {/* Subheading */}
          <motion.p
            initial={{ opacity: 0, y: 30 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.35, duration: 0.85, ease }}
            className="text-base sm:text-lg text-[#8B9BB4] max-w-2xl mx-auto mt-6 leading-relaxed"
          >
            Nova asks resume-aware questions, listens to your answers, and gives
            you a detailed professional feedback report — at zero cost.
          </motion.p>

          {/* CTA Buttons */}
          <motion.div
            initial={{ opacity: 0, y: 30 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.5, duration: 0.75, ease }}
            className="flex flex-col sm:flex-row items-center justify-center gap-4 mt-10"
          >
            <Link
              href="/demo"
              className="bg-gradient-to-r from-[#6C63FF] to-[#5B52EE] text-white font-semibold px-8 py-3.5 rounded-full hover:shadow-[0_0_30px_rgba(108,99,255,0.4)] transition-all active:scale-95 no-underline"
            >
              Start Your Interview
            </Link>
            <button
              onClick={scrollToHowItWorks}
              className="bg-[#0F1520] border border-[#1A2535] text-[#8B9BB4] hover:text-[#F0F4FF] hover:border-[#6C63FF]/50 font-semibold px-8 py-3.5 rounded-full transition-all cursor-pointer"
            >
              See how it works
            </button>
          </motion.div>

          {/* Trust badges */}
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.65, duration: 0.7, ease }}
            className="flex flex-wrap items-center justify-center gap-3 mt-10"
          >
            {[
              "🔒 No credit card",
              "⚡ Powered by Groq + Llama 3",
              "🎤 Browser speech recognition",
            ].map((badge) => (
              <span
                key={badge}
                className="text-xs text-[#8B9BB4] bg-[#0F1520] border border-[#1A2535] rounded-full px-3 py-1"
              >
                {badge}
              </span>
            ))}
          </motion.div>
        </div>
      </section>

      {/* ── Feature Preview Card ── */}
      <section id="how-it-works" className="relative py-24 px-6">
        <motion.div
          initial={{ opacity: 0, y: 40 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true, margin: "-100px" }}
          transition={{ duration: 0.8, ease }}
          className="bg-[#0F1520] border border-[#1A2535] rounded-2xl p-6 max-w-3xl mx-auto overflow-hidden"
        >
          {/* Mock top bar */}
          <div className="flex items-center justify-between mb-6">
            <div className="flex items-center gap-2">
              <div className="w-3 h-3 rounded-full bg-[#EF4444]/60" />
              <div className="w-3 h-3 rounded-full bg-[#F59E0B]/60" />
              <div className="w-3 h-3 rounded-full bg-[#10B981]/60" />
              <span className="text-[#8B9BB4] text-sm ml-3 font-medium">
                Nova Interview
              </span>
            </div>
            <div className="flex items-center gap-2">
              <div className="w-2 h-2 rounded-full bg-[#10B981] animate-pulse" />
              <span className="text-[#10B981] text-xs font-medium">Live</span>
            </div>
          </div>

          {/* Mock interview UI */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {/* Left — Nova */}
            <div className="flex flex-col items-center text-center">
              <div className="w-16 h-16 rounded-full bg-gradient-to-br from-[#6C63FF] to-[#00D4FF] flex items-center justify-center text-white font-bold text-xl mb-3 animate-glow">
                N
              </div>
              <p className="text-[#8B9BB4] text-sm">Nova is listening...</p>
              <div className="bg-[#080C14] border border-[#1A2535] rounded-xl rounded-tl-none p-4 mt-4 text-left w-full">
                <p className="text-[#F0F4FF] text-sm leading-relaxed">
                  Tell me about a project where you solved a complex technical
                  challenge...
                </p>
              </div>
            </div>

            {/* Right — Transcript skeleton */}
            <div className="flex flex-col">
              <div className="flex items-center gap-2 mb-3">
                <div className="w-2 h-2 rounded-full bg-[#10B981] animate-pulse" />
                <span className="text-[#8B9BB4] text-xs font-medium uppercase tracking-wider">
                  Your Answer
                </span>
              </div>
              <div className="space-y-2.5">
                <div className="bg-[#1A2535] rounded h-3 w-full" />
                <div className="bg-[#1A2535] rounded h-3 w-[90%]" />
                <div className="bg-[#1A2535] rounded h-3 w-[75%]" />
                <div className="bg-[#1A2535] rounded h-3 w-[85%]" />
                <div className="bg-[#1A2535] rounded h-3 w-[60%]" />
              </div>
              {/* Mock waveform */}
              <div className="flex items-end gap-[3px] mt-6 h-10 justify-center">
                {[3, 8, 5, 12, 7, 14, 4, 10, 6, 15, 3, 9, 11, 5, 13, 7, 4, 10, 8, 6].map(
                  (h, i) => (
                    <div
                      key={i}
                      className="w-1 rounded-full bg-[#6C63FF]"
                      style={{
                        height: `${h * 2.5}px`,
                        opacity: 0.4 + (h / 15) * 0.6,
                        animation: `float ${1.5 + (i % 3) * 0.5}s ease-in-out infinite`,
                        animationDelay: `${i * 0.08}s`,
                      }}
                    />
                  )
                )}
              </div>
            </div>
          </div>
        </motion.div>
      </section>

      {/* ── How It Works ── */}
      <section className="py-24 px-6">
        <motion.h2
          initial={{ opacity: 0, y: 20 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true }}
          transition={{ duration: 0.7, ease }}
          className="text-3xl font-bold text-[#F0F4FF] text-center mb-12"
        >
          How Nova works
        </motion.h2>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-6 max-w-5xl mx-auto">
          {[
            {
              num: "01",
              icon: (
                <svg className="w-6 h-6 text-[#6C63FF]" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                </svg>
              ),
              title: "Set your role",
              desc: "Choose your target role and upload your resume. Nova personalizes every question for you.",
            },
            {
              num: "02",
              icon: (
                <svg className="w-6 h-6 text-[#00D4FF]" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M19 11a7 7 0 01-7 7m0 0a7 7 0 01-7-7m7 7v4m0 0H8m4 0h4m-4-8a3 3 0 01-3-3V5a3 3 0 116 0v6a3 3 0 01-3 3z" />
                </svg>
              ),
              title: "Answer out loud",
              desc: "Nova asks adaptive questions and listens. Follow-ups dig deeper if your answer needs more.",
            },
            {
              num: "03",
              icon: (
                <svg className="w-6 h-6 text-[#10B981]" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z" />
                </svg>
              ),
              title: "Get your report",
              desc: "Receive a full scored report with strengths, gaps, per-question feedback, and recommended resources.",
            },
          ].map((step, i) => (
            <motion.div
              key={step.num}
              initial={{ opacity: 0, y: 30 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true }}
              transition={{ delay: i * 0.15, duration: 0.7, ease }}
              className="bg-[#0F1520] border border-[#1A2535] rounded-2xl p-6 hover:border-[#6C63FF]/40 transition-all group"
            >
              <span className="text-5xl font-black text-[#6C63FF]/20 block mb-4 group-hover:text-[#6C63FF]/30 transition-colors">
                {step.num}
              </span>
              <div className="mb-3">{step.icon}</div>
              <h3 className="text-lg font-semibold text-[#F0F4FF] mb-2">
                {step.title}
              </h3>
              <p className="text-[#8B9BB4] text-sm leading-relaxed">
                {step.desc}
              </p>
            </motion.div>
          ))}
        </div>
      </section>

      {/* ── Footer ── */}
      <footer className="border-t border-[#1A2535] py-6 text-center">
        <p className="text-[#8B9BB4] text-sm">
          Built with Groq · Llama 3 · Browser Web Speech API · Completely free.
        </p>
      </footer>
    </div>
  );
}
