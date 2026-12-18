# Channel brand assets

The three brand marks are bundled locally and inlined into `client.js`; the panel never fetches them at runtime.
They identify the source channel and belong to its owner.

| Channel id | Mark | Source |
| --- | --- | --- |
| `github_trending` | GitHub mark, inline SVG with `currentColor` | https://github.githubassets.com/favicons/favicon.svg |
| `x_bookmarks` | X mark, inline SVG with `currentColor` | https://raw.githubusercontent.com/simple-icons/simple-icons/develop/icons/x.svg |
| `bestblogs_brief` | bestblogs.dev header logo, 128 px WebP | https://www.bestblogs.dev/images/header-logo-128.webp |

Retrieved 2026-12-18. The GitHub favicon fills its mark with `#24292E`; our path uses `currentColor` so the dark theme can invert it.
X uses the Simple Icons mark because x.com serves only a monochrome raster favicon.
The BestBlogs header logo keeps its cream tile; the transparent 48 px favicon has too little contrast at 16 px on a dark rail.
