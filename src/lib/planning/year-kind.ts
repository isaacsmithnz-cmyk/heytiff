import type { PlanKind } from "./year";

/** A category is a project when its role is install and its name says so
    ("Construction Project"); an Install category is the Schedule's, not the
    year's. Maintenance is the role, as Analytics reads it. */
export function kindOfCategory(role: string, name: string | null): PlanKind | null {
  if (role === "maintenance") return "maintenance";
  if (role === "install" && /project|construct/i.test(name ?? "")) return "project";
  return null;
}
