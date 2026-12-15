"use client";

/* Planning's two views (rule 30): the Year, and the List, which is the
   Jobs table and its views at its own address (B on
   https://claude.ai/artifact/MiEVqUSPtcWQdndRVUqsLq). */

import { useRouter } from "next/navigation";
import { Tray } from "@/components/parts/tabs";

export const PLANNING_HREF = "/dashboard/planning";
export const PLANNING_LIST_HREF = "/dashboard/jobs";

export function PlanningTray({ value }: { value: "year" | "list" }) {
  const router = useRouter();
  return (
    <Tray
      ariaLabel="Planning's views"
      options={[
        { value: "year", label: "Year" },
        { value: "list", label: "List" },
      ]}
      value={value}
      onChange={(v) => router.push(v === "year" ? PLANNING_HREF : PLANNING_LIST_HREF)}
    />
  );
}
