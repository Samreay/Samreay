<script lang="ts">
  import { Handle, Position, type NodeProps } from '@xyflow/svelte';
  import { getContext } from 'svelte';
  import type { DecisionFlowNode } from '../../../lib/flowchart-layout';

  let { id, data }: NodeProps<DecisionFlowNode> = $props();

  const isNodeDimmed = getContext<((nodeId: string) => boolean) | undefined>('isNodeDimmed');
  const isDimmed = $derived(isNodeDimmed?.(id) ?? false);

  const getPulsingNodes = getContext<() => Set<string>>('pulsingNodes');
  const isPulsing = $derived(getPulsingNodes?.().has(id) ?? false);

  const isStart = id === 'd_start';
  const enterQuiz = getContext<((nodeId?: string) => void) | undefined>('enterQuiz');

</script>

<!--
  Four cardinal handles per node so `flowchart-layout.ts` can attach
  each edge to whichever side faces its other endpoint. With
  `ConnectionMode.Loose` on the parent `<SvelteFlow>` the same handle
  can serve as either source OR target end (so we don't have to ship
  eight handles per node), and the page-level CSS makes them invisible:
  `.svelte-flow__handle { opacity: 0; pointer-events: none; }`.
-->
<Handle type="source" position={Position.Top} id="top" />
<Handle type="source" position={Position.Right} id="right" />
<Handle type="source" position={Position.Bottom} id="bottom" />
<Handle type="source" position={Position.Left} id="left" />

<div
  class={['decision-node', data.size === 'large' && 'decision-node--large', isPulsing && 'decision-node--pulse', isDimmed && 'flowchart-dim', isStart && 'decision-node--start', !isStart && 'decision-node--entry']}
  style:--decision-accent={data.accent.line}
  style:--node-flash-color={data.accent.line}
  role="button"
  tabindex={0}
  onclick={() => enterQuiz?.(id)}
  onkeydown={(e) => { if (e.key === 'Enter' || e.key === ' ') enterQuiz?.(id); }}
  aria-label={isStart ? 'Start Here — click to start quiz' : `Start quiz from: ${data.prompt}`}
>
  <p class="decision-node__prompt">{data.prompt}</p>
  {#if isStart}
    <p class="decision-node__quiz-hint">🎯 Click for quiz</p>
  {/if}
</div>
