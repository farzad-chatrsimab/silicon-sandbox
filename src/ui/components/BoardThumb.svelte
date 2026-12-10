<script lang="ts">
  /**
   * A small picture of a board, drawn by the real board renderer (so it looks exactly
   * like the sandbox). Used by the scenario gallery and the challenges list.
   */
  import { compileBoard, type Board } from '../../engine';
  import { onPaletteChange } from '../../styles/tokens';
  import { Camera } from '../board/camera';
  import { BoardLayout } from '../board/geometry';
  import { netLooks, render } from '../board/render';
  import { NO_SELECTION } from '../state/doc.svelte';

  interface Props {
    board: Board;
    label: string;
    width?: number;
    height?: number;
  }
  let { board, label, width = 320, height = 180 }: Props = $props();

  let canvas = $state<HTMLCanvasElement | null>(null);

  function draw(): void {
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const dpr = Math.max(1, Math.min(2, window.devicePixelRatio || 1));
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    const layout = new BoardLayout(board);
    const camera = new Camera();
    const b = layout.bounds();
    if (b) {
      // Any zoom will do for a picture: fit the whole board, centred.
      const pad = 2;
      camera.zoom = Math.min(width / (b.w + pad * 2), height / (b.h + pad * 2), 12);
      camera.x = b.x + b.w / 2 - width / 2 / camera.zoom;
      camera.y = b.y + b.h / 2 - height / 2 / camera.zoom;
    }
    render(ctx, {
      layout,
      camera,
      width,
      height,
      dpr,
      selection: NO_SELECTION,
      looks: netLooks(compileBoard(board), layout),
      badges: new Map(),
      views: {},
      overlay: {},
      time: 0,
      minimap: false,
    });
  }

  $effect(() => {
    void board;
    draw();
    return onPaletteChange(draw);
  });
</script>

<div class="frame" role="img" aria-label={label}>
  <canvas bind:this={canvas} class="thumb" style:aspect-ratio="{width} / {height}"></canvas>
</div>

<style>
  .thumb {
    display: block;
    width: 100%;
    image-rendering: pixelated;
    background: var(--c0);
  }
</style>
