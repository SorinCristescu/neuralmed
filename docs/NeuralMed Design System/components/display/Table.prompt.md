Data table in Geist Mono: 12px uppercase muted headers, 14px cells, 1px `#202020` row borders, no zebra striping.

```jsx
<Table
  columns={[{ key: "patient", label: "Patient" }, { key: "status", label: "Status" }, { key: "time", label: "Time", align: "right" }]}
  rows={[{ patient: "M. Ionescu", status: <Badge tone="success">Confirmed</Badge>, time: "09:30" }]}
/>
```
