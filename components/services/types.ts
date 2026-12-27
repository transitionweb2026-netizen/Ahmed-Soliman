import type { Service, Treatment } from "@/content/types";

/** A service or a treatment: both have their own page at /<locale>/services/<slug>/. */
export type ServiceEntry = { kind: "service"; item: Service } | { kind: "treatment"; item: Treatment };

/** Interface labels the detail view needs (lib/dictionary.ts). */
export type ServiceDetailLabels = {
  /** "Highlights" heading over a service's list. */
  serviceBenefits: string;
  /** "Benefits" heading over a treatment's list. */
  treatmentBenefits: string;
  /** "Sessions" (screen-reader prefix of a treatment's sessions line). */
  sessions: string;
};
