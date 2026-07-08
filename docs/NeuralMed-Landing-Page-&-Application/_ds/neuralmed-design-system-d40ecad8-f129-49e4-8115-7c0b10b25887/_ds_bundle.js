/* @ds-bundle: {"format":4,"namespace":"NeuralMedDesignSystem_d40eca","components":[{"name":"Badge","sourcePath":"components/display/Badge.jsx"},{"name":"Card","sourcePath":"components/display/Card.jsx"},{"name":"Table","sourcePath":"components/display/Table.jsx"},{"name":"Dialog","sourcePath":"components/feedback/Dialog.jsx"},{"name":"Button","sourcePath":"components/forms/Button.jsx"},{"name":"Input","sourcePath":"components/forms/Input.jsx"},{"name":"SectionChip","sourcePath":"components/motifs/SectionChip.jsx"},{"name":"Stat","sourcePath":"components/motifs/Stat.jsx"},{"name":"Footer","sourcePath":"components/navigation/Footer.jsx"},{"name":"NavBar","sourcePath":"components/navigation/NavBar.jsx"}],"sourceHashes":{"components/display/Badge.jsx":"c9c02c94a1be","components/display/Card.jsx":"06a63de865fa","components/display/Table.jsx":"4a69298a65f8","components/feedback/Dialog.jsx":"dd2343b0ec2b","components/forms/Button.jsx":"defc3c99c6dd","components/forms/Input.jsx":"d6463952fea8","components/motifs/SectionChip.jsx":"52cd4218d286","components/motifs/Stat.jsx":"34b60f6d7f43","components/navigation/Footer.jsx":"4e22fa309462","components/navigation/NavBar.jsx":"e390f2483fd6","ds-load.js":"6bb03a8eccac","ui_kits/app/AppShell.jsx":"87d22975ec43","ui_kits/app/ScreenRecall.jsx":"094718c47c3c","ui_kits/app/ScreenScribe.jsx":"7f4730a1c000","ui_kits/app/ScreenToday.jsx":"19b39dfdf009","ui_kits/website/WebsiteHome.jsx":"495bab04e0b7"},"inlinedExternals":[],"unexposedExports":[]} */

