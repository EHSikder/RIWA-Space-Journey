import { useState } from 'react';
import { severityRank, summarize, type Finding } from '../../sim/design/review';
import { useGame } from '../../game/store';

export function ReviewPanel({ findings, onDecision }: { findings: Finding[]; onDecision: (id: string) => void }) {
  const guided = useGame((s) => s.mode === 'guided');
  const [open, setOpen] = useState<string | null>(null);
  const [showPass, setShowPass] = useState(false);
  const s = summarize(findings);
  const sorted = [...findings].sort((a, b) => severityRank[a.severity] - severityRank[b.severity]);
  const shown = showPass ? sorted : sorted.filter((f) => f.severity !== 'pass');
  const verdict = s.fail > 0 ? 'NO-GO' : s.warn > 0 ? 'GO WITH WAIVERS' : 'GO';

  return (
    <div className="review">
      <div className={`verdict ${s.fail ? 'fail' : s.warn ? 'warn' : 'pass'}`}>
        <span className="verdict-label">Design review</span>
        <span className="verdict-value">{verdict}</span>
        <span className="verdict-counts">
          {s.fail} fail · {s.warn} warn · {s.pass} pass
        </span>
      </div>
      {shown.map((f) => {
        const isOpen = guided && open === f.id;
        return (
          <div key={f.id} className={`finding ${f.severity}`}>
            <button className="finding-head" onClick={() => setOpen(isOpen ? null : f.id)}>
              <span className={`dot ${f.severity}`} />
              <span className="finding-title">{f.title}</span>
              {f.requirement && <span className="req">{f.requirement}</span>}
            </button>
            <div className="finding-metric">{f.metric}</div>
            {isOpen && (
              <div className="finding-body">
                <p>{f.explain}</p>
                {f.severity !== 'pass' && (
                  <ul>
                    {f.fixes.map((x) => (
                      <li key={x}>{x}</li>
                    ))}
                  </ul>
                )}
                <div className="chips">
                  {f.decisions.map((id) => (
                    <button key={id} className="chip" onClick={() => onDecision(id)}>
                      {id}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        );
      })}
      <button className="link" onClick={() => setShowPass(!showPass)}>
        {showPass ? 'Hide' : 'Show'} {s.pass} passing checks
      </button>
    </div>
  );
}
