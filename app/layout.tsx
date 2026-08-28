import "../styles/globals.css";
import { Metadata } from "next";

export const metadata: Metadata = {
  title: "Nova — Free AI Mock Interviewer",
  description:
    "Practice smarter with Nova. AI-powered mock interviews with resume-aware questions, real-time speech recognition, and detailed professional feedback — completely free.",
  openGraph: {
    title: "Nova — Free AI Mock Interviewer",
    description:
      "Practice smarter with Nova. AI-powered mock interviews with personalized questions and professional feedback.",
  },
  twitter: {
    card: "summary_large_image",
    title: "Nova — Free AI Mock Interviewer",
    description:
      "Practice smarter with Nova. AI-powered mock interviews with personalized questions and professional feedback.",
  },
  themeColor: "#080C14",
};

export default async function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body
        className="scroll-smooth antialiased [font-feature-settings:'ss01'] bg-[#080C14]"
        suppressHydrationWarning
      >
        {children}
      </body>
    </html>
  );
}
