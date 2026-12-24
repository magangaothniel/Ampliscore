"use client";

import { useSyncExternalStore } from "react";

const subscribe = () => () => {};

// The server does not know the recipient's time zone. Wait for hydration
// before showing a day so the preview agrees with the local calendar.
export default function ExamDate({ date }: { date: string }) {
  const ready = useSyncExternalStore(subscribe, () => true, () => false);
  return (
    <p>
      Exam · <time dateTime={date}>{ready ? new Date(date).toLocaleDateString("en-US") : "Loading date…"}</time>
    </p>
  );
}
