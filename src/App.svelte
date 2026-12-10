<script lang="ts">
  import { sfx } from './audio/sfx';
  import BootScreen from './ui/BootScreen.svelte';
  import PageShell from './ui/components/PageShell.svelte';
  import ChallengeList from './ui/challenges/ChallengeList.svelte';
  import GuideBrowser from './ui/guide/GuideBrowser.svelte';
  import { href } from './ui/route';
  import ScenarioGallery from './ui/scenarios/ScenarioGallery.svelte';
  import { router } from './ui/router.svelte';
  import Sandbox from './ui/sandbox/Sandbox.svelte';
  import SettingsPanel from './ui/SettingsPanel.svelte';
  import StartMenu from './ui/StartMenu.svelte';
  import { doc } from './ui/state/doc.svelte';
  import { hasAutosave } from './ui/state/persist';
  import { settings } from './ui/state/settings.svelte';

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
    if (doc.loads > 0) canContinue = true;
    else void hasAutosave().then((yes) => (canContinue = yes));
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
  <Sandbox />
{:else if router.route.name === 'settings'}
  <PageShell title="Settings" subtitle="Saved in this browser.">
    <SettingsPanel />
  </PageShell>
{:else if router.route.name === 'guide'}
  <PageShell title="Field Guide" subtitle="Every part, idea, instruction and tool, explained." fill>
    <GuideBrowser
      id={router.route.params[0] ?? null}
      onnavigate={(id) => router.to('guide', id ? [id] : [])}
      ontry={(entry) => router.go(href('sandbox', [], { try: entry.id }))}
    />
  </PageShell>
{:else if router.route.name === 'scenarios'}
  <PageShell title="Starter scenarios" subtitle="Prebuilt boards to load and remix, in any order.">
    <ScenarioGallery />
  </PageShell>
{:else if router.route.name === 'challenges'}
  <PageShell title="Challenges" subtitle="Optional puzzles, purely for fun.">
    <ChallengeList focus={router.route.params[0] ?? null} />
  </PageShell>
{:else}
  <PageShell title="Lost in the bus" subtitle="404: nothing answered at this address.">
    <p>That page doesn't exist. The data bus is floating!</p>
  </PageShell>
{/if}

{#if settings.data.crt}
  <div class="crt-overlay" aria-hidden="true"></div>
{/if}
