# OmniStitch image engine

Everything runs on the device. No LLM or network calls.

## Layers

```
src/engine/            pure TypeScript, platform independent, unit tested in Node
  core/                types, colours, composition plans, in-memory raster ops
  analysis/            row profile (blank-row detection), text guard (OCR), cut selection
  layout/              column packing (slices), justified rows/columns (photos)
  tools/               the tools, plus the registry
  pipeline.ts          presets = ordered tool steps
  backends/            Backend interface + in-memory backend (tests / Node)
src/platform/deviceBackend.ts   Skia + native OCR backend used in the app
modules/omnistitch-text/        Expo native module: Apple Vision (iOS), ML Kit (Android)
```

Tools never touch platform APIs. They ask the `Backend` for pixels (downscaled
horizontally for analysis, rows stay exact), produce a declarative
`CompositionPlan` (blits + fills), and the backend executes it (Skia on device,
TypeScript in tests). This keeps heavy pixel work native on the phone.

## How a "smart" cut is chosen

1. **Row profile.** Each row's background colour is estimated (majority vote),
   then every pixel that differs from it counts as content. Long vertical runs
   (card borders, scrollbars) are ignored. Works on dark mode, coloured cards
   and vertical gradients.
2. **Text guard.** Apple Vision / ML Kit return text line boxes (processed in
   overlapping tiles so small text on very tall screenshots stays readable).
   Rows inside a line box, plus a small margin, can never be cut.
3. **Candidates.** Gaps between content (best), seams between consecutive
   screenshots (free), and only if needed the least busy non-text row in a
   region (for example through a photo). Cutting through text is a last resort
   with a huge cost, reported in the frame notes.
4. **Selection.** Dynamic programming picks cuts that balance segment heights
   against cut quality. `squarify` tries 1 to N columns and keeps the layout
   closest to the target aspect.

5. **Solid slabs** (`analysis/slabs.ts`). `squarify` finds stretches of rows
   and columns that are one plain colour from edge to edge, and hides as many
   as it takes to reach the target aspect: rows when the layout is too tall,
   columns when it is too wide. The biggest slabs shrink first. Text rows and
   gradients are never slabs, and a gap wider than the line spacing stays, so
   paragraphs still stand out. Turn it off with `hideSolid`.

If OCR isn't available (Expo Go, web), the engine still works from the row
profile alone. The sample tests show that is enough for ordinary pages, and OCR
covers text over pictures and gradients.

## Tools

| id | what it does |
| --- | --- |
| `squarify` | Slice tall (or wide) screenshots at safe spots and pack slices side by side, near square. Consecutive same-width screenshots become one strip. Hides solid slabs as needed. |
| `stitch` | Combine several images, order kept, near square (justified rows/columns, grid, one row, one column). Never upscales by default. |
| `slice` | Split into separate images by count, max height, or max height/width. |
| `collapseWhitespace` | Shorten large empty gaps of page background. |
| `trim` | Remove plain borders. |
| `resize` | Fit width/height/long side/megapixel limits. |
| `crop` | Keep a rectangle (px or %). |
| `compress` | Encode JPEG/PNG/WebP under a byte budget (quality search, then downscale). |
| `fitLimits` | Resize + compress to provider limits (step 2 builds providers on this). |

## Adding a tool

```ts
export const myTool = defineTool<{ amount: number }>({
  id: 'myTool',
  name: 'My tool',
  description: 'Shown in the preset editor.',
  category: 'smart',
  arity: 'each',            // or 'all' to receive every image at once
  params: [{ key: 'amount', label: 'Amount', type: 'number', default: 1, min: 0, max: 10 }],
  async run([frame], params, ctx) {
    const { image } = await ctx.backend.readPixels(frame, { maxWidth: ctx.analysisWidth });
    // ...analyse, build a CompositionPlan...
    return { frames: [await ctx.backend.render(plan, [frame])], report: {} };
  },
});
```

Register it in `tools/registry.ts`. The `params` specs drive the settings UI,
and presets reference tools by id.

## Tests

`npm test` runs unit tests and end-to-end tests on rendered sample screenshots
in `test/fixtures/screens` (chat, article, settings with card borders, dense
dark-mode text, text over gradients, a 2x article, and a wide timeline).
Ground-truth text boxes are captured from the DOM when the samples are
rendered (`npm run samples`, needs Chrome), and a fake OCR built from them
stands in for Vision / ML Kit. Outputs are written to `.test-output/`.

The Skia backend and the Swift/Kotlin text module have not been run on a device
yet. The web build runs the same flow on the canvas backend.

## Providers and presets (step 2)

```
src/engine/providers.ts         ProviderProfile / ProviderLimits types
src/engine/tools/provider.ts    fitProvider tool
src/settings/                   built-in providers and presets, validation, SettingsStore
src/app/                        Expo Router settings screens (home, providers, presets)
src/ui/                         form components and the ParamSpec-driven step editor
```

**Providers** hold hard limits (max width/height/long side/megapixels, file
size, total request size, image count, accepted formats, a stricter long side
above N images) and soft limits ("what the model sees": the size the provider
shrinks to anyway). Byte limits can be measured on base64 text, as most APIs do.
Built-ins: Claude API, Claude app, OpenAI API, Gemini API, Claude on Bedrock,
with limits from each provider's docs (checked 2026-12). Users can edit
built-ins and restore them, and add their own.

