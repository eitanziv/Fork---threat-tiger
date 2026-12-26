# Isometric data shapes: server stack, data panel, screen, platform (design)

## Why
The owner wants architecture pictures in the style of isometric infrastructure drawings (stacked servers, standing data panels with labelled rows, a terminal screen, a base platform) that are also real threat-model components.

## Decided by the owner
- Model components (palette: Data Nodes & Icons), not drawing-only shapes: threat suggestions, live status, boundary checks.
- Shapes: server stack, data panel, screen / terminal, platform slab.
- Data panel rows: each row has text and a tone: sensitive (red), safe (green) or neutral (grey); readable in light and dark canvas.
- Always drawn in 3D, also in the flat view (like the 3D flowchart shapes); in the two isometric views they stand up properly.
- Dynamic: the user chooses how many units are in the stack and how many rows the panel has.

## Builder's calls (coordinator), changeable
- Server stack: data store / server kind, 1–8 units (default 3), each unit a rounded box with two status lights and a drive slot. Live status colours the units' lights (no dot), like icon shapes in 1.28.
- Data panel: data kind, 1–12 rows (default 4), row text capped at 60 characters, edited in Properties (one line per row plus a tone select); the name is the caption under the panel. Live status: the dot.
- Screen: client / endpoint kind, a standing screen with code-like lines. Live status: the dot.
- Platform slab: a rounded base plate drawn behind other shapes that carries the shapes standing on it when moved (like the mind map boundary cloud, DIAGRAM_BACKDROP_TYPES); a component, but not a trust boundary. Live status: the dot.
- Generic drawings in the app's own palette; nothing copied from the reference picture (no logos).
- Validation in normalizeSession (counts clamped, rows array capped, text through toText/limits, tone from a fixed list); everything rendered as text (XSS suite gets the new fields); exports (JSON round-trip, PNG, Markdown report lists rows), Mermaid export falls back to a plain node.
- Anchors for connectors on the visible 3D outline; resize keeps proportions sensible; 375 px Properties layout fits.
