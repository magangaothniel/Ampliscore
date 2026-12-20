import type { Metadata } from "next";
import PublicCalculator from "@/components/PublicCalculator";

const title = "Final Grade Calculator";
const description = "What do I need on my final exam? Calculate the minimum score to reach your target course grade for free.";
const url = "/final-grade-calculator";
export const metadata: Metadata = {
  title, description, alternates: { canonical: url },
  openGraph: { title, description, url, type: "website", images: ["/api/og"] },
};

export default function Page() {
  return <PublicCalculator final />;
}
