export default function ComingSoonPage() {
  return (
    <div style={{ padding: 40, display: "flex", alignItems: "center", justifyContent: "center", minHeight: 400 }}>
      <div style={{ textAlign: "center" }}>
        <div style={{ fontSize: 40, marginBottom: 16 }}>🚧</div>
        <div style={{ color: "#E8EDF5", fontSize: 18, fontWeight: 600, marginBottom: 8 }}>
          Сторінка в розробці
        </div>
        <div style={{ color: "hsl(var(--muted-foreground))", fontSize: 14 }}>
          Цей розділ буде реалізований у наступному спринті.
        </div>
      </div>
    </div>
  );
}
