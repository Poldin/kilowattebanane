export function AnnoLuceSupplierBand({ names }: { names: string[] }) {
  if (names.length === 0) return null;

  return (
    <div className="anno-luce-supplier-band">
      <ul className="sr-only">
        {names.map((name) => (
          <li key={name}>{name}</li>
        ))}
      </ul>
      <div className="anno-luce-supplier-marquee" aria-hidden>
        <div className="anno-luce-supplier-track">
          <SupplierNameSet names={names} />
          <SupplierNameSet names={names} loop />
        </div>
      </div>
    </div>
  );
}

function SupplierNameSet({ names, loop = false }: { names: string[]; loop?: boolean }) {
  return (
    <div className={`anno-luce-supplier-set${loop ? " anno-luce-supplier-set-loop" : ""}`}>
      {names.map((name) => (
        <span key={`${loop ? "loop-" : ""}${name}`} className="anno-luce-supplier-name">
          {name}
        </span>
      ))}
    </div>
  );
}
