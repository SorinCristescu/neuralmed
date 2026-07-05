NeuralMed action button: Geist Mono uppercase label, zero radius, flat color, 150ms hover. Use `bar` size for the signature full-width flush CTA rows.

```jsx
<Button variant="primary" arrow>Schedule an assessment</Button>
<Button variant="ghost">How it works</Button>
<Button variant="light" size="bar" arrow>Book a call</Button>
```

- `variant`: primary (indigo, the ONE accent — use once per view), dark, light (white bar for dark/surface backgrounds), ghost (1px ink outline), danger.
- `size="bar"` makes the flush, grid-filling rectangle used for hero CTAs; pair two side-by-side (light + dark).
- `arrow` reveals "→" on hover. Disabled = gray fill + faint text, never opacity.
