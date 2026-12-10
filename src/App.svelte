<script lang="ts">
  import { sfx } from './audio/sfx';
  import BootScreen from './ui/BootScreen.svelte';
  import PageShell from './ui/components/PageShell.svelte';
  import { href } from './ui/route';
  import { router } from './ui/router.svelte';
  import StartMenu from './ui/StartMenu.svelte';
  import { settings } from './ui/state/settings.svelte';
  import { visit } from './ui/state/visit';

  // The start menu arrives first; every other page loads the first time it's opened
  // (the sandbox brings the engine and the board with it, the guide its 95 entries).
  const pages = {
    sandbox: () => import('./ui/sandbox/Sandbox.svelte'),
    settings: () => import('./ui/SettingsPanel.svelte'),
    guide: () => import('./ui/guide/GuideBrowser.svelte'),
    scenarios: () => import('./ui/scenarios/ScenarioGallery.svelte'),
    challenges: () => import('./ui/challenges/ChallengeList.svelte'),
  };

  // Show the BIOS only on a cold start of the menu (shared links jump straight in).
  let booted = $state(!settings.data.showBoot || router.route.name !== 'menu');

  $effect(() => {
    sfx.setEnabled(settings.data.sound);
    sfx.setVolume(settings.data.volume);
  });

  // The start menu offers "Continue" when there is a board to go back to.
  let canContinue = $state(false);
  $effect(() => {
    if (router.route.name !== 'menu') return;
    if (visit.boardOpened) canContinue = true;
    else void import('./ui/state/persist').then((m) => m.hasAutosave()).then((yes) => (canContinue = yes));
  });

  function unlockAudio(): void {
    sfx.unlock();
  }
</script>

<svelte:window onpointerdown={unlockAudio} onkeydown={unlockAudio} />

{#if !booted}
  <BootScreen onDone={() => (booted = true)} />
{:else if router.route.name === 'menu'}
  <StartMenu {canContinue} />
{:else if router.route.name === 'sandbox'}
  {#await pages.sandbox()}
    {@render loading()}
  {:then { default: Sandbox }}
    <Sandbox />
  {:catch}
    {@render failed()}
  {/await}
{:else if router.route.name === 'settings'}
  <PageShell title="Settings" subtitle="Saved in this browser.">
    {#await pages.settings()}
      {@render loading()}
    {:then { default: SettingsPanel }}
      <SettingsPanel />
    {:catch}
      {@render failed()}
    {/await}
  </PageShell>
{:else if router.route.name === 'guide'}
  <PageShell title="Field Guide" subtitle="Every part, idea, instruction and tool, explained." fill>
    {#await pages.guide()}
      {@render loading()}
    {:then { default: GuideBrowser }}
      <GuideBrowser
        id={router.route.params[0] ?? null}
        onnavigate={(id) => router.to('guide', id ? [id] : [])}
        ontry={(entry) => router.go(href('sandbox', [], { try: entry.id }))}
      />
    {:catch}
      {@render failed()}
    {/await}
  </PageShell>
{:else if router.route.name === 'scenarios'}
  <PageShell title="Starter scenarios" subtitle="Prebuilt boards to load and remix, in any order.">
    {#await pages.scenarios()}
      {@render loading()}
    {:then { default: ScenarioGallery }}
      <ScenarioGallery />
    {:catch}
      {@render failed()}
    {/await}
  </PageShell>
{:else if router.route.name === 'challenges'}
  <PageShell title="Challenges" subtitle="Optional puzzles, purely for fun.">
    {#await pages.challenges()}
      {@render loading()}
    {:then { default: ChallengeList }}
      <ChallengeList focus={router.route.params[0] ?? null} />
    {:catch}
      {@render failed()}
    {/await}
  </PageShell>
{:else}
  <PageShell title="Lost in the bus" subtitle="404: nothing answered at this address.">
    <p>That page doesn't exist. The data bus is floating!</p>
  </PageShell>
{/if}

{#if settings.data.crt}
  <div class="crt-overlay" aria-hidden="true"></div>
{/if}

{#snippet loading()}
  <p class="loading" role="status">Loading<span class="dots" aria-hidden="true">...</span></p>
{/snippet}

{#snippet failed()}
  <div class="loading failed" role="alert">
    <p>That page didn't arrive. Maybe the connection dropped, or a new version was just published.</p>
    <button class="btn btn-primary" onclick={() => location.reload()}>Reload</button>
  </div>
{/snippet}

<style>
  .loading {
    display: grid;
    place-items: center;
    gap: 14px;
    min-height: 40vh;
    margin: 0;
    font-family: var(--font-head);
    font-size: 12px;
    color: var(--ui-text-dim);
    text-align: center;
  }
  .loading.failed {
    font-family: var(--font-body);
    font-size: 18px;
    align-content: center;
  }
  .loading.failed p {
    margin: 0;
    max-width: 40ch;
  }
  .dots {
    display: inline-block;
    width: 3ch;
    text-align: left;
    overflow: hidden;
    vertical-align: bottom;
    animation: dots 1.2s steps(4) infinite;
  }
  @keyframes dots {
    from {
      width: 0;
    }
    to {
      width: 4ch;
    }
  }
</style>
