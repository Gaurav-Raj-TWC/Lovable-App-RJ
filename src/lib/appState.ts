import { queryOptions, useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { SlideTimerStyle } from "@/lib/slide-timer";

export interface AppState {
  currentQuarter: number;
  currentYear: number;
  /** Admin setting: include Pillar Scorecard slides in Present mode and PDF export. */
  includePillarScorecards: boolean;
  slideTimerEnabled: boolean;
  slideTimerStyle: SlideTimerStyle;
}

export async function fetchAppState(): Promise<AppState> {
  const { data, error } = await supabase
    .from("app_state")
    .select("current_quarter, current_year, include_pillar_scorecards, slide_timer_enabled, slide_timer_style")
    .eq("id", true)
    .maybeSingle();
  if (error) throw error;
  if (!data) {
    return {
      currentQuarter: 1,
      currentYear: new Date().getFullYear(),
      includePillarScorecards: true,
      slideTimerEnabled: false,
      slideTimerStyle: "timer",
    };
  }
  return {
    currentQuarter: data.current_quarter,
    currentYear: data.current_year,
    includePillarScorecards: data.include_pillar_scorecards,
    slideTimerEnabled: data.slide_timer_enabled,
    slideTimerStyle: data.slide_timer_style === "light" ? "light" : "timer",
  };
}

export const appStateQueryOptions = () =>
  queryOptions({ queryKey: ["app_state"], queryFn: fetchAppState });

export function useAppState() {
  return useQuery(appStateQueryOptions());
}

/** Admin-only (enforced by RLS): toggle Pillar Scorecard slides on or off. */
export async function setIncludePillarScorecards(include: boolean): Promise<void> {
  const { error } = await supabase
    .from("app_state")
    .update({ include_pillar_scorecards: include })
    .eq("id", true);
  if (error) throw error;
}

/** Admin-only (enforced by RLS): slide timer in Present mode. */
export async function setSlideTimerSettings(settings: {
  enabled?: boolean;
  style?: SlideTimerStyle;
}): Promise<void> {
  const { error } = await supabase
    .from("app_state")
    .update({
      ...(settings.enabled !== undefined ? { slide_timer_enabled: settings.enabled } : {}),
      ...(settings.style ? { slide_timer_style: settings.style } : {}),
    })
    .eq("id", true);
  if (error) throw error;
}

export function formatQuarter(state: AppState | undefined | null): string {
  if (!state) return "";
  return `Q${state.currentQuarter} ${state.currentYear}`;
}
