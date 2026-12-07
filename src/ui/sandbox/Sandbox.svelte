<script lang="ts">
  import PageShell from '../components/PageShell.svelte';
  import HeroArt from '../components/HeroArt.svelte';
</script>

<PageShell title="Sandbox" subtitle="The board is being wired up. Check back soon!">
  <div class="soon">
    <HeroArt scale={5} />
    <p>
      The sandbox canvas, parts drawer and simulation engine are landing in the next phases of development.
      Meanwhile, explore the settings and enjoy the BIOS.
    </p>
  </div>
</PageShell>

<style>
  .soon {
    display: flex;
    flex-direction: column;
    gap: 16px;
    align-items: flex-start;
  }
</style>
