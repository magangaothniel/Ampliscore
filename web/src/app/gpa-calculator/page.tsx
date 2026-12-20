import type { Metadata } from "next";
import PublicCalculator from "@/components/PublicCalculator";

const title = "College Semester and Cumulative GPA Calculator";
const description = "Calculate your credit-weighted semester and cumulative college GPA on a 4.0 scale. No login required.";
const url = "/gpa-calculator";
export const metadata: Metadata = {
  title, description, alternates: { canonical: url },
  openGraph: { title, description, url, type: "website", images: ["/api/og"] },
};

export default function Page() {
  return <PublicCalculator />;
}
