import { onDestroy } from 'svelte';

declare global {
  interface Window {
    trackReviewEvent?: {
      (name: 'review_discovery', params: { review_id: string; discovery_source: string; placement: string }): void;
      (name: 'quiz_start' | 'quiz_restart' | 'quiz_back', params: { question: string; step_number: number }): void;
      (name: 'quiz_complete', params: { review_id: string; step_number: number }): void;
      (name: 'quiz_result_click', params: { review_id: string; placement: string }): void;
      (name: 'flowchart_map_pan', params: Record<string, never>): void;
      (name: 'flowchart_map_stop', params: { map_node: string }): void;
      (name: 'flowchart_step', params: { question: string; answer: string; step_number: number; next_question?: string }): void;
      (name: 'review_filter', params: { filter_type: string; filter_value: string; result_count: number }): void;
    };
  }
}

export function trackFilter(type: string, value: string, count: number) {
  window.trackReviewEvent?.('review_filter', {
    filter_type: type,
    filter_value: value,
    result_count: count,
  });
}

// Count a settled search once, including when the reader immediately follows a
// result. Only the presence of a query and the number of matches leave the UI.
export function searchTracker(type: 'search' | 'flowchart_search', count: () => number) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  function flush() {
    if (timer === undefined) return;
    clearTimeout(timer);
    timer = undefined;
    trackFilter(type, 'active', count());
  }
  onDestroy(() => clearTimeout(timer));
  return {
    flush,
    change(active: boolean) {
      clearTimeout(timer);
      timer = undefined;
      if (active) timer = setTimeout(flush, 500);
      else trackFilter(type, 'clear', count());
    },
  };
}
