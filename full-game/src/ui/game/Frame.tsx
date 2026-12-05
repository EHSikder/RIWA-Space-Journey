/** The panel every console and display in the facility opens in. */
export function Frame({ title, kicker, children, wide, onClose }: { title: string; kicker?: string; children: React.ReactNode; wide?: boolean; onClose: () => void }) {
  return (
    <div className="ov-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`ov ${wide ? 'wide' : ''}`}>
        <header className="ov-head">
          <div>
            {kicker && <div className="ov-kicker">{kicker}</div>}
            <h2>{title}</h2>
          </div>
          <button className="ghost" onClick={onClose}>Close (Esc)</button>
        </header>
        <div className="ov-body">{children}</div>
      </div>
    </div>
  );
}
