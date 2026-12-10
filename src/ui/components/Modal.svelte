<script lang="ts">
  import type { Snippet } from 'svelte';
  import Icon from './Icon.svelte';

  interface Props {
    open: boolean;
    title: string;
    onclose: () => void;
    children: Snippet;
    wide?: boolean;
    /** A big window whose content does its own scrolling (the Field Guide). */
    large?: boolean;
  }
  let { open, title, onclose, children, wide = false, large = false }: Props = $props();

  let dialog: HTMLDialogElement;

  // The native <dialog> traps focus, handles Esc and restores focus on close.
  $effect(() => {
    if (open && !dialog.open) dialog.showModal();
    else if (!open && dialog.open) dialog.close();
  });
</script>

<dialog
  bind:this={dialog}
  class:wide
  class:large
  aria-label={title}
  {onclose}
  onclick={(e) => {
    if (e.target === dialog) onclose();
  }}
>
  {#if open}
    <div class="frame">
      <header>
        <h2>{title}</h2>
        <button class="btn btn-ghost btn-icon" aria-label="Close" onclick={onclose}>
          <Icon name="close" size={24} />
        </button>
      </header>
      <div class="body" class:scroll={!large}>{@render children()}</div>
    </div>
  {/if}
</dialog>

<style>
  dialog {
    padding: 0;
    border: 0;
    background: transparent;
    color: var(--ui-text);
    width: min(560px, calc(100vw - 24px));
    max-height: calc(100dvh - 48px);
  }
  dialog.wide {
    width: min(820px, calc(100vw - 24px));
  }
  dialog.large {
    width: min(1120px, calc(100vw - 24px));
    height: min(900px, calc(100dvh - 48px));
  }
  dialog.large .frame {
    height: 100%;
  }
  dialog.large .body {
    flex: 1;
    padding: 0;
    overflow: hidden;
  }
  dialog::backdrop {
    background: rgb(0 0 0 / 0.6);
  }
  .frame {
    display: flex;
    flex-direction: column;
    max-height: calc(100dvh - 48px);
    background: var(--ui-panel);
    border: 4px solid var(--ui-panel-hi);
    box-shadow: 8px 8px 0 0 var(--c0);
  }
  header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 8px 8px 8px 16px;
    border-bottom: 2px solid var(--c0);
  }
  h2 {
    margin: 0;
    font-size: 14px;
    color: var(--ui-accent);
  }
  .body {
    padding: 16px;
    min-height: 0;
  }
</style>
