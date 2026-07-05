Confirmation dialog: `#f2f0ee` panel, 1px ink border, centered on a 60% black scrim. Max-width 480. Confirm = primary (or `danger` orange); cancel = ghost.

```jsx
<Dialog open title="Confirm note" onConfirm={save} onClose={dismiss}>
  The note enters the record only after you confirm.
</Dialog>
```