**`fitProvider`** (arity `all`) takes a provider id, or `default` for the
user's default provider, resolved through `ToolContext.providers`. It stitches
neighbouring images when there are more than the provider takes, splits any
total byte budget across the images, resizes to the recommended or maximum
size, and encodes as PNG, switching to JPEG only when PNG is too big.

**Presets** are `SavedPreset`s (pipeline steps plus name and description).
`validatePreset` reports unknown tools, bad params, missing providers and
output steps that are not last. The share preset (`sharePresetId`) is what the
share sheet runs; the default is "Square for my LLM": shrink empty space,
squarify, fit to the default provider.

**Storage**: `SettingsStore` keeps one JSON document (`settings.json` in the
app's documents folder, written atomically). `normalizeSettings` repairs
whatever it loads: corrupt or old files fall back to defaults, new built-ins
are added, dangling defaults are fixed. Run a preset with
`runPipeline(store.sharePreset().steps, frames, { backend, ...store.runOptions() })`.

## Sharing images in and out (step 3)

```
src/app/+native-intent.ts          share link -> inbox -> /process
src/app/process.tsx                runs the preset, shows the result
src/run/                           inbox, processImages, labels (platform-free, tested)
src/platform/incomingShare.ts      files from the share sheet (expo-sharing)
src/platform/pickImages.ts         in-app photo and video picker
src/platform/output(.web).ts       result files, share, copy, save
src/platform/deviceBackend.web.ts  canvas backend for the web build
```

1. On iOS a share extension stores the images and opens the app; on Android the
   app receives `SEND` / `SEND_MULTIPLE` intents. Both arrive as
   `omnistitch://expo-sharing`. The config is the `expo-sharing` plugin in
   `app.json`, so it needs a development build, not Expo Go.
2. `takeShared` copies the files to the app's cache and clears the share.
   Web links shared along with an image are ignored and never fetched.
3. The process screen runs the share preset. Picking another preset re-runs the
   same images with it and cancels the run in progress (between steps).
4. Results are files in the cache folder. Each can be shared or copied; all can
   be saved to Photos with add-only access. Old results go after an hour, when
   the next run starts.

Skia can't decode HEIC, so photos it can't open are converted to PNG by
`expo-image-manipulator`. OCR reads original files only for PNGs, because it
ignores the EXIF rotation that Skia applies; other files are re-encoded first.

On the web there is no text recognition and no incoming share, so no text from
recordings either.

## Look (step 4)

```
src/ui/theme.ts            light and dark colours, useTheme, makeStyles
src/ui/Icon.tsx            icon names -> SF Symbols (iOS) / Material Symbols (Android, web)
src/ui/components.tsx      shared building blocks; every page is a Screen
scripts/assets/icons.mjs   draws the app icon, splash and favicon (npm run icons)
```

- The app follows the system's light or dark setting. Take colours from the
  theme, never as literals in a screen: `makeStyles((c) => ({ … }))` for styles,
  `useTheme()` for props such as `tintColor`.
- Text keeps a contrast of at least 4.5:1 and input outlines 3:1 in both modes.
- Buttons without text need a `label`, which screen readers read out.
- Deleting a preset or provider takes a second tap (`ConfirmButton`).
- `icons.mjs` writes over the images in `assets/`; change the script, not them.

## Text from a screen recording (step 5)

```
src/recording/readRecording.ts   which frames to read, following the scroll (platform-free, tested)
src/recording/match.ts           how far the page moved, from matching lines of text
src/recording/assemble.ts        removes bars and repeats, joins lines into paragraphs
src/platform/recording.ts        connects it to the native module
src/ui/RecordingResult.tsx       progress, text, copy, share
modules/omnistitch-text          openVideo, detectVideoTextLines, closeVideo
```

1. Read the first frame. Then jump ahead to when about 40% of a screen of new
   text should be visible, judging by the scroll speed so far, and read again.
2. Lines that appear in both frames tell how far the page moved, so every line
   gets a place on the page. If two frames have nothing in common, look in
   between, down to 40 ms.
3. If that fails too, the text gets a `[…]` there and the user a warning.
   Nothing is guessed.
4. Lines that stay put while the page moves (status bar, title, tab bar) are
   left out, with everything beyond them. A line read in several frames uses
   the reading most of them agree on; half-hidden lines lose to whole ones.
5. Wrapped lines become paragraphs. A new one starts at a bigger gap, a new
   text size, or where the next word would still have fitted on the line.

A different screen of up to 2.5 s at either end (stopping the recorder) is left
out, and the user is told. It is kept if it shows the same title or tab bar. ML Kit's bundled model reads Latin script only.

Release builds shrink the Android code. ML Kit creates its parts by class name,
so `modules/omnistitch-text/android/consumer-rules.pro` keeps their empty
constructors. Without them every text recognition fails, and cutting images
falls back to pixel analysis without saying so. Try text recognition in a
release build after updating ML Kit, R8 or the Android Gradle plugin.
