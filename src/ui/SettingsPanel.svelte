<script lang="ts">
  import { sfx } from '../audio/sfx';
  import { THEMES, THEME_IDS } from '../styles/palette';
  import { settings } from './state/settings.svelte';

  function seg<T extends string>(key: 'motion' | 'numberFormat' | 'wireStyle', value: T): void {
    (settings.data as unknown as Record<string, unknown>)[key] = value;
    sfx.play('click');
  }
</script>

<div class="settings">
  <fieldset>
    <legend>Sound</legend>
    <label class="row">
      <input type="checkbox" bind:checked={settings.data.sound} onchange={() => sfx.unlock()} />
      <span>Chiptune sound effects</span>
    </label>
    <label class="row">
      <span class="label">Volume</span>
      <input
        type="range"
        min="0"
        max="1"
        step="0.05"
        bind:value={settings.data.volume}
        disabled={!settings.data.sound}
        onchange={() => sfx.play('click')}
        aria-label="Volume"
      />
      <span class="mono">{Math.round(settings.data.volume * 100)}%</span>
    </label>
  </fieldset>

  <fieldset>
    <legend>Screen</legend>
    <label class="row">
      <input type="checkbox" bind:checked={settings.data.crt} />
      <span>CRT effect (scanlines and glow)</span>
    </label>
    <label class="row">
      <input type="checkbox" bind:checked={settings.data.showBoot} />
      <span>Show the BIOS boot screen</span>
    </label>
    <div class="row" role="radiogroup" aria-label="Motion">
      <span class="label">Motion</span>
      {#each [['system', 'Follow system'], ['reduce', 'Reduced'], ['full', 'Full']] as [v, l] (v)}
        <button
          class="btn btn-sm"
          role="radio"
          aria-checked={settings.data.motion === v}
          onclick={() => seg('motion', v)}
        >
          {l}
        </button>
      {/each}
    </div>
  </fieldset>

  <fieldset>
    <legend>Numbers and board</legend>
    <div class="row" role="radiogroup" aria-label="Number format">
      <span class="label">Show values as</span>
      {#each [['hex', 'Hex 2A'], ['bin', 'Binary 0010 1010'], ['dec', 'Decimal 42']] as [v, l] (v)}
        <button
          class="btn btn-sm"
          role="radio"
          aria-checked={settings.data.numberFormat === v}
          onclick={() => seg('numberFormat', v)}
        >
          {l}
        </button>
      {/each}
    </div>
    <div class="row" role="radiogroup" aria-label="Wire style">
      <span class="label">New wires</span>
      {#each [['auto', 'Auto-routed'], ['freehand', 'Freehand']] as [v, l] (v)}
        <button
          class="btn btn-sm"
          role="radio"
          aria-checked={settings.data.wireStyle === v}
          onclick={() => seg('wireStyle', v)}
        >
          {l}
        </button>
      {/each}
    </div>
    <label class="row">
      <input type="checkbox" bind:checked={settings.data.packets} />
      <span>Animated data packets on buses</span>
    </label>
    <label class="row">
      <input type="checkbox" bind:checked={settings.data.minimap} />
      <span>Show minimap</span>
    </label>
    <label class="row">
      <input type="checkbox" bind:checked={settings.data.snap} />
      <span>Snap to grid</span>
    </label>
    <label class="row">
      <input type="checkbox" bind:checked={settings.data.narration} />
      <span>"What's happening?" narration while running (W)</span>
    </label>
    <label class="row">
      <input type="checkbox" bind:checked={settings.data.discoveries} />
      <span>Pop up a badge when you discover something new</span>
    </label>
  </fieldset>

  <fieldset>
    <legend>Palette</legend>
    <div class="themes" role="radiogroup" aria-label="Palette theme">
      {#each THEME_IDS as id (id)}
        {@const t = THEMES[id]}
        <button
          class="theme"
          role="radio"
          aria-checked={settings.data.theme === id}
          class:active={settings.data.theme === id}
          onclick={() => {
            settings.data.theme = id;
            sfx.play('select');
          }}
        >
          <span class="swatches" aria-hidden="true">
            {#each t.colors as c, i (i)}<span style="background:{c}"></span>{/each}
          </span>
          <span class="tname">{t.name}</span>
          <span class="tdesc muted">{t.description}</span>
        </button>
      {/each}
    </div>
  </fieldset>

  <div class="row end">
    <button class="btn" onclick={() => settings.reset()}>Reset to defaults</button>
  </div>
</div>

<style>
  .settings {
    display: flex;
    flex-direction: column;
    gap: 16px;
  }
  fieldset {
    border: 2px solid var(--ui-panel-hi);
    padding: 12px 14px 14px;
    margin: 0;
    display: flex;
    flex-direction: column;
    gap: 10px;
  }
  legend {
    font-family: var(--font-head);
    font-size: 10px;
    color: var(--ui-accent);
    padding: 0 6px;
  }
  .row {
    display: flex;
    align-items: center;
    gap: 10px;
    flex-wrap: wrap;
  }
  .row.end {
    justify-content: flex-end;
  }
  .label {
    min-width: 120px;
  }
  .themes {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(220px, 1fr));
    gap: 10px;
  }
  .theme {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 6px;
    padding: 10px;
    background: var(--c0);
    border: 2px solid var(--ui-panel-hi);
    color: var(--ui-text);
    font: inherit;
    text-align: left;
    cursor: pointer;
  }
  .theme.active {
    border-color: var(--ui-accent);
  }
  .swatches {
    display: grid;
    grid-template-columns: repeat(16, 10px);
    gap: 0;
  }
  .swatches span {
    width: 10px;
    height: 14px;
  }
  .tname {
    font-family: var(--font-head);
    font-size: 10px;
  }
  .tdesc {
    font-size: 15px;
  }
</style>
