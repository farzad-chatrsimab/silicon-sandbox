<script lang="ts">
  import { emptyBoard } from '../../engine';
  import { prebuiltComputer } from '../../boards/prebuilt';
  import Icon from '../components/Icon.svelte';
  import Modal from '../components/Modal.svelte';
  import { doc } from '../state/doc.svelte';
  import {
    deleteBoard,
    listBoards,
    loadBoard,
    persistent,
    saveBoard,
    type SavedBoard,
  } from '../state/persist';
  import { exportBoard, importBoardFile, LONG_LINK, shareLink } from '../state/share';
  import { toast } from '../state/toast.svelte';

  interface Props {
    open: 'boards' | 'share' | null;
    onclose: () => void;
    /** A board is about to replace the current one (the canvas re-fits). */
    onload: () => void;
  }
  let { open, onclose, onload }: Props = $props();

  let saved = $state<SavedBoard[]>([]);
  let confirmDelete = $state<string | null>(null);
  let confirmNew = $state<'empty' | 'prebuilt' | null>(null);
  let link = $state('');
  let fileInput: HTMLInputElement | undefined = $state();

  async function refresh(): Promise<void> {
    saved = await listBoards();
  }

  $effect(() => {
    if (open === 'boards') void refresh();
    if (open === 'share') link = shareLink(doc.board);
    confirmDelete = null;
    confirmNew = null;
  });

  /** Is the current board safely stored somewhere other than the autosave? */
  const safe = $derived(doc.board.parts.length === 0 || (doc.savedId !== null && !doc.dirtySinceSave));

  async function save(asNew = false): Promise<void> {
    const entry = await saveBoard(doc.board, asNew ? undefined : (doc.savedId ?? undefined));
    doc.savedId = entry.id;
    doc.dirtySinceSave = false;
    toast(
      `Saved “${entry.name}” to My boards${persistent() ? '' : ' (for this visit only: this browser blocks storage)'}`,
      'ok',
    );
    await refresh();
  }

  async function openSaved(id: string): Promise<void> {
    const r = await loadBoard(id);
    if (!r) {
      toast('That board could not be opened.', 'error');
      return;
    }
    onload();
    doc.load(r.board, id);
    if (r.problems.length) toast(`Opened with fixes: ${r.problems[0]}`, 'warn', 6000);
    else toast(`Opened “${r.board.name}”`, 'ok');
    onclose();
  }

  async function remove(id: string): Promise<void> {
    if (confirmDelete !== id) {
      confirmDelete = id;
      return;
    }
    await deleteBoard(id);
    if (doc.savedId === id) doc.savedId = null;
    confirmDelete = null;
    toast('Board deleted.', 'info');
    await refresh();
  }

  function fresh(kind: 'empty' | 'prebuilt'): void {
    if (!safe && confirmNew !== kind) {
      confirmNew = kind;
      return;
    }
    onload();
    doc.load(kind === 'empty' ? emptyBoard() : prebuiltComputer());
    onclose();
  }

  async function copyLink(): Promise<void> {
    try {
      await navigator.clipboard.writeText(link);
      toast('Link copied! Anyone who opens it gets their own copy to remix.', 'ok');
    } catch {
      toast('Couldn’t copy automatically: select the link and copy it.', 'warn');
    }
  }

  async function importFile(): Promise<void> {
    const file = fileInput?.files?.[0];
    if (!file) return;
    try {
      const r = await importBoardFile(file);
      onload();
      doc.load(r.board);
      toast(
        r.problems.length ? `Imported with fixes: ${r.problems[0]}` : `Imported “${r.board.name}”`,
        r.problems.length ? 'warn' : 'ok',
        6000,
      );
      onclose();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'That file could not be imported.', 'error', 6000);
    } finally {
      if (fileInput) fileInput.value = '';
    }
  }

  const when = (ms: number) =>
    new Date(ms).toLocaleString(undefined, {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
</script>

<Modal open={open !== null} title={open === 'share' ? 'Share & files' : 'Boards'} {onclose}>
  {#if open === 'boards'}
    <section>
      <h3>This board</h3>
      <p class="row">
        <b class="cur">{doc.board.name}</b>
        <span class="muted">
          {doc.board.parts.length} parts{doc.savedId
            ? doc.dirtySinceSave
              ? ' · changed since saved'
              : ' · saved'
            : ' · not in My boards yet'}
        </span>
      </p>
      <div class="buttons">
        <button class="btn btn-primary" onclick={() => save(false)}>
          <Icon name="save" size={16} />
          {doc.savedId ? 'Save' : 'Save to My boards'}
        </button>
        {#if doc.savedId}<button class="btn" onclick={() => save(true)}>
            <Icon name="copy" size={16} /> Save as a copy
          </button>{/if}
      </div>
      <p class="muted small">Your board is also autosaved in this browser as you work.</p>
    </section>

    <section>
      <h3>Start over</h3>
      <div class="buttons">
        <button class="btn" class:btn-danger={confirmNew === 'empty'} onclick={() => fresh('empty')}>
          <Icon name="grid" size={16} />
          {confirmNew === 'empty' ? 'Replace this board?' : 'Empty board'}
        </button>
        <button class="btn" class:btn-danger={confirmNew === 'prebuilt'} onclick={() => fresh('prebuilt')}>
          <Icon name="chip" size={16} />
          {confirmNew === 'prebuilt' ? 'Replace this board?' : 'Prebuilt computer'}
        </button>
      </div>
      {#if confirmNew}<p class="warn small">
          This board isn’t in My boards. Click again to replace it anyway, or save it first.
        </p>{/if}
    </section>

    <section>
      <h3>My boards</h3>
      {#if saved.length}
        <ul class="list">
          {#each saved as b (b.id)}
            <li class:current={b.id === doc.savedId}>
              <span class="info">
                <b>{b.name}</b>
                <span class="muted small">{b.parts} parts · {when(b.updated)}</span>
              </span>
              <button class="btn btn-sm" onclick={() => openSaved(b.id)}>Open</button>
              <button
                class="btn btn-sm"
                class:btn-danger={confirmDelete === b.id}
                onclick={() => remove(b.id)}
                aria-label="Delete {b.name}"
              >
                {#if confirmDelete === b.id}Delete for good?{:else}<Icon name="trash" size={16} />{/if}
              </button>
            </li>
          {/each}
        </ul>
      {:else}
        <p class="muted">Nothing saved yet. Boards you save appear here.</p>
      {/if}
    </section>
  {:else if open === 'share'}
    <section>
      <h3>Share link</h3>
      <p class="small">
        The whole board is packed into the link, so it works without any server. Whoever opens it gets their
        own copy.
      </p>
      <div class="linkrow">
        <input
          type="text"
          readonly
          value={link}
          aria-label="Share link"
          onfocus={(e) => e.currentTarget.select()}
        />
        <button class="btn btn-primary" onclick={copyLink}><Icon name="copy" size={16} /> Copy</button>
      </div>
      {#if link.length > LONG_LINK}
        <p class="warn small">
          This link is long ({link.length.toLocaleString()} characters). Some chat apps cut long links short: if
          it doesn’t open, share a file instead.
        </p>
      {/if}
    </section>
    <section>
      <h3>Files</h3>
      <p class="small">
        A board file (.board.json) keeps everything, including custom chips and disk contents.
      </p>
      <div class="buttons">
        <button class="btn" onclick={() => exportBoard(doc.board)}>
          <Icon name="download" size={16} /> Export file
        </button>
        <button class="btn" onclick={() => fileInput?.click()}>
          <Icon name="upload" size={16} /> Import file
        </button>
        <input
          bind:this={fileInput}
          type="file"
          accept=".json,application/json"
          hidden
          onchange={importFile}
        />
      </div>
      <p class="muted small">
        Importing replaces the board on screen. It’s autosaved, but save it to My boards first if you want to
        keep it.
      </p>
    </section>
  {/if}
</Modal>

<style>
  section {
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 12px 0;
    border-bottom: 2px solid var(--c0);
  }
  section:first-child {
    padding-top: 0;
  }
  section:last-child {
    border-bottom: 0;
    padding-bottom: 0;
  }
  h3 {
    font-size: 10px;
    margin: 0;
    color: var(--ui-text-dim);
    text-transform: uppercase;
  }
  .row {
    display: flex;
    gap: 8px;
    align-items: baseline;
    flex-wrap: wrap;
    margin: 0;
  }
  .cur {
    color: var(--ui-accent);
  }
  .buttons {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }
  .small {
    font-size: 15px;
    margin: 0;
  }
  .warn {
    color: var(--ui-warn);
  }
  .list {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 4px;
  }
  .list li {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 6px 8px;
    background: var(--c0);
    border: 2px solid transparent;
  }
  .list li.current {
    border-color: var(--ui-accent);
  }
  .info {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
  }
  .info b {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .linkrow {
    display: flex;
    gap: 8px;
  }
  .linkrow input {
    flex: 1;
    min-width: 0;
    font-size: 16px;
  }
</style>
