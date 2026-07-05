import React from "react";

/**
 * NeuralMed table. Mono type, uppercase muted headers, 1px row borders.
 * No zebra striping — borders do the separation.
 */
export function Table({ columns = [], rows = [], dense = false, onDark = false, style, ...rest }) {
  const ink = onDark ? "var(--border-on-dark)" : "var(--border)";
  const text = onDark ? "var(--white)" : "var(--text-primary)";
  const muted = onDark ? "var(--text-muted-on-dark)" : "var(--text-muted)";
  const pad = dense ? "8px 12px" : "12px";

  return (
    <table style={{ width: "100%", borderCollapse: "collapse", fontFamily: "var(--font-mono)", ...style }} {...rest}>
      <thead>
        <tr>
          {columns.map((col) => (
            <th
              key={col.key}
              style={{
                textAlign: col.align || "left",
                padding: pad,
                fontWeight: 500,
                fontSize: "12px",
                color: muted,
                textTransform: "uppercase",
                letterSpacing: "0.05em",
                borderBottom: `1px solid ${ink}`,
              }}
            >
              {col.label}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((row, i) => (
          <tr key={i}>
            {columns.map((col) => (
              <td
                key={col.key}
                style={{
                  padding: pad,
                  fontSize: "14px",
                  color: text,
                  textAlign: col.align || "left",
                  borderBottom: `1px solid ${ink}`,
                }}
              >
                {row[col.key]}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