(() => {

const __ds_ns = (window.NeuralMedDesignSystem_d40eca = window.NeuralMedDesignSystem_d40eca || {});

const __ds_scope = {};

(__ds_ns.__errors = __ds_ns.__errors || []);

// components/display/Badge.jsx
try { (() => {
function _extends() { return _extends = Object.assign ? Object.assign.bind() : function (n) { for (var e = 1; e < arguments.length; e++) { var t = arguments[e]; for (var r in t) ({}).hasOwnProperty.call(t, r) && (n[r] = t[r]); } return n; }, _extends.apply(null, arguments); }
/**
 * NeuralMed badge/chip. Square, mono uppercase 12px, flat tint.
 */
function Badge({
  tone = "neutral",
  children,
  style,
  ...rest
}) {
  const tones = {
    neutral: {
      bg: "var(--bg-2)",
      color: "var(--text-muted)"
    },
    accent: {
      bg: "var(--brand-primary-soft)",
      color: "var(--brand-primary-strong)"
    },
    success: {
      bg: "var(--success-soft)",
      color: "var(--brand-secondary-strong)"
    },
    danger: {
      bg: "var(--danger-soft)",
      color: "var(--danger)"
    },
    dark: {
      bg: "var(--ink)",
      color: "var(--white)"
    },
    outline: {
      bg: "transparent",
      color: "var(--text-primary)",
      border: "1px solid var(--border)"
    }
  };
  const t = tones[tone] || tones.neutral;
  return /*#__PURE__*/React.createElement("span", _extends({
    style: {
      display: "inline-flex",
      alignItems: "center",
      gap: "6px",
      padding: "4px 8px",
      borderRadius: 0,
      fontFamily: "var(--font-mono)",
      fontSize: "12px",
      fontWeight: 500,
      letterSpacing: "var(--tracking-label)",
      textTransform: "uppercase",
      background: t.bg,
      color: t.color,
      border: t.border || "1px solid transparent",
      ...style
    }
  }, rest), children);
}
Object.assign(__ds_scope, { Badge });
})(); } catch (e) { __ds_ns.__errors.push({ path: "components/display/Badge.jsx", error: String((e && e.message) || e) }); }

// components/display/Card.jsx
try { (() => {
function _extends() { return _extends = Object.assign ? Object.assign.bind() : function (n) { for (var e = 1; e < arguments.length; e++) { var t = arguments[e]; for (var r in t) ({}).hasOwnProperty.call(t, r) && (n[r] = t[r]); } return n; }, _extends.apply(null, arguments); }
/**
 * NeuralMed card/panel. Flat: separation from a 1px border, never a shadow.
 */
function Card({
  variant = "surface",
  padding = 16,
  children,
  style,
  ...rest
}) {
  const variants = {
    surface: {
      background: "var(--bg-2)",
      border: "1px solid var(--border)",
      color: "var(--text-primary)"
    },
    outline: {
      background: "var(--white)",
      border: "1px solid var(--border)",
      color: "var(--text-primary)"
    },
    plain: {
      background: "var(--bg-2)",
      border: "1px solid transparent",
      color: "var(--text-primary)"
    },
    dark: {
      background: "var(--ink)",
      border: "1px solid var(--ink)",
      color: "var(--white)"
    }
  };
  const v = variants[variant] || variants.surface;
  return /*#__PURE__*/React.createElement("div", _extends({
    style: {
      borderRadius: 0,
      boxSizing: "border-box",
      padding: `${padding}px`,
      ...v,
      ...style
    }
  }, rest), children);
}
Object.assign(__ds_scope, { Card });
})(); } catch (e) { __ds_ns.__errors.push({ path: "components/display/Card.jsx", error: String((e && e.message) || e) }); }

// components/display/Table.jsx
try { (() => {
function _extends() { return _extends = Object.assign ? Object.assign.bind() : function (n) { for (var e = 1; e < arguments.length; e++) { var t = arguments[e]; for (var r in t) ({}).hasOwnProperty.call(t, r) && (n[r] = t[r]); } return n; }, _extends.apply(null, arguments); }
/**
 * NeuralMed table. Mono type, uppercase muted headers, 1px row borders.
 * No zebra striping — borders do the separation.
 */
function Table({
  columns = [],
  rows = [],
  dense = false,
  onDark = false,
  style,
  ...rest
}) {
  const ink = onDark ? "var(--border-on-dark)" : "var(--border)";
  const text = onDark ? "var(--white)" : "var(--text-primary)";
  const muted = onDark ? "var(--text-muted-on-dark)" : "var(--text-muted)";
  const pad = dense ? "8px 12px" : "12px";
  return /*#__PURE__*/React.createElement("table", _extends({
    style: {
      width: "100%",
      borderCollapse: "collapse",
      fontFamily: "var(--font-mono)",
      ...style
    }
  }, rest), /*#__PURE__*/React.createElement("thead", null, /*#__PURE__*/React.createElement("tr", null, columns.map(col => /*#__PURE__*/React.createElement("th", {
    key: col.key,
    style: {
      textAlign: col.align || "left",
      padding: pad,
      fontWeight: 500,
      fontSize: "12px",
      color: muted,
      textTransform: "uppercase",
      letterSpacing: "0.05em",
      borderBottom: `1px solid ${ink}`
    }
  }, col.label)))), /*#__PURE__*/React.createElement("tbody", null, rows.map((row, i) => /*#__PURE__*/React.createElement("tr", {
    key: i
  }, columns.map(col => /*#__PURE__*/React.createElement("td", {
    key: col.key,
    style: {
      padding: pad,
      fontSize: "14px",
      color: text,
      textAlign: col.align || "left",
      borderBottom: `1px solid ${ink}`
    }
  }, row[col.key]))))));
}
Object.assign(__ds_scope, { Table });
})(); } catch (e) { __ds_ns.__errors.push({ path: "components/display/Table.jsx", error: String((e && e.message) || e) }); }

// components/forms/Button.jsx
try { (() => {
function _extends() { return _extends = Object.assign ? Object.assign.bind() : function (n) { for (var e = 1; e < arguments.length; e++) { var t = arguments[e]; for (var r in t) ({}).hasOwnProperty.call(t, r) && (n[r] = t[r]); } return n; }, _extends.apply(null, arguments); }
const {
  useState
} = React;
/**
 * NeuralMed button. Sharp corners, Geist Mono uppercase label,
 * 150ms ease-out transitions. Filled variants darken on hover;
 * outline/light variants tint to the warm-gray surface.
 */
function Button({
  variant = "primary",
  // primary | dark | light | ghost | danger
  size = "md",
  // sm | md | bar
  arrow = false,
  // "→" prefix revealed on hover (source: "→ LET'S TALK")
  block = false,
  disabled = false,
  children,
  style,
  ...rest
}) {
  const [hover, setHover] = useState(false);
  const [press, setPress] = useState(false);
  const palettes = {
    primary: {
      bg: "var(--brand-primary)",
      color: "var(--text-on-primary)",
      border: "1px solid var(--brand-primary)",
      hoverBg: "var(--brand-primary-strong)",
      pressBg: "#3448b8"
    },
    dark: {
      bg: "var(--ink)",
      color: "var(--white)",
      border: "1px solid var(--ink)",
      hoverBg: "var(--black)",
      pressBg: "var(--black)"
    },
    light: {
      bg: "var(--white)",
      color: "var(--text-primary)",
      border: "1px solid var(--white)",
      hoverBg: "var(--bg-2)",
      pressBg: "var(--bg-3)"
    },
    ghost: {
      bg: "transparent",
      color: "var(--text-primary)",
      border: "1px solid var(--border)",
      hoverBg: "var(--bg-2)",
      pressBg: "var(--bg-3)"
    },
    danger: {
      bg: "var(--danger)",
      color: "var(--white)",
      border: "1px solid var(--danger)",
      hoverBg: "#c94d00",
      pressBg: "#b34500"
    }
  };
  const sizes = {
    sm: {
      padding: "8px 16px",
      fontSize: "12px"
    },
    md: {
      padding: "12px 20px",
      fontSize: "14px"
    },
    bar: {
      padding: "20px 24px",
      fontSize: "14px",
      width: "100%"
    }
  };
  const p = palettes[variant] || palettes.primary;
  const s = sizes[size] || sizes.md;
  const styles = {
    display: block || size === "bar" ? "flex" : "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    gap: "8px",
    fontFamily: "var(--font-mono)",
    fontWeight: 500,
    letterSpacing: "var(--tracking-label)",
    textTransform: "uppercase",
    borderRadius: 0,
    cursor: disabled ? "default" : "pointer",
    transition: "background-color var(--duration-fast) var(--ease-enter), color var(--duration-fast) var(--ease-enter)",
    background: disabled ? "var(--bg-3)" : press ? p.pressBg : hover ? p.hoverBg : p.bg,
    color: disabled ? "var(--text-faint)" : p.color,
    border: disabled ? "1px solid var(--bg-3)" : p.border,
    width: block ? "100%" : s.width,
    padding: s.padding,
    fontSize: s.fontSize,
    ...style
  };
  return /*#__PURE__*/React.createElement("button", _extends({
    type: "button",
    disabled: disabled,
    style: styles,
    onMouseEnter: () => setHover(true),
    onMouseLeave: () => {
      setHover(false);
      setPress(false);
    },
    onMouseDown: () => setPress(true),
    onMouseUp: () => setPress(false)
  }, rest), arrow && /*#__PURE__*/React.createElement("span", {
    "aria-hidden": "true",
    style: {
      display: "inline-block",
      maxWidth: hover ? "16px" : "0px",
      opacity: hover ? 1 : 0,
      overflow: "hidden",
      transition: "max-width var(--duration-fast) var(--ease-enter), opacity var(--duration-fast) var(--ease-enter)"
    }
  }, "\u2192"), children);
}
Object.assign(__ds_scope, { Button });
})(); } catch (e) { __ds_ns.__errors.push({ path: "components/forms/Button.jsx", error: String((e && e.message) || e) }); }

// components/feedback/Dialog.jsx
try { (() => {
/**
 * NeuralMed dialog — warm-gray panel with ink border on a 60% scrim.
 * Flat: no shadow, no blur, no radius.
 */
function Dialog({
  open = false,
  title,
  children,
  confirmLabel = "Confirm",
  cancelLabel = "Cancel",
  onConfirm,
  onClose,
  danger = false,
  style
}) {
  if (!open) return null;
  return /*#__PURE__*/React.createElement("div", {
    onClick: onClose,
    style: {
      position: "fixed",
      inset: 0,
      background: "var(--scrim)",
      display: "flex",
      alignItems: "center",
      justifyContent: "center",
      zIndex: 10
    }
  }, /*#__PURE__*/React.createElement("div", {
    role: "dialog",
    "aria-modal": "true",
    onClick: e => e.stopPropagation(),
    style: {
      background: "var(--bg-2)",
      border: "1px solid var(--border)",
      borderRadius: 0,
      padding: "24px",
      maxWidth: "480px",
      width: "90vw",
      boxSizing: "border-box",
      ...style
    }
  }, title && /*#__PURE__*/React.createElement("h2", {
    style: {
      fontFamily: "var(--font-display)",
      fontSize: "20px",
      fontWeight: 700,
      margin: "0 0 12px"
    }
  }, title), /*#__PURE__*/React.createElement("div", {
    style: {
      fontFamily: "var(--font-mono)",
      fontSize: "14px",
      lineHeight: 1.5,
      color: "var(--text-muted)",
      marginBottom: "24px"
    }
  }, children), /*#__PURE__*/React.createElement("div", {
    style: {
      display: "flex",
      gap: "8px",
      justifyContent: "flex-end"
    }
  }, /*#__PURE__*/React.createElement(__ds_scope.Button, {
    variant: "ghost",
    onClick: onClose
  }, cancelLabel), /*#__PURE__*/React.createElement(__ds_scope.Button, {
    variant: danger ? "danger" : "primary",
    onClick: onConfirm
  }, confirmLabel))));
}
Object.assign(__ds_scope, { Dialog });
})(); } catch (e) { __ds_ns.__errors.push({ path: "components/feedback/Dialog.jsx", error: String((e && e.message) || e) }); }

// components/forms/Input.jsx
try { (() => {
function _extends() { return _extends = Object.assign ? Object.assign.bind() : function (n) { for (var e = 1; e < arguments.length; e++) { var t = arguments[e]; for (var r in t) ({}).hasOwnProperty.call(t, r) && (n[r] = t[r]); } return n; }, _extends.apply(null, arguments); }
const {
  useState
} = React;
/**
 * NeuralMed text input. White field, 1px ink border, zero radius,
 * mono type; focus swaps border to the brand primary.
 */
function Input({
  label,
  hint,
  error,
  block = false,
  style,
  inputStyle,
  ...rest
}) {
  const [focus, setFocus] = useState(false);
  const borderColor = error ? "var(--danger)" : focus ? "var(--brand-primary)" : "var(--border)";
  return /*#__PURE__*/React.createElement("label", {
    style: {
      display: block ? "flex" : "inline-flex",
      flexDirection: "column",
      gap: "8px",
      width: block ? "100%" : undefined,
      ...style
    }
  }, label && /*#__PURE__*/React.createElement("span", {
    style: {
      fontFamily: "var(--font-mono)",
      fontSize: "12px",
      letterSpacing: "var(--tracking-label)",
      textTransform: "uppercase",
      color: "var(--text-muted)"
    }
  }, label), /*#__PURE__*/React.createElement("input", _extends({
    style: {
      fontFamily: "var(--font-mono)",
      fontSize: "14px",
      letterSpacing: "var(--tracking-label)",
      color: "var(--text-primary)",
      background: "var(--white)",
      border: `1px solid ${borderColor}`,
      borderRadius: 0,
      padding: "12px",
      outline: "none",
      width: block ? "100%" : undefined,
      boxSizing: "border-box",
      transition: "border-color var(--duration-fast) var(--ease-enter)",
      ...inputStyle
    },
    onFocus: e => {
      setFocus(true);
      rest.onFocus && rest.onFocus(e);
    },
    onBlur: e => {
      setFocus(false);
      rest.onBlur && rest.onBlur(e);
    }
  }, rest)), (error || hint) && /*#__PURE__*/React.createElement("span", {
    style: {
      fontFamily: "var(--font-mono)",
      fontSize: "12px",
      letterSpacing: "var(--tracking-label)",
      textTransform: "uppercase",
      color: error ? "var(--danger)" : "var(--text-faint)"
    }
  }, error || hint));
}
Object.assign(__ds_scope, { Input });
})(); } catch (e) { __ds_ns.__errors.push({ path: "components/forms/Input.jsx", error: String((e && e.message) || e) }); }

// components/motifs/SectionChip.jsx
try { (() => {
function _extends() { return _extends = Object.assign ? Object.assign.bind() : function (n) { for (var e = 1; e < arguments.length; e++) { var t = arguments[e]; for (var r in t) ({}).hasOwnProperty.call(t, r) && (n[r] = t[r]); } return n; }, _extends.apply(null, arguments); }
/**
 * NeuralMed numbered section chip — the "01 INTRO" motif:
 * accent square with white mono number + warm-gray label chip.
 */
function SectionChip({
  number = "01",
  label = "Intro",
  tone = "accent",
  style,
  ...rest
}) {
  const tones = {
    accent: "var(--brand-primary)",
    teal: "var(--brand-secondary)",
    dark: "var(--ink)"
  };
  return /*#__PURE__*/React.createElement("div", _extends({
    style: {
      display: "inline-flex",
      ...style
    }
  }, rest), /*#__PURE__*/React.createElement("span", {
    style: {
      display: "inline-flex",
      alignItems: "center",
      justifyContent: "center",
      minWidth: "28px",
      height: "28px",
      background: tones[tone] || tones.accent,
      color: "var(--white)",
      fontFamily: "var(--font-mono)",
      fontSize: "12px",
      fontWeight: 500
    }
  }, number), /*#__PURE__*/React.createElement("span", {
    style: {
      display: "inline-flex",
      alignItems: "center",
      height: "28px",
      padding: "0 12px",
      background: "rgba(207, 206, 204, 0.5)",
      color: "var(--text-primary)",
      fontFamily: "var(--font-mono)",
      fontSize: "12px",
      fontWeight: 500,
      letterSpacing: "var(--tracking-label)",
      textTransform: "uppercase"
    }
  }, label));
}
Object.assign(__ds_scope, { SectionChip });
})(); } catch (e) { __ds_ns.__errors.push({ path: "components/motifs/SectionChip.jsx", error: String((e && e.message) || e) }); }

// components/motifs/Stat.jsx
try { (() => {
function _extends() { return _extends = Object.assign ? Object.assign.bind() : function (n) { for (var e = 1; e < arguments.length; e++) { var t = arguments[e]; for (var r in t) ({}).hasOwnProperty.call(t, r) && (n[r] = t[r]); } return n; }, _extends.apply(null, arguments); }
/**
 * NeuralMed stat/callout — corner-bracket motif: a 2px accent
 * L-bracket at top-left over mono uppercase text, optionally with
 * a large Inter numeral.
 */
function Stat({
  value,
  label,
  tone = "accent",
  onDark = false,
  style,
  ...rest
}) {
  const bracketColor = tone === "teal" ? "var(--brand-secondary)" : tone === "danger" ? "var(--danger)" : "var(--brand-primary)";
  return /*#__PURE__*/React.createElement("div", _extends({
    style: {
      position: "relative",
      paddingTop: "12px",
      paddingLeft: "12px",
      display: "inline-block",
      ...style
    }
  }, rest), /*#__PURE__*/React.createElement("span", {
    "aria-hidden": "true",
    style: {
      position: "absolute",
      top: 0,
      left: 0,
      width: "10px",
      height: "10px",
      borderTop: `2px solid ${bracketColor}`,
      borderLeft: `2px solid ${bracketColor}`
    }
  }), value && /*#__PURE__*/React.createElement("div", {
    style: {
      fontFamily: "var(--font-display)",
      fontSize: "48px",
      fontWeight: 600,
      letterSpacing: "-0.02em",
      lineHeight: 1,
      color: onDark ? "var(--white)" : "var(--text-primary)",
      marginBottom: label ? "8px" : 0
    }
  }, value), label && /*#__PURE__*/React.createElement("div", {
    style: {
      fontFamily: "var(--font-mono)",
      fontSize: "14px",
      fontWeight: 500,
      letterSpacing: "var(--tracking-label)",
      textTransform: "uppercase",
      lineHeight: 1.4,
      maxWidth: "220px",
      color: onDark ? "var(--white)" : "var(--text-primary)"
    }
  }, label));
}
Object.assign(__ds_scope, { Stat });
})(); } catch (e) { __ds_ns.__errors.push({ path: "components/motifs/Stat.jsx", error: String((e && e.message) || e) }); }

// components/navigation/Footer.jsx
try { (() => {
function _extends() { return _extends = Object.assign ? Object.assign.bind() : function (n) { for (var e = 1; e < arguments.length; e++) { var t = arguments[e]; for (var r in t) ({}).hasOwnProperty.call(t, r) && (n[r] = t[r]); } return n; }, _extends.apply(null, arguments); }
const {
  useState
} = React;
/**
 * NeuralMed footer — dark ink section: link columns in mono uppercase,
 * oversized brand line, hairline-separated bottom bar.
 */
function Footer({
  brand = "NeuralMed",
  tagline = "Less time on documentation. More time with the patient.",
  columns = [],
  note = "© 2026 NeuralMed. GDPR-native. Made in Bucharest.",
  style,
  ...rest
}) {
  return /*#__PURE__*/React.createElement("footer", _extends({
    style: {
      background: "var(--surface-dark-deep)",
      color: "var(--white)",
      padding: "64px 32px 24px",
      boxSizing: "border-box",
      ...style
    }
  }, rest), /*#__PURE__*/React.createElement("div", {
    style: {
      display: "flex",
      flexWrap: "wrap",
      gap: "48px",
      justifyContent: "space-between",
      marginBottom: "64px"
    }
  }, /*#__PURE__*/React.createElement("div", {
    style: {
      maxWidth: "320px"
    }
  }, /*#__PURE__*/React.createElement("div", {
    style: {
      fontFamily: "var(--font-mono)",
      fontWeight: 700,
      fontSize: "18px",
      letterSpacing: "0.04em",
      textTransform: "uppercase",
      marginBottom: "12px"
    }
  }, brand), /*#__PURE__*/React.createElement("p", {
    style: {
      fontFamily: "var(--font-mono)",
      fontSize: "13px",
      lineHeight: 1.5,
      color: "var(--text-muted-on-dark)",
      margin: 0,
      textTransform: "uppercase",
      letterSpacing: "0.04em"
    }
  }, tagline)), /*#__PURE__*/React.createElement("div", {
    style: {
      display: "flex",
      gap: "64px",
      flexWrap: "wrap"
    }
  }, columns.map(col => /*#__PURE__*/React.createElement("div", {
    key: col.title,
    style: {
      display: "flex",
      flexDirection: "column",
      gap: "10px",
      minWidth: "140px"
    }
  }, /*#__PURE__*/React.createElement("span", {
    style: {
      fontFamily: "var(--font-mono)",
      fontSize: "11px",
      letterSpacing: "0.05em",
      textTransform: "uppercase",
      color: "var(--text-muted-on-dark)"
    }
  }, col.title), col.links.map(l => /*#__PURE__*/React.createElement(FooterLink, _extends({
    key: l.label
  }, l))))))), /*#__PURE__*/React.createElement("div", {
    style: {
      borderTop: "1px solid var(--border-on-dark)",
      paddingTop: "20px",
      display: "flex",
      justifyContent: "space-between",
      flexWrap: "wrap",
      gap: "12px"
    }
  }, /*#__PURE__*/React.createElement("span", {
    style: {
      fontFamily: "var(--font-mono)",
      fontSize: "11px",
      letterSpacing: "0.05em",
      textTransform: "uppercase",
      color: "var(--text-muted-on-dark)"
    }
  }, note), /*#__PURE__*/React.createElement("span", {
    style: {
      fontFamily: "var(--font-mono)",
      fontSize: "11px",
      letterSpacing: "0.05em",
      textTransform: "uppercase",
      color: "var(--text-muted-on-dark)"
    }
  }, "RO \xB7 EN")));
}
function FooterLink({
  label,
  href = "#"
}) {
  const [hover, setHover] = useState(false);
  return /*#__PURE__*/React.createElement("a", {
    href: href,
    onMouseEnter: () => setHover(true),
    onMouseLeave: () => setHover(false),
    style: {
      fontFamily: "var(--font-mono)",
      fontSize: "13px",
      letterSpacing: "0.04em",
      textTransform: "uppercase",
      textDecoration: "none",
      color: hover ? "var(--white)" : "#c5c2bd",
      transition: "color var(--duration-fast) var(--ease-enter)"
    }
  }, label);
}
Object.assign(__ds_scope, { Footer });
})(); } catch (e) { __ds_ns.__errors.push({ path: "components/navigation/Footer.jsx", error: String((e && e.message) || e) }); }

// components/navigation/NavBar.jsx
try { (() => {
function _extends() { return _extends = Object.assign ? Object.assign.bind() : function (n) { for (var e = 1; e < arguments.length; e++) { var t = arguments[e]; for (var r in t) ({}).hasOwnProperty.call(t, r) && (n[r] = t[r]); } return n; }, _extends.apply(null, arguments); }
const {
  useState
} = React;
/**
 * NeuralMed top navigation: logo left, mono uppercase links center-right,
 * boxed CTA + burger at far right. Transparent over the page; 1px bottom
 * hairline optional.
 */
function NavBar({
  logoSrc,
  brand = "NeuralMed",
  links = [],
  ctaLabel = "Book a call",
  onCta,
  bordered = false,
  style,
  ...rest
}) {
  return /*#__PURE__*/React.createElement("nav", _extends({
    style: {
      display: "flex",
      alignItems: "center",
      gap: "24px",
      padding: "16px 32px",
      borderBottom: bordered ? "1px solid var(--border)" : "none",
      background: "transparent",
      boxSizing: "border-box",
      ...style
    }
  }, rest), /*#__PURE__*/React.createElement("a", {
    href: "#",
    style: {
      display: "flex",
      alignItems: "center",
      gap: "10px",
      textDecoration: "none",
      marginRight: "auto"
    }
  }, logoSrc ? /*#__PURE__*/React.createElement("img", {
    src: logoSrc,
    alt: brand,
    style: {
      height: "28px",
      display: "block"
    }
  }) : /*#__PURE__*/React.createElement("span", {
    style: {
      fontFamily: "var(--font-mono)",
      fontWeight: 700,
      fontSize: "16px",
      letterSpacing: "0.04em",
      textTransform: "uppercase",
      color: "var(--text-primary)"
    }
  }, brand)), /*#__PURE__*/React.createElement("div", {
    style: {
      display: "flex",
      alignItems: "center",
      gap: "4px"
    }
  }, links.map(link => /*#__PURE__*/React.createElement(NavLink, _extends({
    key: link.label
  }, link)))), /*#__PURE__*/React.createElement("div", {
    style: {
      display: "flex",
      alignItems: "stretch",
      gap: "0px"
    }
  }, /*#__PURE__*/React.createElement(__ds_scope.Button, {
    variant: "light",
    style: {
      border: "1px solid var(--bg-3)"
    },
    onClick: onCta
  }, ctaLabel), /*#__PURE__*/React.createElement(Burger, null)));
}
function NavLink({
  label,
  href = "#",
  active = false,
  onClick
}) {
  const [hover, setHover] = useState(false);
  return /*#__PURE__*/React.createElement("a", {
    href: href,
    onClick: onClick,
    onMouseEnter: () => setHover(true),
    onMouseLeave: () => setHover(false),
    style: {
      fontFamily: "var(--font-mono)",
      fontSize: "13px",
      fontWeight: 500,
      letterSpacing: "var(--tracking-label)",
      textTransform: "uppercase",
      textDecoration: "none",
      padding: "8px 12px",
      color: active ? "var(--brand-primary)" : hover ? "var(--text-primary)" : "var(--text-muted)",
      transition: "color var(--duration-fast) var(--ease-enter)"
    }
  }, label);
}
function Burger() {
  const [hover, setHover] = useState(false);
  return /*#__PURE__*/React.createElement("button", {
    type: "button",
    "aria-label": "Menu",
    onMouseEnter: () => setHover(true),
    onMouseLeave: () => setHover(false),
    style: {
      width: "46px",
      border: "none",
      borderRadius: 0,
      background: hover ? "var(--black)" : "var(--ink)",
      cursor: "pointer",
      display: "flex",
      flexDirection: "column",
      alignItems: "center",
      justifyContent: "center",
      gap: "5px",
      transition: "background-color var(--duration-fast) var(--ease-enter)"
    }
  }, /*#__PURE__*/React.createElement("span", {
    style: {
      width: "18px",
      height: "2px",
      background: "var(--white)",
      display: "block"
    }
  }), /*#__PURE__*/React.createElement("span", {
    style: {
      width: "18px",
      height: "2px",
      background: "var(--white)",
      display: "block"
    }
  }));
}
Object.assign(__ds_scope, { NavBar });
})(); } catch (e) { __ds_ns.__errors.push({ path: "components/navigation/NavBar.jsx", error: String((e && e.message) || e) }); }

// ds-load.js
try { (() => {
/* Resilient loader for the compiled design-system bundle.
   Retries _ds_bundle.js for ~10s (it is generated by the compiler at the
   end of a build turn), exposes window.__dsReady (Promise), and lets pages
   fail visibly instead of blank. */
(function () {
  var NS = "NeuralMedDesignSystem_d40eca";
  var script = document.currentScript;
  var base = script.src.replace(/ds-load\.js([?#].*)?$/, "");
  var tries = 0;
  var max = 12;
  window.__dsReady = new Promise(function (resolve, reject) {
    function attempt() {
      if (window[NS]) {
        resolve(window[NS]);
        return;
      }
      if (tries >= max) {
        reject(new Error("_ds_bundle.js unavailable"));
        return;
      }
      tries++;
      var s = document.createElement("script");
      s.src = base + "_ds_bundle.js" + (tries > 1 ? "?retry=" + tries : "");
      s.onload = function () {
        if (window[NS]) {
          resolve(window[NS]);
        } else {
          setTimeout(attempt, 900);
        }
      };
      s.onerror = function () {
        s.remove();
        setTimeout(attempt, 900);
      };
      document.head.appendChild(s);
    }
    attempt();
  });
  window.__dsShowError = function (rootId) {
    var el = document.getElementById(rootId || "root");
    if (!el) return;
    el.innerHTML = '<div style="font-family: ui-monospace, monospace; font-size: 13px; letter-spacing: 0.04em; text-transform: uppercase; color: #616060; border: 1px dashed #c5c2bd; padding: 24px; margin: 24px;">' + "Design-system bundle not found yet — it compiles when the build turn ends. Reload this page in a few seconds." + "</div>";
  };
})();
})(); } catch (e) { __ds_ns.__errors.push({ path: "ds-load.js", error: String((e && e.message) || e) }); }

// ui_kits/app/AppShell.jsx
try { (() => {
function AppShell({
  screen,
  onNavigate,
  children
}) {
  const {
    Badge
  } = window.NeuralMedDesignSystem_d40eca;
  const nav = [{
    key: "today",
    label: "Today"
  }, {
    key: "scribe",
    label: "Scribe"
  }, {
    key: "recall",
    label: "Recall"
  }, {
    key: "forms",
    label: "Forms",
    disabled: true
  }, {
    key: "billing",
    label: "Billing",
    disabled: true
  }];
  return /*#__PURE__*/React.createElement("div", {
    style: {
      display: "flex",
      flexDirection: "column",
      height: "100vh",
      background: "var(--bg-1)"
    }
  }, /*#__PURE__*/React.createElement("header", {
    style: {
      display: "flex",
      alignItems: "center",
      gap: "16px",
      padding: "12px 20px",
      borderBottom: "1px solid var(--border)",
      flex: "none"
    }
  }, /*#__PURE__*/React.createElement("img", {
    src: "../../assets/logos/neuralmed-wordmark.png",
    alt: "NeuralMed",
    style: {
      height: "22px",
      display: "block"
    }
  }), /*#__PURE__*/React.createElement("span", {
    className: "nm-caption",
    style: {
      borderLeft: "1px dashed var(--border-muted)",
      paddingLeft: "16px"
    }
  }, "Cabinet Dr. M\u0103rculescu \u2014 Cardiologie"), /*#__PURE__*/React.createElement("span", {
    style: {
      marginLeft: "auto",
      display: "flex",
      alignItems: "center",
      gap: "12px"
    }
  }, /*#__PURE__*/React.createElement(Badge, {
    tone: "success"
  }, "Scribe ready"), /*#__PURE__*/React.createElement("span", {
    className: "nm-label",
    style: {
      fontSize: "12px"
    }
  }, "Dr. E. M\u0103rculescu"), /*#__PURE__*/React.createElement("span", {
    style: {
      width: "28px",
      height: "28px",
      background: "var(--ink)",
      color: "#fff",
      display: "inline-flex",
      alignItems: "center",
      justifyContent: "center",
      fontFamily: "var(--font-mono)",
      fontSize: "11px"
    }
  }, "EM"))), /*#__PURE__*/React.createElement("div", {
    style: {
      display: "flex",
      flex: 1,
      minHeight: 0
    }
  }, /*#__PURE__*/React.createElement("nav", {
    style: {
      width: "200px",
      flex: "none",
      borderRight: "1px solid var(--border)",
      display: "flex",
      flexDirection: "column",
      padding: "16px 0"
    }
  }, nav.map(item => /*#__PURE__*/React.createElement(NavItem, {
    key: item.key,
    item: item,
    active: screen === item.key,
    onNavigate: onNavigate
  })), /*#__PURE__*/React.createElement("p", {
    className: "nm-caption",
    style: {
      margin: "auto 16px 8px",
      fontSize: "10px",
      color: "var(--text-faint)"
    }
  }, "Forms & billing: not yet designed")), /*#__PURE__*/React.createElement("main", {
    style: {
      flex: 1,
      overflow: "auto",
      padding: "24px 28px",
      boxSizing: "border-box"
    }
  }, children)));
}
function NavItem({
  item,
  active,
  onNavigate
}) {
  const [hover, setHover] = React.useState(false);
  return /*#__PURE__*/React.createElement("button", {
    type: "button",
    disabled: item.disabled,
    onClick: () => onNavigate(item.key),
    onMouseEnter: () => setHover(true),
    onMouseLeave: () => setHover(false),
    style: {
      textAlign: "left",
      border: "none",
      borderLeft: active ? "2px solid var(--brand-primary)" : "2px solid transparent",
      background: active ? "var(--bg-2)" : hover && !item.disabled ? "var(--bg-2)" : "transparent",
      cursor: item.disabled ? "default" : "pointer",
      padding: "10px 16px",
      fontFamily: "var(--font-mono)",
      fontSize: "13px",
      fontWeight: 500,
      letterSpacing: "0.04em",
      textTransform: "uppercase",
      color: item.disabled ? "var(--text-faint)" : active ? "var(--text-primary)" : "var(--text-muted)",
      transition: "background-color var(--duration-fast) var(--ease-enter), color var(--duration-fast) var(--ease-enter)"
    }
  }, item.label);
}
Object.assign(window, {
  AppShell
});
})(); } catch (e) { __ds_ns.__errors.push({ path: "ui_kits/app/AppShell.jsx", error: String((e && e.message) || e) }); }

// ui_kits/app/ScreenRecall.jsx
try { (() => {
const recallInit = [{
  id: 1,
  patient: "M. Ionescu",
  condition: "AFib — INR",
  due: "Due now",
  overdue: true,
  last: "12 May"
}, {
  id: 2,
  patient: "C. Stancu",
  condition: "Heart failure",
  due: "This week",
  overdue: false,
  last: "3 Apr"
}, {
  id: 3,
  patient: "D. Marin",
  condition: "Hypertension",
  due: "This week",
  overdue: false,
  last: "28 Mar"
}, {
  id: 4,
  patient: "L. Vasile",
  condition: "Post-MI follow-up",
  due: "Next week",
  overdue: false,
  last: "19 Apr"
}];
function ScreenRecall() {
  const {
    Table,
    Badge,
    Button,
    Card,
    Stat
  } = window.NeuralMedDesignSystem_d40eca;
  const [sent, setSent] = React.useState({});
  return /*#__PURE__*/React.createElement("div", {
    style: {
      display: "flex",
      flexDirection: "column",
      gap: "24px",
      maxWidth: "900px"
    },
    "data-screen-label": "Recall"
  }, /*#__PURE__*/React.createElement("div", {
    style: {
      display: "flex",
      alignItems: "baseline",
      gap: "16px"
    }
  }, /*#__PURE__*/React.createElement("h1", {
    style: {
      fontFamily: "var(--font-display)",
      fontSize: "32px",
      fontWeight: 700,
      letterSpacing: "-0.02em"
    }
  }, "Chronic patient recall"), /*#__PURE__*/React.createElement("span", {
    className: "nm-caption"
  }, "Monitoring windows from confirmed notes \u2014 nobody tracked by memory")), /*#__PURE__*/React.createElement("div", {
    style: {
      display: "grid",
      gridTemplateColumns: "repeat(3, 1fr)",
      gap: "24px",
      borderTop: "1px dashed var(--border-muted)",
      paddingTop: "20px"
    }
  }, /*#__PURE__*/React.createElement(Stat, {
    value: "4",
    label: "Due within two weeks"
  }), /*#__PURE__*/React.createElement(Stat, {
    value: "1",
    label: "Overdue",
    tone: "danger"
  }), /*#__PURE__*/React.createElement(Stat, {
    value: "9",
    label: "Recalled this month",
    tone: "teal"
  })), /*#__PURE__*/React.createElement(Card, {
    variant: "outline",
    padding: 0
  }, /*#__PURE__*/React.createElement(Table, {
    columns: [{
      key: "patient",
      label: "Patient"
    }, {
      key: "condition",
      label: "Monitoring"
    }, {
      key: "last",
      label: "Last visit"
    }, {
      key: "due",
      label: "Window"
    }, {
      key: "action",
      label: "",
      align: "right"
    }],
    rows: recallInit.map(r => ({
      patient: r.patient,
      condition: r.condition,
      last: r.last,
      due: /*#__PURE__*/React.createElement(Badge, {
        tone: r.overdue ? "danger" : "neutral"
      }, r.due),
      action: sent[r.id] ? /*#__PURE__*/React.createElement(Badge, {
        tone: "success"
      }, "WhatsApp sent") : /*#__PURE__*/React.createElement(Button, {
        size: "sm",
        variant: "ghost",
        onClick: () => setSent(s => ({
          ...s,
          [r.id]: true
        }))
      }, "Send recall")
    }))
  })), /*#__PURE__*/React.createElement("p", {
    className: "nm-caption",
    style: {
      margin: 0
    }
  }, "Messages go out via WhatsApp with the practice's name; replies are classified and escalated to you only when concerning."));
}
Object.assign(window, {
  ScreenRecall
});
})(); } catch (e) { __ds_ns.__errors.push({ path: "ui_kits/app/ScreenRecall.jsx", error: String((e && e.message) || e) }); }

// ui_kits/app/ScreenScribe.jsx
try { (() => {
const scribeDraftFields = [{
  key: "motiv",
  label: "Reason for visit",
  value: "Periodic INR monitoring; reports mild fatigue over the last two weeks."
}, {
  key: "istoric",
  label: "History of present illness",
  value: "Patient on acenocoumarol since 2023 (atrial fibrillation). No bleeding events. Diet unchanged."
}, {
  key: "examen",
  label: "Clinical examination",
  value: "BP 135/82 mmHg. HR 74, irregularly irregular. No peripheral edema."
}, {
  key: "diagnostic",
  label: "Diagnosis (ICD-10)",
  value: "I48.2 — Chronic atrial fibrillation",
  typed: true
}, {
  key: "plan",
  label: "Plan",
  value: "Continue acenocoumarol at current dose. Repeat INR in 4 weeks. Recall scheduled automatically."
}];
function ScreenScribe() {
  const {
    Badge,
    Button,
    Dialog
  } = window.NeuralMedDesignSystem_d40eca;
  const [confirmed, setConfirmed] = React.useState({});
  const [dialogOpen, setDialogOpen] = React.useState(false);
  const [signed, setSigned] = React.useState(false);
  const allConfirmed = scribeDraftFields.every(f => confirmed[f.key]);
  return /*#__PURE__*/React.createElement("div", {
    style: {
      display: "flex",
      flexDirection: "column",
      gap: "20px",
      maxWidth: "820px"
    },
    "data-screen-label": "Scribe review"
  }, /*#__PURE__*/React.createElement("div", {
    style: {
      display: "flex",
      alignItems: "baseline",
      gap: "16px",
      flexWrap: "wrap"
    }
  }, /*#__PURE__*/React.createElement("h1", {
    style: {
      fontFamily: "var(--font-display)",
      fontSize: "32px",
      fontWeight: 700,
      letterSpacing: "-0.02em"
    }
  }, "M. Ionescu \u2014 09:00"), signed ? /*#__PURE__*/React.createElement(Badge, {
    tone: "success"
  }, "Signed") : /*#__PURE__*/React.createElement(Badge, {
    tone: "accent"
  }, "Draft"), /*#__PURE__*/React.createElement("span", {
    className: "nm-caption",
    style: {
      marginLeft: "auto"
    }
  }, "Audio 11:42 \xB7 consent displayed \xB7 PHI redacted before extraction")), /*#__PURE__*/React.createElement("p", {
    style: {
      fontFamily: "var(--font-mono)",
      fontSize: "13px",
      lineHeight: 1.6,
      color: "var(--text-muted)",
      margin: 0,
      borderLeft: "2px solid var(--brand-primary)",
      paddingLeft: "12px"
    }
  }, "Drafted from your consultation \u2014 extracted to your own note template. Nothing enters the record until you confirm each field and sign."), /*#__PURE__*/React.createElement("div", {
    style: {
      border: "1px solid var(--border)"
    }
  }, scribeDraftFields.map((f, i) => {
    const done = !!confirmed[f.key];
    return /*#__PURE__*/React.createElement("div", {
      key: f.key,
      style: {
        display: "grid",
        gridTemplateColumns: "200px 1fr 120px",
        gap: "16px",
        padding: "16px",
        borderBottom: i < scribeDraftFields.length - 1 ? "1px solid var(--border)" : "none",
        background: done ? "var(--success-soft)" : "var(--bg-1)",
        transition: "background-color 150ms ease-out",
        alignItems: "start"
      }
    }, /*#__PURE__*/React.createElement("div", null, /*#__PURE__*/React.createElement("div", {
      className: "nm-caption",
      style: {
        marginBottom: "4px"
      }
    }, f.label), f.typed && /*#__PURE__*/React.createElement(Badge, {
      tone: "outline",
      style: {
        fontSize: "10px"
      }
    }, "Autocomplete only")), /*#__PURE__*/React.createElement("p", {
      style: {
        fontFamily: "var(--font-mono)",
        fontSize: "14px",
        lineHeight: 1.6,
        margin: 0
      }
    }, f.value), /*#__PURE__*/React.createElement(Button, {
      variant: done ? "ghost" : "dark",
      size: "sm",
      disabled: signed,
      onClick: () => setConfirmed({
        ...confirmed,
        [f.key]: !done
      }),
      style: {
        justifySelf: "end"
      }
    }, done ? "✓ Ok" : "Confirm"));
  })), /*#__PURE__*/React.createElement(Button, {
    variant: "primary",
    size: "bar",
    arrow: true,
    disabled: !allConfirmed || signed,
    onClick: () => setDialogOpen(true)
  }, signed ? "Note signed and filed" : "Confirm & sign note"), !allConfirmed && !signed && /*#__PURE__*/React.createElement("p", {
    className: "nm-caption",
    style: {
      margin: "-8px 0 0"
    }
  }, "Confirm every field to enable signing."), /*#__PURE__*/React.createElement(Dialog, {
    open: dialogOpen,
    title: "Sign clinical note",
    confirmLabel: "Sign note",
    cancelLabel: "Keep editing",
    onConfirm: () => {
      setSigned(true);
      setDialogOpen(false);
    },
    onClose: () => setDialogOpen(false)
  }, "The note enters M. Ionescu's record under your signature. Follow-up, recall and CNAS reporting are generated from it automatically."));
}
Object.assign(window, {
  ScreenScribe
});
})(); } catch (e) { __ds_ns.__errors.push({ path: "ui_kits/app/ScreenScribe.jsx", error: String((e && e.message) || e) }); }

// ui_kits/app/ScreenToday.jsx
try { (() => {
function ScreenToday({
  onOpenScribe
}) {
  const {
    Table,
    Badge,
    Card,
    Stat,
    Button
  } = window.NeuralMedDesignSystem_d40eca;
  const appointments = [{
    time: "09:00",
    patient: "M. Ionescu",
    reason: "INR monitoring",
    source: "WhatsApp",
    status: /*#__PURE__*/React.createElement(Badge, {
      tone: "success"
    }, "Confirmed")
  }, {
    time: "09:30",
    patient: "A. Popa",
    reason: "Cardiac follow-up",
    source: "Reception",
    status: /*#__PURE__*/React.createElement(Badge, {
      tone: "success"
    }, "Confirmed")
  }, {
    time: "10:00",
    patient: "V. Dumitru",
    reason: "Chest pain — triaged",
    source: "AI phone",
    status: /*#__PURE__*/React.createElement(Badge, {
      tone: "danger"
    }, "Urgent")
  }, {
    time: "10:30",
    patient: "I. Georgescu",
    reason: "First consultation",
    source: "WhatsApp",
    status: /*#__PURE__*/React.createElement(Badge, null, "Pre-visit form sent")
  }, {
    time: "11:00",
    patient: "S. Radu",
    reason: "Hypertension check",
    source: "Portal",
    status: /*#__PURE__*/React.createElement(Badge, {
      tone: "success"
    }, "Confirmed")
  }];
  return /*#__PURE__*/React.createElement("div", {
    style: {
      display: "flex",
      flexDirection: "column",
      gap: "24px"
    },
    "data-screen-label": "Today"
  }, /*#__PURE__*/React.createElement("div", {
    style: {
      display: "flex",
      alignItems: "baseline",
      gap: "16px"
    }
  }, /*#__PURE__*/React.createElement("h1", {
    style: {
      fontFamily: "var(--font-display)",
      fontSize: "32px",
      fontWeight: 700,
      letterSpacing: "-0.02em"
    }
  }, "Tuesday, 7 July"), /*#__PURE__*/React.createElement("span", {
    className: "nm-caption"
  }, "12 patients \xB7 3 notes to review"), /*#__PURE__*/React.createElement("span", {
    style: {
      marginLeft: "auto"
    }
  }, /*#__PURE__*/React.createElement(Button, {
    variant: "primary",
    size: "sm",
    arrow: true,
    onClick: onOpenScribe
  }, "Review scribe drafts"))), /*#__PURE__*/React.createElement("div", {
    style: {
      display: "grid",
      gridTemplateColumns: "repeat(3, 1fr)",
      gap: "24px",
      borderTop: "1px dashed var(--border-muted)",
      paddingTop: "20px"
    }
  }, /*#__PURE__*/React.createElement(Stat, {
    value: "12",
    label: "Booked today"
  }), /*#__PURE__*/React.createElement(Stat, {
    value: "3",
    label: "Drafts awaiting review",
    tone: "teal"
  }), /*#__PURE__*/React.createElement(Stat, {
    value: "1",
    label: "Escalated by triage",
    tone: "danger"
  })), /*#__PURE__*/React.createElement("div", {
    style: {
      display: "grid",
      gridTemplateColumns: "2fr 1fr",
      gap: "24px",
      alignItems: "start"
    }
  }, /*#__PURE__*/React.createElement(Card, {
    variant: "outline",
    padding: 0
  }, /*#__PURE__*/React.createElement("div", {
    className: "nm-caption",
    style: {
      padding: "12px",
      borderBottom: "1px solid var(--border)"
    }
  }, "Schedule"), /*#__PURE__*/React.createElement(Table, {
    columns: [{
      key: "time",
      label: "Time"
    }, {
      key: "patient",
      label: "Patient"
    }, {
      key: "reason",
      label: "Reason"
    }, {
      key: "source",
      label: "Booked via"
    }, {
      key: "status",
      label: "Status",
      align: "right"
    }],
    rows: appointments,
    dense: true
  })), /*#__PURE__*/React.createElement(Card, {
    padding: 0
  }, /*#__PURE__*/React.createElement("div", {
    className: "nm-caption",
    style: {
      padding: "12px",
      borderBottom: "1px solid var(--border)"
    }
  }, "Reception feed"), [["10:41", "WhatsApp bot booked S. Radu — no human touch needed."], ["10:12", "Missed call → AI phone fallback answered, identified itself, booked V. Dumitru."], ["09:55", "Follow-up reply from M. Ionescu classified: reassuring."], ["09:20", "Recall message sent to 4 chronic patients due this week."]].map(([time, text]) => /*#__PURE__*/React.createElement("div", {
    key: time,
    style: {
      display: "flex",
      gap: "12px",
      padding: "12px",
      borderBottom: "1px dashed var(--border-muted)"
    }
  }, /*#__PURE__*/React.createElement("span", {
    className: "nm-caption",
    style: {
      flex: "none"
    }
  }, time), /*#__PURE__*/React.createElement("span", {
    style: {
      fontFamily: "var(--font-mono)",
      fontSize: "13px",
      lineHeight: 1.5
    }
  }, text))))));
}
Object.assign(window, {
  ScreenToday
});
})(); } catch (e) { __ds_ns.__errors.push({ path: "ui_kits/app/ScreenToday.jsx", error: String((e && e.message) || e) }); }

// ui_kits/website/WebsiteHome.jsx
try { (() => {
function Hairline({
  style
}) {
  return /*#__PURE__*/React.createElement("div", {
    style: {
      borderLeft: "1px dashed var(--border-muted)",
      ...style
    }
  });
}
function Section({
  children,
  style
}) {
  return /*#__PURE__*/React.createElement("section", {
    style: {
      maxWidth: "1200px",
      margin: "0 auto",
      padding: "96px 32px 0",
      boxSizing: "border-box",
      ...style
    }
  }, children);
}
function WebsiteHome() {
  const {
    Button,
    NavBar,
    Footer,
    SectionChip,
    Stat,
    Card
  } = window.NeuralMedDesignSystem_d40eca;
  return /*#__PURE__*/React.createElement("div", {
    style: {
      background: "var(--bg-1)"
    }
  }, /*#__PURE__*/React.createElement(NavBar, {
    logoSrc: "../../assets/logos/neuralmed-wordmark.png",
    links: [{
      label: "Scribe"
    }, {
      label: "Reception"
    }, {
      label: "Recall"
    }, {
      label: "Pricing"
    }],
    ctaLabel: "Book a call"
  }), /*#__PURE__*/React.createElement(Section, {
    style: {
      paddingTop: "48px"
    },
    "data-screen-label": "Hero"
  }, /*#__PURE__*/React.createElement(SectionChip, {
    number: "01",
    label: "Intro"
  }), /*#__PURE__*/React.createElement("h1", {
    style: {
      fontFamily: "var(--font-display)",
      fontSize: "84px",
      fontWeight: 700,
      letterSpacing: "-0.03em",
      lineHeight: 1.0,
      margin: "32px 0 24px",
      maxWidth: "820px"
    }
  }, "Documentation that finishes with the visit"), /*#__PURE__*/React.createElement("p", {
    className: "nm-label",
    style: {
      maxWidth: "440px",
      margin: "0 0 40px",
      lineHeight: 1.6
    }
  }, "NeuralMed automates the work around the medical act \u2014 reception, notes, recall, CNAS reporting. Never the clinical decision."), /*#__PURE__*/React.createElement("div", {
    style: {
      display: "flex",
      gap: "0px"
    }
  }, /*#__PURE__*/React.createElement(Button, {
    variant: "light",
    size: "bar",
    arrow: true,
    style: {
      border: "1px solid var(--border)"
    }
  }, "Schedule an assessment"), /*#__PURE__*/React.createElement(Button, {
    variant: "dark",
    size: "bar"
  }, "How it works")), /*#__PURE__*/React.createElement("div", {
    style: {
      display: "grid",
      gridTemplateColumns: "1fr 1fr 1fr",
      marginTop: "64px",
      borderTop: "1px dashed var(--border-muted)"
    }
  }, /*#__PURE__*/React.createElement("div", {
    style: {
      padding: "24px 24px 0 0",
      borderRight: "1px dashed var(--border-muted)"
    }
  }, /*#__PURE__*/React.createElement(Stat, {
    label: "Cut documentation time by up to 50%"
  })), /*#__PURE__*/React.createElement("div", {
    style: {
      padding: "24px",
      borderRight: "1px dashed var(--border-muted)"
    }
  }, /*#__PURE__*/React.createElement(Stat, {
    label: "No missed call becomes a lost appointment"
  })), /*#__PURE__*/React.createElement("div", {
    style: {
      padding: "24px"
    }
  }, /*#__PURE__*/React.createElement(Stat, {
    label: "From intake to CNAS reporting"
  })))), /*#__PURE__*/React.createElement(Section, {
    "data-screen-label": "What it is not"
  }, /*#__PURE__*/React.createElement(SectionChip, {
    number: "02",
    label: "What it is not",
    tone: "dark"
  }), /*#__PURE__*/React.createElement("div", {
    style: {
      display: "grid",
      gridTemplateColumns: "1fr 1fr",
      gap: "48px",
      marginTop: "32px"
    }
  }, /*#__PURE__*/React.createElement("h2", {
    style: {
      fontFamily: "var(--font-display)",
      fontSize: "48px",
      fontWeight: 700,
      letterSpacing: "-0.02em",
      lineHeight: 1.05,
      margin: 0
    }
  }, "Not a diagnostic tool. Not another practice-management suite."), /*#__PURE__*/React.createElement("div", {
    style: {
      borderLeft: "1px dashed var(--border-muted)",
      paddingLeft: "48px"
    }
  }, /*#__PURE__*/React.createElement("p", {
    style: {
      fontFamily: "var(--font-mono)",
      fontSize: "15px",
      lineHeight: 1.6,
      margin: "0 0 16px"
    }
  }, "The AI doesn't generate a diagnosis \u2014 it drafts the note from what was said. You confirm, you decide, you sign, same as now."), /*#__PURE__*/React.createElement("p", {
    style: {
      fontFamily: "var(--font-mono)",
      fontSize: "15px",
      lineHeight: 1.6,
      color: "var(--text-muted)",
      margin: 0
    }
  }, "Nothing enters the medical record without an explicit click. Uncertainty escalates to a human \u2014 never the reverse.")))), /*#__PURE__*/React.createElement(Section, {
    "data-screen-label": "How it works"
  }, /*#__PURE__*/React.createElement(SectionChip, {
    number: "03",
    label: "How it works"
  }), /*#__PURE__*/React.createElement("div", {
    style: {
      marginTop: "32px",
      borderTop: "1px solid var(--border)"
    }
  }, [["01", "Record with consent", "The scribe listens during the consultation — consent displayed, audio never leaves the EU."], ["02", "Redact before anything else", "PHI is stripped locally before any text reaches a language model. GDPR-native, not adapted."], ["03", "Extract to your form schema", "Your own forms define exactly which fields the AI drafts. Cardiology and dermatology run the same system, differently."], ["04", "You confirm and sign", "Field-by-field review between patients. A quick confirmation, not an evening of typing."]].map(([num, title, body]) => /*#__PURE__*/React.createElement("div", {
    key: num,
    style: {
      display: "grid",
      gridTemplateColumns: "80px 1fr 1.2fr",
      gap: "24px",
      padding: "28px 0",
      borderBottom: "1px solid var(--border)",
      alignItems: "baseline"
    }
  }, /*#__PURE__*/React.createElement("span", {
    style: {
      display: "inline-flex",
      alignItems: "center",
      justifyContent: "center",
      width: "28px",
      height: "28px",
      background: "var(--brand-primary)",
      color: "#fff",
      fontFamily: "var(--font-mono)",
      fontSize: "12px",
      alignSelf: "start"
    }
  }, num), /*#__PURE__*/React.createElement("h3", {
    style: {
      fontFamily: "var(--font-display)",
      fontSize: "24px",
      fontWeight: 600,
      margin: 0
    }
  }, title), /*#__PURE__*/React.createElement("p", {
    style: {
      fontFamily: "var(--font-mono)",
      fontSize: "14px",
      lineHeight: 1.6,
      color: "var(--text-muted)",
      margin: 0
    }
  }, body))))), /*#__PURE__*/React.createElement("div", {
    style: {
      background: "var(--surface-dark)",
      marginTop: "96px",
      padding: "64px 32px"
    },
    "data-screen-label": "Results"
  }, /*#__PURE__*/React.createElement("div", {
    style: {
      maxWidth: "1200px",
      margin: "0 auto",
      display: "grid",
      gridTemplateColumns: "1fr 1fr 1fr",
      gap: "48px"
    }
  }, /*#__PURE__*/React.createElement(Stat, {
    value: "50%",
    label: "Less time on documentation",
    onDark: true
  }), /*#__PURE__*/React.createElement(Stat, {
    value: "70%+",
    label: "Drafts confirmed without major edits",
    tone: "teal",
    onDark: true
  }), /*#__PURE__*/React.createElement(Stat, {
    value: "0",
    label: "Notes entering the record without your signature",
    onDark: true
  }))), /*#__PURE__*/React.createElement("div", {
    style: {
      background: "var(--surface-dark-deep)",
      padding: "96px 32px"
    },
    "data-screen-label": "Pricing"
  }, /*#__PURE__*/React.createElement("div", {
    style: {
      maxWidth: "1200px",
      margin: "0 auto"
    }
  }, /*#__PURE__*/React.createElement(SectionChip, {
    number: "04",
    label: "Pricing"
  }), /*#__PURE__*/React.createElement("div", {
    style: {
      display: "grid",
      gridTemplateColumns: "1fr 1fr 1fr",
      gap: "0px",
      marginTop: "40px",
      border: "1px solid var(--border-on-dark)"
    }
  }, [["Starter", "€149", "Solo practice. Scribe + reception, owner seat included."], ["Professional", "€349", "The daily-habit tier. Full recall loop + CNAS reporting."], ["Premium", "€599", "Multi-doctor clinics. Priority support, every module."]].map(([tier, price, body], i) => /*#__PURE__*/React.createElement("div", {
    key: tier,
    style: {
      padding: "32px",
      borderRight: i < 2 ? "1px solid var(--border-on-dark)" : "none",
      color: "#fff"
    }
  }, /*#__PURE__*/React.createElement("div", {
    className: "nm-caption",
    style: {
      color: "var(--text-muted-on-dark)",
      marginBottom: "16px"
    }
  }, tier), /*#__PURE__*/React.createElement("div", {
    style: {
      fontFamily: "var(--font-display)",
      fontSize: "48px",
      fontWeight: 600,
      letterSpacing: "-0.02em"
    }
  }, price, /*#__PURE__*/React.createElement("span", {
    style: {
      fontSize: "16px",
      fontWeight: 400,
      color: "var(--text-muted-on-dark)"
    }
  }, " /mo")), /*#__PURE__*/React.createElement("p", {
    style: {
      fontFamily: "var(--font-mono)",
      fontSize: "13px",
      lineHeight: 1.6,
      color: "var(--text-muted-on-dark)",
      margin: "16px 0 24px"
    }
  }, body), /*#__PURE__*/React.createElement(Button, {
    variant: i === 1 ? "primary" : "light",
    block: true,
    arrow: true
  }, "Start pilot")))), /*#__PURE__*/React.createElement("p", {
    className: "nm-caption",
    style: {
      color: "var(--text-muted-on-dark)",
      marginTop: "16px"
    }
  }, "Per clinic. Each additional onboarded physician adds a per-seat fee at the clinic's tier."))), /*#__PURE__*/React.createElement(Footer, {
    columns: [{
      title: "Product",
      links: [{
        label: "Ai Scribe"
      }, {
        label: "Reception"
      }, {
        label: "Recall"
      }, {
        label: "Billing"
      }]
    }, {
      title: "Company",
      links: [{
        label: "Contact"
      }, {
        label: "GDPR"
      }, {
        label: "Terms"
      }]
    }]
  }));
}
Object.assign(window, {
  WebsiteHome
});
})(); } catch (e) { __ds_ns.__errors.push({ path: "ui_kits/website/WebsiteHome.jsx", error: String((e && e.message) || e) }); }

__ds_ns.Badge = __ds_scope.Badge;

__ds_ns.Card = __ds_scope.Card;

__ds_ns.Table = __ds_scope.Table;

__ds_ns.Dialog = __ds_scope.Dialog;

__ds_ns.Button = __ds_scope.Button;

__ds_ns.Input = __ds_scope.Input;

__ds_ns.SectionChip = __ds_scope.SectionChip;

__ds_ns.Stat = __ds_scope.Stat;

__ds_ns.Footer = __ds_scope.Footer;

__ds_ns.NavBar = __ds_scope.NavBar;

})();
