<script lang="ts">
  import Icon from './Icon.svelte';
  import { toasts } from '../state/toast.svelte';

  const ICON = { info: 'info', ok: 'check', warn: 'warning', error: 'warning', discovery: 'star' } as const;
</script>

<div class="toasts" role="status" aria-live="polite">
  {#each toasts.list as t (t.id)}
    <div class="toast {t.kind}">
      {#if t.kind === 'discovery'}
        <span class="badge" aria-hidden="true"><Icon name={t.icon ?? 'star'} size={24} /></span>
      {:else}
        <Icon name={t.icon ?? ICON[t.kind]} size={16} />
      {/if}
      <span class="body">
        {#if t.title}<b class="title">{t.title}</b>{/if}
        <span>{t.text}</span>
      </span>
      {#if t.action}
        <button
          class="act btn btn-sm"
          onclick={() => {
            t.action?.run();
            toasts.dismiss(t.id);
          }}
        >
          {t.action.label}
        </button>
      {/if}
      <button class="x" aria-label="Dismiss" onclick={() => toasts.dismiss(t.id)}>
        <Icon name="close" size={16} />
      </button>
    </div>
  {/each}
</div>

<style>
  .toasts {
    position: fixed;
    left: 50%;
    bottom: 44px;
    transform: translateX(-50%);
    display: flex;
    flex-direction: column;
    gap: 8px;
    align-items: center;
    z-index: 50;
    pointer-events: none;
    width: min(560px, calc(100vw - 24px));
  }
  .toast {
    pointer-events: auto;
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 8px 8px 8px 12px;
    background: var(--c0);
    color: var(--ui-text);
    border: 2px solid var(--ui-info);
    box-shadow: 4px 4px 0 0 rgb(0 0 0 / 0.5);
    font-size: 17px;
    animation: pop 0.12s steps(3) both;
  }
  .toast.ok {
    border-color: var(--ui-ok);
  }
  .toast.warn {
    border-color: var(--ui-warn);
  }
  .toast.error {
    border-color: var(--ui-danger);
  }
  .toast.discovery {
    border-color: var(--ui-accent);
    align-items: flex-start;
  }
  .body {
    display: flex;
    flex-direction: column;
    gap: 2px;
  }
  .title {
    font-family: var(--font-head);
    font-size: 11px;
    line-height: 1.6;
    color: var(--ui-accent);
  }
  .badge {
    flex: none;
    display: grid;
    place-items: center;
    width: 36px;
    height: 36px;
    background: var(--ui-accent);
    color: var(--c0);
    box-shadow: inset -3px -3px 0 0 rgb(0 0 0 / 0.25);
    animation: shine 0.6s steps(4) 2;
  }
  @keyframes shine {
    50% {
      transform: scale(1.15);
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .badge {
      animation: none;
    }
  }
  .act {
    margin-left: auto;
    flex-shrink: 0;
    align-self: center;
  }
  .x {
    background: none;
    border: 0;
    color: var(--ui-text-dim);
    cursor: pointer;
    padding: 2px;
    display: grid;
  }
  @keyframes pop {
    from {
      transform: translateY(8px);
      opacity: 0;
    }
  }
</style>
