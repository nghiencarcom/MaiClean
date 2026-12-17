import React from "react";
import type { RiskLevel } from "../types/clean";
import type { Translations } from "../i18n/vi";

export const RiskBadge: React.FC<{ risk: RiskLevel; t: Translations }> = ({
  risk,
  t,
}) => {
  if (risk === "Low") {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-xs font-medium text-emerald-700 dark:text-emerald-400 border border-emerald-500/30">
        <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 dark:bg-emerald-400" />
        {t.common.lowRisk}
      </span>
    );
  }
  if (risk === "Review") {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 px-2.5 py-0.5 text-xs font-medium text-amber-700 dark:text-amber-400 border border-amber-500/30">
        <span className="h-1.5 w-1.5 rounded-full bg-amber-500 dark:bg-amber-400" />
        {t.common.reviewRisk}
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-rose-500/15 px-2.5 py-0.5 text-xs font-medium text-rose-700 dark:text-rose-400 border border-rose-500/30">
      <span className="h-1.5 w-1.5 rounded-full bg-rose-500 dark:bg-rose-400" />
      {t.common.protectedRisk}
    </span>
  );
};
