"use client";

import type { ReactNode } from "react";
import { DIAMOND_OFFERED } from "@/lib/planLimits";
import { usePlan } from "@/lib/plan";

/**
 * The policy's parts about Diamond and Stripe. While Diamond isn't offered, only
 * students who ever opened its payment page see them: we still keep their data.
 */
export function DiamondOnly({ children, fallback = null }: { children: ReactNode; fallback?: ReactNode }) {
  const plan = usePlan();
  return DIAMOND_OFFERED || plan.has_customer ? children : fallback;
}
