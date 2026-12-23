# Topic icons

Organizations, products and places use outline SVGs with a 24 × 24 viewBox, rounded 1.8-unit strokes and no background. Small details such as eyes can be filled. Set `outline` in [the image directory](../src/data/entity-images.json) so the mark inherits its color. The shared avatar component supplies the circular background and border. People keep their photos, and themes use Lucide-style icons from [themeIcons.ts](../src/lib/themeIcons.ts).

The leaderboard uses 20 and 24 px icons. Search cards use 36 px. Check that each mark stays recognizable at all three sizes.

Places use a waving flag when its shapes identify it without color, such as Canada’s leaf or Chicago’s four stars. Flags that depend on color or fine detail, such as France or California, use a landmark, outline or local symbol instead.
