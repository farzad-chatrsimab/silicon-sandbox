<script lang="ts">
  /**
   * On a small phone the sandbox is cramped: say so kindly, once a visit, and offer the
   * parts that work well on a small screen. Looking around anyway is always allowed.
   */
  import Modal from '../components/Modal.svelte';
  import PixelArt from '../components/PixelArt.svelte';
  import { href } from '../route';
  import { dock } from '../state/dock.svelte';

  const KEY = 'silicon-sandbox:phone-ok';
  const QUERY = '(max-width: 560px)';

  /** A cramped phone, an arrow, and a roomy monitor with a little computer on it. */
  const ART = [
    '.............33333333333333333333333333.',
    '.............36666666666666666666666663.',
    '.............36611111666666666111116663.',
    '.333333333...36618881999999999188816663.',
    '.366666663...36611111666666666111116663.',
    '.361161163...3666a6a66666666666a6a66663.',
    '.369969963...36667676666666666676766663.',
    '.3666666639..36667777777777777777766663.',
    '.361111663.9.36666666661111116666666663.',
    '.361cc1663..936666666661cccc16666666663.',
    '.361111663.9.36666666661111116666666663.',
    '.3666666639..36666666666666666666666663.',
    '.366666663...36666666666666666666666663.',
    '.333353333...33333333333333333333338333.',
    '.333333333..............4444............',
    '....................444444444444........',
  ];

  const seen = (): boolean => {
    try {
      return sessionStorage.getItem(KEY) === '1';
    } catch {
      return false;
    }
  };

  let small = $state(typeof window !== 'undefined' && window.matchMedia(QUERY).matches);
  let dismissed = $state(seen());

  $effect(() => {
    const mq = window.matchMedia(QUERY);
    const update = () => (small = mq.matches);
    mq.addEventListener('change', update);
    return () => mq.removeEventListener('change', update);
  });

  function lookAround(): void {
    dismissed = true;
    try {
      sessionStorage.setItem(KEY, '1');
    } catch {
      // Private mode: the notice may come back next time, which is fine.
    }
    // Give the board the whole screen; the tools are one tap away.
    dock.close();
  }
</script>

<Modal open={small && !dismissed} title="Best on a bigger screen" onclose={lookAround}>
  <div class="notice">
    <PixelArt rows={ART} scale={6} label="A cramped phone screen next to a roomy monitor" class="art" />
    <p>
      Silicon Sandbox is a workbench: the board, the parts drawer and the code editor all want room to spread
      out. On a phone you can look around, run things and read the Field Guide, but building is much nicer on
      a tablet or a computer.
    </p>
    <div class="actions">
      <button class="btn btn-primary" onclick={lookAround}>Look around anyway</button>
      <a class="btn" href={href('guide')}>Read the Field Guide</a>
      <a class="btn btn-ghost" href={href('menu')}>Back to the start menu</a>
    </div>
    <p class="tip">Tip: turn your phone sideways for a wider board. Pinch to zoom, drag to pan.</p>
  </div>
</Modal>

<style>
  .notice {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 14px;
    text-align: center;
  }
  .notice :global(.art) {
    max-width: 100%;
    height: auto;
  }
  p {
    margin: 0;
  }
  .actions {
    display: flex;
    flex-direction: column;
    align-items: stretch;
    gap: 8px;
    width: 100%;
    max-width: 300px;
  }
  .actions > * {
    justify-content: center;
  }
  .tip {
    color: var(--ui-text-dim);
    font-size: 15px;
  }
</style>
