# Effects & assets: judge what you can't see

The code for a visual effect or 3D asset rarely tells you how it *looks* —
opacity math, falloff shapes and animation timing only become visible in the
rendered scene. An agent has no "eye" beyond screenshots, so the rule is:
**never ship a visual change you haven't actually seen** — stills for shape,
a short clip for motion.

## The feedback loop (required for any new/changed effect or asset)

1. **Stills, zoomed in.** Run the dev server (`npm run dev`) and screenshot
   the *live* app with Playwright at a close distance to the asset (see
   "Headless screenshots" below). A wide board shot hides a 30-px enemy —
   zoom until the asset fills a good fraction of the frame.
2. **Motion, as a GIF.** For anything animated (drift, pulse, particle
   stream, wave), capture ~30–60 frames over a couple of seconds and stitch
   them into a GIF with `ffmpeg` (see "ffmpeg: frame captures → GIF"). Judge
   speed, rhythm and feel from the clip, not from one frame.
3. **Against the real context.** The effect must be judged with the actual
   body/scene around it (the body occludes the center of a billboarded
   effect — the visible part is the halo, and that's what must read well),
   from at least two camera angles, and at the smallest real-world size the
   asset appears at.
4. **New 3D models: iterate in Blender first.** Model/adjust in Blender,
   render reference stills from several angles (see "Blender: headless
   authoring"), export GLB, then verify in-game with steps 1–3. Don't
   hand-tune a generated mesh blind.

## Where to see things

- **Shape, size, placement, color:** the `/testing-level` showcase
  (main menu with `?m=debug` → "Testing Level") renders every enemy,
  upgrade tier and tower in one frame.
- **Motion of simulation-clock-driven effects:** NOT the showcase — it
  runs a *frozen* simulation clock (`getSimulationTime() === 0`), so
  simulation-driven animation stands still there (only the scene-level
  clock, e.g. the reinforcement portals, animates). To judge motion,
  capture the GIF in a **live game** (start a level, place a tower, start
  the wave; the upgrade showcase after wave 1 shows the effect on real
  moving enemies) or temporarily drive the effect from the scene clock.
- **Reduced motion:** check the `reducedMotion ? 0 : …` pin — with reduced
  motion the effect must still read correctly as a static frame.

## Headless screenshots (Playwright)

Headless Chromium has no GPU; launch with SwiftShader software GL or the
scene stalls at "Preparing graphics…":

```js
const browser = await chromium.launch({
  args: [
    "--use-gl=angle",
    "--use-angle=swiftshader",
    "--enable-unsafe-swiftshader",
  ],
});
```

Open `http://localhost:5173/?m=debug`, click through to the scene, wait a
few seconds for shaders to compile, then `page.screenshot()`. For the
showcase, zoom by scrolling with the pointer over the target
(OrbitControls zooms toward the pointer). Keep the scripts out of the repo
(delete them after the session).

## ffmpeg: frame captures → GIF

Capture frames with Playwright into a directory, then:

```sh
ffmpeg -framerate 30 -i frames/frame-%04d.png -loop 0 -vf scale=800:-1 effect.gif
```

- 15–30 fps is plenty to judge rhythm; 2–4 s covers a full breath/cycle
  (time the capture to the effect's actual period).
- Keep the GIF small (`-vf scale=800:-1`) — it's for judging, not shipping.

## Blender: headless authoring

Blender runs scripted, no UI:

```sh
/Applications/Blender.app/Contents/MacOS/Blender --background --python script.py
```

In `script.py` (standard `bpy`): build or edit the mesh, set up a camera
and light, then either
- `bpy.ops.render.render(write_still=True)` for reference stills, or
- `bpy.ops.export_scene.gltf(filepath=…, export_format="GLB")` for the
  in-game asset.

Use it for: new enemy/tower/prop models, checking a model from every
angle before import, baking procedural materials to textures, and
rendering neutral-studio references for concepting a look (e.g. "what
should a spectral veil read like?") before writing the shader.

## Effect design checks (cheap things that usually bite)

- **Additive blending is loud.** A small alpha error is very visible. Keep
  the alpha *linear* in the texture field — applying the field twice
  (`field * field`) concentrates brightness into hot spots that read as
  flames instead of mist.
- **Depth test decides what's visible.** With `depthTest: true` the body
  hides the center of any effect behind it: design the *halo* around the
  silhouette, not the full sheet.
- **Size in body-radius units.** Compare the effect's extent to the body
  (diameter = 2 × `enemySize`) in the screenshot, not in the constants.
- **Baked textures are inspectable.** When an effect is driven by a
  canvas-baked field (noise, vignette), dump the canvas to a PNG
  (`canvas.toDataURL()`) and look at the field directly — much faster than
  inferring it from the in-scene result.
- **One variable at a time.** Change size *or* brightness *or* falloff,
  re-screenshot, then the next. Iterating several knobs at once is what
  turns "a bit too bright" into "a flame".
